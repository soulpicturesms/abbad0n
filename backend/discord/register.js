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
  options: [{ type: 3, name: 'titulo', description: 'Ej: ZvZ sábado 20:00 UTC', required: false, max_length: 120 }],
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
