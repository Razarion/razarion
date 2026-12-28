// Planet split, step 4 of README.md: planet 2 (server game engine config 4) gets its own Uplink and Spire camps,
// copies of planet 1's (bots 1672 and 1678), for quest 492 "L12 Kill 6". Through the editor REST API, which gives
// every copy its own places and items - an SQL copy would share them. Running it again changes nothing.
//
//   RAZARION_BASE_URL=https://www.razarion.com RAZARION_ADMIN_USER=... RAZARION_ADMIN_PASSWORD=... node copy-bots.mjs (as deploy.ps1)
const BASE = (process.env.RAZARION_BASE_URL || 'http://127.0.0.1:8081').replace(/\/$/, '');
const FROM_CONFIG = 3, TO_CONFIG = 4, BOTS = [1672, 1678], SUFFIX = ' (planet 2)';

const login = await fetch(BASE + '/rest/user/auth', {
  method: 'POST',
  headers: { Authorization: 'Basic ' + Buffer.from(`${process.env.RAZARION_ADMIN_EMAIL || process.env.RAZARION_ADMIN_USER || 'admin@admin.com'}:${process.env.RAZARION_ADMIN_PASSWORD || '1234'}`).toString('base64') },
});
if (!login.ok) throw new Error('login: HTTP ' + login.status);
const token = await login.text();
const call = async (path, body) => {
  const response = await fetch(BASE + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(path + ': HTTP ' + response.status + ' ' + await response.text());
  return response.status === 204 ? null : response.json().catch(() => null);
};

const from = await call('/rest/editor/server-game-engine/read/' + FROM_CONFIG);
const to = await call('/rest/editor/server-game-engine/read/' + TO_CONFIG);
const have = new Set(to.botConfigs.map((bot) => bot.internalName));
const copies = BOTS.map((id) => {
  const bot = from.botConfigs.find((b) => b.id === id);
  if (!bot) throw new Error(`bot ${id} not in config ${FROM_CONFIG}`);
  return { ...structuredClone(bot), id: null, internalName: bot.internalName + SUFFIX };
}).filter((copy) => !have.has(copy.internalName));
if (copies.length === 0) {
  console.log('nothing to do, the copies exist');
} else {
  await call('/rest/editor/server-game-engine/update/botConfig/' + TO_CONFIG, [...to.botConfigs, ...copies]);
  console.log('copied', copies.map((c) => c.internalName).join(', '));
}
const after = await call('/rest/editor/server-game-engine/read/' + TO_CONFIG);
console.log(`config ${TO_CONFIG}: ${after.botConfigs.length} bots`, after.botConfigs.filter((b) => b.internalName.endsWith(SUFFIX)).map((b) => `${b.id} ${b.internalName}`));
