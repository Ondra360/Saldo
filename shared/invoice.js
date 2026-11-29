// Shared by the editor and the server. Monetary amounts are integer haléře.
function invoiceLineTotals(line) {
  const quantity = BigInt(Math.round(line.quantity * 1000));
  const discount = BigInt(Math.round(line.discount * 100));
  const net = Number((quantity * BigInt(line.price) * (10000n - discount) + 5000000n) / 10000000n);
  const vat = Math.round(net * (line.rate ?? 0) / 100);
  return { net, vat, gross: net + vat };
}
function invoiceSum(items, round) {
  const subtotal = items.reduce((sum, item) => sum + invoiceLineTotals(item).gross, 0);
  const total = round ? Math.round(subtotal / 100) * 100 : subtotal;
  return { subtotal, total, rounding: total - subtotal };
}
function invoiceIban(account) {
  const value = account.replace(/\s/g, '').toUpperCase();
  const domestic = /^(?:(\d{1,6})-)?(\d{1,10})\/(\d{4})$/.exec(value);
  if (domestic) {
    const bban = domestic[3] + (domestic[1] || '').padStart(6, '0') + domestic[2].padStart(10, '0');
    const digits = 98 - Number(BigInt(bban + '123500') % 97n);
    return 'CZ' + String(digits).padStart(2, '0') + bban;
  }
  if (/^CZ\d{22}$/.test(value) && BigInt(value.slice(4) + '1235' + value.slice(2, 4)) % 97n === 1n) return value;
  return '';
}
