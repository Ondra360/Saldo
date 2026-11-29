import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { localDatabase } from '../scripts/sqlite.mjs';
execFileSync(process.execPath, ['scripts/build.mjs']);
const {
  default: worker
} = await import('../dist/server/index.js');
const origin = 'https://saldo.example';
function setup() {
  const env = {
    localIdentity: true,
    DB: localDatabase(':memory:'),
    GOOGLE_CLIENT_ID: 'test',
    GOOGLE_CLIENT_SECRET: 'test-only',
    TOKEN_KEY: Buffer.alloc(32, 2).toString('base64')
  };
  async function request(path, body, owner = 'user-1', from = origin) {
    const headers = {
      origin: from,
      'Content-Type': 'application/json'
    };
    if (owner !== false) headers['oai-authenticated-user-id'] = owner;
    const r = await worker.fetch(new Request(origin + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    }), env);
    return {
      status: r.status,
      data: r.headers.get('content-type')?.includes('json') ? await r.json() : null,
      location: r.headers.get('location')
    };
  }
  const invoice = (number = '202600124') => request('/api/invoice', {
    number,
    vs: number,
    customer: 'Test odběratel',
    amount: 249000,
    issued: '2026-01-01',
    due: '2026-02-01',
    description: ''
  });
  return {
    env,
    request,
    invoice
  };
}

test('záloha účtu obnoví položky a úhrady, zachová ostatní účty a odmítne změněný soubor', async t => {
  const {env,request,invoice} = setup();
  t.after(() => env.DB.close());
  const item = {quantity:1,price:10000,discount:0,rate:21,label:'Práce'};
  const {data:{id}} = await request('/api/invoice',{number:'A',customer:'Klient',amount:12100,issued:'2026-03-01',due:'2026-03-15',document:{items:[item]}});
  assert.equal((await request('/api/pay',{id,amount:3500,date:'2026-03-06',requestId:crypto.randomUUID()})).status,200);
  const state = async owner => (await request('/api/state',undefined,owner)).data;
  const before = await state();
  env.DB.prepare("UPDATE profile SET token='private-token',email='private-mail' WHERE owner=?").bind('user-1').run();
  const {data:file} = await request('/api/backup');
  assert.ok(!JSON.stringify(file).includes('private-'));
  const preview = await request('/api/backup-preview',file);
  assert.equal(preview.data.counts.invoices,1);
  assert.equal(preview.data.counts.history,1);
  assert.equal((await request('/api/backup-restore',file,'user-2')).status,400);
  const other = await state('user-2');
  assert.equal((await invoice('202600002')).status,201);
  const edited = structuredClone(file);
  edited.content.records.invoices[0].amount = 12;
  assert.equal((await request('/api/backup-restore',edited)).status,400);
  assert.equal((await state()).invoices.length,2);
  for (let attempt=0; attempt<2; attempt++) {
    const restored = await request('/api/backup-restore',file);
    assert.equal(restored.status,200);
    const after = await state();
    assert.deepEqual(after.invoices,before.invoices);
    assert.deepEqual(after.history,before.history);
    assert.deepEqual(after.contacts,before.contacts);
    assert.equal(after.email,'private-mail');
  }
  assert.deepEqual((await state('user-2')).invoices,other.invoices);
});

test('nepřihlášený návštěvník hostované aplikace dostane bezpečné přihlášení', async () => {
  const {env} = setup();
  try {
    const response = await worker.fetch(new Request(origin + '/'));
    assert.equal(response.status, 200);
    assert.match(await response.text(), /Vytvořit účet/);
    const spoof = await worker.fetch(new Request(origin + '/api/state',{headers:{'oai-authenticated-user-id':'user-1'}}),{});
    assert.equal(spoof.status, 401);
  } finally { env.DB.close(); }
});

test('hostovaný účet vyžaduje potvrzení e-mailu a ověřená relace otevře vlastní faktury', async t => {
  const {env} = setup();
  delete env.localIdentity;
  env.SUPABASE_URL = 'https://auth.example';
  env.SUPABASE_PUBLISHABLE_KEY = 'public-test';
  t.after(() => env.DB.close());
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin, env.SUPABASE_URL);
    if (url.pathname.endsWith('/signup')) {
      assert.equal(url.searchParams.get('redirect_to'), origin + '/');
      return Response.json({id:'pending'});
    }
    if (url.pathname.endsWith('/verify')) {
      const {type, token} = JSON.parse(options.body);
      assert.equal(type,'email');
      if (token !== '000123') return Response.json({error_code:'otp_expired'}, {status:403});
      return Response.json({access_token:'session', expires_in:3600, user:{id:'one',email_confirmed_at:'2026-01-01'}});
    }
    if (url.pathname.endsWith('/resend')) {
      assert.deepEqual(JSON.parse(options.body),{email:'new@example.com',type:'signup'});
      return Response.json({});
    }
    if (url.pathname.endsWith('/token')) {
      const {email} = JSON.parse(options.body);
      return Response.json({access_token:'session', expires_in:3600, user:{id:'one',email_confirmed_at:email === 'verified@example.com' ? '2026-01-01' : null}});
    }
    assert.equal(url.pathname, '/auth/v1/user');
    assert.equal(options.headers.Authorization,'Bearer session');
    return Response.json({id:'one', email_confirmed_at:'2026-01-01'});
  });
  const post = (path,email) => worker.fetch(new Request(origin + path,{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({email,password:'example'})}),env);
  assert.equal((await post('/account/signup','new@example.com')).headers.has('set-cookie'), false);
  const verify = token => worker.fetch(new Request(origin + '/account/verify',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({email:'new@example.com',token})}),env);
  const rejected = await verify('111111');
  assert.equal(rejected.status,403);
  assert.equal(rejected.headers.has('set-cookie'),false);
  assert.match((await rejected.json()).message,/neplatný/);
  assert.equal((await (await post('/account/resend','new@example.com')).json()).next,'verify');
  const verified = await verify('000123');
  assert.equal(verified.status,200);
  assert.match(verified.headers.get('set-cookie'),/HttpOnly/);
  assert.equal((await post('/account/login','new@example.com')).status,401);
  const login = await post('/account/login','verified@example.com');
  const cookie = login.headers.get('set-cookie');
  assert.match(cookie,/HttpOnly/);
  const state = await worker.fetch(new Request(origin+'/api/state',{headers:{cookie:cookie.split(';')[0]}}),env);
  assert.equal(state.status,200);
  assert.equal((await state.json()).accountsEnabled,true);
  assert.match((await post('/account/logout','')).headers.get('set-cookie'),/Max-Age=0/);
});

test('splátky přes hranici roku, výběr faktur, zaokrouhlení a vrácení úhrady', async () => {
  const {env,request}=setup();
  const stats=new Function(readFileSync('shared/invoice.js','utf8')+readFileSync('web/statistics.js','utf8')+';return {selectionTotals,compareIncome,periodEvents,reportBuckets}')();
  try {
    const {data:{id}}=await request('/api/invoice',{number:'A',customer:'Klient A',amount:12100,issued:'2025-12-01',due:'2025-12-14',document:{items:[{label:'Služba',quantity:1,price:10000,discount:0,rate:21}]}});
    const first={id,date:'2025-12-20',amount:5000,requestId:crypto.randomUUID()};
    assert.equal((await request('/api/pay',first)).status,200);
    assert.equal((await request('/api/pay',first)).status,200);
    assert.equal((await request('/api/pay',{id,date:'2026-01-08',amount:7101})).status,400);
    const state=async()=>(await request('/api/state')).data;
    let rows=(await state()).invoices;
    assert.equal(rows[0].paid,null);
    assert.deepEqual(stats.selectionTotals(rows),{amount:12100,net:10000,gross:12100,received:5000,open:7100,unknown:0,paid:0,count:1});
    const final=crypto.randomUUID();
    assert.equal((await request('/api/pay',{id,date:'2026-01-08',amount:7100,requestId:final})).status,200);
    rows=(await state()).invoices;
    const cash=stats.compareIncome(stats.periodEvents(rows,'received'),'2025','2026');
    assert.deepEqual(cash.sums,[5000,7100]);assert.equal(cash.diff,2100);assert.equal(cash.percent,42);
    assert.deepEqual(cash.months[11].values,[5000,0]);assert.deepEqual(cash.months[0].values,[0,7100]);
    assert.deepEqual(stats.compareIncome(stats.periodEvents(rows,'issued'),'2025','2026').sums,[12100,0]);
    assert.equal(stats.compareIncome([], '2024','2025').percent,null);
    assert.equal(rows[0].paid,'2026-01-08');
    assert.equal((await request('/api/undo',{id:final})).status,200);
    rows=(await state()).invoices;assert.equal(rows[0].received,5000);assert.equal(rows[0].payments.length,1);
    assert.equal(rows[0].paid,null);
    const rounded=stats.selectionTotals([{...rows[0],amount:12100,document:{items:[{price:10011,rate:21,quantity:1,discount:0}],round:true}}]);
    assert.equal(rounded.net,10011);assert.equal(rounded.gross,12113);assert.equal(rounded.amount,12100);
  }finally{env.DB.close();}
});

test('adresář: opakovaná faktura, izolace, změna kontaktu a zachovaný doklad po smazání',async()=>{
  const {env,request}=setup();
  try{
    const buyer={name:'Ateliér',ico:'00123456',country:'Česko',city:'Brno'};
    const body={customer:buyer.name,amount:90000,issued:'2025-12-01',due:'2026-01-01',buyer,document:{items:[],buyerDetails:'Brno (původní adresa)'}};
    assert.equal((await request('/api/invoice',{...body,number:'1'})).status,201);
    const state=async()=>(await request('/api/state')).data;
    const c=(await state()).contacts[0];assert.equal(c.ico,buyer.ico);
    assert.equal((await request('/api/invoice',{...body,number:'2',buyer:{...c,city:'Praha'}})).status,201);
    let s=await state();assert.equal(s.contacts.length,1);assert.equal(s.contacts[0].city,'Praha');
    assert.equal((await request('/api/contact',{...c,city:'Plzeň'})).status,409);
    assert.equal((await request('/api/state',undefined,'else')).data.contacts.length,0);
    assert.equal((await request('/api/contact-delete',s.contacts[0],'else')).status,409);
    assert.equal((await request('/api/contact-delete',s.contacts[0])).status,200);
    s=await state();assert.equal(s.contacts.length,0);assert.equal(s.invoices.length,2);assert.equal(s.invoices[0].document.buyerDetails,'Brno (původní adresa)');
  }finally{env.DB.close();}
});
test('dodavatelé: výchozí firma, účet a bezpečná změna výchozího dodavatele',async()=>{
  const {env,request}=setup();
  try{
    const first={name:'První firma s.r.o.',ico:'00123456',address:'Praha',account:'19-2000145399/0800',method:'Převodem',default:true};
    const created=await request('/api/supplier',first);assert.equal(created.status,200);
    let state=(await request('/api/state')).data;
    assert.equal(state.defaultSupplier.name,first.name);assert.equal(state.defaultSupplier.account,first.account);
    const second={name:'Druhá firma s.r.o.',ico:'00662381',address:'Brno',account:'123456789/0100',method:'Kartou',default:true};
    assert.equal((await request('/api/supplier',second)).status,200);
    state=(await request('/api/state')).data;assert.equal(state.suppliers.length,2);assert.equal(state.defaultSupplier.name,second.name);
    const selected=state.suppliers.find(s=>s.name===first.name);
    assert.equal((await request('/api/supplier-default',{id:selected.id,version:selected.version})).status,200);
    state=(await request('/api/state')).data;assert.equal(state.defaultSupplier.name,first.name);assert.equal(state.suppliers.filter(s=>s.default).length,1);
    assert.equal((await request('/api/supplier',{...first,name:'Neplatný účet',account:'123'})).status,400);
  }finally{env.DB.close();}
});
test('účetní report: DPH, údaje pro kontrolní hlášení a odeslání e-mailem',async()=>{
  const {env,request}=setup(), original=globalThis.fetch;
  try{
    const document={taxDate:'2026-11-15',buyerDetails:'IČO: 00123456',items:[{label:'Služba',quantity:1,price:100000,discount:0,rate:21}]};
    assert.equal((await request('/api/invoice',{number:'DPH-1',vs:'1',customer:'Odběratel s.r.o.',amount:121000,issued:'2026-11-15',due:'2026-12-01',document})).status,201);
    const report=await request('/api/accounting-report',{period:'2026-11'});
    assert.equal(report.status,200);assert.equal(report.data.rows[0].ico,'00123456');assert.deepEqual(report.data.vat,[{rate:21,net:100000,tax:21000,gross:121000}]);
    let sent='';
    globalThis.fetch=async(url,init)=>{
      url=String(url);
      if(url=== 'https://oauth2.googleapis.com/token')return Response.json({access_token:'access',refresh_token:'refresh'});
      if(url.endsWith('/profile'))return Response.json({emailAddress:'odesilatel@example.cz'});
      if(url.endsWith('/messages/send')){sent=JSON.parse(init.body).raw;return Response.json({id:'sent'});}
      throw new Error('Unexpected service '+url);
    };
    const auth=new URL((await request('/api/connect',{})).data.url);
    await request('/oauth/callback?code=code&state='+auth.searchParams.get('state'));
    assert.equal((await request('/api/accounting-email',{period:'2026-11',email:'ucetni@example.cz'})).status,200);
    const sentMail=Buffer.from(sent,'base64url').toString();
    assert.match(sentMail,/ucetni@example\.cz/);assert.match(sentMail,/DPH-1/);assert.match(sentMail,/1 210,00/);
  }finally{globalThis.fetch=original;env.DB.close();}
});
test('ARES: vyhledávání podle názvu a IČO, mapování odpovědi, prázdný výsledek a výpadek',async()=>{
  const {env,request}=setup(), original=globalThis.fetch;
  const sample={obchodniJmeno:'Testovací s.r.o.',ico:'00123456',dic:'CZ00123456',sidlo:{nazevUlice:'Hlavní',cisloDomovni:12,cisloOrientacni:8,cisloOrientacniPismeno:'a',nazevObce:'Brno',psc:60200,nazevStatu:'Česko'}};
  try{
    globalThis.fetch=async(url,init)=>{
      if(url.endsWith('/vyhledat')){assert.equal(JSON.parse(init.body).obchodniJmeno,'Testovací');return Response.json({ekonomickeSubjekty:[sample]});}
      if(url.endsWith('/00123456'))return Response.json(sample);
      return new Response(null,{status:404});
    };
    for(const query of ['Testovací','00123456']){
      const r=await request('/api/ares',{query});assert.equal(r.status,200);assert.equal(r.data[0].street,'Hlavní 12/8a');assert.equal(r.data[0].ico,'00123456');
    }
    assert.deepEqual((await request('/api/ares',{query:'99999999'})).data,[]);
    globalThis.fetch=async()=>{throw new Error('offline')};assert.equal((await request('/api/ares',{query:'Testovací'})).status,503);
  }finally{globalThis.fetch=original;env.DB.close();}
});

test('tiskové údaje lze doplnit ke starší faktuře se zachováním evidované částky', async () => {
  const { env, request, invoice } = setup();
  try {
    const { data: { id } } = await invoice();
    const document = { kind:'advance',supplier: 'Dodavatel', account: '19-2000145399/0800', method:'Dobírkou', order:'OBJ-2026-01', tags:'servis, listopad', intro:'Děkujeme za objednávku.', footer:'Děkujeme za spolupráci.', items: [
      { label: 'Služba', quantity: 2.5, unit: 'h', price: 100000, discount: 20, rate: 21 },
      { label: 'Doprava', quantity: 1, unit: 'ks', price: 7000, discount: 0, rate: null }
    ] };
    const save = (doc, version = null, owner = 'user-1') => request('/api/invoice-document', { id, document: doc, version }, owner);
    assert.equal((await save(document, null, 'user-2')).status, 404);
    assert.equal((await save(document)).status, 200);
    const [row] = (await request('/api/state')).data.invoices;
    assert.equal(row.amount, 249000);
    assert.deepEqual(row.document.items, document.items);
    assert.equal(row.document.kind,'advance');
    assert.equal(row.document.order,'OBJ-2026-01');
    assert.equal(row.document.footer,'Děkujeme za spolupráci.');
    assert.equal((await save(document)).status, 409);
    assert.equal((await save({ ...document, items: document.items.slice(1) }, row.document.version)).status, 400);
    assert.equal((await save({ ...document, account: 'neplatný účet' }, row.document.version)).status, 400);
  } finally {
    env.DB.close();
  }
});
test('vytvoření, izolace účtů, ruční úhrada a transakční vrácení', async () => {
  const {
    env,
    request,
    invoice
  } = setup();
  try {
    assert.equal((await request('/api/state')).data.invoices.length, 0);
    const {
      data: {
        id
      },
      status
    } = await invoice();
    assert.equal(status, 201);
    assert.equal((await invoice()).status, 409);
    assert.equal((await request('/api/state', undefined, 'user-2')).data.invoices.length, 0);
    assert.equal((await request('/api/pay', {
      id,
      date: '2026-02-01'
    }, 'user-2')).status, 409);
    assert.equal((await request('/api/pay', {
      id,
      date: '2026-02-01'
    }, 'user-1', 'https://other.example')).status, 403);
    assert.equal((await request('/api/pay', {
      id,
      date: '2026-02-01'
    })).status, 200);
    assert.equal((await request('/api/pay', {
      id,
      date: '2026-02-01'
    })).status, 409);
    const s = (await request('/api/state')).data;
    assert.equal(s.invoices[0].paid, '2026-02-01');
    assert.equal(s.history.length, 1);
    assert.match((await request('/api/assistant', {
      question: 'Které faktury jsou zaplacené?'
    })).data.text, /1 doklad/);
    assert.equal((await request('/api/undo', {
      id: s.history[0].id
    })).status, 200);
    assert.equal((await request('/api/undo', {
      id: s.history[0].id
    })).status, 409);
    const undone = (await request('/api/state')).data;
    assert.equal(undone.invoices[0].paid, null);
    assert.equal(undone.history.length, 2);
  } finally {
    env.DB.close();
  }
});
test('OAuth, šifrování, opakovaný import, automatická úhrada, ruční kontrola a odpojení', async () => {
  const {
    env,
    request,
    invoice
  } = setup();
  const originalFetch = globalThis.fetch;
  const sender = 'bank@test.example';
  let bankAmount = '2 490',
    id = 'one',
    num = '202600124',
    signature = true;
  globalThis.fetch = async (url, init) => {
    url = String(url);
    if (url === 'https://oauth2.googleapis.com/token') return Response.json({
      access_token: 'test-access',
      refresh_token: 'test-refresh'
    });
    if (url === 'https://oauth2.googleapis.com/revoke') return Response.json({});
    if (url.endsWith('/profile')) return Response.json({
      emailAddress: 'test@example.com'
    });
    if (url.includes('/messages?')) return Response.json({
      messages: [{
        id
      }]
    });
    if (url.includes('/messages/')) return Response.json({
      internalDate: String(Date.now()),
      payload: {
        mimeType: 'text/plain',
        headers: [{
          name: 'From',
          value: sender
        }, {
          name: 'Subject',
          value: 'Přijatá platba'
        }, {
          name: 'Authentication-Results',
          value: signature ? 'mx.google.com; dkim=pass header.i=@test.example' : 'mx.google.com; dkim=fail'
        }],
        body: {
          data: Buffer.from('Faktura č. ' + num + '\nČástka ' + bankAmount + ' Kč\nPlatba úspěšně přijata\nDatum platby 26. 11. 2026').toString('base64url')
        }
      }
    });
    throw Error('Unexpected service');
  };
  try {
    await invoice();
    await invoice('202600125');
    const auth = new URL((await request('/api/connect', {})).data.url);
    assert.match(auth.searchParams.get('scope'), /gmail\.readonly/);
    assert.match(auth.searchParams.get('scope'), /gmail\.send/);
    assert.equal(auth.searchParams.get('code_challenge_method'), 'S256');
    assert.match((await request('/oauth/callback?code=code&state=wrong')).location, /oauth-error=/);
    assert.match((await request('/oauth/callback?code=code&state=' + auth.searchParams.get('state'))).location, /connected/);
    const row = env.DB.prepare('SELECT token FROM profile').first();
    assert.ok(row.token);
    assert.notEqual(row.token, 'test-refresh');
    let s = (await request('/api/state')).data;
    assert.equal((await request('/api/settings', {
      ...s.settings,
      auto: true,
      trusted: [sender]
    })).status, 200);
    assert.equal((await request('/api/scan', {})).status, 200);
    s = (await request('/api/state')).data;
    assert.equal(s.findings.length, 1);
    assert.equal(s.findings[0].status, 'auto');
    assert.equal(s.history.length, 1);
    assert.equal(s.invoices.find(i => i.number === num).paid, '2026-11-26');
    await request('/api/scan', {});
    assert.equal((await request('/api/state')).data.history.length, 1);
    await request('/api/undo', {
      id: s.history[0].id
    });
    await request('/api/scan', {});
    assert.equal((await request('/api/state')).data.findings[0].status, 'review');
    id = 'two';
    num = '202600125';
    bankAmount = '2 400';
    await request('/api/scan', {});
    s = (await request('/api/state')).data;
    assert.equal(s.findings.find(f => f.source.endsWith('|two')).status, 'suspicious');
    assert.equal(s.invoices.find(i => i.number === num).paid, null);
    id = 'three';
    signature = false;
    bankAmount = '2 490';
    await request('/api/scan', {});
    s = (await request('/api/state')).data;
    const f = s.findings.find(f => f.source.endsWith('|three'));
    assert.equal(f.status, 'review');
    assert.equal((await request('/api/pay', {
      id: f.invoice,
      finding: f.id,
      date: '2026-11-26'
    })).status, 200);
    assert.equal((await request('/api/disconnect', {})).status, 200);
    assert.equal((await request('/api/state')).data.email, null);
    assert.equal((await request('/api/scan', {})).status, 400);
  } finally {
    globalThis.fetch = originalFetch;
    env.DB.close();
  }
});
test('chybějící, duplicitní a rozporné údaje nikdy nevyvolají automatickou úhradu', () => {
  const helpers = new Function(readFileSync('worker/core.js', 'utf8') + readFileSync('worker/gmail.js', 'utf8') + ';return {extract,matchFinding}')();
  const mail = {
    subject: 'Přijatá platba',
    body: 'Faktura č. 202600124\nČástka 2 490 Kč\nDatum platby 26. 11. 2026',
    plain: 'text',
    attachments: [],
    sender: 'bank@test.example',
    aligned: true
  };
  const inv = {
      id: 'a',
      number: '202600124',
      vs: '123',
      amount: 249000,
      issued: '2026-01-01',
      paid: null
    },
    rules = {
      auto: true,
      review: false,
      trusted: [mail.sender]
    };
  const base = helpers.extract(mail);
  assert.equal(helpers.matchFinding(base, mail, [inv], rules).status, 'ready');
  for (const changes of [{
    number: ''
  }, {
    number: '202600125'
  }, {
    vs: '999'
  }, {
    date: null
  }, {
    amount: 248900
  }, {
    kind: 'outgoing'
  }, {
    ambiguous: true
  }, {
    aiAssisted: true
  }]) {
    assert.notEqual(helpers.matchFinding({
      ...base,
      ...changes
    }, mail, [inv], rules).status, 'ready');
  }
  assert.notEqual(helpers.matchFinding(base, mail, [inv, {
    ...inv,
    id: 'b'
  }], rules).status, 'ready');
});

test('PDF faktura se rozpozná a jednoznačně přiřadí k evidované faktuře', () => {
  const helpers = new Function(readFileSync('worker/core.js', 'utf8') + readFileSync('worker/gmail.js', 'utf8') + ';return {extract,matchFinding}')();
  const mail = {
    subject: 'Faktura 202600124',
    body: 'V příloze posíláme fakturu č. 202600124. Variabilní symbol: 202600124.',
    attachments: [{name:'Faktura-202600124.pdf',type:'application/pdf',id:'pdf-1',size:55000}],
    sender: 'dodavatel@example.cz',
    aligned: true,
    sent: false
  };
  const facts = helpers.extract(mail);
  assert.equal(facts.hasInvoiceAttachment, true);
  assert.equal(facts.files[0].invoice, true);
  const result = helpers.matchFinding(facts, {...mail,plain:'Faktura 202600124'}, [{id:'invoice-1',number:'202600124',vs:'202600124',amount:10000,received:0,issued:'2026-01-01',paid:null}], {auto:false,review:true,trusted:[]});
  assert.equal(result.status, 'document');
  assert.equal(result.invoice, 'invoice-1');
});
