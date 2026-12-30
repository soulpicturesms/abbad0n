import React, { useEffect, useMemo, useState } from 'react';

// ── Calculadora de refinado ──────────────────────────────────────────────────
// Recetas (ao-bin-dumps/items.json):
//   T2 = 1 bruto · T3 = 2 bruto + 1 T2 · T4 = 2 + 1 T3 · T5 = 3 + 1 T4 · T6 = 4 + 1 T5 · T7 = 5 + 1 T6 · T8 = 5 + 1 T7
//   Encantados .1–.4: mismo bruto .X + 1 refinado del tier anterior .X (T4.X usa T3 normal).
//   Piedra: la roca .1/.2/.3 da bloque NORMAL y pide 2/4/8 bloques del tier anterior (no hay .4).
// Retorno de recursos: RRR = 1 − 1 / (1 + bono de producción). Se aplica a todos los ingredientes.

const RENDER = 'https://render.albiononline.com/v1/item';
const RAW_COST = { 2: 1, 3: 2, 4: 2, 5: 3, 6: 4, 7: 5, 8: 5 };
const TIERS = [2, 3, 4, 5, 6, 7, 8];

const MATERIALS = [
  { key: 'leather', raw: 'HIDE',  ref: 'LEATHER',    rawName: 'Piel',    refName: 'Cuero',  city: 'Martlock',     icon: '🟫' },
  { key: 'cloth',   raw: 'FIBER', ref: 'CLOTH',      rawName: 'Fibra',   refName: 'Tela',   city: 'Lymhurst',     icon: '🧵' },
  { key: 'planks',  raw: 'WOOD',  ref: 'PLANKS',     rawName: 'Madera',  refName: 'Tablas', city: 'Fort Sterling', icon: '🪵' },
  { key: 'metal',   raw: 'ORE',   ref: 'METALBAR',   rawName: 'Mineral', refName: 'Lingotes', city: 'Thetford',   icon: '⛏️' },
  { key: 'stone',   raw: 'ROCK',  ref: 'STONEBLOCK', rawName: 'Roca',    refName: 'Bloques de piedra', city: 'Bridgewatch', icon: '🪨', stone: true },
];

const enchantsFor = (mat, t) => (t < 4 ? [0] : mat.stone ? [0, 1, 2, 3] : [0, 1, 2, 3, 4]);
const code = (base, t, e) => `T${t}_${base}${e ? `_LEVEL${e}@${e}` : ''}`;
const label = (t, e) => `T${t}${e ? `.${e}` : ''}`;
const key = (t, e) => `${t}.${e}`;
const fmt = n => Math.round(n).toLocaleString('es-AR');

const BASE_BONUS = 0.18, CITY_BONUS = 0.40, FOCUS_BONUS = 0.59;

function returnRate({ cityBonus, focus, daily }) {
  const pb = BASE_BONUS + (cityBonus ? CITY_BONUS : 0) + (focus ? FOCUS_BONUS : 0) + (Number(daily) || 0) / 100;
  return 1 - 1 / (1 + pb);
}

// Recorre los tiers de menor a mayor. Con `chain`, lo que refinás en un tier queda disponible
// para el siguiente (ej: el cuero T5 de tus pieles T5 se usa para el T6); sin `chain`, solo cuenta lo que ya tenías.
function plan(mat, raw, owned, R, chain, margin = 0) {
  const pool = {};           // refinado disponible por tier/encantamiento
  for (const [k, v] of Object.entries(owned)) if (v > 0) pool[k] = v;
  const steps = [], buy = {}, produced = [];
  // libro por refinado: ya tenías / refinás / comprás / se usa para el siguiente tier
  const ledger = {};
  const L = k => (ledger[k] ||= { owned: owned[k] || 0, made: 0, bought: 0, used: 0 });
  for (const k of Object.keys(owned)) if (owned[k] > 0) L(k);
  const keep = 1 - R;
  for (const t of TIERS) {
    for (const e of enchantsFor(mat, t)) {
      const have = raw[key(t, e)] || 0;
      if (have <= 0) continue;
      const crafts = Math.floor(have / (RAW_COST[t] * keep) + 1e-9);
      let prev = null;
      if (t >= 3) {
        const pt = t - 1, pe = mat.stone || pt === 3 ? 0 : e;   // T4.X usa T3 normal; la piedra siempre bloque normal
        const per = mat.stone && e ? 2 ** e : 1;
        const need = Math.ceil(crafts * per * keep - 1e-9);
        const avail = pool[key(pt, pe)] || 0, use = Math.min(avail, need);
        pool[key(pt, pe)] = avail - use;
        // la devolución es al azar: si hay que comprar, se agrega un margen para no quedar corto
        const toBuy = need > use ? Math.ceil(need - use + need * margin) : 0;
        if (toBuy) buy[key(pt, pe)] = (buy[key(pt, pe)] || 0) + toBuy;
        L(key(pt, pe)).used += need; L(key(pt, pe)).bought += toBuy;
        prev = { t: pt, e: pe, need, use, toBuy, per };
      }
      const outE = mat.stone ? 0 : e;
      L(key(t, outE)).made += crafts;
      if (chain) pool[key(t, outE)] = (pool[key(t, outE)] || 0) + crafts;
      else produced.push([key(t, outE), crafts]);
      steps.push({ t, e, have, crafts, prev, outE, leftover: Math.max(0, have - crafts * RAW_COST[t] * keep) });
    }
  }
  for (const [k, n] of produced) pool[k] = (pool[k] || 0) + n;
  const rows = Object.entries(ledger).map(([k, v]) => {
    const [t, e] = k.split('.').map(Number);
    return { t, e, ...v, left: v.owned + v.made + v.bought - v.used };
  }).sort((a, b) => b.t - a.t || a.e - b.e);
  return { steps, buy, pool, rows };
}

// Íconos y grillas fuera del componente: si se definen adentro, React los recrea en cada tecla
// y el input pierde el foco después de cada dígito.
function Icon({ c, size = 30 }) {
  return <img src={`${RENDER}/${c}.png?size=64`} alt="" style={{ width: size, height: size, objectFit: 'contain', flexShrink: 0 }} onError={e => { e.target.style.visibility = 'hidden'; }} />;
}

function Grid({ mat, kind, base, title, values, onChange }) {
  const cols = [0, 1, 2, 3, 4].filter(e => !(mat.stone && e === 4));
  return (
    <div className="card" style={{ padding: 16 }}>
      <div className="card-title" style={{ marginBottom: 10 }}>{title}</div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'separate', borderSpacing: 3, width: '100%', tableLayout: 'fixed', minWidth: 400 }}>
          <thead><tr><th style={{ width: 30 }} />{cols.map(e => <th key={e} style={{ color: '#7f9ab5', fontFamily: 'Rajdhani', fontSize: '0.85rem' }}>{e ? `.${e}` : 'Normal'}</th>)}</tr></thead>
          <tbody>
            {TIERS.map(t => (
              <tr key={t}>
                <td style={{ fontFamily: 'Rajdhani', fontWeight: 700, color: '#00d4ff', paddingRight: 6 }}>T{t}</td>
                {cols.map(e => {
                  // la piedra encantada se refina a bloque normal: no hay bloque .1/.2/.3
                  const exists = enchantsFor(mat, t).includes(e) && !(kind === 'owned' && mat.stone && e > 0);
                  const k = key(t, e);
                  return (
                    <td key={e}>
                      {exists ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 2, minWidth: 0, background: '#0a0a16', border: `1px solid ${values[k] ? '#00d4ff55' : '#1e1e30'}`, borderRadius: 6, padding: '2px 4px' }}>
                          <Icon c={code(base, t, e)} size={22} />
                          <input inputMode="numeric" value={values[k] || ''} placeholder="0" aria-label={`${title} ${label(t, e)}`}
                            onChange={ev => onChange(kind, k, ev.target.value)} onFocus={ev => ev.target.select()}
                            style={{ width: '100%', minWidth: 0, background: 'transparent', border: 'none', color: '#e0e0f0', fontFamily: 'Rajdhani', fontWeight: 700, fontSize: '0.95rem', outline: 'none' }} />
                        </div>
                      ) : <div style={{ textAlign: 'center', color: '#2a2a40' }}>—</div>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const STORE = 'abbad0n_crafters_v1';

export default function Crafters() {
  const saved = useMemo(() => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } }, []);
  const [matKey, setMatKey]   = useState(saved.matKey || 'leather');
  const [cityBonus, setCity]  = useState(saved.cityBonus ?? true);
  const [focus, setFocus]     = useState(saved.focus ?? false);
  const [daily, setDaily]     = useState(saved.daily ?? 0);
  const [chain, setChain]     = useState(saved.chain ?? true);
  const [margin, setMargin]   = useState(saved.margin ?? 5);
  const [data, setData]       = useState(saved.data || {}); // { matKey: { raw: {}, owned: {} } }

  useEffect(() => {
    localStorage.setItem(STORE, JSON.stringify({ matKey, cityBonus, focus, daily, chain, margin, data }));
  }, [matKey, cityBonus, focus, daily, chain, margin, data]);

  const mat = MATERIALS.find(m => m.key === matKey);
  const raw = data[matKey]?.raw || {};
  const owned = data[matKey]?.owned || {};
  const R = returnRate({ cityBonus, focus, daily });

  const setVal = (kind, k, v) => {
    const n = Math.max(0, Math.floor(Number(String(v).replace(/\D/g, '')) || 0));
    setData(d => ({ ...d, [matKey]: { raw: {}, owned: {}, ...d[matKey], [kind]: { ...(d[matKey]?.[kind] || {}), [k]: n } } }));
  };
  const clearMat = () => { if (confirm(`¿Borrar todo lo cargado de ${mat.rawName.toLowerCase()} / ${mat.refName.toLowerCase()}?`)) setData(d => ({ ...d, [matKey]: { raw: {}, owned: {} } })); };

  const result = useMemo(() => plan(mat, raw, owned, R, chain, margin / 100), [mat, raw, owned, R, chain, margin]);

  const buyList = Object.entries(result.buy).map(([k, n]) => { const [t, e] = k.split('.').map(Number); return { t, e, n }; })
    .sort((a, b) => a.t - b.t || a.e - b.e);
  const finalList = result.rows.filter(r => r.left > 0 || r.made > 0).map(r => ({ ...r, n: r.left }));

  const copyBuy = async () => {
    const txt = `Comprar para refinar ${mat.refName} (retorno ${(R * 100).toFixed(1)}%):\n` +
      (buyList.length ? buyList.map(b => `${fmt(b.n)}x ${mat.refName} ${label(b.t, b.e)}`).join('\n') : 'Nada, ya tenés todo.');
    try { await navigator.clipboard.writeText(txt); } catch { /* sin portapapeles */ }
  };

  const opt = (on, txt, onClick, color = '#00d4ff') => (
    <button type="button" onClick={onClick} style={{ padding: '8px 14px', borderRadius: 8, cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem',
      background: on ? `${color}22` : 'transparent', color: on ? color : '#8a8aa8', border: `1px solid ${on ? color : '#33334a'}` }}>{txt}</button>
  );

  return (
    <div className="page">
      <h1 style={{ fontFamily: 'Rajdhani', fontSize: '2rem', letterSpacing: 2, color: '#00d4ff', marginBottom: 4 }}>⚒️ CRAFTERS · REFINADO</h1>
      <p style={{ color: '#8a8aa8', marginBottom: 20 }}>Cargá lo que tenés y te calcula cuánto refinás, cuánto del tier anterior necesitás y qué comprar para no gastar de más.</p>

      <div className="tabs">
        {MATERIALS.map(m => (
          <button key={m.key} className={`tab ${m.key === matKey ? 'active' : ''}`} onClick={() => setMatKey(m.key)}>{m.icon} {m.refName}</button>
        ))}
      </div>

      <div className="card" style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: '0.75rem', color: '#7f9ab5', marginBottom: 6 }}>CIUDAD</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {opt(cityBonus, `🏙️ Con bono (${mat.city})`, () => setCity(true))}
              {opt(!cityBonus, 'Sin bono', () => setCity(false))}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', color: '#7f9ab5', marginBottom: 6 }}>FOCO</div>
            <div style={{ display: 'flex', gap: 6 }}>
              {opt(focus, '🔵 Con foco', () => setFocus(true), '#4ea1ff')}
              {opt(!focus, 'Sin foco', () => setFocus(false), '#4ea1ff')}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', color: '#7f9ab5', marginBottom: 6 }}>BONO DEL DÍA DE REFINADO</div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              {[0, 10, 20].map(d => opt(Number(daily) === d, d ? `+${d}%` : 'No', () => setDaily(d), '#f5c542'))}
              <input className="input" inputMode="numeric" value={[0, 10, 20].includes(Number(daily)) ? '' : daily} placeholder="otro %"
                onChange={e => setDaily(Math.min(100, Number(e.target.value.replace(/\D/g, '')) || 0))} style={{ width: 80, padding: '6px 8px' }} />
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', color: '#7f9ab5', marginBottom: 6 }}>MARGEN AL COMPRAR</div>
            <div style={{ display: 'flex', gap: 6 }}>
              {[0, 5, 10].map(m => opt(Number(margin) === m, m ? `+${m}%` : 'Justo', () => setMargin(m), '#ff8a50'))}
            </div>
          </div>
          <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
            <div style={{ fontSize: '0.75rem', color: '#7f9ab5' }}>RETORNO DE RECURSOS</div>
            <div style={{ fontFamily: 'Rajdhani', fontWeight: 700, fontSize: '2.2rem', color: '#00cc66', lineHeight: 1 }}>{(R * 100).toFixed(1)}%</div>
          </div>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 14, fontSize: '0.85rem', color: '#b0b0c8', cursor: 'pointer' }}>
          <input type="checkbox" checked={chain} onChange={e => setChain(e.target.checked)} />
          Usar lo que refino de un tier para el siguiente (ej: el cuero T5 que saco de mis pieles T5 lo uso para el T6)
        </label>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(440px, 1fr))', gap: 20, marginBottom: 20 }}>
        <Grid mat={mat} kind="raw" base={mat.raw} title={`🎒 ${mat.rawName} que tenés (bruto)`} values={raw} onChange={setVal} />
        <Grid mat={mat} kind="owned" base={mat.ref} title={`📦 ${mat.refName} que ya tenés`} values={owned} onChange={setVal} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20, marginBottom: 20 }}>
        <div className="card" style={{ borderColor: buyList.length ? '#f5c54266' : undefined }}>
          <div style={{ display: 'flex', alignItems: 'center', marginBottom: 10 }}>
            <div className="card-title" style={{ margin: 0 }}>🛒 Tenés que comprar</div>
            <button className="btn btn-secondary btn-sm" style={{ marginLeft: 'auto' }} onClick={copyBuy}>📋 Copiar</button>
          </div>
          {!result.steps.length ? <div style={{ color: '#6a6a8a' }}>Cargá cuánto {mat.rawName.toLowerCase()} tenés arriba.</div>
            : buyList.length ? buyList.map(b => (
              <div key={key(b.t, b.e)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0' }}>
                <Icon c={code(mat.ref, b.t, b.e)} size={36} />
                <span style={{ fontFamily: 'Rajdhani', fontWeight: 700, fontSize: '1.4rem', color: '#f5c542' }}>{fmt(b.n)}</span>
                <span>{mat.refName} {label(b.t, b.e)}</span>
              </div>
            )) : <div style={{ color: '#00cc66' }}>✅ No tenés que comprar nada, te alcanza con lo que tenés.</div>}
        </div>
        <div className="card">
          <div className="card-title">🏁 Al final te queda</div>
          <div style={{ fontSize: '0.75rem', color: '#6a6a8a', marginTop: -6, marginBottom: 6 }}>Lo que sobra después de usar parte para refinar el tier siguiente.</div>
          {finalList.length ? finalList.map(f => (
            <div key={key(f.t, f.e)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0' }}>
              <Icon c={code(mat.ref, f.t, f.e)} size={36} />
              <span style={{ fontFamily: 'Rajdhani', fontWeight: 700, fontSize: '1.4rem', color: '#00d4ff' }}>~{fmt(f.n)}</span>
              <span>{mat.refName} {label(f.t, f.e)}</span>
              {(f.made > 0 || f.used > 0) && (
                <span style={{ marginLeft: 'auto', fontSize: '0.78rem', color: '#7f9ab5', textAlign: 'right' }}>
                  {f.made > 0 && <>refinás ~{fmt(f.made)}</>}
                  {f.owned > 0 && <>{f.made > 0 ? ' + ' : ''}tenías {fmt(f.owned)}</>}
                  {f.bought > 0 && <> + comprás {fmt(f.bought)}</>}
                  {f.used > 0 && <> − <span style={{ color: '#ff8a50' }}>{fmt(f.used)} para T{f.t + 1}{f.e && !mat.stone ? `.${f.e}` : ''}</span></>}
                </span>
              )}
            </div>
          )) : <div style={{ color: '#6a6a8a' }}>—</div>}
        </div>
      </div>

      {result.rows.length > 0 && (
        <div className="card" style={{ marginBottom: 20, overflowX: 'auto' }}>
          <div className="card-title">📊 Resumen por {mat.refName.toLowerCase()}</div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem', minWidth: 560 }}>
            <thead>
              <tr style={{ color: '#7f9ab5', fontFamily: 'Rajdhani', fontSize: '0.8rem', letterSpacing: 1, textAlign: 'right' }}>
                <th style={{ textAlign: 'left', padding: '6px 8px' }}>{mat.refName.toUpperCase()}</th>
                <th style={{ padding: '6px 8px' }}>YA TENÍAS</th><th style={{ padding: '6px 8px' }}>REFINÁS</th>
                <th style={{ padding: '6px 8px' }}>COMPRÁS</th><th style={{ padding: '6px 8px' }}>SE USA PARA EL SIGUIENTE TIER</th>
                <th style={{ padding: '6px 8px' }}>TE QUEDA</th>
              </tr>
            </thead>
            <tbody>
              {result.rows.map(r => (
                <tr key={key(r.t, r.e)} style={{ borderTop: '1px solid #1e1e30', textAlign: 'right', fontFamily: 'Rajdhani', fontWeight: 600, fontSize: '1.05rem' }}>
                  <td style={{ textAlign: 'left', padding: '6px 8px' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Icon c={code(mat.ref, r.t, r.e)} size={28} />{mat.refName} {label(r.t, r.e)}</span>
                  </td>
                  <td style={{ padding: '6px 8px', color: r.owned ? '#e0e0f0' : '#3a3a55' }}>{fmt(r.owned)}</td>
                  <td style={{ padding: '6px 8px', color: r.made ? '#00d4ff' : '#3a3a55' }}>{r.made ? `~${fmt(r.made)}` : 0}</td>
                  <td style={{ padding: '6px 8px', color: r.bought ? '#f5c542' : '#3a3a55' }}>{fmt(r.bought)}</td>
                  <td style={{ padding: '6px 8px', color: r.used ? '#ff8a50' : '#3a3a55' }}>{r.used ? `−${fmt(r.used)}` : 0}</td>
                  <td style={{ padding: '6px 8px', color: r.left ? '#00cc66' : '#3a3a55' }}>{fmt(r.left)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {result.steps.length > 0 && (
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="card-title">📋 Paso a paso</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {result.steps.map(s => (
              <div key={key(s.t, s.e)} style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '8px 10px', borderRadius: 8, background: '#0a0a16', border: '1px solid #1e1e30' }}>
                <Icon c={code(mat.raw, s.t, s.e)} size={40} />
                <div style={{ minWidth: 190 }}>
                  <div style={{ fontWeight: 600 }}>{fmt(s.have)} {mat.rawName} {label(s.t, s.e)}</div>
                  <div style={{ fontSize: '0.75rem', color: '#6a6a8a' }}>{RAW_COST[s.t]} por refinado{s.prev ? ` + ${s.prev.per} ${mat.refName} ${label(s.prev.t, s.prev.e)}` : ''}</div>
                </div>
                <div style={{ color: '#4a4a6a' }}>➜</div>
                <div style={{ minWidth: 170 }}>
                  <div><b style={{ fontFamily: 'Rajdhani', fontSize: '1.2rem', color: '#00d4ff' }}>~{fmt(s.crafts)}</b> {mat.refName} {label(s.t, s.outE)}</div>
                  {s.crafts === 0 && <div style={{ fontSize: '0.75rem', color: '#ff8866' }}>No alcanza para refinar ni 1</div>}
                </div>
                {s.prev && (
                  <div style={{ fontSize: '0.85rem', color: '#b0b0c8' }}>
                    Necesitás <b>{fmt(s.prev.need)}</b> {mat.refName} {label(s.prev.t, s.prev.e)}
                    {s.prev.use > 0 && <> · usás {fmt(s.prev.use)} tuyos</>}
                    {s.prev.toBuy > 0 ? <> · <b style={{ color: '#f5c542' }}>comprar {fmt(s.prev.toBuy)}</b></> : <> · <span style={{ color: '#00cc66' }}>✅ cubierto</span></>}
                  </div>
                )}
                {s.leftover >= 1 && <div style={{ marginLeft: 'auto', fontSize: '0.75rem', color: '#6a6a8a' }}>sobran ~{fmt(s.leftover)} {mat.rawName.toLowerCase()}</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <button className="btn btn-secondary btn-sm" onClick={clearMat}>🗑️ Borrar {mat.refName.toLowerCase()}</button>
        <div style={{ flex: 1, minWidth: 260, fontSize: '0.78rem', color: '#6a6a8a', lineHeight: 1.5 }}>
          Retorno = 1 − 1/(1 + bono). Bono base de ciudad 18%, ciudad especializada +40%, foco +59% y el bono del día que elijas.
          Ciudades con bono: cuero Martlock · tela Lymhurst · tablas Fort Sterling · lingotes Thetford · piedra Bridgewatch.
          Los números son el promedio esperado: el juego devuelve recursos al azar, así que lo que refinás puede variar ±3–5% (más en lotes chicos).
          Por eso el margen al comprar (+5% recomendado) te evita quedarte corto del tier anterior. "Te queda" es lo que sobra después de usar parte para el tier siguiente.
          Lo que cargás queda guardado en este navegador.
        </div>
      </div>
    </div>
  );
}
