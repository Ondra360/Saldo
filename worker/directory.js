const contactKeys = ['ico','dic','street','city','zip','country','email','note'];
function normalizedContact(body) {
  const name = clean(body.name);
  check(name, 'Vyplňte název nebo jméno odběratele.');
  const details = Object.fromEntries(contactKeys.map(key => [key, clean(body[key], key === 'note' ? 600 : 180)]));
  const identity = details.ico ? 'ico:' + (details.country || 'Česko').toLowerCase().replace(/^(česká republika|czechia|cz)$/, 'česko') + ':' + details.ico.toUpperCase()
    : 'name:' + name.toLowerCase() + [details.street, details.city, details.email].filter(Boolean).map(v => '|' + v.toLowerCase()).join('');
  return { name, identity, details: JSON.stringify(details) };
}
async function contactForInvoice(db, owner, b) {
  const given = b.buyer || {};
  const record = normalizedContact({ ...given, name:b.customer, note:given.note || (!b.buyer ? b.document?.buyerDetails : '') });
  const existing = given.id ? await sql(db,'SELECT * FROM contacts WHERE owner=? AND id=?',owner,given.id).first() :
    await sql(db,'SELECT * FROM contacts WHERE owner=? AND identity=?',owner,record.identity).first();
  check(!given.id || existing, 'Kontakt už není v adresáři. Vyberte jej znovu.',409);
  check(!given.id || !given.version || given.version===existing.version,'Odběratel byl změněn. Vyberte ho znovu.',409);
  const modified=existing && b.buyer && (record.name!==existing.name || contactKeys.some(k=>(JSON.parse(existing.details)[k]||'')!==(JSON.parse(record.details)[k]||'')));
  return { ...record, id:existing?.id || uid(), exists:!!existing, version:existing?.version, modified };
}
async function changeContact(db, owner, body, remove) {
  if (remove) {
    const r = await sql(db,'DELETE FROM contacts WHERE owner=? AND id=? AND version=?',owner,body.id,body.version).run();
    check(r.meta.changes,'Kontakt se změnil. Obnovte adresář.',409);
    return;
  }
  const c = normalizedContact(body);
  const id = body.id || uid();
  const stmt = body.id ? sql(db,'UPDATE OR IGNORE contacts SET name=?,details=?,identity=?,version=? WHERE owner=? AND id=? AND version=?',c.name,c.details,c.identity,uid(),owner,id,body.version) :
    sql(db,'INSERT OR IGNORE INTO contacts(id,owner,identity,name,details,version) VALUES(?,?,?,?,?,?)',id,owner,c.identity,c.name,c.details,uid());
  check((await stmt.run()).meta.changes,'Stejný kontakt už existuje nebo jej mezitím někdo změnil.',409);
  return id;
}
async function aresSearch(query) {
  const term = clean(query,180);
  if (term.length < 3 || (/^\d+$/.test(term) && term.length !== 8)) return [];
  const base = 'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty';
  const byIco = /^\d{8}$/.test(term);
  try {
    const response = await fetch(byIco ? base + '/' + term : base + '/vyhledat', {
      method: byIco ? 'GET' : 'POST', headers:{'Accept':'application/json','Content-Type':'application/json'},
      body:byIco ? undefined : JSON.stringify({obchodniJmeno:term,start:0,pocet:8}),signal:AbortSignal.timeout(5500)
    });
    if (response.status === 404) return [];
    if (!response.ok) throw Error();
    const result = await response.json();
    return (byIco ? [result] : result.ekonomickeSubjekty).filter(r => r.ico && r.obchodniJmeno).map(r => {
      const a = r.sidlo || {};
      const number = [a.cisloDomovni, String(a.cisloOrientacni || '') + (a.cisloOrientacniPismeno || '')].filter(Boolean).join('/');
      return {name:r.obchodniJmeno,ico:r.ico,dic:r.dic || '',street:[a.nazevUlice || a.nazevCastiObce,number].filter(Boolean).join(' '),city:a.nazevObce || '',zip:String(a.psc || a.pscTxt || ''),country:a.nazevStatu || '',note:a.textovaAdresa && !a.nazevObce ? a.textovaAdresa : ''};
    });
  } catch { throw new AppError('ARES nyní neodpovídá. Můžete vybrat uložený kontakt nebo vyplnit údaje ručně.',503); }
}
