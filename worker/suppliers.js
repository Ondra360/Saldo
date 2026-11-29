const supplierKeys = ['address','ico','dic','email','phone','account','method','constant','issuer','register'];
function normalizedSupplier(body) {
  const name = clean(body.name);
  check(name, 'Vyplňte název dodavatele.');
  const details = Object.fromEntries(supplierKeys.map(key => [key, clean(body[key], key === 'address' || key === 'register' ? 600 : 180)]));
  details.taxDocument = body.taxDocument === true;
  details.method = details.method || 'Převodem';
  check(['Převodem','Hotově','Kartou'].includes(details.method), 'Zvolte platný způsob úhrady.');
  check(!details.ico || /^\d{8}$/.test(details.ico), 'IČO musí mít osm číslic.');
  check(!details.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email), 'Zkontrolujte e-mail dodavatele.');
  check(!details.account || invoiceIban(details.account), 'Zadejte české číslo účtu s kódem banky nebo platný český IBAN.');
  return { name, details: JSON.stringify(details) };
}
async function changeSupplier(db, owner, body, remove) {
  if (remove) {
    const result = await sql(db,'DELETE FROM suppliers WHERE owner=? AND id=? AND version=?',owner,body.id,body.version).run();
    check(result.meta.changes, 'Dodavatel se změnil. Obnovte nastavení.',409);
    return;
  }
  const value = normalizedSupplier(body);
  const current = body.id ? await sql(db,'SELECT * FROM suppliers WHERE owner=? AND id=?',owner,body.id).first() : null;
  check(!body.id || current, 'Dodavatel už není v seznamu. Obnovte nastavení.',409);
  check(!body.id || body.version === current.version, 'Dodavatel se změnil. Obnovte nastavení.',409);
  const id = current?.id || uid(), isDefault = body.default === true ? 1 : (current?.is_default || 0), version = uid();
  const ops = [];
  if (isDefault) ops.push(sql(db,'UPDATE suppliers SET is_default=0 WHERE owner=? AND is_default=1',owner));
  ops.push(current
    ? sql(db,'UPDATE OR IGNORE suppliers SET name=?,details=?,version=?,is_default=? WHERE owner=? AND id=? AND version=?',value.name,value.details,version,isDefault,owner,id,current.version)
    : sql(db,'INSERT OR IGNORE INTO suppliers(id,owner,name,details,version,is_default) VALUES(?,?,?,?,?,?)',id,owner,value.name,value.details,version,isDefault));
  const result = await db.batch(ops);
  check(result.at(-1).meta.changes, 'Dodavatel se stejným názvem už existuje nebo se mezitím změnil.',409);
  return id;
}
async function selectDefaultSupplier(db, owner, body) {
  const current = await sql(db,'SELECT * FROM suppliers WHERE owner=? AND id=?',owner,body.id).first();
  check(current && body.version === current.version, 'Dodavatel se změnil. Obnovte nastavení.',409);
  const result = await db.batch([
    sql(db,'UPDATE suppliers SET is_default=0 WHERE owner=? AND is_default=1',owner),
    sql(db,'UPDATE suppliers SET is_default=1 WHERE owner=? AND id=? AND version=?',owner,body.id,body.version)
  ]);
  check(result[1].meta.changes, 'Dodavatele se nepodařilo nastavit jako výchozí.',409);
}
