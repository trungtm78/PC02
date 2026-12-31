/**
 * Serves a built web app and passes /api on to the demo backend. No dependency.
 *   node tools/guide-recorder/don-vi/web.cjs <dist folder> [web port] [api port]
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const [dist, web = '5190', api = '3990'] = process.argv.slice(2);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.jpg': 'image/jpeg' };
http.createServer((req, res) => {
  if (req.url.startsWith('/api')) {
    const up = http.request({ host: '127.0.0.1', port: api, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on('error', () => { res.writeHead(502); res.end(); });
    req.pipe(up);
    return;
  }
  const name = decodeURIComponent(req.url.split('?')[0]);
  let file = path.join(dist, name);
  if (!file.startsWith(path.resolve(dist)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html');
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(Number(web), '127.0.0.1', () => console.log(`web on ${web}, api ${api}`));
