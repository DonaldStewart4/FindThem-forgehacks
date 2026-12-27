// tools/dev-proxy.mjs: runs the real proxy (proxy/worker.js) on this computer, with the keys
// from proxy/.dev.vars. No install needed. It never prints the keys.
//
//   node tools/dev-proxy.mjs          → http://localhost:9100
// Then open http://localhost:8000/?proxy=http://localhost:9100
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { parseEnv } from 'node:util';
import worker from '../proxy/worker.js';

const PORT = Number(process.argv[2]) || 9100;
const file = new URL('../proxy/.dev.vars', import.meta.url);
// Read again for every request, so a key pasted in while this runs works right away.
// To try another AI model: OPENROUTER_MODEL=... OPENROUTER_REASONING=... node tools/dev-proxy.mjs 9110
const tryOut = {};
for (const name of ['OPENROUTER_MODEL', 'OPENROUTER_REASONING', 'ELEVENLABS_LIVE_MODEL']) if (process.env[name]) tryOut[name] = process.env[name];
const readEnv = () => {
  try { return { ...parseEnv(readFileSync(file, 'utf8')), ...tryOut, ALLOWED_ORIGIN: '*' }; } catch { return { ALLOWED_ORIGIN: '*' }; }
};

createServer(async (req, res) => {
  const started = Date.now();
  try {
    const hasBody = !['GET', 'HEAD'].includes(req.method);
    const request = new Request(`http://localhost:${PORT}${req.url}`, {
      method: req.method, headers: req.headers, ...(hasBody ? { body: Readable.toWeb(req), duplex: 'half' } : {}),
    });
    const out = await worker.fetch(request, readEnv());
    if (req.method !== 'OPTIONS') console.log(req.method, req.url.split('?')[0], out.status, `${Date.now() - started} ms`);
    res.writeHead(out.status, Object.fromEntries(out.headers));
    if (!out.body) { res.end(); return; }
    Readable.fromWeb(out.body).on('error', () => res.destroy()).pipe(res);
  } catch (err) {
    console.error('Proxy error:', err.message);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
}).listen(PORT, '127.0.0.1', () => {
  const env = readEnv();
  console.log(`Proxy on http://localhost:${PORT}`);
  for (const key of ['OPENROUTER_API_KEY', 'ELEVENLABS_API_KEY', 'DEEPGRAM_API_KEY']) console.log(`  ${key}: ${env[key] ? 'set' : 'MISSING'}`);
});
