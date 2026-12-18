'use strict';
// Static server for the caption tool, plus one optional API route.
//
// The parse itself is deterministic and runs entirely in the browser, so this
// server exists to (a) serve the files over http:// and (b) hold an API key
// server-side for the optional reshaping step in src/llm-refine.js. Nothing
// here is required for the tool to work.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { refine, isConfigured, configNote } = require('./src/llm-refine.js');
const mailchimp = require('./src/mailchimp.js');

const PORT = process.env.PORT || 4321;
const PUBLIC = path.join(__dirname, 'public');

// Minimal .env reader — avoids a dependency for four lines of work.
(function loadEnv(){
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')){
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
})();

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'text/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png':  'image/png',
  '.svg':  'image/svg+xml'
};

function send(res, status, body, type){
  res.writeHead(status, {
    'Content-Type': type || 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store, max-age=0'
  });
  res.end(body);
}

function readBody(req, limit){
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => {
      data += chunk;
      if (data.length > (limit || 1e6)) reject(new Error('body too large'));
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/api/status'){
    return send(res, 200, JSON.stringify({ llm: isConfigured(), note: configNote() }), TYPES['.json']);
  }

  if (url.pathname === '/api/mailchimp'){
    if (req.method !== 'POST') return send(res, 405, JSON.stringify({ error: 'POST only.' }), TYPES['.json']);
    let input = {};
    try { input = JSON.parse(await readBody(req, 5e6)); } catch (err) { /* handled as an empty request */ }
    const out = await mailchimp.handle(input, process.env);
    return send(res, out.status, JSON.stringify(out.body), TYPES['.json']);
  }

  if (url.pathname === '/api/refine'){
    if (req.method !== 'POST') return send(res, 405, 'POST only');
    if (!isConfigured()){
      return send(res, 501, JSON.stringify({ error: configNote() }), TYPES['.json']);
    }
    try {
      const out = await refine(JSON.parse(await readBody(req)));
      return send(res, 200, JSON.stringify(out), TYPES['.json']);
    } catch (err){
      return send(res, 500, JSON.stringify({ error: String(err.message || err) }), TYPES['.json']);
    }
  }

  // Static files, confined to public/.
  let rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
  // Clean URLs, as on Vercel: /about serves about.html.
  if (!path.extname(rel) && fs.existsSync(path.join(PUBLIC, rel + '.html'))) rel += '.html';
  const file = path.join(PUBLIC, rel);
  if (!file.startsWith(PUBLIC)) return send(res, 403, 'forbidden');

  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'not found');
    send(res, 200, data, TYPES[path.extname(file)] || 'application/octet-stream');
  });
});

server.on('error', err => {
  if (err.code === 'EADDRINUSE'){
    console.error('\n  Port ' + PORT + ' is already in use — a copy is probably running.\n');
    console.error('  Either open http://localhost:' + PORT + ' (it is already serving),');
    console.error('  or stop the old one:  lsof -ti:' + PORT + ' | xargs kill');
    console.error('  or use another port:  PORT=4322 npm start\n');
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, () => {
  console.log('\n  Caption → Mailchimp email');
  console.log('  http://localhost:' + PORT + '\n');
  console.log('  Parsing:   deterministic, in the browser, no API key needed');
  console.log('  Reshaping: ' + (isConfigured() ? 'enabled (' + process.env.LLM_MODEL + ')' : 'off — ' + configNote()) + '\n');
});
