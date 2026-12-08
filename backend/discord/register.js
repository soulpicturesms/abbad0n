// Registra el comando /party en Discord. Ejecutar una vez (o al cambiar el comando):
//   node backend/discord/register.js
// Necesita DISCORD_APP_ID y DISCORD_BOT_TOKEN en el .env de la raíz.
require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });

const { DISCORD_APP_ID, DISCORD_BOT_TOKEN } = process.env;
if (!DISCORD_APP_ID || !DISCORD_BOT_TOKEN) {
  console.error('Faltan DISCORD_APP_ID o DISCORD_BOT_TOKEN en .env');
  process.exit(1);
}

const commands = [{
  name: 'party',
  description: 'Publica la composición ZvZ para que la gente se apunte',
  default_member_permissions: String(1 << 5), // solo quien tenga "Gestionar servidor" lo ve
  dm_permission: false,
  options: [
    { type: 3, name: 'titulo', description: 'Ej: Roam compo brawl', required: true, max_length: 100 },
    { type: 3, name: 'tipo', description: '¿Reequipable o loot split?', required: true,
      choices: [{ name: 'Reequipable', value: 'reequip' }, { name: 'Loot split', value: 'split' }] },
    { type: 3, name: 'hora_utc', description: 'Hora de salida en UTC, ej: 23:00', required: true, max_length: 20 },
    { type: 3, name: 'salida', description: '¿Desde dónde salimos?', required: true,
      choices: [{ name: 'Ciudad', value: 'ciudad' }, { name: 'HO', value: 'ho' }] },
    { type: 3, name: 'tier', description: '¿Equipo T7 o T8?', required: true,
      choices: [{ name: 'T8', value: 'T8' }, { name: 'T7', value: 'T7' }] },
  ],
}];

fetch(`https://discord.com/api/v10/applications/${DISCORD_APP_ID}/commands`, {
  method: 'PUT',
  headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(commands),
}).then(async r => {
  console.log(r.status, r.ok ? 'Comando /party registrado ✅' : await r.text());
  const invite = `https://discord.com/oauth2/authorize?client_id=${DISCORD_APP_ID}&scope=bot%20applications.commands&permissions=${(1 << 10) | (1 << 11) | (1 << 14)}`;
  console.log('Invitar el bot:', invite);
});
