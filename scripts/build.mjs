import { readFile, writeFile, mkdir } from 'node:fs/promises';
const read = name => readFile(name, 'utf8');
await mkdir('dist/server', {
  recursive: true
});
const assets = {};
const invoiceMath = await read('shared/invoice.js');
for (const [path, file, type] of [['/', 'index.html', 'text/html'], ['/style.css', 'style.css', 'text/css'], ['/app.js', 'app.js', 'text/javascript']]) {
  const content = file === 'app.js' ? [invoiceMath, ...await Promise.all(['vendor/qrcode', 'app', 'suppliers', 'invoice', 'directory', 'statistics', 'pages', 'events'].map(name => read('web/' + name + '.js')))].join('\n') : await read('web/' + file);
  assets[path] = [type, file === 'style.css' ? content + '\n' + await read('web/invoice.css') + '\n' + await read('web/finance.css') : content];
}
const modules = await Promise.all(['core', 'directory', 'suppliers', 'reporting', 'gmail', 'backup', 'assistant', 'index'].map(n => read('worker/' + n + '.js')));
const login = await read('web/login.html');
assets['/login.js'] = ['text/javascript', await read('web/login.js')];
const auth = (await read('shared/registration.mjs')).replace('export async function registration', 'async function registration') + '\n' + await read('worker/accounts.js');
await writeFile('dist/server/index.js', 'const assets=' + JSON.stringify(assets) + ';\nconst loginHtml=' + JSON.stringify(login) + ';\n' + auth + '\n' + invoiceMath + '\n' + modules.join('\n'));
