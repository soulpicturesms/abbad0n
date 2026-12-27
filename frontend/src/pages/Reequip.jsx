import React, { useEffect, useState, useCallback } from 'react';
import { api } from '../api/api';
import { useAuth } from '../context/AuthContext';
import ChestMap, { CHEST_CODES } from '../components/ChestMap';

const RENDER = 'https://render.albiononline.com/v1/item';

const EQ_SLOTS = [
  { key: 'Head',     label: '🪖 Cabeza' },
  { key: 'Armor',    label: '🛡️ Pecho' },
  { key: 'Shoes',    label: '👢 Pies' },
  { key: 'MainHand', label: '⚔️ Mano Principal' },
  { key: 'OffHand',  label: '🔰 Mano Secundaria' },
  { key: 'Cape',     label: '🧣 Capa' },
  { key: 'Mount',    label: '🐺 Montura' },
  { key: 'Bag',      label: '🎒 Bolsa' },
  { key: 'Food',     label: '🍖 Comida' },
  { key: 'Potion',   label: '⚗️ Poción' },
];

// Slots que se pagan en un reequipo: armas, casco, pecho y botas
const REEQUIP_ALLOWED = new Set(['MainHand', 'OffHand', 'Head', 'Armor', 'Shoes']);
const REEQUIP_SLOTS = EQ_SLOTS.filter(s => REEQUIP_ALLOWED.has(s.key));

function formatSilver(n) {
  if (!n) return '0';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(0) + 'K';
  return n.toLocaleString();
}

function timeAgoStr(ts) {
  const m = Math.floor((Date.now() - new Date(ts)) / 60000);
  if (m < 1) return 'ahora';
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

// ── Admin review modal ────────────────────────────────────────────────────
// Las muertes se reponen con items comprados por el gremio (ya no con silver)
function tierLabel(type) {
  const t = type?.match(/^T(\d+)_/)?.[1];
  const e = type?.match(/@(\d+)$/)?.[1] || '0';
  return t ? `T${t}.${e}` : '';
}

function DeathRequestModal({ request, onSave, onClose }) {
  const event   = request.death_event || {};
  const victim  = event.Victim || {};
  const killer  = event.Killer || {};
  const eq      = victim.Equipment || {};
  const isPending = request.status === 'pending';

  const items = REEQUIP_SLOTS.filter(s => eq[s.key]?.Type).map(s => ({
    key: s.key, label: s.label, type: eq[s.key].Type, quality: eq[s.key].Quality || 1,
  }));
  // En solicitudes ya revisadas se muestran los items que se aprobaron
  const approvedSlots = new Set((request.selected_items || []).map(i => i.slot));

  const [selectedKeys, setSelectedKeys] = useState(new Set(items.map(i => i.key)));
  const [adminNotes, setAdminNotes]     = useState('');
  const [loading, setLoading]           = useState(false);
  const [error, setError]               = useState('');

  const toggleKey = (key) => {
    if (!isPending) return;
    setSelectedKeys(prev => { const s = new Set(prev); s.has(key) ? s.delete(key) : s.add(key); return s; });
  };
  const isChecked = key => isPending ? selectedKeys.has(key) : approvedSlots.has(key);

  const handleApprove = async () => {
    setLoading(true); setError('');
    try {
      await api.approveDeathRequestItems(request.id, { slots: [...selectedKeys], admin_notes: adminNotes });
      onSave('Aprobada: los items se agregaron a la lista de compras.');
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };

  const handleReject = async () => {
    if (!confirm('¿Rechazar esta solicitud?')) return;
    await api.rejectDeathRequest(request.id, { admin_notes: adminNotes });
    onSave('Solicitud rechazada.');
  };

  return (
    <div className="modal-overlay">
      <div className="modal" style={{ maxWidth: 640 }}>
        <div className="modal-header">
          <div>
            <div className="modal-title">⚔️ Solicitud — {request.username}</div>
            <div style={{ fontSize: '0.8rem', color: '#6a6a8a', marginTop: 4 }}>
              {request.albion_character} · {new Date(request.created_at).toLocaleString('es-ES')}
            </div>
          </div>
          <button className="btn-icon" onClick={onClose}>✕</button>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        {/* Death summary */}
        <div style={{ marginBottom: 16, padding: 12, background: '#0a0a16', borderRadius: 8, border: '1px solid #1e1e30', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ fontSize: '0.72rem', color: '#6a6a8a', marginBottom: 2 }}>Killer</div>
            <div style={{ fontFamily: 'Rajdhani', fontWeight: 700, color: '#9090b0' }}>⚔️ {killer.Name || '—'}</div>
            {killer.GuildName && <div style={{ fontSize: '0.75rem', color: '#5a5a7a' }}>{killer.GuildName}</div>}
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '0.72rem', color: '#6a6a8a', marginBottom: 2 }}>Fame / Tiempo</div>
            <div style={{ fontFamily: 'Rajdhani', fontWeight: 700, color: '#ffd700' }}>{formatSilver(event.TotalVictimKillFame)}</div>
            <div style={{ fontSize: '0.72rem', color: '#5a5a7a' }}>{timeAgoStr(event.TimeStamp)}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '0.72rem', color: '#6a6a8a', marginBottom: 2 }}>Víctima</div>
            <div style={{ fontFamily: 'Rajdhani', fontWeight: 700, color: '#ff4466' }}>💀 {victim.Name || '—'}</div>
            {victim.AverageItemPower > 0 && <div style={{ fontSize: '0.75rem', color: '#5a5a7a' }}>IP {Math.round(victim.AverageItemPower)}</div>}
          </div>
        </div>

        {request.status === 'approved' && request.coins_awarded > 0 && (
          <div className="alert alert-info" style={{ marginBottom: 14 }}>
            Reequipo del sistema anterior: pagado en silver ⚡ {formatSilver(request.coins_awarded)}
          </div>
        )}

        <div style={{ fontSize: '0.8rem', color: '#9090b0', marginBottom: 8 }}>
          {isPending ? 'Marcá los items que el gremio le va a reponer:' : 'Items del reequipo:'}
        </div>

        {items.length === 0 ? (
          <div className="alert alert-info">No se encontraron items equipados en este evento.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 16 }}>
            {items.map(item => (
              <label key={item.key} style={{
                display: 'flex', alignItems: 'center', gap: 12, padding: '8px 10px', borderRadius: 8,
                border: `1px solid ${isChecked(item.key) ? 'rgba(0, 212, 255,0.35)' : '#1e1e30'}`,
                background: isChecked(item.key) ? 'rgba(0, 212, 255,0.06)' : 'transparent',
                opacity: isChecked(item.key) ? 1 : 0.45, cursor: isPending ? 'pointer' : 'default', transition: 'all 0.15s',
              }}>
                <img src={`${RENDER}/${item.type}.png`} alt="" style={{ width: 44, height: 44, objectFit: 'contain', flexShrink: 0 }} onError={e => { e.target.style.display = 'none'; }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ color: '#e0e0f0', fontSize: '0.88rem' }}>{item.label} <span style={{ color: '#00d4ff', fontFamily: 'Rajdhani', fontWeight: 700 }}>{tierLabel(item.type)}</span></div>
                  <div style={{ color: '#4a4a6a', fontSize: '0.7rem', fontFamily: 'monospace' }}>{item.type} · Q{item.quality}</div>
                </div>
                <input type="checkbox" checked={isChecked(item.key)} disabled={!isPending} onChange={() => toggleKey(item.key)} style={{ cursor: isPending ? 'pointer' : 'default', width: 18, height: 18 }} />
              </label>
            ))}
          </div>
        )}

        {isPending ? (
          <>
            <div className="form-group">
              <label>Notas del admin</label>
              <input className="input" value={adminNotes} onChange={e => setAdminNotes(e.target.value)} placeholder="Opcional..." />
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button className="btn btn-danger btn-sm" onClick={handleReject}>Rechazar</button>
              <button className="btn btn-success" onClick={handleApprove} disabled={loading || selectedKeys.size === 0}>
                {loading ? 'Aprobando...' : `✓ Aprobar — reponer ${selectedKeys.size} item${selectedKeys.size !== 1 ? 's' : ''}`}
              </button>
            </div>
          </>
        ) : (
          request.admin_notes && <div style={{ fontSize: '0.85rem', color: '#9090b0', fontStyle: 'italic' }}>Nota: {request.admin_notes}</div>
        )}
      </div>
    </div>
  );
}

// ── Admin: lista de compras ─────────────────────────────────────────────────
// Material de crafteo: "216 Cuero" (artefactos en dorado)
function MatChip({ m, big }) {
  const art = m.artifact;
  return (
    <span title={art ? 'Artefacto' : 'Material'} style={{
      display: 'inline-flex', alignItems: 'baseline', gap: 5, padding: big ? '5px 10px' : '3px 8px', borderRadius: 6, whiteSpace: 'nowrap',
      background: art ? 'rgba(245,197,66,0.10)' : 'rgba(0,212,255,0.07)', border: `1px solid ${art ? '#f5c54255' : '#00d4ff33'}`,
      fontSize: big ? '0.88rem' : '0.78rem', color: art ? '#f5d77a' : '#cfe9f5',
    }}>
      <b style={{ fontFamily: 'Rajdhani', fontSize: big ? '1.05rem' : '0.95rem', color: art ? '#f5c542' : '#00d4ff' }}>{m.total}</b>{m.name}
    </span>
  );
}

function ShoppingList({ onChanged }) {
  const [data, setData]       = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState('');
  const [busyId, setBusyId]   = useState(null);
  const [copied, setCopied]   = useState(false);

  const load = useCallback(() => {
    setLoading(true); setError('');
    api.getShoppingList().then(setData).catch(e => setError(e.message)).finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(); }, [load]);

  const [chestChoice, setChestChoice] = useState({}); // requestId → cofre elegido
  const [previewId, setPreviewId]     = useState(null);
  const chestFor = r => chestChoice[r.id] ?? r.chest ?? '';

  const deliver = async (r) => {
    const chest = chestFor(r);
    if (!chest) { setError(`Elegí en qué cofre se depositó el reequipo de ${r.albion_character || r.username}.`); return; }
    if (!confirm(`¿Confirmás que el reequipo de ${r.albion_character || r.username} quedó en el cofre ${chest}?\nEl jugador va a ver la foto con su cofre marcado.`)) return;
    setBusyId(r.id);
    try { await api.deliverDeathRequest(r.id, chest); load(); onChanged?.(); }
    catch (e) { setError(e.message); }
    finally { setBusyId(null); }
  };

  const [openSlots, setOpenSlots] = useState({}); // secciones desplegadas (todas cerradas al entrar)
  const SLOT_TITLE = { MainHand: 'ARMAS', OffHand: 'ARMAS SECUNDARIAS', Head: 'CASCOS', Armor: 'ARMADURAS', Shoes: 'BOTAS' };
  const sections = () => {
    const bySlot = {};
    for (const g of data.items) (bySlot[g.slot] ||= []).push(g); // ya vienen ordenados por slot
    return Object.entries(bySlot);
  };

  // Materiales que faltan: solo de lo que no está marcado como crafteado
  const pendingMaterials = () => {
    const acc = {};
    for (const g of data.items) {
      const pending = g.count - (g.crafted || 0);
      if (pending <= 0) continue;
      for (const m of g.materials || []) {
        const t = acc[m.id] ||= { id: m.id, name: m.name, artifact: !!m.artifact, total: 0 };
        t.total += Math.ceil(m.total * pending / g.count);
      }
    }
    return Object.values(acc).sort((a, b) => a.artifact - b.artifact || b.total - a.total);
  };

  const [craftBusy, setCraftBusy] = useState(null);
  const toggleCrafted = async (g) => {
    const next = (g.crafted || 0) >= g.count ? 0 : g.count;
    const setLocal = v => setData(d => ({ ...d, items: d.items.map(i => i.base === g.base ? { ...i, crafted: v } : i) }));
    setLocal(next); setCraftBusy(g.base);
    try { await api.setCrafted(g.base, next); }
    catch (e) { setLocal(g.crafted || 0); setError(e.message); }
    finally { setCraftBusy(null); }
  };

  const copyList = async () => {
    const mats = g => (g.materials || []).map(m => `${m.total} ${m.name}`).join(' + ');
    const text = sections().map(([slot, gs]) =>
      `${SLOT_TITLE[slot] || slot} (${gs.reduce((s, g) => s + g.count, 0)})\n` +
      gs.map(g => `${(g.crafted || 0) >= g.count ? '✅ ' : ''}${g.count}x ${g.name}${g.materials?.length ? ` → ${mats(g)}` : ''}${g.crafted > 0 && g.crafted < g.count ? ` (crafteado ${g.crafted}/${g.count})` : ''}`).join('\n')
    ).join('\n\n') + `\n\nTOTAL: ${data.totalItems}` +
    (pendingMaterials().length ? '\n\nMATERIALES QUE FALTAN (sin lo crafteado)\n' + pendingMaterials().map(m => `${m.total} ${m.name}${m.artifact ? ' (artefacto)' : ''}`).join('\n') : '');
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* sin portapapeles */ }
  };

  if (loading) return <div className="loading"><div className="spinner" /> Armando la lista de compras...</div>;
  if (error) return <div className="alert alert-error">{error} <button className="btn btn-secondary btn-sm" onClick={load} style={{ marginLeft: 10 }}>Reintentar</button></div>;
  if (!data?.items.length) return (
    <div className="empty"><div className="empty-icon">🛒</div><p>No hay items por comprar. Cuando apruebes una muerte, sus items aparecen acá.</p></div>
  );

  const SLOT_LABEL = Object.fromEntries(EQ_SLOTS.map(s => [s.key, s.label]));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
          <div className="card-title" style={{ margin: 0 }}>🛒 Comprar — {data.totalItems} item{data.totalItems !== 1 ? 's' : ''} para {data.requests.length} reequipo{data.requests.length !== 1 ? 's' : ''}</div>
          <button className="btn btn-secondary btn-sm" onClick={copyList} style={{ marginLeft: 'auto' }}>{copied ? '✓ Copiado' : '📋 Copiar lista'}</button>
          <button className="btn btn-secondary btn-sm" onClick={load}>↻</button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {data.items.some(g => g.materials?.length) && (() => {
            const open = !!openSlots.__mats;
            const mats = pendingMaterials();
            return (
              <div>
                <button type="button" onClick={() => setOpenSlots(o => ({ ...o, __mats: !o.__mats }))}
                  style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 8, cursor: 'pointer',
                    background: open ? '#1d1708' : '#0a0a16', border: `1px solid ${open ? '#f5c54277' : '#3a3018'}`, color: '#e0e0f0', textAlign: 'left' }}>
                  <span style={{ color: '#f5c542', width: 14 }}>{open ? '▼' : '▶'}</span>
                  <span style={{ fontFamily: 'Rajdhani', fontWeight: 700, fontSize: '1.05rem', letterSpacing: 1 }}>🔨 MATERIALES TOTALES PARA CRAFTEAR</span>
                  <span style={{ marginLeft: 'auto', fontFamily: 'Rajdhani', fontWeight: 700, color: '#f5c542' }}>
                    {mats.length ? `${mats.filter(m => m.artifact).reduce((s, m) => s + m.total, 0)} artefactos` : '✅ todo crafteado'}
                  </span>
                </button>
                {open && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6, paddingLeft: 10 }}>
                    {mats.length ? mats.map(m => <MatChip key={m.id} m={m} big />)
                      : <span style={{ color: '#00cc66', fontSize: '0.85rem' }}>✅ Todo está crafteado, no falta comprar materiales.</span>}
                    <div style={{ flexBasis: '100%', fontSize: '0.72rem', color: '#6a6a8a' }}>Solo cuenta lo que todavía no marcaste como crafteado.</div>
                    {data.missingRecipes?.length > 0 && (
                      <div style={{ flexBasis: '100%', fontSize: '0.75rem', color: '#ff8866' }}>Sin receta (revisar a mano): {data.missingRecipes.join(', ')}</div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
          {sections().map(([slot, gs]) => {
            const open = !!openSlots[slot];
            return (
              <div key={slot}>
                <button type="button" onClick={() => setOpenSlots(o => ({ ...o, [slot]: !o[slot] }))}
                  style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 8, cursor: 'pointer',
                    background: open ? '#12122a' : '#0a0a16', border: `1px solid ${open ? '#00d4ff55' : '#1e1e30'}`, color: '#e0e0f0', textAlign: 'left' }}>
                  <span style={{ color: '#00d4ff', width: 14 }}>{open ? '▼' : '▶'}</span>
                  <span style={{ fontFamily: 'Rajdhani', fontWeight: 700, fontSize: '1.05rem', letterSpacing: 1 }}>{SLOT_TITLE[slot] || slot}</span>
                  <span style={{ marginLeft: 'auto', fontFamily: 'Rajdhani', fontWeight: 700, color: '#00d4ff' }}>
                    {gs.reduce((s, g) => s + g.count, 0)} items · {gs.length} tipo{gs.length !== 1 ? 's' : ''}
                    {' · '}<span style={{ color: gs.every(g => (g.crafted || 0) >= g.count) ? '#00cc66' : '#8a8aa8' }}>
                      ✅ {gs.filter(g => (g.crafted || 0) >= g.count).length}/{gs.length} crafteado
                    </span>
                  </span>
                </button>
                {open && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6, paddingLeft: 10 }}>
                    {gs.map(g => { const done = (g.crafted || 0) >= g.count; const partial = g.crafted > 0 && !done; return (
                      <div key={g.base} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '6px 8px', borderRadius: 8,
                        background: done ? 'rgba(0,204,102,0.06)' : '#0a0a16', border: `1px solid ${done ? '#00cc6655' : '#1e1e30'}`, opacity: done ? 0.6 : 1 }}>
                        <div style={{ fontFamily: 'Rajdhani', fontWeight: 700, fontSize: '1.5rem', color: '#00d4ff', minWidth: 46, textAlign: 'center' }}>{g.count}×</div>
                        <img src={`${RENDER}/${g.type}.png`} alt="" style={{ width: 44, height: 44, objectFit: 'contain', flexShrink: 0 }} onError={e => { e.target.style.display = 'none'; }} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ color: '#e0e0f0', fontSize: '0.9rem', textDecoration: done ? 'line-through' : 'none' }}>
                            {g.name}
                            {partial && <span style={{ marginLeft: 8, fontSize: '0.75rem', color: '#f5c542' }}>crafteado {g.crafted}/{g.count} · faltan {g.count - g.crafted}</span>}
                          </div>
                          <div style={{ fontSize: '0.72rem', color: '#5a5a7a' }}>{SLOT_LABEL[g.slot] || g.slot} · para {g.players.join(', ')}</div>
                        </div>
                        {g.materials?.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 4, flexShrink: 0, maxWidth: '45%' }}>
                            {g.materials.map(m => <MatChip key={m.id} m={m} />)}
                          </div>
                        )}
                        <button type="button" disabled={craftBusy === g.base} onClick={() => toggleCrafted(g)}
                          title={done ? 'Desmarcar' : 'Marcar como crafteado'}
                          style={{ flexShrink: 0, minWidth: 112, padding: '6px 10px', borderRadius: 6, cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600,
                            background: done ? 'rgba(0,204,102,0.15)' : 'transparent', color: done ? '#00cc66' : '#8a8aa8',
                            border: `1px solid ${done ? '#00cc66' : '#33334a'}` }}>
                          {done ? '✅ Crafteado' : '☐ Crafteado'}
                        </button>
                      </div>
                    ); })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="card">
        <div className="card-title">📦 Por entregar</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {data.requests.map(r => (
            <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '8px 10px', borderRadius: 8, border: '1px solid #1e1e30' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: 'Rajdhani', fontWeight: 700, color: '#e0e0f0' }}>
                  {r.albion_character || r.username}
                  <span style={{ fontWeight: 400, fontSize: '0.78rem', color: '#6a6a8a', marginLeft: 8 }}>
                    muerto por {r.killer || '—'}{r.died_at ? ` · ${timeAgoStr(r.died_at)}` : ''}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
                  {(r.selected_items || []).filter(i => i.type).map(i => (
                    <img key={i.slot} src={`${RENDER}/${i.type}.png`} alt="" title={`${SLOT_LABEL[i.slot] || i.slot} ${tierLabel(i.type)}`}
                      style={{ width: 30, height: 30, objectFit: 'contain', background: 'rgba(255,255,255,0.05)', borderRadius: 3, border: '1px solid #1e1e30' }}
                      onError={e => { e.target.style.display = 'none'; }} />
                  ))}
                </div>
                {r.admin_notes && <div style={{ fontSize: '0.78rem', color: '#6a6a8a', fontStyle: 'italic', marginTop: 4 }}>{r.admin_notes}</div>}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.75rem', color: '#6a6a8a' }}>🗄️ Cofre</span>
                <select className="input" value={chestFor(r)} onChange={e => setChestChoice(c => ({ ...c, [r.id]: e.target.value }))}
                  style={{ width: 'auto', padding: '4px 8px', fontSize: '0.82rem', borderColor: chestFor(r) ? '#00d4ff66' : '#ff446688' }}>
                  <option value="">{r.chest ? '' : 'Sin cofre asignado'}</option>
                  {CHEST_CODES.map(c => <option key={c} value={c}>{c}{c === r.chest ? ' (suyo)' : ''}</option>)}
                </select>
                <button className="btn btn-secondary btn-sm" disabled={!chestFor(r)} onClick={() => setPreviewId(previewId === r.id ? null : r.id)}>🗺️</button>
                <button className="btn btn-success btn-sm" disabled={busyId === r.id || !chestFor(r)} onClick={() => deliver(r)}>
                  {busyId === r.id ? '...' : '✓ Entregado en el cofre'}
                </button>
              </div>
              {previewId === r.id && chestFor(r) && (
                <div style={{ flexBasis: '100%' }}>
                  <ChestMap code={chestFor(r)} playerName={r.albion_character || r.username} />
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Main page ──────────────────────────────────────────────────────────────
export default function Reequip() {
  const { user, isAdmin, refreshUser } = useAuth();
  const [tab, setTab] = useState('my');

  const [myDeathRequests, setMyDeathRequests]     = useState([]);
  const [adminDeathRequests, setAdminDeathRequests] = useState([]);
  const [selectedRequest, setSelectedRequest]     = useState(null);
  const [deathFilter, setDeathFilter]             = useState('pending');
  const [stats, setStats]                         = useState(null);
  const [statsLoading, setStatsLoading]           = useState(false);
  const [success, setSuccess]                     = useState('');
  const [error, setError]                         = useState('');

  const [myChest, setMyChest]                     = useState(null);
  const [openMap, setOpenMap]                     = useState(null); // null = abrir el último entregado
  const deliveredChest = r => (r.selected_items || []).find(i => i.slot === 'chest')?.chest || null;
  const mapShownId = openMap ?? myDeathRequests.find(r => r.status === 'delivered' && deliveredChest(r))?.id;

  useEffect(() => {
    const me = String(user?.albion_character || user?.username || '').replace(/\s+/g, '').toLowerCase();
    if (!me) return;
    api.getChests()
      .then(map => setMyChest(Object.keys(map).find(c => String(map[c]).replace(/\s+/g, '').toLowerCase() === me) || null))
      .catch(() => {});
  }, [user]);

  const loadRequests = useCallback(() => {
    api.getMyDeathRequests().then(setMyDeathRequests).catch(() => {});
    if (isAdmin) api.getAdminDeathRequests(deathFilter).then(setAdminDeathRequests).catch(() => {});
  }, [isAdmin, deathFilter]);

  useEffect(() => { loadRequests(); }, [deathFilter]);

  useEffect(() => {
    if (tab === 'stats' && isAdmin && !stats) {
      setStatsLoading(true);
      api.getDeathStats().then(setStats).catch(() => {}).finally(() => setStatsLoading(false));
    }
  }, [tab]);

  // Reequipo abierto / pausado (los admins lo cambian desde aquí)
  const [reequipOpen, setReequipOpen] = useState(true);
  const [togglingOpen, setTogglingOpen] = useState(false);
  useEffect(() => { api.getReequipStatus().then(r => setReequipOpen(r.open)).catch(() => {}); }, []);
  const toggleReequip = async () => {
    const next = !reequipOpen;
    if (!window.confirm(next ? '¿Reabrir el reequipo? Los miembros podrán volver a pedirlo.' : '¿Pausar el reequipo? Nadie podrá enviar solicitudes nuevas.')) return;
    setTogglingOpen(true);
    try { const r = await api.setReequipStatus(next); setReequipOpen(r.open); setSuccess(r.open ? 'Reequipo reabierto' : 'Reequipo pausado'); }
    catch (e) { setError(e.message); }
    finally { setTogglingOpen(false); }
  };

  const handleClaimDeath = async (id) => {
    try {
      await api.claimDeathRequest(id);
      setSuccess('¡Reclamado!');
      loadRequests(); refreshUser();
    } catch (e) { setError(e.message); }
  };

  const STATUS_BADGE = { pending: 'badge-pending', approved: 'badge-approved', rejected: 'badge-rejected', to_buy: 'badge-pending', delivered: 'badge-approved' };
  const STATUS_LABEL = { pending: 'Pendiente', approved: 'Aprobado (silver)', rejected: 'Rechazado', to_buy: 'Aprobado — por entregar', delivered: 'Entregado' };

  const tabs = [
    { id: 'my',    label: '⚔️ Mis Solicitudes' },
    ...(isAdmin ? [
      { id: 'admin', label: '⚙️ Solicitudes Admin' },
      { id: 'shop',  label: '🛒 Lista de compras' },
      { id: 'stats', label: '📊 Estadísticas' },
    ] : []),
  ];

  return (
    <div className="page">
      <div className="section-header">
        <h2>Sistema de Reequipo</h2>
        <div className="accent-line" />
        <div style={{ background: '#1a1a2a', border: '1px solid #252535', borderRadius: 8, padding: '8px 16px', display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: '0.8rem', color: '#6a6a8a' }}>Tus Coins</span>
          <span style={{ fontFamily: 'Rajdhani', fontWeight: 700, fontSize: '1.2rem', color: '#ffd700' }}>⚡ {(user?.coins || 0).toLocaleString()}</span>
        </div>
      </div>

      {!reequipOpen && (
        <div className="alert alert-error" style={{ marginBottom: 16, fontFamily: 'Rajdhani', fontWeight: 700, fontSize: '1.05rem' }}>
          ⛔ El reequipo está pausado hasta nuevo aviso. No se aceptan solicitudes nuevas.
        </div>
      )}
      {isAdmin && (
        <div style={{ marginBottom: 16, display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ fontSize: '0.85rem', color: '#8fa6c4' }}>
            Estado: <b style={{ color: reequipOpen ? '#00cc66' : '#ff4466' }}>{reequipOpen ? 'ABIERTO' : 'PAUSADO'}</b>
          </span>
          <button className={`btn btn-sm ${reequipOpen ? 'btn-danger' : 'btn-primary'}`} disabled={togglingOpen} onClick={toggleReequip}>
            {reequipOpen ? '⛔ Pausar reequipo' : '✅ Reabrir reequipo'}
          </button>
        </div>
      )}

      {(success || error) && (
        <div className={`alert ${success ? 'alert-success' : 'alert-error'}`} style={{ marginBottom: 16 }}>
          {success || error}
          <button style={{ float: 'right', background: 'none', border: 'none', cursor: 'pointer', color: 'inherit' }} onClick={() => { setSuccess(''); setError(''); }}>✕</button>
        </div>
      )}

      <div className="tabs">
        {tabs.map(t => <button key={t.id} className={`tab ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>{t.label}</button>)}
      </div>

      {/* ── Mis solicitudes ── */}
      {tab === 'my' && (
        <div>
          {myDeathRequests.length === 0 ? (
            <div className="empty">
              <div className="empty-icon">⚔️</div>
              <p>No tenés solicitudes de reequipo aún</p>
              <a href="/killboard" className="btn btn-primary btn-sm" style={{ marginTop: 12 }}>Ir al Killboard →</a>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {myDeathRequests.map(r => {
                const ev = r.death_event || {};
                return (
                  <div key={r.id} className="card" style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 6 }}>
                        <span className={`badge ${STATUS_BADGE[r.status]}`}>{STATUS_LABEL[r.status]}</span>
                        <span style={{ fontFamily: 'Rajdhani', fontWeight: 600, color: '#9090b0', fontSize: '0.9rem' }}>
                          Muerto por <strong style={{ color: '#ff8888' }}>{ev.Killer?.Name || '—'}</strong>
                        </span>
                        <span style={{ fontSize: '0.78rem', color: '#6a6a8a' }}>{timeAgoStr(ev.TimeStamp)}</span>
                        <span style={{ fontSize: '0.72rem', color: '#4a4a6a' }}>{new Date(r.created_at).toLocaleDateString('es-ES')}</span>
                      </div>
                      {r.selected_items?.length > 0 && (
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 6 }}>
                          {r.selected_items.filter(item => item.type).map(item => (
                            <img key={item.slot} src={`${RENDER}/${item.type}.png`} alt={item.label || item.slot} title={item.silver ? `${item.label} — ${formatSilver(item.silver)} silver` : `${item.slot} ${tierLabel(item.type)}`}
                              style={{ width: 28, height: 28, objectFit: 'contain', background: 'rgba(255,255,255,0.05)', borderRadius: 3, border: '1px solid #1e1e30' }}
                              onError={e => { e.target.style.display = 'none'; }}
                            />
                          ))}
                        </div>
                      )}
                      {r.status === 'approved' && (
                        <div style={{ fontFamily: 'Rajdhani', fontWeight: 700, color: '#ffd700', fontSize: '1.1rem' }}>
                          ⚡ {formatSilver(r.coins_awarded)} coins {r.claimed && <span style={{ color: '#00cc66', fontSize: '0.8rem' }}>✓ Reclamado</span>}
                        </div>
                      )}
                      {r.status === 'to_buy' && (
                        <div style={{ fontSize: '0.85rem', color: '#00d4ff' }}>
                          📦 Aprobado: el gremio va a comprar tus items
                          {myChest ? <> y dejarlos en tu cofre <strong>{myChest}</strong>.</> : '. Todavía no tenés cofre asignado: avisale a un admin.'}
                        </div>
                      )}
                      {r.status === 'delivered' && (
                        <div style={{ fontSize: '0.95rem', color: '#00cc66', fontWeight: 600 }}>
                          ✓ Tu reequipo está en el cofre <span style={{ color: '#00e5ff', fontFamily: 'Rajdhani', fontWeight: 700, fontSize: '1.15rem' }}>{deliveredChest(r) || '—'}</span>
                        </div>
                      )}
                      {r.admin_notes && <div style={{ fontSize: '0.82rem', color: '#6a6a8a', fontStyle: 'italic', marginTop: 4 }}>{r.admin_notes}</div>}
                    </div>
                    {r.status === 'approved' && !r.claimed && (
                      <button className="btn btn-success btn-sm" onClick={() => handleClaimDeath(r.id)}>✓ Marcar Reclamado</button>
                    )}
                    {r.status === 'delivered' && deliveredChest(r) && (
                      <button className="btn btn-secondary btn-sm" onClick={() => setOpenMap(mapShownId === r.id ? '' : r.id)}>
                        {mapShownId === r.id ? 'Ocultar mapa' : '🗺️ Ver dónde está'}
                      </button>
                    )}
                    {mapShownId === r.id && deliveredChest(r) && (
                      <div style={{ flexBasis: '100%' }}>
                        <ChestMap code={deliveredChest(r)} playerName={r.albion_character || r.username} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── Admin: solicitudes ── */}
      {tab === 'admin' && isAdmin && (
        <div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
            {[['pending', 'Pendientes'], ['to_buy', 'Por entregar'], ['delivered', 'Entregados'], ['approved', 'Silver (antiguos)'], ['rejected', 'Rechazados'], ['all', 'Todos']].map(([s, label]) => (
              <button key={s} className={`btn ${deathFilter === s ? 'btn-primary' : 'btn-secondary'} btn-sm`} onClick={() => setDeathFilter(s)}>
                {label}
              </button>
            ))}
          </div>
          {adminDeathRequests.length === 0 ? (
            <div className="empty"><div className="empty-icon">⚔️</div><p>No hay solicitudes {deathFilter === 'pending' ? 'pendientes' : ''}</p></div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {adminDeathRequests.map(r => {
                const ev = r.death_event || {};
                return (
                  <div key={r.id} className="card" style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 6 }}>
                        <strong style={{ fontFamily: 'Rajdhani', fontWeight: 700 }}>{r.username}</strong>
                        <span style={{ fontSize: '0.82rem', color: '#00d4ff' }}>{r.albion_character}</span>
                        <span className={`badge ${STATUS_BADGE[r.status]}`}>{STATUS_LABEL[r.status]}</span>
                        <span style={{ fontSize: '0.78rem', color: '#6a6a8a' }}>{new Date(r.created_at).toLocaleDateString('es-ES')}</span>
                      </div>
                      <div style={{ fontSize: '0.82rem', color: '#9090b0', marginBottom: 6 }}>
                        Muerto por <strong style={{ color: '#ff8888' }}>{ev.Killer?.Name || '—'}</strong>
                        {ev.Killer?.GuildName ? ` (${ev.Killer.GuildName})` : ''} · {timeAgoStr(ev.TimeStamp)}
                      </div>
                      <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                        {REEQUIP_SLOTS.filter(s => ev.Victim?.Equipment?.[s.key]?.Type).map(s => (
                          <img key={s.key} src={`${RENDER}/${ev.Victim.Equipment[s.key].Type}.png`} alt={s.label} title={s.label}
                            style={{ width: 28, height: 28, objectFit: 'contain', background: 'rgba(255,255,255,0.05)', borderRadius: 3, border: '1px solid #1e1e30' }}
                            onError={e => { e.target.style.display = 'none'; }}
                          />
                        ))}
                      </div>
                      {r.coins_awarded > 0 && <div style={{ fontFamily: 'Rajdhani', fontWeight: 700, color: '#ffd700', marginTop: 6 }}>⚡ {formatSilver(r.coins_awarded)}</div>}
                    </div>
                    <button className="btn btn-primary btn-sm" onClick={() => setSelectedRequest(r)}>
                      {r.status === 'pending' ? 'Revisar →' : 'Ver →'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── Admin: lista de compras ── */}
      {tab === 'shop' && isAdmin && <ShoppingList onChanged={loadRequests} />}

      {/* ── Admin: stats ── */}
      {tab === 'stats' && isAdmin && (
        <div>
          {statsLoading && <div className="loading"><div className="spinner" /> Cargando estadísticas...</div>}
          {stats && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
                {[
                  { label: 'Total Silver Gastado', value: formatSilver(stats.totalSilver), color: '#ffd700' },
                  { label: 'Por entregar', value: stats.counts.to_buy || 0,    color: '#00d4ff' },
                  { label: 'Entregados',   value: stats.counts.delivered || 0, color: '#00cc66' },
                  { label: 'Pagados en silver', value: stats.counts.approved || 0, color: '#c0a040' },
                  { label: 'Pendientes', value: stats.counts.pending  || 0,  color: '#ffaa00' },
                  { label: 'Rechazados', value: stats.counts.rejected || 0,  color: '#ff4466' },
                ].map(s => (
                  <div key={s.label} style={{ background: 'linear-gradient(135deg, #0a0a16, #0d0d1e)', border: '1px solid #1e1e30', borderRadius: 8, padding: 16, textAlign: 'center' }}>
                    <div style={{ fontFamily: 'Rajdhani', fontWeight: 700, fontSize: '1.8rem', color: s.color, lineHeight: 1 }}>{s.value}</div>
                    <div style={{ fontSize: '0.72rem', color: '#6a6a8a', textTransform: 'uppercase', letterSpacing: '0.08em', marginTop: 6 }}>{s.label}</div>
                  </div>
                ))}
              </div>

              {stats.topUsers?.length > 0 && (
                <div className="card">
                  <div className="card-title">Top Usuarios por Silver Recibido</div>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr style={{ color: '#6a6a8a', fontSize: '0.72rem', textTransform: 'uppercase' }}>
                        <th style={{ textAlign: 'left', padding: '6px 8px', borderBottom: '1px solid #1e1e30' }}>#</th>
                        <th style={{ textAlign: 'left', padding: '6px 8px', borderBottom: '1px solid #1e1e30' }}>Usuario</th>
                        <th style={{ textAlign: 'right', padding: '6px 8px', borderBottom: '1px solid #1e1e30' }}>Silver Total</th>
                        <th style={{ textAlign: 'right', padding: '6px 8px', borderBottom: '1px solid #1e1e30' }}>Solicitudes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.topUsers.map((u, i) => (
                        <tr key={u.username} style={{ borderBottom: '1px solid #0d0d1e' }}>
                          <td style={{ padding: '8px 8px', color: i === 0 ? '#ffd700' : i === 1 ? '#c0c0c0' : i === 2 ? '#cd7f32' : '#6a6a8a', fontFamily: 'Rajdhani', fontWeight: 700 }}>{i + 1}</td>
                          <td style={{ padding: '8px 8px', fontFamily: 'Rajdhani', fontWeight: 600, color: '#e0e0f0' }}>{u.username}</td>
                          <td style={{ padding: '8px 8px', textAlign: 'right', color: '#ffd700', fontFamily: 'Rajdhani', fontWeight: 700 }}>{formatSilver(u.total_silver)}</td>
                          <td style={{ padding: '8px 8px', textAlign: 'right', color: '#6a6a8a' }}>{u.count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {stats.timeline?.length > 0 && (
                <div className="card">
                  <div className="card-title">Reequipos — Últimos 30 días</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {stats.timeline.slice(-15).map(day => (
                      <div key={day.date} style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                        <span style={{ fontSize: '0.78rem', color: '#6a6a8a', minWidth: 80 }}>{day.date}</span>
                        <div style={{ flex: 1, height: 8, background: '#1e1e30', borderRadius: 4, overflow: 'hidden' }}>
                          <div style={{ height: '100%', borderRadius: 4, background: 'linear-gradient(to right, #ffd700, #ff8800)', width: `${Math.min(100, (day.silver / (stats.totalSilver || 1)) * 100 * 5)}%` }} />
                        </div>
                        <span style={{ fontSize: '0.78rem', color: '#ffd700', minWidth: 70, textAlign: 'right', fontFamily: 'Rajdhani', fontWeight: 700 }}>{formatSilver(day.silver)}</span>
                        <span style={{ fontSize: '0.72rem', color: '#6a6a8a', minWidth: 30 }}>{day.count}x</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {selectedRequest && (
        <DeathRequestModal
          request={selectedRequest}
          onSave={(msg) => { setSelectedRequest(null); loadRequests(); refreshUser(); setSuccess(msg || 'Solicitud procesada.'); }}
          onClose={() => setSelectedRequest(null)}
        />
      )}
    </div>
  );
}
