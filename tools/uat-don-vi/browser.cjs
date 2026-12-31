/**
 * Browser UAT of every web scenario of uat/approved, one part per argument (each about a minute):
 *
 *   node tools/uat-don-vi/seed.cjs                once
 *   node tools/uat-don-vi/browser.cjs serve       optional: keeps backend and web server up for the parts
 *   node tools/uat-don-vi/browser.cjs 01|02|03|04|05|06|09|BS   UAT_ONLY=DVX-02-01,... narrows a part
 */
const kit = require('./browser-kit.cjs');

const part = process.argv[2];
(async () => {
  if (part === 'serve') {
    const stop = await kit.startServers();
    console.log(`backend on ${kit.API_PORT}, web on ${kit.WEB_PORT}`);
    const end = () => stop().then(() => process.exit(0));
    process.on('SIGINT', end);
    process.on('SIGTERM', end);
    setInterval(() => {}, 60000);
    return;
  }
  if (!['01', '02', '03', '04', '05', '06', '09', 'BS'].includes(part)) throw new Error('usage: browser.cjs serve|01|02|03|04|05|06|09|BS');
  const k = await kit.open();
  try {
    await require(`./browser-${part}.cjs`)(k);
  } finally {
    await k.close(`web-${part}`);
  }
})().catch((err) => {
  console.error(String(err?.stack ?? err).split('\n').slice(0, 4).join('\n'));
  process.exit(1);
});
