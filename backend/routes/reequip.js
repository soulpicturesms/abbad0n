const express = require('express');
const { supabase } = require('../supabase');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { getItems } = require('./items');
const { chestFor, CODE_RE, getAssignments, normName } = require('./chests');
// Recetas de crafteo generadas desde ao-bin-dumps/items.json:
// { names: {matId: nombre}, recipes: {itemBase: {tier: [[matId, cantidad], ...]}} }
const RECIPES = require('../recipes.json');
// Materiales para craftear varias variantes de un mismo item ({ 'T6_X@1': 3, ... }), sumados sin tier.
// Cada variante usa la receta de su tier (p.ej. los items reales piden más sellos en tier alto).
function materialsFor(base, types) {
  const recipes = RECIPES.recipes[base];
  if (!recipes) return null;
  const acc = {};
  for (const [type, qty] of Object.entries(types)) {
    const tier = type.match(/^T(\d+)_/)?.[1];
    const recipe = recipes[tier] || recipes['6'] || Object.values(recipes)[0];
    for (const [id, count] of recipe) {
      const m = acc[id] ||= { id, name: RECIPES.names[id] || id, total: 0, ...(id.includes('ARTEFACT') ? { artifact: true } : {}) };
      m.total += count * qty;
    }
  }
  return Object.values(acc);
}
const router = express.Router();

// ── DEATH-BASED REEQUIP (killboard integration) ─────────────────────────────

const AMERICAS_CITIES = 'Bridgewatch,Martlock,Thetford,Lymhurst,FortSterling';
// Solo se reponen armas, casco, pecho y botas
const REEQUIP_ALLOWED = new Set(['MainHand', 'OffHand', 'Head', 'Armor', 'Shoes']);

router.get('/prices', requireAuth, async (req, res) => {
  const { items } = req.query;
  if (!items) return res.status(400).json({ error: 'Se requieren items' });
  try {
    const r = await fetch(`https://west.albion-online-data.com/api/v2/stats/prices/${items}.json?locations=${AMERICAS_CITIES}`);
    if (!r.ok) throw new Error(`Albion Data API ${r.status}`);
    res.json(await r.json());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Historial de ventas reales (respaldo cuando no hay órdenes de venta escaneadas)
router.get('/prices/history', requireAuth, async (req, res) => {
  const { items } = req.query;
  if (!items) return res.status(400).json({ error: 'Se requieren items' });
  try {
    const r = await fetch(`https://west.albion-online-data.com/api/v2/stats/history/${items}.json?locations=${AMERICAS_CITIES}&time-scale=24`);
    if (!r.ok) throw new Error(`Albion Data API ${r.status}`);
    res.json(await r.json());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Abrir / pausar el reequipo (guardado en rankings_cache, como los cofres) ──
const SETTINGS_KEY = 'reequip_settings';
async function reequipOpen() {
  const { data } = await supabase.from('rankings_cache').select('data').eq('type', SETTINGS_KEY).maybeSingle();
  return data?.data?.open !== false; // sin registro = abierto
}

router.get('/status', async (req, res) => {
  res.json({ open: await reequipOpen() });
});

router.post('/admin/status', requireAdmin, async (req, res) => {
  const open = !!req.body.open;
  const { error } = await supabase.from('rankings_cache').upsert({
    type: SETTINGS_KEY, data: { open, by: req.user.username }, total: 0, updated_at: new Date().toISOString(),
  });
  if (error) return res.status(500).json({ error: error.message });
  res.json({ open });
});

router.post('/death-request', requireAuth, async (req, res) => {
  if (!(await reequipOpen())) return res.status(403).json({ error: 'El reequipo está pausado hasta nuevo aviso' });
  const { event_id, death_event } = req.body;
  if (!event_id || !death_event) return res.status(400).json({ error: 'Faltan datos' });

  const { data: existing } = await supabase.from('reequip_requests').select('id').eq('event_id', event_id).maybeSingle();
  if (existing) return res.status(400).json({ error: 'Ya existe una solicitud para esta muerte' });

  const { data, error } = await supabase.from('reequip_requests').insert({
    user_id: req.user.id, username: req.user.username,
    albion_character: req.user.username,
    event_id: parseInt(event_id), death_event,
    status: 'pending', claimed: false,
  }).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.json({ id: data.id });
});

router.get('/my-death-requests', requireAuth, async (req, res) => {
  const { data } = await supabase.from('reequip_requests')
    .select('id,status,silver_total,coins_awarded,selected_items,albion_character,created_at,reviewed_at,admin_notes,claimed,event_id,death_event')
    .eq('user_id', req.user.id)
    .order('created_at', { ascending: false });
  res.json(data || []);
});

router.post('/death-request/:id/claim', requireAuth, async (req, res) => {
  const { data: rq } = await supabase.from('reequip_requests').select('*').eq('id', req.params.id).eq('user_id', req.user.id).maybeSingle();
  if (!rq) return res.status(404).json({ error: 'No encontrado' });
  if (rq.status !== 'approved') return res.status(400).json({ error: 'No aprobado aún' });
  if (rq.claimed) return res.status(400).json({ error: 'Ya reclamado' });
  await supabase.from('reequip_requests').update({ claimed: true }).eq('id', req.params.id);
  res.json({ ok: true });
});

router.get('/admin/death-requests', requireAdmin, async (req, res) => {
  const { status } = req.query;
  let query = supabase.from('reequip_requests').select('*').order('created_at', { ascending: false });
  if (status && status !== 'all') query = query.eq('status', status);
  const { data } = await query;
  res.json(data || []);
});

router.post('/admin/death-requests/:id/approve', requireAdmin, async (req, res) => {
  const { admin_notes } = req.body;
  const { data: rq } = await supabase.from('reequip_requests').select('*').eq('id', req.params.id).maybeSingle();
  if (!rq) return res.status(404).json({ error: 'No encontrado' });
  if (rq.status !== 'pending') return res.status(400).json({ error: 'Esta solicitud ya fue revisada' });

  const toSilver = v => Math.max(0, Math.round(Number(v) || 0));
  const selected_items = (req.body.selected_items || [])
    .filter(i => REEQUIP_ALLOWED.has(i.slot))
    .map(i => ({ ...i, silver: toSilver(i.silver) }));
  // Monto manual que el admin agrega para items sin precio de mercado
  const extra_silver = toSilver(req.body.extra_silver);
  if (extra_silver > 0) selected_items.push({ slot: 'extra', label: 'Extra manual', type: null, silver: extra_silver, manual: true });

  const silver_total = selected_items.reduce((s, i) => s + i.silver, 0);
  if (silver_total <= 0) return res.status(400).json({ error: 'El total debe ser mayor a 0' });
  const coins_awarded = silver_total;

  // Solo aprueba si sigue pendiente, para no acreditar dos veces
  const { data: updated, error: updErr } = await supabase.from('reequip_requests').update({
    status: 'approved', selected_items, silver_total, coins_awarded,
    admin_id: req.user.id, admin_notes: admin_notes || null,
    reviewed_at: new Date().toISOString(),
  }).eq('id', req.params.id).eq('status', 'pending').select('id');
  if (updErr) return res.status(500).json({ error: updErr.message });
  if (!updated?.length) return res.status(400).json({ error: 'Esta solicitud ya fue revisada' });

  const { data: u } = await supabase.from('users').select('coins').eq('id', rq.user_id).maybeSingle();
  await supabase.from('users').update({ coins: (u?.coins || 0) + coins_awarded }).eq('id', rq.user_id);
  await supabase.from('coin_transactions').insert({
    user_id: rq.user_id, username: rq.username, amount: coins_awarded,
    type: 'reequip', reason: `Reequipo killboard — ${selected_items.filter(i => i.slot !== 'extra').length} items${extra_silver ? ` + extra ${extra_silver}` : ''} (${rq.albion_character})`,
    admin_id: req.user.id,
  });

  res.json({ ok: true, coins_awarded });
});

// ── REEQUIPO CON ITEMS ──────────────────────────────────────────────────────
// Desde nov-2026 las muertes se reponen con items comprados por el gremio, no con silver.
// Estados: pending → to_buy (aprobada, falta comprar/entregar) → delivered.
// Las solicitudes ya aprobadas en silver ('approved') se siguen reclamando como antes.

router.post('/admin/death-requests/:id/approve-items', requireAdmin, async (req, res) => {
  const { data: rq } = await supabase.from('reequip_requests').select('*').eq('id', req.params.id).maybeSingle();
  if (!rq) return res.status(404).json({ error: 'No encontrado' });
  if (rq.status !== 'pending') return res.status(400).json({ error: 'Esta solicitud ya fue revisada' });

  // Los items salen del evento de muerte guardado, no del cliente
  const eq = rq.death_event?.Victim?.Equipment || {};
  const slots = new Set(req.body.slots || []);
  const selected_items = [...REEQUIP_ALLOWED]
    .filter(slot => slots.has(slot) && eq[slot]?.Type)
    .map(slot => ({ slot, type: eq[slot].Type, quality: eq[slot].Quality || 1 }));
  if (!selected_items.length) return res.status(400).json({ error: 'Elegí al menos un item' });

  const { data: updated, error } = await supabase.from('reequip_requests').update({
    status: 'to_buy', selected_items, silver_total: 0, coins_awarded: 0,
    admin_id: req.user.id, admin_notes: req.body.admin_notes || null,
    reviewed_at: new Date().toISOString(),
  }).eq('id', req.params.id).eq('status', 'pending').select('id');
  if (error) return res.status(500).json({ error: error.message });
  if (!updated?.length) return res.status(400).json({ error: 'Esta solicitud ya fue revisada' });
  res.json({ ok: true });
});

router.post('/admin/death-requests/:id/deliver', requireAdmin, async (req, res) => {
  const { data: rq } = await supabase.from('reequip_requests').select('*').eq('id', req.params.id).maybeSingle();
  if (!rq) return res.status(404).json({ error: 'No encontrado' });
  if (rq.status !== 'to_buy') return res.status(400).json({ error: 'La solicitud no está pendiente de entrega' });

  // Cofre donde se depositó: el que eligió el admin o, por defecto, el asignado al jugador
  const chest = req.body?.chest || await chestFor(rq.albion_character || rq.username);
  if (!chest || !CODE_RE.test(chest)) return res.status(400).json({ error: 'Elegí en qué cofre se depositó el reequipo' });
  const selected_items = [...(rq.selected_items || []).filter(i => i.slot !== 'chest'), { slot: 'chest', type: null, chest }];

  const { data: updated, error } = await supabase.from('reequip_requests')
    .update({ status: 'delivered', claimed: true, selected_items })
    .eq('id', req.params.id).eq('status', 'to_buy').select('id');
  if (error) return res.status(500).json({ error: error.message });
  if (!updated?.length) return res.status(400).json({ error: 'La solicitud no está pendiente de entrega' });

  // Lo entregado deja de estar "crafteado": se descuenta de las marcas para que no se arrastren
  try {
    const crafted = await getCrafted();
    let changed = false;
    for (const it of rq.selected_items || []) {
      const base = it.type && itemBase(it.type);
      if (base && crafted[base] > 0) { crafted[base]--; if (!crafted[base]) delete crafted[base]; changed = true; }
    }
    if (changed) await saveCrafted(crafted, req.user.username);
  } catch { /* las marcas de crafteo no deben bloquear la entrega */ }
  res.json({ ok: true });
});

// ── Marcas de "crafteado" de la lista de compras ──
// { itemBase: unidades ya crafteadas }. Se guardan aparte porque se craftea en distintos lugares.
const CRAFTED_KEY = 'reequip_crafted';
const itemBase = type => type.replace(/@\d+$/, '').replace(/^T\d+_/, '');
async function getCrafted() {
  const { data } = await supabase.from('rankings_cache').select('data').eq('type', CRAFTED_KEY).maybeSingle();
  return data?.data?.items || {};
}
async function saveCrafted(items, by) {
  const { error } = await supabase.from('rankings_cache').upsert({
    type: CRAFTED_KEY, data: { items, by }, total: 0, updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
}
router.post('/admin/crafted', requireAdmin, async (req, res) => {
  const { base } = req.body || {};
  const qty = Math.max(0, Math.floor(Number(req.body?.crafted) || 0));
  if (!base || typeof base !== 'string' || base.length > 80) return res.status(400).json({ error: 'Item inválido' });
  try {
    const crafted = await getCrafted();
    if (qty) crafted[base] = qty; else delete crafted[base];
    await saveCrafted(crafted, req.user.username);
    res.json({ crafted });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Lista de compras: todos los items aprobados que falta entregar, agrupados por item SIN tier ni
// encantamiento (siempre se reequipa el mismo tier, así que solo importa el total por item).
router.get('/admin/shopping-list', requireAdmin, async (req, res) => {
  const { data: requests, error } = await supabase.from('reequip_requests')
    .select('id,username,albion_character,selected_items,reviewed_at,created_at,admin_notes,death_event')
    .eq('status', 'to_buy').order('reviewed_at', { ascending: true });
  if (error) return res.status(500).json({ error: error.message });

  let names = new Map();
  try {
    const items = await Promise.race([getItems(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 15000))]);
    names = new Map(items.map(i => [i.id, i.name]));
  } catch { /* sin nombres: se muestra el código */ }

  const groups = {};
  for (const r of requests) {
    for (const it of r.selected_items || []) {
      if (!it.type) continue;
      const base = it.type.replace(/@\d+$/, '').replace(/^T\d+_/, '');
      const g = groups[base] ||= { base, slot: it.slot, count: 0, players: [], types: {} };
      g.count++;
      g.types[it.type] = (g.types[it.type] || 0) + 1;
      g.players.push(r.albion_character || r.username);
    }
  }
  const list = Object.values(groups).map(({ types, ...g }) => ({
    ...g,
    type: Object.entries(types).sort((a, b) => b[1] - a[1])[0][0], // icono: la variante más pedida
    name: names.get(g.base) || g.base,
    materials: materialsFor(g.base, types) || [],
    noRecipe: !RECIPES.recipes[g.base],
  }));
  let crafted = {};
  try { crafted = await getCrafted(); } catch { /* sin marcas */ }
  for (const g of list) g.crafted = Math.min(crafted[g.base] || 0, g.count);
  const SLOT_ORDER = ['Head', 'Armor', 'Shoes', 'MainHand', 'OffHand'];
  list.sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot) || b.count - a.count || a.name.localeCompare(b.name));

  let chests = {};
  try { chests = await getAssignments(); } catch { /* sin cofres: el admin elige al entregar */ }
  const chestOf = name => Object.keys(chests).find(c => normName(chests[c]) === normName(name)) || null;

  res.json({
    items: list,
    totalItems: list.reduce((s, g) => s + g.count, 0),
    materials: Object.values(list.flatMap(g => g.materials).reduce((acc, m) => {
      const t = acc[m.id] ||= { id: m.id, name: m.name, artifact: !!m.artifact, total: 0 };
      t.total += m.total;
      return acc;
    }, {})).sort((a, b) => a.artifact - b.artifact || b.total - a.total),
    missingRecipes: list.filter(g => g.noRecipe).map(g => g.name),
    requests: requests.map(({ death_event, ...r }) => ({
      ...r, killer: death_event?.Killer?.Name || null, died_at: death_event?.TimeStamp || null,
      chest: chestOf(r.albion_character || r.username),
    })),
  });
});

router.post('/admin/death-requests/:id/reject', requireAdmin, async (req, res) => {
  const { admin_notes } = req.body;
  const { data: rq } = await supabase.from('reequip_requests').select('id').eq('id', req.params.id).maybeSingle();
  if (!rq) return res.status(404).json({ error: 'No encontrado' });
  await supabase.from('reequip_requests').update({
    status: 'rejected', admin_id: req.user.id,
    admin_notes: admin_notes || null, reviewed_at: new Date().toISOString(),
  }).eq('id', req.params.id);
  res.json({ ok: true });
});

router.get('/admin/death-stats', requireAdmin, async (req, res) => {
  const { data: requests } = await supabase.from('reequip_requests')
    .select('status,silver_total,coins_awarded,username,created_at')
    .order('created_at', { ascending: false });

  const all = requests || [];
  const approved = all.filter(r => r.status === 'approved');
  const totalSilver = approved.reduce((s, r) => s + (r.silver_total || 0), 0);

  const byUser = {};
  for (const r of approved) {
    if (!byUser[r.username]) byUser[r.username] = { username: r.username, total_silver: 0, count: 0 };
    byUser[r.username].total_silver += r.silver_total || 0;
    byUser[r.username].count++;
  }
  const topUsers = Object.values(byUser).sort((a, b) => b.total_silver - a.total_silver).slice(0, 10);

  const counts = { pending: 0, approved: 0, rejected: 0, to_buy: 0, delivered: 0 };
  for (const r of all) counts[r.status] = (counts[r.status] || 0) + 1;

  const since = new Date();
  since.setDate(since.getDate() - 30);
  const byDay = {};
  for (const r of approved.filter(r => new Date(r.created_at) >= since)) {
    const day = r.created_at.slice(0, 10);
    if (!byDay[day]) byDay[day] = { date: day, silver: 0, count: 0 };
    byDay[day].silver += r.silver_total || 0;
    byDay[day].count++;
  }
  const timeline = Object.values(byDay).sort((a, b) => a.date.localeCompare(b.date));

  res.json({ totalSilver, counts, topUsers, timeline });
});

module.exports = router;
