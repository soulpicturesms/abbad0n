// Cofres del gremio: cada jugador tiene un cofre (A-1 … H-8) donde se le deposita el reequipo.
// Se guarda como un único registro JSON en rankings_cache ({ "A-1": "ARV123", ... }), por nombre exacto del personaje.
const express = require('express');
const { supabase } = require('../supabase');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const router = express.Router();

const KEY = 'chest_assignments';
const CODE_RE = /^[A-H]-[1-8]$/;
const SEED = require('../chest-seed.json');

const normName = s => String(s || '').replace(/\s+/g, '').toLowerCase();

async function getAssignments() {
  const { data, error } = await supabase.from('rankings_cache').select('data').eq('type', KEY).maybeSingle();
  if (error) throw new Error(error.message);
  if (data?.data && typeof data.data === 'object' && !Array.isArray(data.data)) return data.data;
  await saveAssignments(SEED); // primera vez: carga la planilla inicial
  return { ...SEED };
}

async function saveAssignments(map) {
  const { error } = await supabase.from('rankings_cache').upsert({
    type: KEY, data: map, total: Object.keys(map).length, updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
}

// Cofre asignado a un personaje (o null)
async function chestFor(name) {
  const n = normName(name);
  if (!n) return null;
  const map = await getAssignments();
  return Object.keys(map).find(code => normName(map[code]) === n) || null;
}

router.get('/', requireAuth, async (req, res) => {
  try { res.json(await getAssignments()); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// Asigna (o libera con name vacío) un cofre. Un jugador tiene un solo cofre: si ya tenía otro, se libera.
router.put('/:code', requireAdmin, async (req, res) => {
  const { code } = req.params;
  if (!CODE_RE.test(code)) return res.status(400).json({ error: 'Código de cofre inválido' });
  const name = String(req.body.name || '').trim();
  try {
    const map = await getAssignments();
    if (name) {
      for (const c of Object.keys(map)) if (normName(map[c]) === normName(name)) delete map[c];
      map[code] = name;
    } else {
      delete map[code];
    }
    await saveAssignments(map);
    res.json(map);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
module.exports.chestFor = chestFor;
module.exports.CODE_RE = CODE_RE;
module.exports.getAssignments = getAssignments;
module.exports.normName = normName;
