import http from 'node:http';
import { localAccounts } from './accounts.mjs';
import { localDatabase } from './sqlite.mjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const databaseFile = process.env.SALDO_DB || '.local/saldo.sqlite';
const instance = createHash('sha256').update(resolve(databaseFile)).digest('hex');
const release = 'saldo-supabase-accounts-1';
const host = '127.0.0.1';
const firstPort = Number(process.env.PORT || 4173);
const ready = Promise.withResolvers();
let origin, worker, env, authorize;
const server = http.createServer(async (req, res) => {
  try {
    if ('http://' + req.headers.host !== origin) {
      res.writeHead(403).end();
      return;
    }
    if (!await ready.promise) {
      res.writeHead(503).end();
      return;
    }
    if (req.method === 'HEAD' && req.url === '/_saldo/instance') {
      res.writeHead(204, { 'X-Saldo-Instance': instance, 'X-Saldo-Release':release, 'Cache-Control': 'no-store' }).end();
      return;
    }
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      const limit = ['/api/backup-preview','/api/backup-restore'].includes(req.url) ? 12 * 1024 * 1024 :
        ['/api/invoice','/api/invoice-document'].includes(req.url) ? 96000 : 16000;
      if (size > limit) {
        res.writeHead(413).end();
        return;
      }
      chunks.push(c);
    }
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string' && !k.startsWith('oai-')) headers.set(k, v);
    const request = new Request(new URL(req.url, origin), {
      method: req.method,
      headers,
      body: chunks.length ? Buffer.concat(chunks) : undefined
    });
    const identity = authorize ? await authorize(request) : 'local-owner';
    if (typeof identity === 'string') request.headers.set('oai-authenticated-user-id', identity);
    const out = identity instanceof Response ? identity : await worker.fetch(request, env);
    res.writeHead(out.status, Object.fromEntries(out.headers));
    res.end(Buffer.from(await out.arrayBuffer()));
  } catch {
    res.writeHead(500).end();
  }
});

function showAddress() {
  console.log('Saldo: ' + origin);
  if (process.argv.includes('--open') && process.platform === 'win32') {
    const browser = spawn('explorer.exe', [origin], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    });
    browser.on('error', () => console.log('Otevřete adresu aplikace v prohlížeči.'));
    browser.unref();
  }
}

function listen(port) {
  return new Promise((accept, reject) => {
    const onListening = () => { server.off('error', onError); accept(); };
    const onError = error => { server.off('listening', onListening); reject(error); };
    server.once('error', onError).once('listening', onListening).listen(port, host);
  });
}

async function start() {
  authorize = localAccounts(process.env);
  if (!Number.isInteger(firstPort) || firstPort < 1 || firstPort > 65535) throw new Error('Neplatné číslo portu v nastavení PORT.');
  for (let port = firstPort; port <= Math.min(65535, firstPort + 31); port++) {
    origin = 'http://' + host + ':' + port;
    try {
      await listen(port);
    } catch (error) {
      if (error.code !== 'EADDRINUSE') throw error;
      const response = await fetch(origin + '/_saldo/instance', {
        method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(1500)
      }).catch(() => null);
      if (response?.status === 204 && response.headers.get('X-Saldo-Instance') === instance) {
        if(response.headers.get('X-Saldo-Release')!==release) throw new Error('Ještě běží předchozí verze Salda. Zavřete její spouštěcí okno a spusťte Saldo znovu.');
        console.log('Saldo s touto databází už běží.');
        showAddress();
        return;
      }
      continue;
    }
    execFileSync(process.execPath, ['scripts/build.mjs']);
    ({ default: worker } = await import('../dist/server/index.js'));
    mkdirSync('.local', { recursive: true });
    env = { ...process.env, localIdentity:true, accountsEnabled:!!authorize, DB: localDatabase(databaseFile) };
    if (!env.BACKUP_KEY && !env.TOKEN_KEY) {
      try { writeFileSync('.local/backup.key',randomBytes(32).toString('base64'),{flag:'wx',mode:0o600}); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      env.BACKUP_KEY = readFileSync('.local/backup.key','utf8').trim();
    }
    ready.resolve(true);
    setInterval(() => worker.scheduled({}, env, { waitUntil: p => p.catch(() => {}) }), 60000).unref();
    console.log('Toto okno ponechte otevřené po dobu používání aplikace.');
    showAddress();
    return;
  }
  throw new Error('Všechny zkoušené porty jsou obsazené. V souboru .env nastavte PORT na jiné volné číslo.');
}
try {
  await start();
} catch (error) {
  ready.resolve(false);
  if (server.listening) server.close();
  console.error('Saldo se nepodařilo spustit. ' + error.message);
  process.exitCode = 1;
}
