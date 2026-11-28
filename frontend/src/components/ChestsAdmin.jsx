import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api/api';
import ChestMap from './ChestMap';

const LETTERS = 'ABCDEFGH';
const NUMS = [1, 2, 3, 4, 5, 6, 7, 8];
const normName = s => String(s || '').replace(/\s+/g, '').toLowerCase();

// Admin: grilla de cofres del gremio. Cada jugador (por nombre exacto del personaje) tiene un cofre.
export default function ChestsAdmin({ members = [] }) {
  const [map, setMap]         = useState(null);
  const [error, setError]     = useState('');
  const [editing, setEditing] = useState(null); // código del cofre en edición
  const [name, setName]       = useState('');
  const [saving, setSaving]   = useState(false);
  const [search, setSearch]   = useState('');
  const [preview, setPreview] = useState(null);

  useEffect(() => { api.getChests().then(setMap).catch(e => setError(e.message)); }, []);

  const playerNames = useMemo(() =>
    [...new Set(members.filter(m => m.role !== 'pending').map(m => m.albion_character || m.username))].sort((a, b) => a.localeCompare(b)),
  [members]);

  const chestOf = n => map && Object.keys(map).find(c => normName(map[c]) === normName(n));
  const withoutChest = map ? playerNames.filter(n => !chestOf(n)) : [];
  const freeCodes = map ? LETTERS.split('').flatMap(l => NUMS.map(n => `${l}-${n}`)).filter(c => !map[c]) : [];
  const q = normName(search);

  const openEdit = (code) => { setEditing(code); setName(map[code] || ''); setError(''); };

  const save = async (code, newName) => {
    const clean = (newName || '').trim();
    if (clean) {
      const prev = chestOf(clean);
      const occupant = map[code];
      const msgs = [];
      if (occupant && normName(occupant) !== normName(clean)) msgs.push(`${occupant} se queda sin cofre`);
      if (prev && prev !== code) msgs.push(`${clean} deja libre su cofre ${prev}`);
      if (msgs.length && !confirm(`Asignar ${code} a ${clean}:\n• ${msgs.join('\n• ')}\n\n¿Continuar?`)) return;
      if (!playerNames.some(n => normName(n) === normName(clean)) &&
          !confirm(`"${clean}" no es una cuenta del portal. Verificá que esté escrito EXACTO como en el juego. ¿Asignar igual?`)) return;
    } else if (map[code] && !confirm(`¿Liberar el cofre ${code} (${map[code]})?`)) return;

    setSaving(true); setError('');
    try { setMap(await api.setChest(code, clean)); setEditing(null); }
    catch (e) { setError(e.message); }
    finally { setSaving(false); }
  };

  if (!map) return error ? <div className="alert alert-error">{error}</div> : <div className="loading"><div className="spinner" /> Cargando cofres...</div>;

  const used = Object.keys(map).length;
  return (
    <div className="card">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <div className="card-title" style={{ margin: 0 }}>🗄️ Cofres de reequipo</div>
        <span style={{ fontSize: '0.8rem', color: '#6a6a8a' }}>{used} ocupados · {64 - used} libres</span>
        <input className="input" placeholder="🔍 Buscar jugador..." value={search} onChange={e => setSearch(e.target.value)}
          style={{ maxWidth: 240, marginLeft: 'auto', fontSize: '0.85rem' }} />
      </div>
      {error && <div className="alert alert-error">{error}</div>}

      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'separate', borderSpacing: 4, minWidth: 760, width: '100%' }}>
          <thead>
            <tr>
              <th />
              {LETTERS.split('').map(l => <th key={l} style={{ color: '#00d4ff', fontFamily: 'Rajdhani', fontSize: '1rem' }}>{l}</th>)}
            </tr>
          </thead>
          <tbody>
            {NUMS.map(n => (
              <tr key={n}>
                <td style={{ color: '#00d4ff', fontFamily: 'Rajdhani', fontWeight: 700, textAlign: 'center', width: 24 }}>{n}</td>
                {LETTERS.split('').map(l => {
                  const code = `${l}-${n}`;
                  const owner = map[code];
                  const hit = q && owner && normName(owner).includes(q);
                  return (
                    <td key={code} onClick={() => openEdit(code)} title={owner ? `${code}: ${owner}` : `${code}: libre`} style={{
                      cursor: 'pointer', padding: '6px 4px', borderRadius: 6, textAlign: 'center', verticalAlign: 'top',
                      border: `1px solid ${editing === code ? '#00d4ff' : hit ? '#ffd700' : owner ? '#25304a' : '#1a1a28'}`,
                      background: hit ? 'rgba(255,215,0,0.12)' : owner ? 'rgba(0, 212, 255,0.06)' : 'transparent',
                      opacity: q && !hit ? 0.35 : 1,
                    }}>
                      <div style={{ fontSize: '0.62rem', color: '#5a5a7a', fontFamily: 'Rajdhani', fontWeight: 700 }}>{code}</div>
                      <div style={{ fontSize: '0.74rem', color: owner ? '#e0e0f0' : '#3a3a55', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 92 }}>
                        {owner || 'libre'}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <div style={{ marginTop: 14, padding: 14, borderRadius: 8, border: '1px solid #00d4ff44', background: '#0a0a16' }}>
          <div style={{ fontFamily: 'Rajdhani', fontWeight: 700, color: '#00d4ff', marginBottom: 8 }}>
            Cofre {editing} {map[editing] ? `— actual: ${map[editing]}` : '— libre'}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input className="input" list="chest-players" value={name} onChange={e => setName(e.target.value)}
              placeholder="Nombre exacto del personaje" style={{ maxWidth: 260 }} autoFocus />
            <datalist id="chest-players">{playerNames.map(n => <option key={n} value={n} />)}</datalist>
            <button className="btn btn-primary btn-sm" disabled={saving || !name.trim()} onClick={() => save(editing, name)}>Guardar</button>
            {map[editing] && <button className="btn btn-danger btn-sm" disabled={saving} onClick={() => save(editing, '')}>Liberar</button>}
            <button className="btn btn-secondary btn-sm" onClick={() => setPreview(preview === editing ? null : editing)}>🗺️ Ver en el mapa</button>
            <button className="btn btn-secondary btn-sm" onClick={() => { setEditing(null); setPreview(null); }}>Cerrar</button>
          </div>
          {preview === editing && <div style={{ marginTop: 12 }}><ChestMap code={editing} playerName={map[editing]} /></div>}
        </div>
      )}

      {withoutChest.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <div style={{ fontFamily: 'Rajdhani', fontWeight: 700, color: '#ffaa00', marginBottom: 8 }}>
            ⚠️ Jugadores del portal sin cofre ({withoutChest.length})
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {withoutChest.map(n => (
              <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 6px 4px 10px', borderRadius: 6, border: '1px solid #3a2a10', background: 'rgba(255,170,0,0.06)' }}>
                <span style={{ fontSize: '0.8rem', color: '#e0e0f0' }}>{n}</span>
                <select className="input" value="" disabled={saving || !freeCodes.length} onChange={e => e.target.value && save(e.target.value, n)}
                  style={{ padding: '2px 6px', fontSize: '0.75rem', width: 'auto' }}>
                  <option value="">{freeCodes.length ? 'Asignar…' : 'Sin cofres libres'}</option>
                  {freeCodes.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
