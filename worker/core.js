const iso = () => new Date().toISOString();
const uid = () => crypto.randomUUID();
const day = (date = new Date()) => new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Prague'
}).format(date);
const validDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const defaults = {
  interval: 60,
  auto: false,
  review: true,
  notify: true,
  folders: ['INBOX'],
  scanSent: true,
  senders: [],
  trusted: [],
  model: false
};
class AppError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
function check(ok, msg, status) {
  if (!ok) throw new AppError(msg, status);
}
function clean(v, max = 180) {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}
function fold(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
function sql(db, q, ...args) {
  return db.prepare(q).bind(...args);
}
const all = async stmt => (await stmt.all()).results;
async function profile(db, o) {
  await sql(db, 'INSERT OR IGNORE INTO profile(owner) VALUES(?)', o).run();
  return sql(db, 'SELECT * FROM profile WHERE owner=?', o).first();
}
function settings(p) {
  return {
    ...defaults,
    ...JSON.parse(p.settings)
  };
}
function confi(env) {
  return !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.TOKEN_KEY);
}
function verifySettings(body) {
  const interval = Number(body.interval);
  check([0, 15, 30, 60, 180, 1440].includes(interval), 'Neplatný interval.');
  const list = v => [...new Set((Array.isArray(v) ? v : []).map(x => clean(x, 200)).filter(Boolean))];
  const folders = list(body.folders),
    senders = list(body.senders).map(x => x.toLowerCase()),
    trusted = list(body.trusted).map(x => x.toLowerCase());
  check(folders.length > 0 && folders.length <= 10 && folders.every(x => /^[\w-]+$/.test(x)), 'Vyberte alespoň jednu složku.');
  check(senders.length + trusted.length <= 100 && [...senders, ...trusted].every(x => /^[\w.+%-]+@[\w.-]+\.[a-z]{2,}$/i.test(x)), 'Zadejte platné e-mailové adresy.');
  return {
    interval,
    folders,
    senders,
    trusted,
    ...Object.fromEntries(['auto', 'review', 'notify', 'model', 'scanSent'].map(k => [k, body[k] === true]))
  };
}
function invoiceDocument(input, amount) {
  if (!input) return null;
  check(typeof input === 'object' && Array.isArray(input.items) && input.items.length <= 50, 'Zkontrolujte položky faktury (nejvýše 50).');
  const doc = { version: uid() };
  for (const key of ['supplier', 'sellerDetails', 'buyerDetails', 'account', 'method', 'constant', 'order', 'issuer', 'register', 'tags', 'intro', 'footer']) {
    doc[key] = clean(input[key], 600);
  }
  doc.kind = ['invoice','advance','settlement'].includes(input.kind) ? input.kind : 'invoice';
  doc.taxDate = clean(input.taxDate, 10);
  check(!doc.taxDate || validDay(doc.taxDate), 'Zkontrolujte datum zdanitelného plnění.');
  check(!doc.account || invoiceIban(doc.account), 'Zadejte české číslo účtu s kódem banky nebo platný český IBAN.');
  doc.taxDocument = input.taxDocument === true;
  doc.round = input.round === true;
  doc.items = input.items.map(item => {
    check(item && typeof item === 'object', 'Neplatná položka.');
    const { quantity, price, discount, rate } = item;
    const label = clean(item.label, 200);
    check(label && Number.isFinite(quantity) && quantity > 0 && quantity <= 9999999 &&
      quantity === Number(quantity.toFixed(3)) && Number.isSafeInteger(price) && price >= 0 && price <= 999999999999 &&
      Number.isFinite(discount) && discount >= 0 && discount <= 100 && discount === Number(discount.toFixed(2)) &&
      (rate === null || (Number.isInteger(rate) && rate >= 0 && rate <= 100)), 'Zkontrolujte množství, cenu, slevu a sazbu DPH u položky.');
    return { label, quantity, unit: clean(item.unit, 12), price, discount, rate };
  });
  check(!doc.items.length || invoiceSum(doc.items, doc.round).total === amount, 'Součet položek musí odpovídat evidované částce faktury.');
  return JSON.stringify(doc);
}
async function saveInvoiceDocument(db, o, b) {
  const row = await sql(db, 'SELECT amount,document FROM invoices WHERE owner=? AND id=?', o, b.id).first();
  check(row, 'Faktura nebyla nalezena.', 404);
  check((JSON.parse(row.document)?.version ?? null) === b.version, 'Faktura se mezitím změnila. Obnovte její detail.', 409);
  check(b.document, 'Chybí údaje dokladu.');
  const value = invoiceDocument(b.document, row.amount);
  const result = await sql(db, 'UPDATE invoices SET document=? WHERE owner=? AND id=? AND document IS ?', value, o, b.id, row.document).run();
  check(result.meta.changes, 'Faktura se mezitím změnila. Obnovte její detail.', 409);
}
async function addInvoice(db, o, b) {
  const n = clean(b.number, 60),
    vs = clean(b.vs, 10),
    customer = clean(b.customer),
    description = clean(b.description, 2000);
  check(n && customer && /^\d{0,10}$/.test(vs), 'Vyplňte číslo faktury, odběratele a platný variabilní symbol.');
  const amount = Number(b.amount);
  check(Number.isSafeInteger(amount) && amount > 0 && amount <= 999999999999, 'Zadejte kladnou částku v Kč.');
  check(validDay(b.issued) && validDay(b.due) && b.due >= b.issued, 'Zkontrolujte datum vystavení a splatnosti.');
  const id = uid();
  const doc = invoiceDocument(b.document, amount);
  const contact = await contactForInvoice(db,o,b);
  const ops = [];
  if (!contact.exists) ops.push(sql(db,'INSERT OR IGNORE INTO contacts(id,owner,identity,name,details,version) SELECT ?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM invoices WHERE owner=? AND number=?)',contact.id,o,contact.identity,contact.name,contact.details,uid(),o,n));
  let expectedVersion=contact.version;
  if(contact.modified) {
    expectedVersion=uid();
    ops.push(sql(db,'UPDATE OR IGNORE contacts SET identity=?,name=?,details=?,version=? WHERE owner=? AND id=? AND version=? AND NOT EXISTS(SELECT 1 FROM invoices WHERE owner=? AND number=?)',contact.identity,contact.name,contact.details,expectedVersion,o,contact.id,contact.version,o,n));
  }
  const contactCondition = contact.exists ? 'id=? AND version=?' : 'identity=?';
  ops.push(sql(db,'INSERT OR IGNORE INTO invoices(id,owner,number,vs,customer,amount,issued,due,description,revision,created,document,contact_id) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,id FROM contacts WHERE owner=? AND '+contactCondition,id,o,n,vs,customer,amount,b.issued,b.due,description,uid(),iso(),doc,o,...(contact.exists ? [contact.id,expectedVersion] : [contact.identity])));
  const r = (await db.batch(ops)).at(-1);
  check(r.meta.changes, 'Číslo faktury už existuje nebo nastal konflikt v údajích odběratele. Obnovte formulář.', 409);
  return id;
}
async function settle(db, o, invoiceId, paid, f, automatic = false, guard = null, requestedAmount = null, requestId = null) {
  check(validDay(paid) && paid <= day(), 'Zadejte platné datum přijaté platby.');
  const inv = await sql(db, 'SELECT * FROM invoices WHERE id=? AND owner=?', invoiceId, o).first();
  if (requestId) {
    check(typeof requestId === 'string' && /^[a-f0-9-]{36}$/i.test(requestId),'Neplatný identifikátor platby.');
    const prior = await sql(db,'SELECT * FROM history WHERE owner=? AND id=?',o,requestId).first();
    if (prior) {
      check(prior.invoice === invoiceId && prior.payment_date === paid && prior.payment_amount === requestedAmount && prior.finding === (f?.id ?? null),'Identifikátor platby byl již použit.',409);
      return;
    }
  }
  check(inv && !inv.paid, 'Faktura již byla uhrazena nebo není dostupná.', 409);
  if (f) check(['review', 'unmatched', 'suspicious', 'ready'].includes(f.status), 'Nález už byl zpracován.', 409);
  const remaining = inv.amount - inv.received;
  const amount = requestedAmount ?? remaining;
  check(Number.isSafeInteger(amount) && amount > 0 && amount <= remaining,'Úhrada musí být kladná a nesmí převyšovat zbývající částku.');
  if (automatic) check(JSON.parse(f.facts).amount === remaining,'Zůstatek se změnil. Zkontrolujte platbu ručně.',409);
  const latest = await sql(db,'SELECT MAX(payment_date) AS date FROM history WHERE owner=? AND invoice=? AND reversed IS NULL AND payment_amount IS NOT NULL',o,inv.id).first();
  const settledOn = amount === remaining ? (latest.date > paid ? latest.date : paid) : null;
  const rev = requestId || uid(),
    now = iso(),
    kind = automatic ? 'auto' : f ? 'confirmed' : 'manual',
    reason = automatic ? f.reason : f ? 'Ruční potvrzení po kontrole dokladu.' : 'Úhradu zadal uživatel.';
  let query = 'UPDATE invoices SET paid=?,revision=?,received=received+? WHERE owner=? AND id=? AND revision=? AND paid IS NULL';
  const args = [settledOn, rev, amount, o, inv.id, inv.revision];
  if (f) {
    query += ' AND EXISTS(SELECT 1 FROM findings WHERE owner=? AND id=? AND status=?)';
    args.push(o, f.id, f.status);
  }
  if (guard) {
    query += ' AND EXISTS(SELECT 1 FROM profile WHERE owner=? AND scan_id=? AND token IS NOT NULL AND settings=?)';
    args.push(o, guard.scan_id, guard.settings);
  }
  const ops = [sql(db, query, ...args), sql(db, 'INSERT INTO history(id,owner,invoice,finding,kind,previous,current,reason,score,created,payment_amount,payment_date) SELECT ?,?,?,?,?,NULL,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM invoices WHERE id=? AND revision=?)', rev, o, inv.id, f?.id ?? null, kind, settledOn, reason, f?.score ?? null, now, amount, paid, inv.id, rev)];
  if (f) ops.push(sql(db, 'UPDATE findings SET status=?,invoice=? WHERE owner=? AND id=? AND EXISTS(SELECT 1 FROM history WHERE id=?)', automatic ? 'auto' : 'confirmed', inv.id, o, f.id, rev));
  const result = await db.batch(ops);
  check(result[0].meta.changes, 'Záznam se mezitím změnil. Obnovte přehled.', 409);
}
async function undo(db, o, id) {
  const h = await sql(db, 'SELECT * FROM history WHERE id=? AND owner=?', id, o).first();
  check(h && !h.reversed && h.kind !== 'undo', 'Změnu již nelze vrátit.', 409);
  const rev = uid(),
    now = iso(),
    ops = [sql(db, 'UPDATE invoices SET paid=?,revision=?,received=received-? WHERE id=? AND owner=? AND revision=?', h.previous, rev, h.payment_amount || 0, h.invoice, o, h.id), sql(db, 'UPDATE history SET reversed=? WHERE owner=? AND id=? AND EXISTS(SELECT 1 FROM invoices WHERE id=? AND revision=?)', rev, o, id, h.invoice, rev), sql(db, "INSERT INTO history(id,owner,invoice,finding,kind,previous,current,reason,score,created) SELECT ?,owner,invoice,finding,'undo',current,previous,'Uživatel vrátil změnu.',score,? FROM history WHERE id=? AND reversed=?", rev, now, id, rev)];
  if (h.finding) ops.push(sql(db, "UPDATE findings SET status='review',reason='Původní přiřazení bylo vráceno uživatelem.' WHERE owner=? AND id=? AND EXISTS(SELECT 1 FROM history WHERE id=?)", o, h.finding, rev));
  const r = await db.batch(ops);
  check(r[0].meta.changes, 'Faktura se od této změny upravila.', 409);
}
async function linkDocument(db, o, findingId, invoiceId) {
  check(typeof findingId === 'string' && typeof invoiceId === 'string', 'Neplatné přiřazení dokladu.');
  const finding = await sql(db, 'SELECT facts FROM findings WHERE owner=? AND id=?', o, findingId).first();
  const invoice = await sql(db, 'SELECT id FROM invoices WHERE owner=? AND id=?', o, invoiceId).first();
  check(finding && invoice, 'Doklad nebo faktura nebyly nalezeny.', 404);
  const facts = JSON.parse(finding.facts);
  check(facts.kind === 'invoice' || facts.kind === 'sent-invoice' || facts.hasInvoiceAttachment === true, 'Tento e-mail neobsahuje rozpoznanou fakturu.', 409);
  const updated = await sql(db, "UPDATE findings SET invoice=?,status='document',reason='Faktura v příloze byla ručně přiřazena k evidované faktuře.' WHERE owner=? AND id=?", invoiceId, o, findingId).run();
  check(updated.meta.changes, 'Doklad se nepodařilo přiřadit.', 409);
}
async function snapshot(env, o) {
  const p = await profile(env.DB, o);
  const [invoices, findings, history] = await Promise.all(['SELECT * FROM invoices WHERE owner=? ORDER BY created DESC', 'SELECT * FROM findings WHERE owner=? ORDER BY created DESC', 'SELECT * FROM history WHERE owner=? ORDER BY created DESC'].map(q => all(sql(env.DB, q, o))));
  for (const row of [...invoices, ...findings, ...history]) delete row.owner;
  for (const row of findings) row.facts = JSON.parse(row.facts);
  const grouped = new Map();
  for (const h of history) if (h.payment_amount && !h.reversed) {
    if (!grouped.has(h.invoice)) grouped.set(h.invoice,[]);
    grouped.get(h.invoice).push({amount:h.payment_amount,date:h.payment_date});
  }
  for (const row of invoices) {
    row.document = JSON.parse(row.document);
    row.payments = grouped.get(row.id) || (row.paid ? [{date:row.paid,amount:row.amount}] : []);
    row.sent = findings.filter(f => f.invoice === row.id && f.facts.kind === 'sent-invoice').sort((a, b) => b.received.localeCompare(a.received))[0]?.received || null;
    row.mailDocuments = findings.filter(f => f.invoice === row.id && (f.facts.kind === 'invoice' || f.facts.kind === 'sent-invoice' || f.facts.hasInvoiceAttachment)).flatMap(f => {
      const files = Array.isArray(f.facts.files) ? f.facts.files : (f.facts.attachments || []).map(name => ({ name }));
      return files.map((file, index) => ({ finding: f.id, attachment: index, name: file.name, invoice: file.invoice === true || /\.pdf$/i.test(file.name || '') })).filter(file => file.invoice);
    });
  }
  const contacts = (await all(sql(env.DB,'SELECT id,name,details,version FROM contacts WHERE owner=? ORDER BY name',o))).map(c => ({...JSON.parse(c.details),id:c.id,name:c.name,version:c.version}));
  const suppliers = (await all(sql(env.DB,'SELECT id,name,details,version,is_default FROM suppliers WHERE owner=? ORDER BY is_default DESC,name',o))).map(s => ({...JSON.parse(s.details),id:s.id,name:s.name,version:s.version,default:!!s.is_default}));
  return {
    invoices,
    findings,
    contacts,
    suppliers,
    defaultSupplier: suppliers.find(s => s.default) || null,
    history,
    today: day(),
    accountsEnabled: env.localIdentity !== true || env.accountsEnabled === true,
    settings: settings(p),
    email: p.email,
    last: p.last_scan,
    error: p.scan_error,
    configured: confi(env),
    ai: !!env.OPENAI_API_KEY
  };
}
