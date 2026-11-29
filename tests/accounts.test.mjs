import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localAccounts } from '../scripts/accounts.mjs';

test('Účty lze pro místní pracovní prostor vypnout', () => {
  assert.equal(localAccounts({ACCOUNTS_ENABLED:'false',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'example'}),null);
});

test('Registrace, přihlášení a oddělené účty při návratu z Gmailu', async () => {
  const origin = 'http://127.0.0.1:4173';
  const handle = localAccounts({SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'example'},async (url,init) => {
    const {email,password} = JSON.parse(init.body);
    if (url.includes('/signup?')) return Response.json({id:'pending'});
    assert.match(url,/grant_type=password/);
    if (password !== 'correct') return new Response(null,{status:400});
    return Response.json({access_token:'verified',user:{id:email,email_confirmed_at:'2026-01-01'},expires_in:3600});
  });
  const post = (path,email,password,cookie='') => handle(new Request(origin+path,{method:'POST',
    headers:{origin,'content-type':'application/json',cookie},body:JSON.stringify({email,password})}));
  const access = (path,cookie='') => handle(new Request(origin+path,{headers:{cookie,'oai-authenticated-user-id':'local-owner'}}));
  assert.equal((await access('/api/state')).status,401);
  assert.match(await (await access('/')).text(),/Vytvořit účet/);
  assert.equal((await post('/account/signup','one','correct')).headers.has('set-cookie'),false);
  assert.equal((await post('/account/login','one','wrong')).headers.has('set-cookie'),false);
  const cookie = async email => (await post('/account/login',email,'correct')).headers.get('set-cookie').split(';')[0];
  const first = await cookie('one'), second = await cookie('two');
  assert.notEqual(await access('/api/state',first),await access('/api/state',second));
  assert.equal(await access('/oauth/callback',first),await access('/api/state',first));
  await post('/account/logout','','',first);
  assert.equal((await access('/api/state',first)).status,401);
});

test('Registrace vrátí konkrétní chybu Supabase', async () => {
  const origin = 'http://127.0.0.1:4173';
  const handle = localAccounts({SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'example'}, async () =>
    Response.json({code:'email_address_not_authorized'},{status:400}));
  const response = await handle(new Request(origin+'/account/signup',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({email:'user@example.com',password:'secure-pass'})}));
  assert.match((await response.json()).message,/vlastní SMTP/);
});
