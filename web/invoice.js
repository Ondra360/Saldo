const decimalAmount = new Intl.NumberFormat('cs-CZ', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const invoiceMoney = amount => decimalAmount.format(amount / 100);
const invoiceNumber = value => value.toLocaleString('cs-CZ', {maximumFractionDigits: 3});
const onPaper = text => esc(text || '').replace(/\r?\n/g, '<br>');
const paperPair = (label, value) => '<div class="paper-pair"><span>' + esc(label) + '</span><b>' + esc(value || '—') + '</b></div>';

function paymentQr(i, doc) {
  const iban = invoiceIban(doc.account || '');
  if (!iban || i.paid || doc.method !== 'Převodem') return '';
  const payload = 'SPD*1.0*ACC:' + iban + '*AM:' + ((i.amount - (i.received || 0)) / 100).toFixed(2) + '*CC:CZK' + (i.vs ? '*X-VS:' + i.vs : '');
  const qr = new InvoiceQRCode(0, 0); // Automatically selected size, medium error correction.
  qr.addData(payload);
  qr.make();
  const count = qr.getModuleCount();
  let cells = '';
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.isDark(row, col)) cells += 'M' + (col + 4) + ' ' + (row + 4) + 'h1v1h-1z';
    }
  }
  const size = count + 8;
  return '<div class="paper-qr"><svg role="img" aria-label="QR platba" shape-rendering="crispEdges" viewBox="0 0 ' + size + ' ' + size + '"><rect width="100%" height="100%" fill="white"/><path fill="black" d="' + cells + '"/></svg><b>QR platba</b></div>';
}

function invoicePaper(i) {
  const doc = i.document || {};
  const items = doc.items || [];
  const groups = new Map();
  const amounts = items.length ? invoiceSum(items, doc.round) : { subtotal: i.amount, rounding: 0 };
  const rows = items.map(item => {
    const line = invoiceLineTotals(item);
    if (item.rate !== null) {
      const group = groups.get(item.rate) || { net: 0, vat: 0, gross: 0 };
      for (const key of ['net', 'vat', 'gross']) group[key] += line[key];
      groups.set(item.rate, group);
    }
    const cells = [item.label, [invoiceNumber(item.quantity), item.unit].filter(Boolean).join(' '), invoiceMoney(item.price),
      invoiceNumber(item.discount) + ' %', invoiceMoney(line.net), item.rate === null ? '—' : item.rate + ' %',
      item.rate === null ? '—' : invoiceMoney(line.vat), invoiceMoney(line.gross)];
    return '<tr>' + cells.map(value => '<td>' + esc(value) + '</td>').join('') + '</tr>';
  }).join('');
  const legacyRow = '<tr><td>' + onPaper(i.description || 'Fakturované plnění') + '</td><td colspan="6"></td><td>' + invoiceMoney(i.amount) + '</td></tr>';
  const taxRows = [...groups].sort(([a], [b]) => a - b).map(([rate, val]) =>
    '<tr><td>' + invoiceMoney(val.net) + '</td><td>' + rate + ' %</td><td>' + invoiceMoney(val.vat) + '</td><td>' + invoiceMoney(val.gross) + '</td></tr>').join('');
  const net = items.reduce((sum, item) => sum + invoiceLineTotals(item).net, 0);
  const subtotal = '<div class="paper-subtotal"><span>Součet položek</span><span>' + (items.length ? invoiceMoney(net) : '') +
    '</span><span>' + (groups.size ? invoiceMoney(amounts.subtotal - net) : '') + '</span><span>' + invoiceMoney(amounts.subtotal) + '</span></div>';
  const kindName = {invoice:'FAKTURA',advance:'ZÁLOHOVÁ FAKTURA',settlement:'ZÚČTOVACÍ FAKTURA'}[doc.kind] || 'FAKTURA';
  const heading = (doc.taxDocument ? kindName + ' – DAŇOVÝ DOKLAD č. ' : kindName + ' č. ') + i.number;
  return '<article class="invoice-paper" aria-label="Faktura"><header class="paper-title"><b>' + esc(doc.supplier || '') + '</b><b>' + esc(heading) + '</b></header>' +
    (doc.tags ? '<p class="paper-tags">'+esc(doc.tags)+'</p>' : '') +
    '<section class="paper-parties"><div class="paper-seller"><div class="paper-address">Dodavatel:<strong>' + esc(doc.supplier || '—') + '</strong>' + onPaper(doc.sellerDetails) + '</div>' +
    '<div class="paper-rule"><b>Číslo účtu</b> ' + esc(doc.account || '—') + '</div><div class="paper-dates">' + paperPair('Forma úhrady:', doc.method) +
    paperPair('Datum vystavení:', date(i.issued)) + paperPair('Datum splatnosti:', date(i.due)) +
    (doc.taxDate ? paperPair('Datum uskutečnění plnění:', date(doc.taxDate)) : '') + '</div></div>' +
    '<div class="paper-buyer"><div class="paper-symbols">' + paperPair('Variabilní symbol:', i.vs) + paperPair('Konstantní symbol:', doc.constant) + '</div>' +
    '<div class="paper-address">Odběratel:<strong>' + esc(i.customer) + '</strong>' + onPaper(doc.buyerDetails) + '</div>' +
    (doc.order ? '<div class="paper-rule"><b>Číslo objednávky: ' + esc(doc.order) + '</b></div>' : '') + '</div></section>' +
    '<table class="paper-items"><colgroup><col class="item-name"><col><col><col><col><col><col><col></colgroup><thead><tr>' +
    ['Označení položky', 'Množství', 'J. cena', 'Sleva', 'Cena', '% DPH', 'DPH', 'Kč celkem'].map(s => '<th>' + s + '</th>').join('') +
    '</tr></thead><tbody>' + ((doc.intro || i.description) ? '<tr><td colspan="8">' + onPaper(doc.intro || i.description) + '</td></tr>' : '') + (items.length ? rows : legacyRow) + '</tbody></table>' +
    '<section class="paper-summary">' + subtotal + (doc.round && items.length ? paperPair('Zaokrouhlení', invoiceMoney(amounts.rounding)) : '') +
    (i.received ? paperPair('Celkem za fakturu',invoiceMoney(i.amount))+paperPair('Již uhrazeno',invoiceMoney(i.received)) : '') + paperPair('CELKEM K ÚHRADĚ Kč', invoiceMoney(i.amount-(i.received||0))) + '</section><section class="paper-issued"><b>Vystavil:</b> ' + esc(doc.issuer || '') + paymentQr(i, doc) + '</section>' +
    (taxRows ? '<section class="paper-tax"><span>Rekapitulace DPH v Kč:</span><table><thead><tr><th>Základ v Kč</th><th>Sazba</th><th>DPH v Kč</th><th>Celkem s DPH v Kč</th></tr></thead><tbody>' + taxRows + '</tbody></table></section>' : '') +
    '<section class="paper-sign"><span>Převzal:</span><span>Razítko:</span></section><footer class="paper-footer">' + onPaper(doc.footer) + onPaper(doc.register) + '<div>Vystaveno v aplikaci Saldo</div></footer></article>';
}

function itemEditor(item = {}) {
  const input = (key, label, type, value, attrs) => field(key, label, type, value, attrs);
  return '<fieldset class="item-editor"><legend>Položka</legend>' +
    input('itemLabel', 'Označení položky', 'text', item.label || '', 'required maxlength="200"') +
    input('quantity', 'Množství', 'number', item.quantity ?? 1, 'required min="0.001" max="9999999" step="0.001"') +
    input('unit', 'Jednotka', 'text', item.unit ?? 'ks', 'maxlength="12"') +
    input('price', 'Jednotková cena bez DPH (Kč)', 'number', item.price == null ? '' : item.price / 100, 'required min="0" max="9999999999.99" step="0.01"') +
    input('discount', 'Sleva (%)', 'number', item.discount ?? 0, 'required min="0" max="100" step="0.01"') +
    input('rate', 'DPH (%)', 'number', item.rate ?? '', 'min="0" max="100" step="1" placeholder="Bez rozpisu"') +
    '<button type="button" class="btn remove-item">Odebrat položku</button></fieldset>';
}

function documentTypePicker(doc = {}) {
  const labels = {invoice:'Faktura',advance:'Zálohová',settlement:'Zúčtovací'};
  return '<label>Typ dokladu<select name="documentKind" class="full">'+Object.entries(labels).map(([value,label]) => '<option value="'+value+'"'+((doc.kind || 'invoice')===value?' selected':'')+'>'+label+'</option>').join('')+'</select></label>';
}
function documentEditor(doc = {}, includeBuyer = true, includeOrder = true, includeKind = true) {
  const text = (name, label, placeholder = '') => '<label>' + label + '<textarea name="' + name + '" maxlength="600" placeholder="' + placeholder + '">' + esc(doc[name]) + '</textarea></label>';
  const info = (name, label) => field(name, label, 'text', doc[name] || '', 'maxlength="180"');
  return '<details class="invoice-fields"' + (doc.version ? ' open' : '') + '><summary>' + (includeBuyer ? 'Dodavatel, odběratel a platební údaje' : 'Dodavatel a platební údaje') + '</summary><div class="formgrid">' +
    (includeKind ? documentTypePicker(doc) : '') + supplierPicker(doc) + info('supplier', 'Název dodavatele') + info('account', 'Číslo účtu / kód banky nebo český IBAN') +
    text('sellerDetails', 'Údaje dodavatele', 'Adresa, IČO, DIČ a kontakt') + (includeBuyer ? text('buyerDetails', 'Údaje odběratele', 'Adresa, IČO, DIČ a kontakt') : '') +
    '<label>Forma úhrady<select name="method"><option value="">Nevyplněno</option>' +
    ['Převodem', 'Kartou', 'Hotově', 'Dobírkou', 'Jiná'].map(v => '<option' + (doc.method === v ? ' selected' : '') + '>' + v + '</option>').join('') + '</select></label>' +
    info('constant', 'Konstantní symbol') + (includeOrder ? info('order', 'Číslo objednávky') : '') + info('issuer', 'Vystavil/a') +
    field('taxDate', 'Datum uskutečnění plnění', 'date', doc.taxDate || '') + text('tags', 'Štítky dokladu', 'Například servis, listopad') + text('intro', 'Věta před položkami', 'Krátká informace pro odběratele') + text('footer', 'Poděkování / patička', 'Například Děkujeme za spolupráci') + text('register', 'Právní text v zápatí', 'Například zápis v obchodním rejstříku') +
    '<label class="check"><input type="checkbox" name="taxDocument"' + (doc.taxDocument ? ' checked' : '') + '>Označit jako daňový doklad</label></div></details>' +
    '<div class="invoice-lines">' + (doc.items || []).map(itemEditor).join('') + '</div>' + button('Přidat položku', 'addItem', 'plus') +
    '<label class="check rounding"><input type="checkbox" name="round"' + (doc.round ? ' checked' : '') + '>Zaokrouhlit součet na celé Kč</label><output class="line-sum" aria-live="polite"></output>';
}

function collectDocument(form) {
  const value = name => form.elements.namedItem(name)?.value.trim() || '';
  const doc = {};
  for (const key of ['supplier', 'account', 'sellerDetails', 'buyerDetails', 'method', 'constant', 'order', 'issuer', 'taxDate', 'register', 'tags', 'intro', 'footer']) doc[key] = value(key);
  doc.kind = value('documentKind') || 'invoice';
  doc.round = form.elements.round.checked;
  doc.taxDocument = form.elements.taxDocument.checked;
  doc.items = [...form.querySelectorAll('.item-editor')].map(row => {
    const get = name => row.querySelector('[name="' + name + '"]').value;
    return { label: get('itemLabel'), quantity: Number(get('quantity')), unit: get('unit'), price: Math.round(Number(get('price')) * 100),
      rate: get('rate') === '' ? null : Number(get('rate')), discount: Number(get('discount')) };
  });
  return doc;
}

function updateInvoiceSum(form) {
  const doc = collectDocument(form);
  const amount = form.elements.amount;
  const hasItems = doc.items.length > 0;
  form.querySelector('.rounding').hidden = !hasItems;
  if (amount) {
    if (hasItems && !amount.readOnly) amount.dataset.manual = amount.value;
    if (!hasItems && amount.readOnly) amount.value = amount.dataset.manual || '';
    amount.readOnly = hasItems;
  }
  if (doc.items.some(item => !Number.isSafeInteger(item.price) || !Number.isSafeInteger(Math.round(item.quantity * 1000)) || !Number.isFinite(item.discount))) {
    form.querySelector('.line-sum').textContent = 'Zkontrolujte číselné údaje položky.';
    return;
  }
  const total = invoiceSum(doc.items, doc.round).total;
  if (hasItems && amount) amount.value = (total / 100).toFixed(2);
  form.querySelector('.line-sum').textContent = hasItems ? 'Součet položek k úhradě: ' + invoiceMoney(total) + ' Kč' : '';
}

document.addEventListener('input', event => {
  if (event.target.closest('.item-editor, .rounding')) updateInvoiceSum(event.target.form);
});
window.addEventListener('beforeprint', () => {
  document.getElementById('printed-invoice')?.remove();
  const paper = document.querySelector('dialog[open] .invoice-paper');
  if (!paper) return;
  const copy = paper.cloneNode(true);
  copy.id = 'printed-invoice';
  document.body.append(copy);
});
window.addEventListener('afterprint', () => document.getElementById('printed-invoice')?.remove());

function editDocument(id) {
  const i = data.invoices.find(row => row.id === id);
  if (!i) return;
  modal('Údaje faktury ' + i.number, '<form id="docForm" data-id="' + esc(id) + '" data-version="' + esc(i.document?.version || '') + '" class="flow"><p>' +
    esc(i.customer) + ' · Evidovaná částka ' + invoiceMoney(i.amount) + ' Kč</p>' + documentEditor(i.document || {}) +
    '<div class="formfoot">' + button('Zpět', 'invoice:' + id) + '<button class="btn primary">Uložit údaje</button></div></form>');
  updateInvoiceSum($('#docForm'));
}

