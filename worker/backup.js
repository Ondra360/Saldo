const backupTables = {
  contacts: 'id identity name details version',
  suppliers: 'id name details version is_default',
  invoices: 'id number vs customer amount issued due description paid revision created document contact_id received',
  findings: 'id source sender subject received facts status reason score invoice created',
  history: 'id invoice finding kind previous current reason score created reversed payment_amount payment_date'
};
const backupLimit = 12 * 1024 * 1024;
const backupEncoder = new TextEncoder();

async function backupKey(env) {
  const secret = env.BACKUP_KEY || env.TOKEN_KEY;
  check(secret, 'Správce musí nastavit klíč pro ověření záloh.', 503);
  return crypto.subtle.importKey('raw', bytes64(secret), {name:'HMAC',hash:'SHA-256'}, false, ['sign','verify']);
}
function backupBytes(owner, content) {
  return backupEncoder.encode(JSON.stringify(['saldo-account-backup-v1', owner, content]));
}
async function exportBackup(env, owner) {
  const tables = Object.entries(backupTables);
  const queries = tables.map(([table, names]) => sql(env.DB,
    'SELECT ' + names.split(' ').join(',') + ' FROM ' + table + ' WHERE owner=? ORDER BY id', owner));
  queries.push(sql(env.DB, 'SELECT settings FROM profile WHERE owner=?', owner));
  const rows = await env.DB.batch(queries);
  const records = Object.fromEntries(tables.map(([table], i) => [table, rows[i].results]));
  const content = {exportedAt:iso(), settings:JSON.parse(rows.at(-1).results[0]?.settings || '{}'), records};
  const signature = await crypto.subtle.sign('HMAC', await backupKey(env), backupBytes(owner,content));
  const file = JSON.stringify({format:'saldo-backup',version:1,content,signature:web64(new Uint8Array(signature))});
  check(backupEncoder.encode(file).length <= backupLimit, 'Data překračují velikost podporované zálohy (12 MB).',413);
  return new Response(file,{headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store',
    'Content-Disposition':'attachment; filename="Saldo-' + day() + '.json"','X-Content-Type-Options':'nosniff'}});
}
async function openBackup(env, owner, file) {
  check(file.format === 'saldo-backup' && file.version === 1 && file.content && /^[A-Za-z0-9_-]{43}$/.test(file.signature),
    'Vyberte soubor JSON vytvořený exportem ze Salda.');
  const valid = await crypto.subtle.verify('HMAC', await backupKey(env), bytes64(file.signature), backupBytes(owner,file.content));
  check(valid, 'Záloha patří jinému účtu, byla upravena nebo pochází z instalace s jiným klíčem.');
  return file.content;
}
async function importBackup(env, owner, file, preview) {
  const content = await openBackup(env, owner, file);
  const counts = Object.fromEntries(Object.keys(backupTables).map(t => [t, content.records[t].length]));
  if (preview) return {counts,exportedAt:content.exportedAt};
  const ops = [];
  for (const [table, names] of Object.entries(backupTables)) {
    const columns = names.split(' ');
    ops.push(sql(env.DB,'DELETE FROM ' + table + ' WHERE owner=?',owner));
    const insert = 'INSERT INTO ' + table + '(owner,' + columns.join(',') + ') SELECT ?,' +
      columns.map(c => "json_extract(value,'$." + c + "')").join(',') + ' FROM json_each(?)';
    let chunk = [], bytes = 0;
    for (const record of content.records[table]) {
      const row = JSON.stringify(record), size = backupEncoder.encode(row).length + 1;
      if (chunk.length && bytes + size > 64000) {
        ops.push(sql(env.DB,insert,owner,'[' + chunk.join(',') + ']'));
        chunk = []; bytes = 0;
      }
      chunk.push(row); bytes += size;
    }
    if (chunk.length) ops.push(sql(env.DB,insert,owner,'[' + chunk.join(',') + ']'));
  }
  ops.push(sql(env.DB,'INSERT INTO profile(owner,settings) VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET settings=excluded.settings,cursor=NULL,scan_until=0,scan_id=NULL,last_scan=NULL,scan_error=NULL',owner,JSON.stringify(content.settings)));
  await env.DB.batch(ops);
  return {counts};
}
