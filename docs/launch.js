try {
  const response = await fetch('./server.json', {cache:'no-store'});
  if (!response.ok) throw Error();
  const url = new URL((await response.json()).url);
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.workers.dev') || url.username || url.password || url.port) throw Error();
  url.hash = location.hash;
  document.querySelector('#status').textContent = 'Otevírám fakturační aplikaci…';
  const link = document.querySelector('#launch');
  link.href = url.href;
  link.hidden = false;
  location.replace(url);
} catch {
  document.querySelector('#status').textContent = 'Server pro přihlášení a faktury zatím čeká na nasazení.';
}
