// Tiny static server for local testing: node scripts/serve.js  ->  http://localhost:5173
// SP_ROOT=preview node scripts/serve.js serves another folder (e.g. the candidate preview); APIs are not available here.
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(path.join(__dirname, '..'), process.env.SP_ROOT || 'web'); const PORT = +process.env.PORT || 5173;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg' };
http.createServer((req, res) => {
  const p = path.normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^([/\\])+/, '');
  const f = path.join(ROOT, p || 'index.html');
  if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(data);
  });
}).listen(PORT, () => console.log('Silly Point running at http://localhost:' + PORT));
