'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { validate, diffEnv, makeExample, formatEnv } = require('./env');

const PAGE = path.join(__dirname, '..', 'public', 'index.html');

function send(res, status, body, type) {
  res.writeHead(status, { 'Content-Type': type || 'application/json; charset=utf-8' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

function createServer() {
  return http.createServer((req, res) => {
    if (req.method === 'GET' && (req.url === '/' || req.url === '/index.html')) {
      try { return send(res, 200, fs.readFileSync(PAGE, 'utf8'), 'text/html; charset=utf-8'); }
      catch { return send(res, 500, { error: 'Studio page missing.' }); }
    }
    if (req.method === 'POST' && req.url.startsWith('/api/')) {
      let raw = '';
      req.on('data', (chunk) => { raw += chunk; if (raw.length > 1_000_000) req.destroy(); });
      req.on('end', () => {
        let body = {};
        try { body = JSON.parse(raw || '{}'); } catch { return send(res, 400, { error: 'Body must be JSON.' }); }
        try {
          if (req.url === '/api/validate') {
            return send(res, 200, validate(body.env || '', { exampleText: body.example || null, schema: body.schema || null }));
          }
          if (req.url === '/api/diff') return send(res, 200, diffEnv(body.a || '', body.b || ''));
          if (req.url === '/api/example') return send(res, 200, { text: makeExample(body.env || '') });
          if (req.url === '/api/format') return send(res, 200, { text: formatEnv(body.env || '') });
          return send(res, 404, { error: 'Unknown endpoint.' });
        } catch (err) {
          return send(res, 500, { error: String(err && err.message || err) });
        }
      });
      return;
    }
    return send(res, 404, { error: 'Not found.' });
  });
}

function start(port) {
  const server = createServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`EN-7 studio at http://127.0.0.1:${port} (local only; nothing leaves this machine)`);
  });
  return server;
}

module.exports = { createServer, start };
