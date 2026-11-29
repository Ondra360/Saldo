import { registration } from '../shared/registration.mjs';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

const loginPage = readFileSync(new URL('../web/login.html', import.meta.url), 'utf8');
const respond = (message, status = 200, headers = {}) => Response.json({message}, {
  status, headers: {'Cache-Control':'no-store', ...headers}
});

export function localAccounts(config, send = fetch) {
  if (config.ACCOUNTS_ENABLED === 'false') return null;
  if (!config.SUPABASE_URL && !config.SUPABASE_PUBLISHABLE_KEY) return null;
  const project = new URL(config.SUPABASE_URL);
  if (project.protocol !== 'https:' || !config.SUPABASE_PUBLISHABLE_KEY) {
    throw new Error('Doplňte SUPABASE_URL (https) a SUPABASE_PUBLISHABLE_KEY v .env.');
  }
  const sessions = new Map();
  return async function authorize(request) {
    const {pathname, origin} = new URL(request.url);
    const cookie = 'saldo_session_' + new URL(origin).port;
    const sessionId = (request.headers.get('cookie') || '').split(';').map(value => value.trim())
      .find(value => value.startsWith(cookie + '='))?.slice(cookie.length + 1);
    const session = sessions.get(sessionId);
    const owner = session?.expires > Date.now() ? session.owner : null;
    const cookieHeader = (value, seconds) => ({'Set-Cookie':cookie+'='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+seconds});
    if (pathname.startsWith('/account/')) {
      if (request.method !== 'POST' || request.headers.get('origin') !== origin ||
          !request.headers.get('content-type')?.startsWith('application/json')) return respond('Neplatný požadavek.',403);
      if (pathname === '/account/logout') {
        sessions.delete(sessionId);
        return respond('Odhlášeno.',200,cookieHeader('',0));
      }
      try {
        const sendAuth = (path, options) => send(project.origin + '/auth/v1/' + path, {
          ...options, redirect:'error', signal:AbortSignal.timeout(12000),
          headers:{apikey:config.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'}
        });
        return await registration(request, sendAuth, identity => {
          for (const [key, value] of sessions) if (value.expires <= Date.now()) sessions.delete(key);
          sessions.delete(sessionId);
          const key = randomBytes(32).toString('hex');
          const seconds = Math.min(3600, Math.floor(identity.expires_in));
          sessions.set(key,{owner:'supabase:'+project.origin+':'+identity.user.id,expires:Date.now()+seconds*1000});
          return respond('Přihlášeno.',200,cookieHeader(key,seconds));
        });
      } catch { return respond('Supabase není dostupný. Zkontrolujte připojení a adresu projektu.',503); }
    }
    if (!owner && request.method === 'GET' && pathname === '/') {
      return new Response(loginPage,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'}});
    }
    if (!owner && pathname === '/oauth/callback') return Response.redirect(origin+'/',303);
    if (!owner && !['/style.css','/login.js','/jobs/scan'].includes(pathname)) {
      return Response.json({error:'Přihlaste se do Salda.'},{status:401,headers:{'Cache-Control':'no-store'}});
    }
    return owner;
  };
}
