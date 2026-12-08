// Bot de Discord "PartyMaker": inscripción a las parties ZvZ.
// Funciona por HTTP (Interactions Endpoint), sin proceso encendido: Discord llama a
// POST /api/discord/interactions cada vez que alguien usa /party o toca un botón/menú.
// El mensaje de la party lo publica el bot con su token, así luego puede editarlo.
// Estado por mensaje en rankings_cache (type = "discord_party:<messageId>").
const crypto = require('crypto');
const express = require('express');
const { supabase } = require('../supabase');
const COMP = require('../discord/partyComp.json');

const router = express.Router();
const API = 'https://discord.com/api/v10';
const KEY = id => `discord_party:${id}`;
const ROLE_COLOR = [0x00aaff, 0xff8a50];
const PERM_ADMIN = 1n << 3n, PERM_MANAGE_GUILD = 1n << 5n;
const EPHEMERAL = 64;

// ── Firma (ed25519) ────────────────────────────────────────────────
let pubKey = null;
function verify(raw, sig, ts) {
  if (!sig || !ts || !process.env.DISCORD_PUBLIC_KEY) return false;
  try {
    pubKey ??= crypto.createPublicKey({
      key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(process.env.DISCORD_PUBLIC_KEY, 'hex')]),
      format: 'der', type: 'spki',
    });
    return crypto.verify(null, Buffer.concat([Buffer.from(ts), raw]), pubKey, Buffer.from(sig, 'hex'));
  } catch { return false; }
}

// ── Estado ─────────────────────────────────────────────────────────
async function load(msgId) {
  const { data } = await supabase.from('rankings_cache').select('data, updated_at').eq('type', KEY(msgId)).maybeSingle();
  return data ? { state: data.data, stamp: data.updated_at } : null;
}
// Escritura con control de concurrencia: solo guarda si nadie cambió el registro desde que se leyó.
async function save(msgId, state, stamp) {
  const now = new Date().toISOString();
  if (!stamp) {
    const { error } = await supabase.from('rankings_cache').insert({ type: KEY(msgId), data: state, total: 0, updated_at: now });
    return !error;
  }
  const { data, error } = await supabase.from('rankings_cache')
    .update({ data: state, updated_at: now }).eq('type', KEY(msgId)).eq('updated_at', stamp).select('type');
  return !error && data?.length === 1;
}
// Lee → aplica fn → guarda; reintenta si otro click llegó a la vez. fn devuelve un error (string) o null.
async function mutate(msgId, fn) {
  for (let i = 0; i < 4; i++) {
    const cur = await load(msgId);
    if (!cur) return { err: 'Esta party ya no existe. Crea otra con /party.' };
    const state = structuredClone(cur.state);
    const err = fn(state);
    if (err) return { err };
    if (await save(msgId, state, cur.stamp)) return { state };
  }
  return { err: 'Mucha gente a la vez, prueba otra vez.' };
}

// ── Mensaje ────────────────────────────────────────────────────────
const slotKey = (p, i) => `${p}-${i}`;
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const findUser = (state, uid) => Object.keys(state.slots).find(k => state.slots[k].id === uid);
const countIn = (state, p) => COMP.parties[p].slots.filter((_, i) => state.slots[slotKey(p, i)]).length;
// La Party N solo se abre cuando todas las anteriores están llenas.
const isOpen = (state, p) => COMP.parties.slice(0, p).every((party, q) => countIn(state, q) >= party.slots.length);

// ── Datos del evento (tipo, hora, salida) ──────────────────────────
const TIPO = { reequip: 'Reequipable', split: 'Loot split' };
const SALIDA = { ciudad: 'Ciudad', ho: 'HO' };
// "23" → "23:00", "9.30" → "09:30"; lo demás se deja como lo escribieron.
function normHora(h) {
  const m = String(h).trim().match(/^(\d{1,2})(?:[:.h](\d{2}))?\s*(?:utc)?$/i);
  if (!m || +m[1] > 23 || +(m[2] || 0) > 59) return String(h).trim().slice(0, 20);
  return `${m[1].padStart(2, '0')}:${m[2] || '00'}`;
}
// Próxima vez que sea esa hora UTC (para que Discord la muestre en la hora local de cada uno).
function nextUnix(hora) {
  const m = /^(\d{2}):(\d{2})$/.exec(hora || '');
  if (!m) return null;
  const now = new Date();
  const t = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), +m[1], +m[2]);
  return Math.floor((t < now.getTime() - 3 * 3600e3 ? t + 864e5 : t) / 1000);
}
function infoLine(state) {
  const parts = [];
  if (state.tier) parts.push(`⚔️ **${state.tier}**`);
  if (state.tipo) parts.push(`${state.tipo === 'reequip' ? '🛡️' : '💰'} **${TIPO[state.tipo] || state.tipo}**`);
  if (state.hora) {
    const ts = nextUnix(state.hora);
    parts.push(`🕒 **${state.hora} UTC**${ts ? ` · tu hora: <t:${ts}:t> (<t:${ts}:R>)` : ''}`);
  }
  if (state.salida) parts.push(`📍 Salimos desde **${SALIDA[state.salida] || state.salida}**`);
  return parts.join('   ');
}
const infoImage = s => [s.tier, s.hora && `${s.hora} UTC`, TIPO[s.tipo], s.salida && `SALIDA: ${SALIDA[s.salida]}`].filter(Boolean).join('  ·  ');

// Mensaje con "Components V2": por cada party un recuadro con la imagen generada (con los nombres
// ya puestos) a lo ancho y su menú debajo. La URL lleva ?v= para que Discord no use la imagen vieja.
const IS_V2 = 1 << 15;
const BASE_URL = process.env.PUBLIC_URL || 'https://abbad0n.vercel.app';

function render(state, msgId) {
  const v = Date.now().toString(36);
  const selects = COMP.parties.map((party, p) => ({
    type: 1,
    components: [{
      type: 3, custom_id: `pick:${p}`, disabled: !!state.closed || !isOpen(state, p),
      placeholder: state.closed ? 'Inscripciones cerradas'
        : !isOpen(state, p) ? `🔒 Se abre cuando la ${COMP.parties[p - 1].name} esté llena (${countIn(state, p - 1)}/${COMP.parties[p - 1].slots.length})`
        : `Apuntarme en ${party.name}`,
      options: party.slots.map((s, i) => {
        const who = state.slots[slotKey(p, i)];
        return {
          value: String(i),
          label: cut(`${i + 1}. ${s.weapon} — ${who ? who.name : 'libre'}`, 100),
          description: cut(s.gear || s.role, 100),
          emoji: s.emoji ? { id: s.emoji.id, name: s.emoji.name } : { name: who ? '🔴' : '🟢' },
        };
      }),
    }],
  }));
  const components = [{ type: 10, content: `## ⚡ ${state.title || 'ABBAD0N · Composición ZvZ'}${infoLine(state) ? '\n' + infoLine(state) : ''}` }];
  COMP.parties.forEach((party, p) => {
    const url = msgId ? `${BASE_URL}/api/discord/img/${msgId}/${p}.jpg?v=${v}` : party.image;
    components.push({
      type: 17, accent_color: ROLE_COLOR[p],
      components: [
        { type: 12, items: [{ media: { url }, description: `${party.name} · ${countIn(state, p)}/${party.slots.length}` }] },
        selects[p],
      ],
    });
  });
  components.push({
    type: 1,
    components: [
      { type: 2, style: 4, custom_id: 'leave', label: 'Salirme' },
      { type: 2, style: 2, custom_id: 'toggle', label: state.closed ? 'Abrir inscripciones' : 'Cerrar inscripciones' },
      { type: 2, style: 2, custom_id: 'kick', label: 'Quitar a alguien' },
      { type: 2, style: 2, custom_id: 'reset', label: 'Vaciar todo' },
    ],
  });
  return { flags: IS_V2, components, allowed_mentions: { parse: [] } };
}

async function bot(method, path, body) {
  const r = await fetch(API + path, {
    method,
    headers: { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`Discord ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

// ── Interacciones ──────────────────────────────────────────────────
const reply = (content) => ({ type: 4, data: { content, flags: EPHEMERAL } });
const isOfficer = (m) => { const p = BigInt(m?.permissions || 0); return (p & PERM_ADMIN) !== 0n || (p & PERM_MANAGE_GUILD) !== 0n; };
const NOT_OFFICER = 'Solo los oficiales (permiso "Gestionar servidor") pueden hacer eso.';

async function handle(it) {
  if (it.type === 1) return { type: 1 }; // PING
  const user = it.member?.user || it.user;
  if (!it.guild_id) return reply('Usa el bot dentro del servidor.');
  const name = it.member?.nick || user.global_name || user.username;

  // /party [titulo]
  if (it.type === 2 && it.data.name === 'party') {
    if (!isOfficer(it.member)) return reply(NOT_OFFICER);
    const opt = n => it.data.options?.find(o => o.name === n)?.value || '';
    const state = {
      title: opt('titulo').slice(0, 100), tipo: opt('tipo'), hora: normHora(opt('hora_utc')), salida: opt('salida'), tier: opt('tier'),
      closed: false, slots: {},
    };
    const msg = await bot('POST', `/channels/${it.channel_id}/messages`, render(state, null));
    // Ya con el id del mensaje, la imagen puede apuntar a su estado (guardado antes de que Discord la pida).
    await save(msg.id, state, null);
    await bot('PATCH', `/channels/${it.channel_id}/messages/${msg.id}`, render(state, msg.id));
    return reply('Party publicada ✅');
  }

  if (it.type !== 3) return reply('Acción desconocida.');
  const id = it.data.custom_id;

  // Menú efímero de "Quitar a alguien": kickdo:<messageId>
  if (id.startsWith('kickdo:')) {
    if (!isOfficer(it.member)) return reply(NOT_OFFICER);
    const msgId = id.split(':')[1];
    const target = it.data.values[0];
    const { state, err } = await mutate(msgId, s => { if (!s.slots[target]) return 'Ese puesto ya estaba libre.'; delete s.slots[target]; return null; });
    if (err) return { type: 7, data: { content: err, components: [] } };
    await bot('PATCH', `/channels/${it.channel_id}/messages/${msgId}`, render(state, msgId));
    return { type: 7, data: { content: 'Quitado ✅', components: [] } };
  }

  const msgId = it.message.id;
  const update = (state) => ({ type: 7, data: render(state, msgId) });
  if (!(it.message.flags & IS_V2)) return reply('Este mensaje es de la versión anterior del bot. Publica uno nuevo con /party.');

  if (id.startsWith('pick:')) {
    const p = Number(id.split(':')[1]);
    const key = slotKey(p, it.data.values[0]);
    const { state, err } = await mutate(msgId, s => {
      if (s.closed) return 'Las inscripciones están cerradas.';
      const taken = s.slots[key];
      if (taken && taken.id !== user.id) return `Ese puesto ya lo tiene ${taken.name}. Elige otro.`;
      const prev = findUser(s, user.id);
      if (prev) delete s.slots[prev];
      // Comprobado después de quitar su puesto anterior: nadie puede pasar de la Party 1 a la 2 dejando un hueco.
      if (!isOpen(s, p)) return `Primero hay que llenar la ${COMP.parties[p - 1].name} (${countIn(s, p - 1)}/${COMP.parties[p - 1].slots.length}).`;
      s.slots[key] = { id: user.id, name };
      return null;
    });
    return err ? reply(err) : update(state);
  }

  if (id === 'leave') {
    const { state, err } = await mutate(msgId, s => {
      const prev = findUser(s, user.id);
      if (!prev) return 'No estás apuntado en esta party.';
      delete s.slots[prev];
      return null;
    });
    return err ? reply(err) : update(state);
  }

  if (!isOfficer(it.member)) return reply(NOT_OFFICER);

  if (id === 'toggle') {
    const { state, err } = await mutate(msgId, s => { s.closed = !s.closed; return null; });
    return err ? reply(err) : update(state);
  }
  if (id === 'reset') {
    const { state, err } = await mutate(msgId, s => { s.slots = {}; s.closed = false; return null; });
    return err ? reply(err) : update(state);
  }
  if (id === 'kick') {
    const cur = await load(msgId);
    const keys = Object.keys(cur?.state.slots || {});
    if (!keys.length) return reply('No hay nadie apuntado.');
    const options = keys.slice(0, 25).map(k => {
      const [p, i] = k.split('-').map(Number);
      return { value: k, label: cut(`${cur.state.slots[k].name} — P${p + 1} #${i + 1} ${COMP.parties[p].slots[i].weapon}`, 100) };
    });
    return {
      type: 4,
      data: {
        flags: EPHEMERAL, content: '¿A quién quitas?',
        components: [{ type: 1, components: [{ type: 3, custom_id: `kickdo:${msgId}`, placeholder: 'Elige jugador', options }] }],
      },
    };
  }
  return reply('Acción desconocida.');
}

// Bytes exactos del cuerpo (la firma se calcula sobre ellos). En Vercel el runtime ya leyó el
// stream y lo re-emite solo por los eventos data/end (req.readable queda en false), por eso
// no sirve express.raw: leemos los eventos a mano, con un tope de tiempo por si no llegan.
function readRaw(req) {
  return new Promise((resolve) => {
    const chunks = [];
    const timer = setTimeout(() => resolve(null), 2000);
    req.on('data', c => chunks.push(Buffer.from(c)));
    req.on('end', () => { clearTimeout(timer); resolve(Buffer.concat(chunks)); });
    req.on('error', () => { clearTimeout(timer); resolve(null); });
  });
}

// Diagnóstico sin secretos: qué variables ve el servidor.
router.get('/health', (req, res) => res.json({
  publicKey: !!process.env.DISCORD_PUBLIC_KEY, botToken: !!process.env.DISCORD_BOT_TOKEN, appId: !!process.env.DISCORD_APP_ID,
}));

// Imagen de una party con los apuntados: /api/discord/img/<messageId>/<party>.jpg?v=...
router.get('/img/:msgId/:p.jpg', async (req, res) => {
  try {
    const p = Number(req.params.p);
    if (!/^\d{5,25}$/.test(req.params.msgId) || !COMP.parties[p]) return res.status(404).end();
    const cur = await load(req.params.msgId);
    if (!cur) return res.status(404).end();
    const { renderParty } = require('../discord/image');
    const jpg = await renderParty(p, cur.state.slots, { title: cur.state.title, info: infoImage(cur.state), tier: cur.state.tier, closed: cur.state.closed, locked: !isOpen(cur.state, p) });
    res.set('Content-Type', 'image/jpeg').set('Cache-Control', 'public, max-age=31536000, immutable').send(jpg);
  } catch (e) {
    console.error('discord img:', e);
    res.status(500).end();
  }
});

router.post('/interactions', async (req, res) => {
  const raw = await readRaw(req);
  if (!raw) return res.status(400).send('no body');
  if (!verify(raw, req.get('x-signature-ed25519'), req.get('x-signature-timestamp'))) return res.status(401).send('bad signature');
  let it;
  try { it = JSON.parse(raw.toString('utf8')); } catch { return res.status(400).send('bad json'); }
  try {
    res.json(await handle(it));
  } catch (e) {
    console.error('discord interaction:', e);
    res.json(reply('Error del bot: ' + e.message.slice(0, 150)));
  }
});

module.exports = router;
module.exports._test = { render, verify, handle };
