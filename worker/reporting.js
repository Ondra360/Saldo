function reportingPeriod(value) {
  const month = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value);
  if (month) {
    const start = month[1] + '-' + month[2] + '-01';
    const end = new Date(Date.UTC(Number(month[1]), Number(month[2]), 0)).toISOString().slice(0,10);
    return { label:'měsíc ' + month[2] + '/' + month[1], start, end };
  }
  const quarter = /^(\d{4})-Q([1-4])$/.exec(value);
  check(quarter, 'Vyberte platný měsíc nebo kvartál.');
  const first = (Number(quarter[2]) - 1) * 3 + 1;
  return { label:quarter[2] + '. čtvrtletí ' + quarter[1], start:quarter[1] + '-' + String(first).padStart(2,'0') + '-01', end:new Date(Date.UTC(Number(quarter[1]), first + 2, 0)).toISOString().slice(0,10) };
}
function customerIco(invoice, contacts) {
  const contact = contacts.get(invoice.contact_id);
  if (contact?.ico) return contact.ico;
  return (invoice.document?.buyerDetails || '').match(/IČO\s*:?\s*(\d{8})/i)?.[1] || '';
}
function vatRows(invoice) {
  const items = invoice.document?.items || [];
  const totals = new Map();
  for (const item of items) {
    const line = invoiceLineTotals(item), rate = item.rate;
    const total = totals.get(rate) || { net:0, tax:0, gross:0 };
    total.net += line.net; total.tax += line.vat; total.gross += line.gross;
    totals.set(rate,total);
  }
  return [...totals].map(([rate, values]) => ({ rate, ...values }));
}
async function accountingReport(db, owner, value) {
  const period = reportingPeriod(clean(value,12));
  const contacts = new Map((await all(sql(db,'SELECT id,details FROM contacts WHERE owner=?',owner))).map(row => [row.id, JSON.parse(row.details)]));
  const invoices = await all(sql(db,'SELECT * FROM invoices WHERE owner=? AND issued>=? AND issued<=? ORDER BY issued,number',owner,period.start,period.end));
  check(invoices.length <= 500, 'Období obsahuje příliš mnoho dokladů pro jeden e-mail. Zvolte kratší období.');
  const summary = new Map(), missing = [];
  const rows = invoices.map(invoice => {
    invoice.document = invoice.document ? JSON.parse(invoice.document) : null;
    const vat = vatRows(invoice);
    if (!vat.length) missing.push(invoice.number);
    for (const row of vat) {
      const total = summary.get(row.rate) || { net:0, tax:0, gross:0 };
      total.net += row.net; total.tax += row.tax; total.gross += row.gross;
      summary.set(row.rate,total);
    }
    return { number:invoice.number, issued:invoice.issued, taxDate:invoice.document?.taxDate || invoice.issued, customer:invoice.customer, ico:customerIco(invoice,contacts), amount:invoice.amount, vat };
  });
  return { period, rows, vat:[...summary].sort(([a],[b]) => (a ?? -1) - (b ?? -1)).map(([rate, values]) => ({rate,...values})), missing };
}
function reportMoney(amount) { return new Intl.NumberFormat('cs-CZ',{style:'currency',currency:'CZK'}).format(amount / 100); }
function htmlReport(report) {
  const escape = value => String(value ?? '').replace(/[&<>"']/g,char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const vat = report.vat.map(row => '<tr><td>'+escape(row.rate == null ? 'Bez DPH' : row.rate+' %')+'</td><td>'+escape(reportMoney(row.net))+'</td><td>'+escape(reportMoney(row.tax))+'</td><td>'+escape(reportMoney(row.gross))+'</td></tr>').join('') || '<tr><td colspan="4">Žádné položky s rozpisem DPH.</td></tr>';
  const rows = report.rows.map(row => '<tr><td>'+escape(row.number)+'</td><td>'+escape(row.taxDate)+'</td><td>'+escape(row.customer)+'</td><td>'+escape(row.ico || '—')+'</td><td>'+escape(row.vat.map(v => v.rate == null ? 'bez DPH' : v.rate+' %').join(', ') || 'chybí položky')+'</td><td>'+escape(reportMoney(row.amount))+'</td></tr>').join('') || '<tr><td colspan="6">V období nejsou vystavené faktury.</td></tr>';
  return '<h2>Saldo · podklady pro účetní</h2><p><b>Období:</b> '+escape(report.period.label)+' ('+escape(report.period.start)+' až '+escape(report.period.end)+')</p><h3>DPH – vystavené faktury</h3><table border="1" cellpadding="6" cellspacing="0"><tr><th>Sazba</th><th>Základ</th><th>DPH</th><th>Celkem</th></tr>'+vat+'</table><h3>Doklady pro kontrolní hlášení</h3><p>Údaje slouží jako podklad pro zpracování účetní. Nejde o elektronické podání kontrolního hlášení.</p><table border="1" cellpadding="6" cellspacing="0"><tr><th>Faktura</th><th>DUZP</th><th>Odběratel</th><th>IČO</th><th>DPH</th><th>Celkem</th></tr>'+rows+'</table>'+(report.missing.length ? '<p><b>Pozor:</b> Doklady bez položek a rozpisu DPH: '+escape(report.missing.join(', '))+'. Doplňte je před odesláním přiznání.</p>' : '');
}
