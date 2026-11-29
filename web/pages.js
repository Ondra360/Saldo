function invoiceRows() {
  return data.invoices.filter(i => (filter === 'all' || filter === 'debt' && !i.paid || status(i) === filter) && [i.customer, i.number, i.vs].join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase()));
}
function invoicePage() {
  return head('Faktury', 'Evidence vystavených faktur a jejich úhrad.', button('Nová faktura', 'new', 'plus', 'primary')) + '<div class="toolbar">' + tabs({
    all: 'Všechny',
    paid: 'Zaplacené',
    debt: 'Nezaplacené',
    overdue: 'Po splatnosti'
  }) + '<input id="filterText" class="filter" aria-label="Vyhledat fakturu" placeholder="Číslo faktury nebo odběratel" value="' + esc(query) + '"></div>' + periodSummary() + '<div class="selection-tools">' + button('Vybrat všechny faktury','selectAllInvoices') + '</div><div id="selectionPanel"></div><section class="panel tablebox" id="invoiceRows">' + tableInv(invoiceRows(),true) + '</section>';
}
const field = (name, label, type = 'text', value = '', attrs = '') => '<label>' + label + '<input name="' + name + '" type="' + type + '" value="' + esc(value) + '" ' + attrs + '></label>';
function newInvoice() {
  const yr = data.today.slice(0, 4),
    seq = Math.max(0, ...data.invoices.map(i => i.number.match(new RegExp('^' + yr + '(\\d{5})$'))).filter(Boolean).map(m => Number(m[1]))) + 1,
    n = yr + String(seq).padStart(5, '0'),
    later = new Date(data.today + 'T12:00:00Z');
  later.setUTCDate(later.getUTCDate() + 14);
  const document = {...supplierDocument(data.defaultSupplier),kind:'invoice',items:[{label:'',quantity:1,unit:'ks',price:0,discount:0,rate:21}]};
  modal('Nová faktura', '<form id="newForm"><div class="formgrid">' + documentTypePicker(document) + field('number', 'Číslo faktury', 'text', n, 'required maxlength="60"') + field('vs', 'Variabilní symbol', 'text', n, 'pattern="[0-9]{0,10}" maxlength="10" inputmode="numeric"') + buyerPicker() + field('order', 'Číslo objednávky', 'text', '', 'maxlength="180"') + field('amount', 'Částka v Kč', 'number', '', 'required min="0.01" max="9999999999.99" step="0.01"') + '<div></div>' + field('issued', 'Datum vystavení', 'date', data.today, 'required') + field('due', 'Datum splatnosti', 'date', later.toISOString().slice(0, 10), 'required') + field('termDays', 'Splatnost ve dnech', 'number', '14', 'min="0" max="365" step="1"') + '<label class="wide">Věta před položkami<textarea name="description" maxlength="2000" placeholder="Například: Fakturujeme vám za…"></textarea></label></div>' + documentEditor(document, false, false, false) + '<div class="formfoot">' + button('Zrušit', 'close') + '<button class="btn primary">Vytvořit fakturu</button></div></form>');
  updateInvoiceSum($('#newForm'));
}
function pairs(entries) {
  return entries.map(([k, v]) => '<div class="pairline"><span>' + esc(k) + '</span><strong class="break">' + esc(v ?? '—') + '</strong></div>').join('');
}
function invoiceDetail(id) {
  const i = data.invoices.find(i => i.id === id);
  if (!i) return;
  modal('Faktura ' + i.number, '<div class="invoice-actions">' + pill(status(i)) + (i.sent ? '<span>Odeslána e-mailem ' + esc(date(i.sent)) + '</span>' : '') + button('Tisk / uložit PDF', 'print', '', 'primary') + button('Upravit údaje dokladu', 'editDoc:' + i.id) +
    (!i.paid ? button('Zaznamenat úhradu', 'settle:' + i.id) : '<span>Uhrazeno ' + esc(date(i.paid)) + '</span>') +
    '</div>' + (i.mailDocuments?.length ? '<div class="payment-list"><b>Rozpoznané faktury z e-mailu</b>' + i.mailDocuments.map(file => '<div><a class="linkbtn" href="/api/attachment?finding='+encodeURIComponent(file.finding)+'&attachment='+file.attachment+'" download>Stáhnout '+esc(file.name)+'</a></div>').join('') + '</div>' : '') + (i.payments.length ? '<div class="payment-list"><b>Přijaté platby</b>' + i.payments.map(p=>'<div>'+date(p.date)+' · '+money(p.amount)+'</div>').join('')+'<b>Zbývá uhradit '+money(i.amount-i.received)+'</b></div>' : '') + '<div class="paper-preview">' + invoicePaper(i) + '</div>');
}
function paymentDefault(id,f) {
  const inv=data.invoices.find(i=>i.id===id);
  if (f?.facts.amount>0) return f.facts.amount / 100;
  return inv ? (inv.amount-inv.received)/100 : '';
}
function settleForm(id, fid = '') {
  const f = data.findings.find(x => x.id === fid);
  const opts = data.invoices.filter(i => !i.paid);
  modal('Potvrdit úhradu', opts.length ? '<form id="payForm" class="flow" data-request="'+crypto.randomUUID()+'"><input type="hidden" name="finding" value="' + esc(fid) + '">' + (f ? '<p class="hint">Zkontrolujte částku, odběratele a datum. Zadejte skutečně přijatou částku. Zbytek zůstane otevřený.</p>' : '') + '<label>Faktura<select class="full" name="id" required><option value="">Vyberte fakturu</option>' + opts.map(i => '<option ' + (i.id === id ? 'selected' : '') + ' value="' + esc(i.id) + '">' + esc(i.number + ' · ' + i.customer + ' · zbývá ' + money(i.amount-i.received)) + '</option>').join('') + '</select></label>' + field('amount','Přijatá částka v Kč','number', paymentDefault(id,f), 'min="0.01" step="0.01" required') + field('date', 'Datum přijaté úhrady', 'date', f ? f.facts.date || '' : data.today, 'required max="' + data.today + '"') + '<div class="formfoot">' + button('Zrušit', 'close') + '<button class="btn primary">Potvrdit úhradu</button></div></form>' : empty('paid', 'Žádná otevřená faktura', 'K potvrzení úhrady je potřeba neuhrazená faktura.'));
}
function paymentPage() {
  const fs = data.findings,
    c = k => fs.filter(f => f.status === k).length,
    rows = fs.filter(f => filter === 'all' || filter === 'unmatched' && !f.invoice || filter === 'unverified' && ['review', 'suspicious', 'unmatched'].includes(f.status) || filter === 'receipts' && f.facts.kind === 'incoming' || f.status === filter);
  return head('AI kontrola plateb', 'Poslední kontrola · ' + stamp(data.last), button(data.email ? 'Zkontrolovat e-maily' : 'Připojit Gmail', data.email ? 'scan' : 'mailsetup', data.email ? 'sync' : 'mail', 'primary')) + (data.error ? '<p class="hint alert">' + esc(data.error) + '</p>' : '') + '<div class="statchips">' + [['Nové nálezy', newFindings().length], ['Automaticky spárováno', c('auto')], ['K potvrzení', c('review')], ['Nejasné', c('suspicious')], ['Bez přiřazení', fs.filter(f => !f.invoice).length]].map(([a, b]) => '<div class="chip">' + a + '<b>' + b + '</b></div>').join('') + '</div><div class="toolbar">' + tabs({
    all: 'Všechny',
    auto: 'Spárované',
    review: 'K potvrzení',
    suspicious: 'Nejasné',
    unmatched: 'Bez přiřazení',
    document: 'Doklady',
    recorded: 'Odeslané faktury'
  }) + button('Historie změn', 'go:history', 'history') + '</div><section class="panel tablebox">' + (rows.length ? '<div class="scroll"><table><thead><tr><th>Zpráva / odesílatel</th><th>Platba</th><th>Faktura / odběratel</th><th>Ověření</th></tr></thead><tbody>' + rows.map(f => {
    const i = data.invoices.find(i => i.id === f.invoice);
    return '<tr><td>' + link(f.id, f.subject || 'Finanční zpráva', 'finding') + '<p class="meta">' + esc(f.sender) + '</p></td><td>' + money(f.facts.amount) + '<p class="meta">' + date(f.facts.date || f.received) + '</p></td><td>' + (i ? link(i.id, i.number) : esc(f.facts.number || '—')) + '<p class="meta">' + esc(i?.customer || f.facts.customer || '—') + '</p></td><td>' + pill(f.status) + '<p class="meta">Skóre shody ' + f.score + ' / 100</p></td></tr>';
  }).join('') + '</tbody></table></div>' : empty('mail', 'Žádné odpovídající nálezy', data.email ? 'Po kontrole uvidíte zprávy odpovídající vašim filtrům.' : 'Připojte e-mailovou schránku a spusťte první kontrolu.')) + '</section>';
}
function findingDetail(id) {
  const f = data.findings.find(v => v.id === id);
  if (!f) return;
  const i = data.invoices.find(v => v.id === f.invoice);
  const mid = f.source.split('|').pop();
  const attachments = Array.isArray(f.facts.attachments) ? f.facts.attachments : [];
  const downloads = attachments.map((name,index) => '<a class="btn light" href="/api/attachment?finding='+encodeURIComponent(f.id)+'&attachment='+index+'" download>Stáhnout '+esc(name)+'</a>').join('');
  modal('Detail nálezu', '<div class="flow"><div>' + pill(f.status) + '</div><h3 class="break">' + esc(f.subject) + '</h3>' + pairs([['Druh dokladu', kindNames[f.facts.kind]], ['Odesílatel', f.sender], ['Přijatý e-mail', stamp(f.received)], ['Částka', money(f.facts.amount)], ['Datum platby', date(f.facts.date)], ['Číslo faktury', f.facts.number], ['Variabilní symbol', f.facts.vs], ['Odběratel nebo plátce', f.facts.customer || i?.customer], ['Přílohy', attachments.join(', ') || '—'], ['Skóre shody', f.score + ' / 100']]) + (downloads ? '<div class="actions">'+downloads+'</div>' : '') + '<p class="hint">' + esc(f.reason) + ' Skóre vyjadřuje sílu shody podle pravidel.</p><div class="sources"><a target="_blank" rel="noreferrer" href="https://mail.google.com/mail/u/?authuser=' + encodeURIComponent(f.source.split('|')[0]) + '#all/' + encodeURIComponent(mid) + '">Otevřít zdrojový e-mail v Gmailu</a></div><div class="actions">' + (i ? button('Otevřít fakturu', 'invoice:' + i.id, 'invoice') : '') + (!i && (f.facts.kind === 'invoice' || f.facts.hasInvoiceAttachment) ? button('Přiřadit k faktuře', 'linkDocument:' + f.id, 'invoice', 'primary') : '') + (['review', 'unmatched', 'suspicious'].includes(f.status) ? button('Ručně přiřadit úhradu', 'confirm:' + f.id, 'paid', 'primary') : '') + '</div></div>');
}
function histName(h) {
  return {
    manual: 'Ručně zadaná úhrada',
    auto: 'Automatická úhrada',
    confirmed: 'Potvrzení uživatelem',
    undo: 'Vrácení změny'
  }[h.kind];
}
function historyPage() {
  return head('Historie změn', 'Úhrady, jejich zdroje a vrácené změny.') + '<div class="panel">' + (data.history.length ? data.history.map(h => {
    const i = data.invoices.find(i => i.id === h.invoice);
    return '<div class="entry"><div>' + link(h.id, histName(h), 'audit') + '<p class="meta">' + esc(i?.number) + ' · ' + stamp(h.created) + '</p></div><span class="pill">' + (h.reversed ? 'Vráceno' : h.kind === 'undo' ? 'Obnoveno' : 'Uloženo') + '</span></div>';
  }).join('') : empty('history', 'Zatím žádné změny', 'Každá ruční i automatická změna úhrady se zde zaznamená.')) + '</div>';
}
function auditDetail(id) {
  const h = data.history.find(h => h.id === id);
  if (!h) return;
  const i = data.invoices.find(i => i.id === h.invoice);
  modal(histName(h), pairs([['Faktura', i?.number], ['Čas změny', stamp(h.created)], ['Výše přijaté platby',money(h.payment_amount)], ['Datum platby',date(h.payment_date)], ['Původní stav', h.previous ? 'Uhrazeno ' + date(h.previous) : 'Neuhrazeno'], ['Nový stav', h.current ? 'Uhrazeno ' + date(h.current) : h.payment_amount ? 'Částečná úhrada' : 'Otevřená faktura'], ['Skóre shody', h.score == null ? 'Ruční zápis' : h.score + ' / 100']]) + '<p class="hint">' + esc(h.reason) + '</p><div class="formfoot">' + (i ? button('Faktura', 'invoice:' + i.id) : '') + (h.finding ? button('Zdrojový nález', 'finding:' + h.finding) : '') + (h.kind !== 'undo' && !h.reversed && i?.revision === h.id ? button('Vrátit změnu', 'undoAsk:' + h.id, 'history', 'light') : '') + '</div>');
}
const checked = b => b ? ' checked' : '';
function toggle(name, label, desc) {
  return '<label class="check"><input type="checkbox" name="' + name + '"' + checked(data.settings[name]) + '><span><strong>' + label + '</strong><br><span class="fieldnote">' + desc + '</span></span></label>';
}
function backupPanel() {
  return '<section class="panel">' + cardhead('Záloha účtu','Faktury s položkami, úhrady, kontakty, dodavatelé, e-mailové nálezy a nastavení.') +
    '<p class="sub">Soubor JSON obsahuje finanční údaje. Uložte ho na bezpečné místo. Původní přílohy zůstávají v Gmailu.</p><div class="formfoot">' +
    button('Exportovat zálohu','backupExport') + button('Importovat zálohu','backupChoose') + '</div></section>';
}
function settingsPage() {
  const s = data.settings;
  return head('Nastavení', 'Dodavatelé, schránka, pravidla párování a soukromí pracovního prostoru.') + '<div class="stack">' + supplierPanel() + backupPanel() + '<section class="panel">' + cardhead('E-mailová schránka', 'Google OAuth · čtení schránky a odesílání podkladů účetní', '<span class="pill ' + (data.email ? 'green' : '') + '">' + (data.email ? 'Připojeno' : 'Nepřipojeno') + '</span>') + '<p class="sub">' + (data.email ? esc(data.email) : 'Připojte Gmail, ze kterého chcete načítat finanční zprávy.') + '</p><div class="formfoot">' + button(data.email ? 'Odpojit Gmail' : 'Připojit Gmail', data.email ? 'disconnectAsk' : 'connect', 'mail', 'primary') + '</div></section><form id="settingsForm" class="panel flow">' + cardhead('Automatizace', 'Změny se projeví při příští kontrole.') + '<div class="two"><label>Frekvence kontroly<select name="interval" class="full">' + [[0, 'Pouze ručně'], [15, 'Každých 15 minut'], [30, 'Každých 30 minut'], [60, 'Každou hodinu'], [180, 'Každé 3 hodiny'], [1440, 'Jednou denně']].map(([n, v]) => '<option value="' + n + '" ' + (n === s.interval ? 'selected' : '') + '>' + v + '</option>').join('') + '</select></label><div><label>Kontrolované složky</label><div class="checks">' + (labels || s.folders.map(id => ({
    id,
    name: id === 'INBOX' ? 'Doručená pošta' : id
  }))).map(l => '<label class="check"><input type="checkbox" name="folder" value="' + esc(l.id) + '"' + checked(s.folders.includes(l.id)) + '>' + esc(l.name) + '</label>').join('') + '</div>' + (data.email ? button('Načíst štítky Gmailu', 'labels', '', 'inline') : '') + '</div></div><div class="two"><label>Analyzovat zprávy z adres<textarea name="senders" placeholder="Jedna e-mailová adresa na řádek">' + esc(s.senders.join('\n')) + '</textarea><span class="fieldnote">Prázdný seznam zahrne všechny odesílatele odpovídajících zpráv.</span></label><label>Důvěryhodné adresy pro automatickou úhradu<textarea name="trusted" placeholder="Přesná adresa banky nebo platební brány">' + esc(s.trusted.join('\n')) + '</textarea><span class="fieldnote">Automatická úhrada vyžaduje ověřený doménový podpis této adresy.</span></label></div><div class="checks">' + toggle('scanSent', 'Kontrolovat i odeslané faktury', 'Odeslaná pošta se porovná s evidencí a u faktury se zobrazí datum odeslání.') + toggle('auto', 'Automaticky označovat jednoznačné úhrady', 'Částka, identifikátor a datum musí odpovídat přijaté platbě.') + toggle('review', 'Předávat nepřiřazené zprávy k potvrzení', 'Při vypnutí zůstanou bez přiřazení. Rozpor nikdy nezmění fakturu.') + toggle('notify', 'Zobrazit upozornění v aplikaci', 'Nové nálezy se objeví pod ikonou zvonku.') + toggle('model', 'Rozšířená AI analýza', 'Odešle text vybraných zpráv a první PDF do 3 MB službě OpenAI. Výsledek vyžaduje ruční kontrolu.') + '</div><div class="applyrow"><button class="btn primary">Uložit nastavení</button></div><p class="formerr" role="alert"></p></form><section class="panel">' + cardhead('Používaná data', '') + '<p class="sub">Ukládáme identifikátor a předmět zprávy, odesílatele, datum, názvy příloh, rozpoznané finanční údaje a důvod shody. Obsah přílohy se stáhne až na výslovnou žádost nebo při potvrzení úhrady. Přístupový údaj pro obnovu spojení je šifrovaný. Odpojení ukončí další čtení. Historie faktur a nálezů zůstane dostupná.</p><div class="formfoot">' + button('Zobrazit uložené nálezy', 'go:payments', 'eye') + button('Nastavení integrací', 'setup', 'settings') + '</div></section></div>';
}
function setup() {
  modal('Nastavení integrací', '<div class="flow"><p>V projektu Google Cloud povolte Gmail API a vytvořte OAuth klienta typu webová aplikace. Jako přesnou návratovou adresu zadejte</p><p class="hint break">' + esc(location.origin + '/oauth/callback') + '</p><p>Na serveru nastavte <code>GOOGLE_CLIENT_ID</code>, <code>GOOGLE_CLIENT_SECRET</code> a <code>TOKEN_KEY</code> (32 náhodných bajtů v Base64). Poté použijte „Připojit Gmail“ a potvrďte čtení i odesílání pošty u Googlu.</p><p>Pro volitelnou analýzu PDF a dotazů nastavte <code>OPENAI_API_KEY</code> a zapněte rozšířenou analýzu. Nastavení pravidelných kontrol pro vlastní hosting je v README projektu.</p></div>');
}
const prompts = ['Kdo mi ještě dluží peníze?', 'Kolik peněz mi přišlo tento měsíc?', 'Najdi nepřiřazené platby.', 'Které faktury jsou po splatnosti?', 'Zkontroluj poslední e-maily.'];
function assistantPage() {
  return head('Finanční asistent', 'Odpovědi z vaší evidence faktur a nálezů ve schránce.') + '<section class="panel flow chatarea"><div class="aihead"><span class="big-icon">' + icon('chat') + '</span><h2>Na co se chcete zeptat?</h2></div><div class="promptgrid">' + prompts.map((p, i) => button(p, 'prompt:' + i, '', 'light')).join('') + '</div><div class="chatlog" aria-live="polite">' + chat.map(m => '<div class="bubble ' + (m.me ? 'me' : '') + '">' + esc(m.text) + (m.items || []).map(i => link(i.id || i.finding, i.label, i.finding ? 'finding' : 'invoice')).join('') + (m.view ? button('Otevřít přehled', 'jump:' + m.view + ':' + (m.filter || 'all'), '', 'inline') : '') + '</div>').join('') + '</div><form id="chatForm" class="chatbar"><input name="question" aria-label="Otázka asistentovi" maxlength="1500" required placeholder="Zeptejte se na faktury nebo platby…"><button class="btn primary" aria-label="Odeslat otázku">' + icon('send') + '</button></form></section>';
}
