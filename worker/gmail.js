const googleToken = 'https://oauth2.googleapis.com/token',
  gmailBase = 'https://gmail.googleapis.com/gmail/v1/users/me/';
function b64(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function bytes64(s) {
  return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
}
function web64(bytes) {
  return b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function cryptKey(env) {
  const b = bytes64(env.TOKEN_KEY);
  check(b.length === 32, 'Neplatný šifrovací klíč.', 503);
  return crypto.subtle.importKey('raw', b, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function seal(env, str, owner) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({
    name: 'AES-GCM',
    iv,
    additionalData: new TextEncoder().encode(owner)
  }, await cryptKey(env), new TextEncoder().encode(str));
  return web64(iv) + '.' + web64(new Uint8Array(data));
}
async function unseal(env, value, owner) {
  const [iv, data] = value.split('.');
  return new TextDecoder().decode(await crypto.subtle.decrypt({
    name: 'AES-GCM',
    iv: bytes64(iv),
    additionalData: new TextEncoder().encode(owner)
  }, await cryptKey(env), bytes64(data)));
}
async function tokenRequest(env, params) {
  const r = await fetch(googleToken, {
    method: 'POST',
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      ...params
    })
  });
  if (!r.ok) {
    const failure = await r.json().catch(() => ({}));
    check(false, failure.error === 'invalid_client' ? 'Google odmítl přístupové údaje aplikace. Zkontrolujte Client ID a Client secret.' : 'Google neobnovil přístup. Schránku znovu připojte.', 502);
  }
  return r.json();
}
async function gmail(token, path, init = {}) {
  const r = await fetch(gmailBase + path, {
    ...init,
    headers: {
      Authorization: 'Bearer ' + token,
      ...init.headers
    }
  });
  if (!r.ok) {
    const failure = await r.json().catch(() => ({}));
    const detail = String(failure?.error?.message || '');
    check(false, r.status === 403 && /Gmail API has not been used|accessNotConfigured/i.test(detail) ? 'V projektu Google Cloud zapněte Gmail API. Otevřete APIs & Services → Library → Gmail API → Enable.' : 'Gmail požadavek nedokončil. Kontrolu lze zopakovat.', 502);
  }
  return r.json();
}
async function connect(env, o, origin) {
  check(confi(env), 'Správce musí nejprve nastavit Google OAuth a šifrovací klíč.', 503);
  const state = uid(),
    verifier = web64(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = web64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  await profile(env.DB, o);
  await sql(env.DB, 'UPDATE profile SET oauth_state=?,oauth_until=?,verifier=? WHERE owner=?', state, Date.now() + 600000, verifier, o).run();
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: origin + '/oauth/callback',
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send',
    access_type: 'offline',
    prompt: 'consent',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256'
  });
}
async function emailAccountingReport(env, owner, recipient, report) {
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient), 'Zadejte platný e-mail účetní.');
  const profileRow = await profile(env.DB, owner), token = await access(env, owner, profileRow);
  const subject = 'Saldo · DPH a podklady pro kontrolní hlášení · ' + report.period.label;
  const raw = ['To: '+recipient,'Subject: =?UTF-8?B?'+btoa(unescape(encodeURIComponent(subject)))+'?=','MIME-Version: 1.0','Content-Type: text/html; charset=UTF-8','',htmlReport(report)].join('\r\n');
  await gmail(token,'messages/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({raw:web64(new TextEncoder().encode(raw))})});
}
async function callback(env, o, url) {
  const p = await profile(env.DB, o),
    state = url.searchParams.get('state');
  check(state && p.oauth_state === state && p.oauth_until > Date.now(), 'Přihlášení vypršelo. Spusťte připojení znovu.');
  const used = await sql(env.DB, 'UPDATE profile SET oauth_state=NULL,verifier=NULL WHERE owner=? AND oauth_state=?', o, state).run();
  check(used.meta.changes, 'Odkaz byl již použit.');
  check(url.searchParams.get('code'), 'Připojení nebylo potvrzeno.');
  const t = await tokenRequest(env, {
    grant_type: 'authorization_code',
    code: url.searchParams.get('code'),
    code_verifier: p.verifier,
    redirect_uri: url.origin + '/oauth/callback'
  });
  check(t.refresh_token, 'Google neposkytl trvalý přístup. Obnovte souhlas.');
  const {
    emailAddress
  } = await gmail(t.access_token, 'profile');
  const encrypted = await seal(env, t.refresh_token, o);
  await sql(env.DB, 'UPDATE profile SET token=?,email=?,cursor=NULL,last_scan=NULL,scan_id=NULL,scan_until=0,scan_error=NULL WHERE owner=?', encrypted, emailAddress, o).run();
}
async function access(env, o, p) {
  check(p.token, 'Připojte nejprve Gmail.');
  return (await tokenRequest(env, {
    grant_type: 'refresh_token',
    refresh_token: await unseal(env, p.token, o)
  })).access_token;
}
async function disconnect(env, o) {
  const p = await profile(env.DB, o);
  if (p.token) {
    const t = await unseal(env, p.token, o);
    const r = await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      body: new URLSearchParams({
        token: t
      })
    });
    check(r.ok || r.status === 400, 'Google odpojení nepotvrdil. Zkuste to znovu.', 502);
  }
  await sql(env.DB, 'UPDATE profile SET token=NULL,email=NULL,oauth_state=NULL,verifier=NULL,scan_id=NULL,scan_until=0,cursor=NULL,scan_error=NULL WHERE owner=?', o).run();
}
function parseMessage(msg) {
  const head = msg.payload.headers || [],
    header = n => head.filter(h => h.name.toLowerCase() === n).map(h => h.value);
  const from = header('from'),
    sender = from.length === 1 ? (from[0].match(/<([^<>\s]+@[^<>\s]+)>\s*$/)?.[1] || from[0]).toLowerCase() : '';
  const domain = sender.split('@')[1] || '';
  const a = header('authentication-results').filter(h => /^mx\.google\.com\s*;/i.test(h));
  const aligned = a.length === 1 && a[0].split(';').some(x => {
    const m = x.match(/^\s*dkim=pass\b.*?header\.(?:i|d)=(?:[^\s@]*@)?([^\s;]+)/i);
    return m && m[1].toLowerCase() === domain;
  });
  const plain = [],
    html = [],
    attachments = [];
  function visit(part) {
    if (part.filename) {
      attachments.push({
        name: clean(part.filename),
        type: part.mimeType,
        id: part.body?.attachmentId,
        size: part.body?.size || 0
      });
      return;
    }
    if (part.body?.data) {
      const s = new TextDecoder().decode(bytes64(part.body.data)).slice(0, 40000);
      if (part.mimeType === 'text/plain') plain.push(s);else if (part.mimeType === 'text/html') html.push(s.replace(/<[^>]+>/g, ' '));
    }
    for (const child of part.parts || []) visit(child);
  }
  visit(msg.payload);
  return {
    sender,
    aligned,
    sent: Array.isArray(msg.labelIds) && msg.labelIds.includes('SENT'),
    subject: clean(header('subject')[0], 240),
    received: new Date(Number(msg.internalDate)).toISOString(),
    plain: plain.join('\n'),
    body: (plain.length ? plain : html).join('\n').slice(0, 20000),
    attachments
  };
}
function extract(mail) {
  const text = fold(mail.subject + '\n' + mail.body),
    unique = arr => [...new Set(arr)];
  const amounts = unique([...text.matchAll(/(?<![\d.,])(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:[,.]\d{1,2})?\s*(?:kc|czk)\b/g)].map(m => Math.round(Number(m[0].replace(/(?:kc|czk)|\s/gi, '').replace(',', '.')) * 100)));
  const ids = unique([...text.matchAll(/(?:faktur[ayue]?|invoice)\s*(?:(?:c(?:islo)?|no)\.?\s*)?[:#]?\s*([a-z]{0,4}[-/]?\d[\w/-]*)/g)].map(m => m[1]));
  const symbols = unique([...text.matchAll(/(?:variabilni symbol|\bvs)\s*[:#]?\s*(\d{1,10})\b/g)].map(m => m[1]));
  const dates = unique([...text.matchAll(/(?:datum (?:platby|uhrady|pripsani)|payment date)\s*:?\s*(?:(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})|(\d{4}-\d{2}-\d{2}))/g)].map(m => m[4] || [m[3], m[2].padStart(2, '0'), m[1].padStart(2, '0')].join('-')));
  let kind = /vraceni|refund|vracena|storno/.test(text) ? 'refund' : /neuhrazen|nezaplacen|nezda[řr]|neuspes|odmitnut|upomink|reminder|unpaid|failed|pending|ceka na|cekajici|nebyla|nebyl |neprijata|nepripsana/.test(text) ? 'reminder' : /odchozi|odeslana|platba odeslana|payment sent/.test(text) ? 'outgoing' : /platba (?:uspesne )?prijata|prijata platba|prichozi platba|platba (?:byla )?pripsana|payment received/.test(text) ? 'incoming' : /objednav|order/.test(text) ? 'order' : /faktur|invoice/.test(text) ? 'invoice' : 'unknown';
  if (mail.sent && kind === 'invoice') kind = 'sent-invoice';
  const customer = (mail.body.match(/(?:odes[ií]latel|pl[aá]tce|z[aá]kazn[ií]k|odb[eě]ratel|dodavatel)\s*:\s*([^\n\r]{1,120})/i) || [])[1] || '';
  const files = mail.attachments.map(a => {
    const pdf = a.type === 'application/pdf' || /\.pdf$/i.test(a.name);
    return {
      name: a.name,
      type: a.type,
      id: a.id,
      size: a.size,
      invoice: pdf && (/(?:faktur|invoice|da[nň]ov.{0,4}doklad)/i.test(a.name) || /(?:faktur|invoice|da[nň]ov.{0,4}doklad)/i.test(mail.subject + '\n' + mail.body) || Boolean(ids.length === 1 || symbols.length === 1))
    };
  });
  return {
    amount: amounts.length === 1 ? amounts[0] : null,
    number: ids.length === 1 ? ids[0] : '',
    vs: symbols.length === 1 ? symbols[0] : '',
    date: dates.length === 1 && validDay(dates[0]) ? dates[0] : null,
    kind,
    customer,
    attachments: files.map(a => a.name),
    files,
    hasInvoiceAttachment: files.some(a => a.invoice),
    ambiguous: /(?:^|[\s:])[-\u2212]\s*\d[\d\s.,]*\s*(?:kc|czk)\b|\d[.,]\d{3,}\s*(?:kc|czk)|(?:not received|nebyla prijata|neni prijata|neprijata|chargeback)/.test(text) || mail.body.length >= 20000 || amounts.length > 1 || ids.length > 1 || symbols.length > 1 || dates.length > 1 || /\b(eur|usd|gbp)\b|forwarded|preposlan|^(?:re|fw|fwd):/m.test(text)
  };
}
function matchFinding(f, mail, invoices, s) {
  const byNum = f.number ? invoices.filter(i => fold(i.number) === fold(f.number)) : [],
    byVs = f.vs ? invoices.filter(i => i.vs === f.vs) : [];
  const refs = [...new Map([...byNum, ...byVs].map(i => [i.id, i])).values()];
  const consistent = (!f.number || byNum.length === 1) && (!f.vs || byVs.length === 1) && refs.length === 1;
  const i = refs.length === 1 ? refs[0] : null;
  if (f.kind === 'invoice' || f.hasInvoiceAttachment) return {
    status: 'document',
    score: i && consistent ? 100 : i ? 70 : 40,
    invoice: i?.id ?? null,
    reason: i && consistent ? 'Faktura v příloze byla jednoznačně přiřazena podle čísla faktury nebo variabilního symbolu.' : i ? 'Faktura v příloze má možnou shodu, ale údaje nejsou jednoznačné. Zkontrolujte přiřazení.' : 'Byla rozpoznána příloha faktury. Pro přiřazení chybí jednoznačná shoda v evidenci.'
  };
  if (f.kind === 'sent-invoice') return {
    status: 'recorded',
    score: i ? 100 : 70,
    invoice: i?.id ?? null,
    reason: i ? 'Odeslaná faktura byla nalezena v odeslané poště a shoduje se s evidencí.' : 'Odeslaná faktura byla nalezena v odeslané poště. V evidenci pro ni není jednoznačná shoda.'
  };
  const suspect = f.ambiguous || refs.length > 1 || Boolean(i && (f.amount !== i.amount - (i.received || 0) || !consistent || i.paid));
  const trust = mail.aligned && s.trusted.includes(mail.sender);
  const affirmative = /^(?:platba (?:uspesne |byla )?prijata|prijata platba|prichozi platba|platba (?:byla )?pripsana|payment received)[.!]?$/m.test(fold(mail.subject + '\n' + mail.plain).replace(/\r/g, ''));
  const ready = Boolean(f.number) && consistent && i && !i.paid && f.kind === 'incoming' && affirmative && f.amount === i.amount - (i.received || 0) && f.date && f.date <= day() && f.date >= i.issued && trust && !suspect && mail.plain && !mail.attachments.length && !f.aiAssisted && (!f.customer || fold(f.customer) === fold(i.customer));
  if (ready) return {
    status: s.auto ? 'ready' : 'review',
    score: 99,
    invoice: i.id,
    reason: s.auto ? 'Ověřený důvěryhodný odesílatel, přijatá platba, jednoznačný identifikátor, částka i datum souhlasí.' : 'Jednoznačná shoda. Automatické úhrady jsou vypnuté.'
  };
  return {
    status: suspect ? 'suspicious' : i || s.review ? 'review' : 'unmatched',
    invoice: i?.id ?? null,
    score: suspect ? 25 : i ? 65 : 0,
    reason: suspect ? 'Rozpor v údajích, více možných shod nebo již uhrazená faktura.' : !i ? 'Chybí jednoznačný identifikátor odpovídající faktury.' : !trust ? 'Odesílatel není ověřen jako důvěryhodný.' : 'Doklad vyžaduje kontrolu typu, data, plátce nebo přílohy.'
  };
}
async function ingest(env, o, p, id, token) {
  const db = env.DB,
    s = settings(p),
    source = p.email + '|' + id;
  if (await sql(db, 'SELECT id FROM findings WHERE owner=? AND source=?', o, source).first()) return;
  const mail = parseMessage(await gmail(token, 'messages/' + encodeURIComponent(id) + '?format=full'));
  if (s.senders.length && !s.senders.includes(mail.sender)) return;
  const facts = extract(mail);
  if (mail.sent && facts.kind !== 'sent-invoice') return;
  if (facts.kind === 'unknown' && !/platb|payment|prevod|splatnost|faktur|invoice|order|objednav|uhrad|reminder|refund/i.test(fold([mail.subject, mail.body, ...mail.attachments.map(a => a.name)].join(' ')))) return;
  if (s.model && env.OPENAI_API_KEY && (facts.kind === 'unknown' || !facts.amount || mail.attachments.length)) await enrich(env, mail, facts, token, id);
  const invoices = await all(sql(db, 'SELECT * FROM invoices WHERE owner=?', o));
  const m = matchFinding(facts, mail, invoices, s),
    fid = uid();
  const row = await sql(db, 'INSERT OR IGNORE INTO findings(id,owner,source,sender,subject,received,facts,status,reason,score,invoice,created) SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM profile WHERE owner=? AND scan_id=? AND token IS NOT NULL AND settings=?)', fid, o, source, mail.sender, mail.subject, mail.received, JSON.stringify(facts), m.status === 'ready' ? 'review' : m.status, m.reason, m.score, m.invoice, iso(), o, p.scan_id, p.settings).run();
  if (row.meta.changes && m.status === 'ready') {
    const f = await sql(db, 'SELECT * FROM findings WHERE id=?', fid).first();
    await settle(db, o, m.invoice, facts.date, f, true, p);
  }
}
async function scan(env, o) {
  const db = env.DB,
    p = await profile(db, o),
    s = settings(p);
  check(p.token, 'Gmail zatím není připojen.');
  const lock = uid(),
    start = Date.now(),
    acquired = await sql(db, 'UPDATE profile SET scan_id=?,scan_until=?,last_attempt=? WHERE owner=? AND scan_until<? AND token IS NOT NULL', lock, start + 300000, start, o, start).run();
  check(acquired.meta.changes, 'Jiná kontrola právě probíhá.', 409);
  p.scan_id = lock;
  try {
    const t = await access(env, o, p);
    const c = p.cursor ? JSON.parse(p.cursor) : {
      after: Math.floor((p.last_scan ? Date.parse(p.last_scan) - 60000 : start - 30 * 86400000) / 1000),
      before: Math.floor(start / 1000) + 1,
      folder: 0,
      page: ''
    };
    const folders = [...new Set([...s.folders, ...(s.scanSent ? ['SENT'] : [])])];
    const folder = folders[c.folder];
    const sent = folder === 'SENT';
    const query = 'after:' + c.after + ' before:' + c.before + ' ' + (sent ? '{faktura faktury faktuře invoice filename:pdf}' : '{faktura faktury faktuře platba platbu platby převod úhrada uhrazena objednávka refund payment invoice reminder splatnost filename:pdf}') + (!sent && s.senders.length ? ' {' + s.senders.map(a => 'from:' + a).join(' ') + '}' : '');
    const params = new URLSearchParams({
      q: query,
      labelIds: folder,
      maxResults: '10'
    });
    if (c.page) params.set('pageToken', c.page);
    const batch = await gmail(t, 'messages?' + params);
    for (const msg of batch.messages || []) await ingest(env, o, p, msg.id, t);
    c.page = batch.nextPageToken || '';
    if (!c.page) c.folder++;
    const more = c.folder < folders.length;
    await sql(db, 'UPDATE profile SET cursor=?,last_scan=?,scan_id=NULL,scan_until=0,scan_error=NULL WHERE owner=? AND scan_id=?', more ? JSON.stringify(c) : null, more ? p.last_scan : new Date(c.before * 1000).toISOString(), o, lock).run();
    return {
      more
    };
  } catch (err) {
    await sql(db, 'UPDATE profile SET scan_id=NULL,scan_until=0,scan_error=? WHERE owner=? AND scan_id=?', 'Kontrola nebyla dokončena. Zkuste ji zopakovat.', o, lock).run();
    throw err;
  }
}
function downloadName(value) {
  return clean(value, 180).replace(/[\\/:*?"<>|]/g, '_') || 'faktura.pdf';
}
async function downloadFindingAttachment(env, o, findingId, position) {
  const index = Number(position);
  check(typeof findingId === 'string' && /^[a-f0-9-]{36}$/i.test(findingId) && Number.isInteger(index) && index >= 0 && index < 25, 'Neplatná příloha.');
  const finding = await sql(env.DB, 'SELECT source,facts FROM findings WHERE owner=? AND id=?', o, findingId).first();
  check(finding, 'Nález nebyl nalezen.', 404);
  const known = JSON.parse(finding.facts).attachments || [];
  check(typeof known[index] === 'string', 'Příloha není k dispozici.', 404);
  const messageId = finding.source.split('|').pop();
  const p = await profile(env.DB, o);
  const token = await access(env, o, p);
  const mail = parseMessage(await gmail(token, 'messages/' + encodeURIComponent(messageId) + '?format=full'));
  const item = mail.attachments[index];
  check(item?.id && item.name === known[index] && item.size > 0 && item.size <= 12_000_000, 'Příloha není k dispozici nebo je příliš velká.', 404);
  const payload = await gmail(token, 'messages/' + encodeURIComponent(messageId) + '/attachments/' + encodeURIComponent(item.id));
  check(typeof payload.data === 'string', 'Příloha nemá čitelný obsah.', 502);
  const body = bytes64(payload.data);
  const type = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(item.type || '') ? item.type : 'application/octet-stream';
  return new Response(body, { headers: {
    'Content-Type': type,
    'Content-Length': String(body.byteLength),
    'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(downloadName(item.name)),
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff'
  }});
}
async function tick(env) {
  const rows = await all(sql(env.DB, 'SELECT owner,settings,cursor,last_attempt FROM profile WHERE token IS NOT NULL AND scan_until<? ORDER BY last_attempt', Date.now()));
  for (const p of rows) {
    const interval = settings(p).interval;
    if (interval && Date.now() - p.last_attempt >= (p.cursor ? 60000 : interval * 60000)) {
      try {
        await scan(env, p.owner);
      } catch {}
    }
  }
}
