const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3333;
// Usa la cartella corrente di lavoro, non __dirname
const ROOT = process.cwd();

console.log('Serving files from: ' + ROOT);

const mime = {
  '.html': 'text/html',
  '.js':   'text/javascript',
  '.css':  'text/css',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.svg':  'image/svg+xml',
  '.json': 'application/json',
};

// ── Salvataggio dal designer ─────────────────────────────────────────
// POST /save {file, content}: scrive SOLO uno dei 4 file scoreboard in src/screens,
// accetta solo richieste dal computer locale e da questa stessa pagina (localhost),
// e prima di scrivere salva una copia in designer-backups/.
const SAVE_ALLOWED = [
  'OfflineScoreboardScreen.tsx',
  'LiveMatchScreen.tsx',
  'OfficialMatchScreen.tsx',
  'TournamentMatchScreen.tsx',
];
const ORIGINS = ['http://localhost:' + PORT, 'http://127.0.0.1:' + PORT];

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];

function handleSave(req, res) {
  if (!LOOPBACK.includes(req.socket.remoteAddress)) return json(res, 403, { ok: false, error: 'solo dal computer locale' });
  if (!ORIGINS.includes(req.headers.origin)) return json(res, 403, { ok: false, error: 'origine non consentita' });
  let body = '';
  let tooBig = false;
  req.on('data', (c) => {
    body += c;
    if (body.length > 3 * 1024 * 1024) { tooBig = true; req.destroy(); }
  });
  req.on('end', () => {
    if (tooBig) return;
    try {
      const { file, content } = JSON.parse(body);
      if (!SAVE_ALLOWED.includes(file)) throw new Error('file non consentito');
      if (typeof content !== 'string' || content.length < 1000) throw new Error('contenuto non valido');
      const target = path.join(ROOT, 'src', 'screens', file);
      const dir = path.join(ROOT, 'designer-backups');
      fs.mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backup = path.join(dir, file + '.' + stamp + '.bak');
      fs.copyFileSync(target, backup);
      fs.writeFileSync(target, content, 'utf8');
      console.log('SAVED: ' + target + '  (backup: ' + backup + ')');
      json(res, 200, { ok: true, backup: path.relative(ROOT, backup) });
    } catch (e) {
      console.log('SAVE ERROR: ' + (e && e.message));
      json(res, 400, { ok: false, error: String((e && e.message) || e) });
    }
  });
}

http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/save') return handleSave(req, res);

  let urlPath = req.url.split('?')[0];
  if (urlPath === '/') urlPath = '/designer.html';
  // Chrome strips .html — add it back if no extension
  if (!path.extname(urlPath)) urlPath += '.html';
  const filePath = path.join(ROOT, urlPath);
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  console.log('Request: ' + filePath);
  fs.readFile(filePath, (err, data) => {
    if (err) {
      console.log('NOT FOUND: ' + filePath);
      res.writeHead(404);
      res.end('Not found: ' + filePath);
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': mime[ext] || 'text/plain' });
    res.end(data);
  });
}).listen(PORT, () => {
  console.log('Designer su http://localhost:' + PORT + '/designer.html');
});
