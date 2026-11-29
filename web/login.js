const form = document.querySelector('form');
const statusText = form.querySelector('[role=status]');
const toggle = document.getElementById('switch');
const resend = document.getElementById('resend');
const submit = document.getElementById('submit');
const showPassword = document.getElementById('showPassword');
const {email, password, token} = form.elements;
let mode = 'login';
function changeMode(next) {
  mode = next;
  const verify = mode === 'verify', signup = mode === 'signup';
  document.getElementById('heading').textContent = verify ? 'Ověření e-mailu' : signup ? 'Nový účet' : 'Přihlášení';
  document.getElementById('intro').textContent = verify ? 'Opište kód ze zprávy pro ' + email.value + '.' : signup ? 'Na váš e-mail pošleme jednorázový ověřovací kód.' : 'Přihlaste se ke svým fakturám e-mailem a heslem.';
  email.readOnly = verify;
  password.disabled = verify;
  password.parentElement.hidden = showPassword.parentElement.hidden = verify;
  showPassword.checked = false;
  password.type = 'password';
  password.autocomplete = signup ? 'new-password' : 'current-password';
  password.minLength = signup ? 6 : 1;
  password.value = token.value = '';
  document.getElementById('codeField').hidden = token.disabled = resend.hidden = !verify;
  token.required = verify;
  submit.textContent = verify ? 'Ověřit účet' : signup ? 'Vytvořit účet' : 'Přihlásit se';
  toggle.textContent = mode === 'login' ? 'Vytvořit účet' : 'Zpět na přihlášení';
  statusText.textContent = '';
  if (verify) token.focus();
}
toggle.onclick = () => changeMode(mode === 'login' ? 'signup' : 'login');
showPassword.onchange = () => { password.type = showPassword.checked ? 'text' : 'password'; };
const confirmation = new URLSearchParams(location.hash.slice(1));
if (confirmation.has('access_token') || confirmation.has('error')) {
  history.replaceState(null, '', '/');
  statusText.textContent = confirmation.has('error') ? 'Ověřovací odkaz je neplatný nebo vypršel.' : 'E-mail je ověřený. Teď se můžete přihlásit.';
}
async function send(action) {
  if (submit.disabled) return;
  submit.disabled = resend.disabled = toggle.disabled = true;
  statusText.textContent = 'Chvíli prosím…';
  try {
    const fields = {email:email.value.trim()};
    if (action === 'verify') fields.token = token.value.trim();
    if (action === 'login' || action === 'signup') fields.password = password.value;
    const result = await fetch('/account/' + action, {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(fields)
    });
    const data = await result.json();
    if (data.next === 'verify') changeMode('verify');
    else if (result.ok && (action === 'verify' || action === 'login')) return location.replace('/');
    statusText.textContent = data.message || data.error || 'Požadavek se nezdařil.';
  } catch { statusText.textContent = 'Spojení se Saldem se nezdařilo. Zkuste to znovu.'; }
  finally { submit.disabled = resend.disabled = toggle.disabled = false; }
}
form.onsubmit = event => { event.preventDefault(); send(mode); };
resend.onclick = () => send('resend');
