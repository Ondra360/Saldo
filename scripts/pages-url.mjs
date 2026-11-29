import {writeFile} from 'node:fs/promises';
const url = new URL(process.argv[2]);
if (url.protocol !== 'https:' || !url.hostname.endsWith('.workers.dev') || url.pathname !== '/' ||
    url.search || url.hash || url.port || url.username || url.password) throw Error('Zadejte HTTPS adresu nasazeného Workeru.');
const response = await fetch(new URL('/api/state',url), {redirect:'error'});
if (response.status !== 401 || !(await response.json()).error) throw Error('Na této adrese zatím není připravené Saldo.');
await writeFile(new URL('../docs/server.json',import.meta.url),JSON.stringify({url:url.origin})+'\n');
