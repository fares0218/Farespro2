const http = require('http');
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0';

const pool = process.env.DATABASE_URL
  ? new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  : null;

async function initDB() {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_state (
      id INT PRIMARY KEY DEFAULT 1,
      data JSONB NOT NULL DEFAULT '{}',
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await pool.query(`INSERT INTO app_state (id, data) VALUES (1, '{}') ON CONFLICT (id) DO NOTHING`);
  console.log('PostgreSQL ready');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const urlPath = req.url.split('?')[0];

  // API: load state
  if (urlPath === '/api/state' && req.method === 'GET') {
    if (!pool) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('{}'); }
    try {
      const r = await pool.query('SELECT data FROM app_state WHERE id = 1');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(r.rows[0]?.data || {}));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  // API: save state
  if (urlPath === '/api/state' && req.method === 'POST') {
    if (!pool) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('{"ok":true,"local":true}'); }
    try {
      const body = await readBody(req);
      const data = JSON.parse(body);
      await pool.query(
        'INSERT INTO app_state (id, data, updated_at) VALUES (1, $1, NOW()) ON CONFLICT (id) DO UPDATE SET data = $1, updated_at = NOW()',
        [JSON.stringify(data)]
      );
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  // Static files
  let file = urlPath === '/' ? '/index.html' : urlPath;
  let filePath = path.join(__dirname, file);
  if (!filePath.startsWith(__dirname)) { res.writeHead(403); return res.end('Forbidden'); }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      fs.readFile(path.join(__dirname, 'index.html'), (err2, html) => {
        if (err2) { res.writeHead(404); return res.end('Not found'); }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
      });
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

initDB().then(() => {
  server.listen(PORT, HOST, () => console.log('FaresPro on ' + HOST + ':' + PORT));
}).catch(e => {
  console.error('DB init failed:', e.message);
  server.listen(PORT, HOST, () => console.log('FaresPro (no DB) on ' + HOST + ':' + PORT));
});
