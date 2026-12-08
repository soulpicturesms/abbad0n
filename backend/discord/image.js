// Genera la imagen de una party con los jugadores apuntados en cada puesto.
// Todo es local (fuentes, íconos, logo) para que renderice rápido en Vercel.
const path = require('path');
const fs = require('fs');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const COMP = require('./partyComp.json');

const A = path.join(__dirname, 'assets');
GlobalFonts.registerFromPath(path.join(A, 'Rajdhani-Bold.ttf'), 'RajB');
GlobalFonts.registerFromPath(path.join(A, 'Rajdhani-SemiBold.ttf'), 'RajS');
GlobalFonts.registerFromPath(path.join(A, 'Rajdhani-Medium.ttf'), 'RajM');

const ROLE = {
  Tank: { c: '#4ea1ff', es: 'TANK' }, Support: { c: '#ffc845', es: 'SUPPORT' },
  Healer: { c: '#3ee08a', es: 'HEALER' }, Melee: { c: '#ff8a50', es: 'DPS' },
};
const FOOD_ES = { Tank: 'Bocadillo avalon. T8', Support: 'Tortilla de cerdo 7.1', Healer: 'Tortilla de leyaleta T7', Melee: 'Guiso de ternera 8.2' };

const cache = new Map();
async function img(file) {
  if (!cache.has(file)) cache.set(file, loadImage(fs.readFileSync(file)));
  return cache.get(file);
}
const icon = id => img(path.join(A, 'icons', id + '.png'));

function fit(ctx, text, max) {
  if (ctx.measureText(text).width <= max) return text;
  while (text.length > 1 && ctx.measureText(text + '…').width > max) text = text.slice(0, -1);
  return text + '…';
}
function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

const W = 1400, HEAD = 128, ROW = 86, GAP = 24, PAD = 32, LEG = 70;

/** @param p índice de party  @param slots { "p-i": {name} }  @param opts { title, closed, locked } */
async function renderParty(p, slots, opts = {}) {
  const party = COMP.parties[p];
  // Equipo en el tier elegido (los íconos guardados son T8_; T7_ también está en assets/icons).
  const gear = id => icon(opts.tier === 'T7' ? id.replace(/^T8_/, 'T7_') : id);
  const perCol = Math.ceil(party.slots.length / 2);
  const H = HEAD + perCol * ROW + 20 + LEG;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');

  // Fondo negro con brillos azules
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  for (const [x, y, r, a] of [[W / 2, 0, 700, 0.22], [0, H, 600, 0.12], [W, H, 600, 0.10]]) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(0,150,255,${a})`); g.addColorStop(1, 'rgba(0,150,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  const logo = await img(path.join(A, 'logo.png'));
  ctx.globalAlpha = 0.06; ctx.drawImage(logo, W / 2 - 330, HEAD + 10, 660, 660 * logo.height / logo.width); ctx.globalAlpha = 1;

  // Cabecera
  ctx.shadowColor = 'rgba(0,180,255,.6)'; ctx.shadowBlur = 18;
  ctx.drawImage(logo, PAD, 16, 78, 78 * logo.height / logo.width);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fff'; ctx.font = '700 56px RajB'; ctx.fillText('ABBAD', PAD + 100, 70);
  let x = PAD + 100 + ctx.measureText('ABBAD').width;
  ctx.fillStyle = '#00d4ff'; ctx.fillText('0', x, 70); x += ctx.measureText('0').width;
  ctx.fillStyle = '#fff'; ctx.fillText('N', x, 70);
  ctx.fillStyle = '#6f9fcf'; ctx.font = '600 22px RajS';
  // Subtítulo: título del evento (azul) + hora · tipo · salida (amarillo)
  const sub = fit(ctx, (opts.title || 'Composición ZvZ').toUpperCase(), 640);
  ctx.fillText(sub, PAD + 102, 104);
  if (opts.info) {
    const sx = PAD + 102 + ctx.measureText(sub + '  ·  ').width;
    ctx.fillStyle = '#ffc845'; ctx.fillText(fit(ctx, opts.info.toUpperCase(), 820 - sx), sx, 104);
  }

  const taken = party.slots.filter((_, i) => slots[`${p}-${i}`]).length;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#00d4ff'; ctx.font = '700 58px RajB'; ctx.fillText(party.name.toUpperCase(), W - PAD - 175, 78);
  ctx.fillStyle = taken === party.slots.length ? '#3ee08a' : '#fff'; ctx.font = '700 58px RajB';
  ctx.fillText(`${taken}/${party.slots.length}`, W - PAD, 78);
  ctx.font = '600 20px RajS';
  const status = opts.closed ? ['🔒 INSCRIPCIONES CERRADAS', '#ff6b6b'] : opts.locked ? ['🔒 SE ABRE CUANDO LA ' + COMP.parties[Math.max(0, p - 1)].name.toUpperCase() + ' ESTÉ LLENA', '#ffc845']
    : taken === party.slots.length ? ['COMPLETA', '#3ee08a'] : ['INSCRIPCIONES ABIERTAS', '#6f9fcf'];
  ctx.fillStyle = status[1]; ctx.fillText(status[0], W - PAD, 108);
  ctx.textAlign = 'left';

  // Filas en dos columnas
  const colW = (W - PAD * 2 - GAP) / 2;
  for (let i = 0; i < party.slots.length; i++) {
    const s = party.slots[i], who = slots[`${p}-${i}`], role = ROLE[s.role] || ROLE.Melee;
    const cx = PAD + (i < perCol ? 0 : colW + GAP), cy = HEAD + (i % perCol) * ROW;
    rrect(ctx, cx, cy + 4, colW, ROW - 8, 10);
    ctx.fillStyle = who ? 'rgba(10,30,22,.78)' : 'rgba(6,10,20,.78)'; ctx.fill();
    ctx.strokeStyle = who ? 'rgba(62,224,138,.45)' : 'rgba(40,80,140,.45)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = role.c; ctx.fillRect(cx, cy + 14, 5, ROW - 28);

    ctx.fillStyle = '#5d7aa0'; ctx.font = '700 26px RajB'; ctx.textAlign = 'center';
    ctx.fillText(String(i + 1), cx + 30, cy + ROW / 2 + 9); ctx.textAlign = 'left';
    ctx.drawImage(await gear(s.icon), cx + 50, cy + 10, 64, 64);

    const tx = cx + 122;
    ctx.fillStyle = role.c; ctx.font = '700 15px RajB'; ctx.fillText(role.es, tx, cy + 28);
    const rw = ctx.measureText(role.es).width + 8;
    ctx.fillStyle = '#fff'; ctx.font = '700 27px RajB'; ctx.fillText(fit(ctx, s.weapon, colW - 380 - rw), tx + rw, cy + 29);
    // Equipo: íconos pequeños (alternativas separadas por "/")
    let gx = tx;
    for (const it of s.items) {
      const alts = Array.isArray(it) ? it : [it];
      for (let k = 0; k < alts.length; k++) {
        if (k) { ctx.fillStyle = '#5d7aa0'; ctx.font = '600 16px RajS'; ctx.fillText('/', gx, cy + 64); gx += 9; }
        ctx.drawImage(await gear(alts[k]), gx, cy + 38, 34, 34); gx += 35;
      }
      gx += 3;
    }

    // Jugador
    const nx = cx + colW - 244, nw = 232;
    rrect(ctx, nx, cy + 16, nw, ROW - 32, 8);
    if (who) {
      ctx.fillStyle = 'rgba(62,224,138,.14)'; ctx.fill();
      ctx.fillStyle = '#eafff3'; ctx.font = '700 31px RajB';
      ctx.fillText(fit(ctx, who.name, nw - 24), nx + 12, cy + ROW / 2 + 9);
    } else {
      ctx.setLineDash([6, 5]); ctx.strokeStyle = 'rgba(93,122,160,.6)'; ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#4b6386'; ctx.font = '600 22px RajS'; ctx.textAlign = 'center';
      ctx.fillText('LIBRE', nx + nw / 2, cy + ROW / 2 + 7); ctx.textAlign = 'left';
    }
  }

  // Leyenda: comida por rol + poción + capa
  const ly = H - LEG + 10;
  const legend = [...Object.entries(FOOD_ES).map(([r, f]) => [COMP.food[r][0], ROLE[r].es, ROLE[r].c, f]),
    ['T7_POTION_REVIVE', 'TODOS', '#fff', 'Gigantismo T7'], [(opts.tier === 'T7' ? COMP.cape.replace(/^T8_/, 'T7_') : COMP.cape), 'TODOS', '#fff', 'Capa contrabandista']];
  const lw = (W - PAD * 2) / legend.length;
  for (let k = 0; k < legend.length; k++) {
    const [id, tag, c, txt] = legend[k], lx = PAD + k * lw;
    ctx.drawImage(await icon(id), lx, ly, 44, 44);
    ctx.fillStyle = c; ctx.font = '700 16px RajB'; ctx.fillText(tag, lx + 52, ly + 18);
    ctx.fillStyle = '#c8d6ea'; ctx.font = '600 17px RajS'; ctx.fillText(fit(ctx, txt, lw - 60), lx + 52, ly + 39);
  }
  return cv.toBuffer('image/jpeg', 90);
}

module.exports = { renderParty };
