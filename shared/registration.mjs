// Shared by the hosted Worker and the local Saldo server.
export async function registration(request, send, startSession) {
  const {pathname, origin} = new URL(request.url);
  const action = pathname.slice('/account/'.length);
  const reply = (message, status = 200, next) => Response.json({message, next}, {status, headers:{'Cache-Control':'no-store'}});
  if (!['signup','login','verify','resend'].includes(action)) return reply('Neznámá akce.',404);
  const fields = await request.json().catch(() => null);
  const email = typeof fields?.email === 'string' ? fields.email.trim() : '';
  if (!email || email.length > 320) return reply('Vyplňte platnou e-mailovou adresu.',400);
  let path, body;
  if (action === 'verify') {
    const token = fields.token;
    if (typeof token !== 'string' || !/^\d{6,10}$/.test(token)) return reply('Zadejte číselný kód z e-mailu.',400);
    path = 'verify';
    body = {email, token, type:'email'};
  } else if (action === 'resend') {
    path = 'resend';
    body = {email, type:'signup'};
  } else {
    if (typeof fields.password !== 'string' || !fields.password || fields.password.length > 4096) return reply('Vyplňte heslo.',400);
    path = action === 'login' ? 'token?grant_type=password' : 'signup?redirect_to=' + encodeURIComponent(origin + '/');
    body = {email, password:fields.password};
  }
  const result = await send(path, {method:'POST', body:JSON.stringify(body)});
  const data = await result.json().catch(() => ({}));
  if (!result.ok) {
    const code = data.error_code || data.code;
    if (action === 'signup' && email.toLowerCase().endsWith('@gamil.com') && result.status === 400)
      return reply('Zkontrolujte konec e-mailové adresy. Mysleli jste @gmail.com?',400);
    const messages = {
      weak_password:'Heslo nesplňuje pravidla Supabase. Zvolte delší heslo s různými znaky.',
      email_address_invalid:'Zkontrolujte e-mailovou adresu.',
      email_address_not_authorized:'Supabase nepovolil doručení na tuto adresu. Správce Salda musí nastavit vlastní SMTP.',
      signup_disabled:'Registrace je v projektu Supabase vypnutá.',
      user_already_exists:'Účet už existuje. Přihlaste se svým heslem.',
      email_exists:'Účet už existuje. Přihlaste se svým heslem.',
      email_not_confirmed:'Účet čeká na ověření. Zadejte kód nebo si vyžádejte nový.',
      otp_expired:'Kód je neplatný nebo vypršel. Zkontrolujte poslední e-mail nebo si pošlete nový kód.',
      invalid_credentials:'Zkontrolujte e-mail a heslo.',
      over_email_send_rate_limit:'Supabase dočasně omezil odesílání e-mailů. Zkuste to později.',
      over_request_rate_limit:'Příliš mnoho pokusů. Zkuste to později.',
      validation_failed:'Zkontrolujte zadané údaje.'
    };
    const reason = typeof code === 'string' && /^[a-z_]{1,64}$/.test(code) ? code : 'HTTP ' + result.status;
    const fallback = result.status === 429 ? 'Příliš mnoho pokusů. Zkuste to později.' : 'Supabase požadavek odmítl (' + reason + ').';
    return reply(messages[code] || fallback,result.status,code === 'email_not_confirmed' ? 'verify' : undefined);
  }
  if (action === 'signup' || action === 'resend') {
    if (data.access_token) return reply('Správce musí v Supabase zapnout potvrzení e-mailu.',503);
    return reply('Zadejte kód z posledního ověřovacího e-mailu.',200,'verify');
  }
  if (!data.user?.id || !data.user.email_confirmed_at || !data.access_token || !(data.expires_in > 0)) return reply('Přihlášení vyžaduje ověřený e-mail.',401);
  return startSession(data);
}
