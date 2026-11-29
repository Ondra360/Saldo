const sessionCookie = '__Host-saldo_session';
function accountCookie(token, seconds) {
  return {'Set-Cookie': sessionCookie + '=' + encodeURIComponent(token) + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + seconds};
}
async function supabaseRequest(env, path, options = {}) {
  check(env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY, 'Přihlášení čeká na nastavení projektu Supabase.', 503);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const endpoint = new URL('/auth/v1/' + path, env.SUPABASE_URL);
    const response = await fetch(endpoint.href, {
      ...options, redirect:'manual', signal:controller.signal,
      headers: {apikey: env.SUPABASE_PUBLISHABLE_KEY, 'Content-Type':'application/json', ...options.headers}
    });
    if (!response.headers.get('content-type')?.includes('application/json')) {
      console.error('Supabase Auth returned HTTP', response.status, 'without JSON');
      throw new AppError('Supabase momentálně neodpovídá. Zkuste to za chvíli.',503);
    }
    return response;
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Supabase Auth connection failed', error.name, String(error.message).replace(/https?:\/\/\S+/g,'[endpoint]').slice(0,160));
    throw new AppError('Spojení se Supabase se nezdařilo. Zkuste to za chvíli.',503);
  } finally { clearTimeout(timer); }
}
async function hostedOwner(req, env) {
  const cookie = (req.headers.get('cookie') || '').split(';').map(s => s.trim()).find(s => s.startsWith(sessionCookie + '='));
  if (!cookie) return null;
  const token = cookie.slice(sessionCookie.length + 1);
  if (!/^[A-Za-z0-9._-]{1,8192}$/.test(token)) return null;
  const result = await supabaseRequest(env, 'user', {headers:{Authorization:'Bearer ' + token}});
  if ([401,403].includes(result.status)) return null;
  check(result.ok, 'Ověření účtu je dočasně nedostupné.', 503);
  const user = await result.json();
  return user.email_confirmed_at && user.id ? 'supabase:' + new URL(env.SUPABASE_URL).origin + ':' + user.id : null;
}
async function hostedAccount(req, env, url) {
  check(req.method === 'POST' && req.headers.get('origin') === url.origin && req.headers.get('content-type')?.startsWith('application/json'), 'Neplatný požadavek.', 403);
  const reply = (message, status, headers = {}) => Response.json({message}, {status, headers:{'Cache-Control':'no-store', ...headers}});
  if (url.pathname === '/account/logout') return reply('Odhlášeno.', 200, accountCookie('', 0));
  return registration(req, (path, options) => supabaseRequest(env, path, options), data =>
    reply('Přihlášeno.',200,accountCookie(data.access_token,Math.min(3600,Math.floor(data.expires_in)))));
}
