'use strict';

const $ = q => document.querySelector(q),
  esc = v => String(v ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[ch]);
const icons = {
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  invoice: 'M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6',
  spark: 'm12 3 2.1 6.9L21 12l-6.9 2.1L12 21l-2.1-6.9L3 12l6.9-2.1z M20 2v4 M18 4h4',
  chat: 'M4 4h16v12H9l-5 4z M8 9h8 M8 12h5',
  clock: 'M12 3a9 9 0 1 0 .01 0 M12 7v5l3 2',
  settings: 'M3 7h5 M12 7h9 M3 17h10 M17 17h4 M10 4v6 M15 14v6',
  plus: 'M12 5v14 M5 12h14',
  search: 'M10 3a7 7 0 1 0 .01 0 M15 15l6 6',
  bell: 'M5 17h14l-2-3V9a5 5 0 0 0-10 0v5z M10 20h4',
  menu: 'M3 6h18 M3 12h18 M3 18h18',
  down: 'm7 10 5 5 5-5',
  chev: 'm9 6 6 6-6 6',
  wallet: 'M3 6h16v14H3z M3 6l13-3v3 M14 11h7v5h-7z',
  paid: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0 M8 12l3 3 5-6',
  late: 'M12 3 2 20h20z M12 9v5 M12 16v1',
  mail: 'M3 5h18v14H3z M3 6l9 7 9-7',
  history: 'M3 11a9 9 0 1 1 2 7 M3 5v6h6 M12 7v5l3 2',
  chart: 'M4 3v17h17 M7 14l4-5 4 3 5-7',
  building: 'M4 21V5l10-2v18 M14 10h6v11 M2 21h20 M8 8h2 M8 12h2 M8 16h2',
  calendar: 'M3 6h18v15H3z M7 3v6 M17 3v6 M3 11h18',
  x: 'M6 6l12 12 M18 6 6 18',
  send: 'M3 4l18 8-18 8 3-8z M6 12h15',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z M10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3',
  sync: 'M3 10a9 9 0 0 1 15-5l3 3 M21 3v5h-5 M21 14a9 9 0 0 1-15 5l-3-3 M3 21v-5h5'
};
const icon = k => '<span class="ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="' + icons[k] + '"/></svg></span>';
const logo = '<svg aria-hidden="true" viewBox="0 0 40 40" fill="none"><path d="M29 4H16a9 9 0 0 0-7.8 4.5L3 17h21a6 6 0 0 0 5.2-3L35 4z" fill="currentColor"/><path d="M11 36h13a9 9 0 0 0 7.8-4.5L37 23H16a6 6 0 0 0-5.2 3L5 36z" fill="currentColor"/></svg>';
const views = {
  dashboard: ['Přehled', 'grid'],
  invoices: ['Faktury', 'invoice'],
  contacts: ['Odběratelé','building'],
  statistics: ['Statistiky','chart'],
  payments: ['AI kontrola plateb', 'spark'],
  assistant: ['Finanční asistent', 'chat'],
  history: ['Historie změn', 'history'],
  settings: ['Nastavení', 'settings']
};
const statuses = {
  paid: ['Zaplaceno', 'green'],
  debt: ['Nezaplaceno', 'amber'],
  overdue: ['Po splatnosti', 'red'],
  auto: ['Automaticky spárováno', 'green'],
  document: ['Přiřazený doklad', 'green'],
  confirmed: ['Potvrzeno', 'green'],
  review: ['K potvrzení', 'amber'],
  unmatched: ['Nepřiřazeno', ''],
  suspicious: ['Nejasná platba', 'red'],
  recorded: ['Odeslaná faktura', 'green']
};
const kindNames = {
  incoming: 'Přijatá platba',
  outgoing: 'Odeslaná platba',
  invoice: 'Faktura',
  'sent-invoice': 'Odeslaná faktura',
  order: 'Objednávka',
  refund: 'Vrácení peněz',
  reminder: 'Upomínka',
  unknown: 'Finanční zpráva'
};
let data,
  page = 'dashboard',
  filter = 'all',
  query = '',
  months = 6,
  chat = [],
  busyScan = false,
  labels = null,
  toastTimer,
  chartPoints = [];
const cz = (n, dec) => new Intl.NumberFormat('cs-CZ', {
    maximumFractionDigits: dec ?? 2
  }).format(n),
  money = n => n == null ? 'Neuvedeno' : cz(n / 100) + ' Kč',
  date = v => v ? new Date(v.length === 10 ? v + 'T12:00:00' : v).toLocaleDateString('cs-CZ', {
    timeZone: 'Europe/Prague'
  }) : '—',
  stamp = v => v ? new Date(v).toLocaleString('cs-CZ', {
    timeZone: 'Europe/Prague',
    dateStyle: 'short',
    timeStyle: 'short'
  }) : 'Dosud neproběhla';
const status = i => i.paid ? 'paid' : i.due < data.today ? 'overdue' : 'debt',
  pill = k => '<span class="pill ' + statuses[k][1] + '">' + statuses[k][0] + '</span>';
const button = (label, action, ic = '', cls = '') => '<button type="button" class="btn ' + cls + '" data-act="' + esc(action) + '">' + (ic ? icon(ic) : '') + esc(label) + '</button>';
const empty = (ic, title, desc) => '<div class="empty"><span class="big-icon">' + icon(ic) + '</span><h3>' + esc(title) + '</h3><p>' + esc(desc) + '</p></div>';
const link = (id, label, action = 'invoice') => '<button class="linkbtn" data-act="' + action + ':' + esc(id) + '">' + esc(label) + '</button>';
function toast(s) {
  const el = $('#toast');
  el.textContent = s;
  el.className = 'show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.className = '', 4500);
}
async function api(path, body) {
  const r = await fetch('/api/' + path, body === undefined ? {} : {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  let d;
  if (r.status === 401 && data?.accountsEnabled) location.replace('/');
  try {
    d = await r.json();
  } catch {
    throw Error('Server nevrátil odpověď.');
  }
  if (!r.ok) throw Error(d.error || 'Požadavek selhal.');
  return d;
}
async function refresh() {
  data = await api('state');
  render();
}
function go(p, f = 'all') {
  filter = f;
  query = '';
  document.body.classList.remove('navopen');
  if (location.hash === '#' + p) render();else location.hash = p;
}
function modal(title, body) {
  const m = $('#modal');
  m.innerHTML = '<div class="card-head"><h2>' + esc(title) + '</h2><button class="round close" aria-label="Zavřít" data-act="close">' + icon('x') + '</button></div>' + body + '<p class="formerr" role="alert"></p>';
  if (!m.open) m.showModal();
}
function head(title, desc, actions = '') {
  return '<div class="page-head"><div><h1>' + title + '</h1><p class="eyedate">' + desc + '</p></div><div class="actions">' + actions + '</div></div>';
}
function tabs(map) {
  return '<div class="tabs">' + Object.entries(map).map(([k, v]) => '<button class="' + (filter === k ? 'sel' : '') + '" data-act="filter:' + k + '">' + v + '</button>').join('') + '</div>';
}
function navitem(k) {
  return '<button class="nav-item ' + (page === k ? 'active' : '') + '" ' + (page === k ? 'aria-current="page"' : '') + ' data-act="go:' + k + '">' + icon(views[k][1]) + views[k][0] + '</button>';
}
function render() {
  if (!data) return;
  page = location.hash.slice(1).split('?')[0] || 'dashboard';
  if (!views[page]) page = 'dashboard';
  document.title = views[page][0] + ' · Saldo';
  $('#sidebar').innerHTML = '<div class="brand">' + logo + 'Saldo</div><div class="nav-label">PRACOVNÍ PROSTOR</div>' + ['dashboard', 'invoices', 'contacts', 'statistics', 'payments', 'assistant'].map(navitem).join('') + '<div class="nav-label">SPRÁVA</div>' + navitem('history') + navitem('settings') + '<div class="nav-bottom"><div class="workspace"><span class="avatar">' + icon('building') + '</span><div><strong>Moje firma</strong><small>Pracovní prostor</small></div></div></div>';
  const alerts = unread();
  $('#top').innerHTML = '<div class="crumb"><button class="menu-button" aria-label="Navigace" data-act="menu">' + icon('menu') + '</button><span>Pracovní prostor</span>' + icon('chev') + '<b>' + views[page][0] + '</b></div><div class="tools"><button class="searchbtn" data-act="search" aria-label="Vyhledat">' + icon('search') + '<span>Vyhledat</span><span class="key">Ctrl K</span></button><button class="round" data-act="notifications" aria-label="Upozornění">' + icon('bell') + (alerts.length ? '<i class="notice-dot"></i>' : '') + '</button><button class="avatar top-av" data-act="go:settings" aria-label="Nastavení pracovního prostoru">' + icon('building') + '</button></div>';
  if (data.accountsEnabled) $('.tools').insertAdjacentHTML('beforeend', button('Odhlásit se','logout'));
  $('#main').innerHTML = {
    dashboard,
    invoices: invoicePage,
    contacts: directoryPage,
    statistics: statisticsPage,
    payments: paymentPage,
    assistant: assistantPage,
    history: historyPage,
    settings: settingsPage
  }[page]();
  if (page === 'dashboard') requestAnimationFrame(draw);
  if (page === 'invoices') refreshSelection();
}
function newFindings() {
  let since = '';
  try {
    since = localStorage.getItem('saldo-notices') || '';
  } catch {}
  return data.findings.filter(f => f.created > since);
}
function unread() { return data.settings.notify ? newFindings() : []; }
function metric(label, value, note, ic, color, hero = false) {
  return '<article class="metric ' + (hero ? 'topmetric' : '') + '">' + (hero ? '<canvas id="ribbon" aria-hidden="true"></canvas>' : '') + '<div class="m-label"><span class="tile-icon ' + color + '">' + icon(ic) + '</span>' + label + '</div><strong>' + value + '</strong><small>' + note + '</small></article>';
}
function tableInv(rows, selectable = false) {
  const all = selectable ? '<th><input id="selectVisible" type="checkbox" aria-label="Vybrat všechny zobrazené faktury"></th>' : '';
  return '<div class="scroll"><table><thead><tr>' + all + '<th>Číslo faktury</th><th>Odběratel</th><th>Splatnost</th><th>Částka</th><th>Stav</th></tr></thead><tbody>' + rows.map(i => '<tr>' + (selectable ? '<td><input type="checkbox" data-invoice-check="'+esc(i.id)+'" aria-label="Vybrat fakturu '+esc(i.number)+'"></td>' : '') + '<td>' + link(i.id, i.number) + '</td><td>' + esc(i.customer) + '</td><td>' + date(i.due) + '</td><td>' + money(i.amount) + '</td><td>' + pill(status(i)) + (i.received && !i.paid ? '<small class="part-note">Uhrazeno '+money(i.received)+'</small>' : '') + '</td></tr>').join('') + '</tbody></table></div>' + (rows.length ? '' : empty('invoice', 'Žádné faktury', 'Vystavené faktury se zobrazí na tomto místě.'));
}
function cardhead(a, b, right = '') {
  return '<div class="card-head"><div><h2>' + a + '</h2>' + (b ? '<p class="meta">' + b + '</p>' : '') + '</div>' + right + '</div>';
}
function dashboard() {
  const inv = data.invoices,
    paid = inv.filter(i => i.paid),
    unpaid = inv.filter(i => !i.paid),
    late = unpaid.filter(i => status(i) === 'overdue'),
    sum = arr => arr.reduce((s, i) => s + i.amount, 0),
    open = arr => arr.reduce((s,i)=>s+i.amount-i.received,0),
    recent = inv.flatMap(i=>i.payments.map(p=>({...p,id:i.id,customer:i.customer}))).sort((a,b)=>b.date.localeCompare(a.date));
  const today = new Date(data.today + 'T12:00:00').toLocaleDateString('cs-CZ', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
  const waiting = data.findings.filter(f => ['review', 'suspicious', 'unmatched'].includes(f.status)).length;
  return head('Finanční přehled', today[0].toUpperCase() + today.slice(1), button('Nová faktura', 'new', 'plus', 'primary')) + '<section class="metrics">' + metric('Celkový příjem', money(inv.reduce((s,i)=>s+i.received,0)), 'Přijaté úhrady celkem', 'wallet', '', true) + metric('Zaplacené faktury', String(paid.length), money(sum(paid)) + ' uhrazeno', 'paid', 'mint') + metric('Nezaplacené faktury', String(unpaid.length), money(open(unpaid)) + ' k úhradě', 'clock', 'gold') + metric('Po splatnosti', String(late.length), money(open(late)) + ' po termínu', 'late', 'rose') + '</section><section class="dashgrid"><article class="panel">' + cardhead('Vývoj příjmů', 'Přijaté úhrady podle měsíce', '<select id="months" aria-label="Období grafu">' + [3, 6, 12].map(n => '<option value="' + n + '" ' + (n === months ? 'selected' : '') + '>' + n + ' měsíců</option>').join('') + '</select>') + '<div class="chart-box"><canvas class="chart" id="chartCanvas" tabindex="0" aria-label="Měsíční příjmy, pomocí šipek vyberete měsíc"></canvas></div><div class="chart-foot"><i class="legendline"></i>Příjmy <span class="chart-tip" id="chartTip"></span></div></article><article class="panel aipanel"><div class="aihead"><span class="big-icon">' + icon('spark') + '</span><h2>AI kontrola plateb</h2></div><h3>' + (data.email ? waiting + ' k ruční kontrole' : 'Propojte svou schránku') + '</h3><p class="sub">' + (data.email ? esc(data.email) : 'Najděte potvrzení o úhradě v e-mailech a přiřaďte je k fakturám.') + '</p><div class="health"><span>' + (data.email ? 'Poslední kontrola' : 'E-mailová schránka') + '</span><span class="pill ' + (data.email ? 'green' : '') + '">' + (data.email ? stamp(data.last) : 'Nepřipojeno') + '</span></div>' + button(data.email ? 'Otevřít kontrolu plateb' : 'Připojit e-mail', data.email ? 'go:payments' : 'mailsetup', data.email ? 'spark' : 'mail', 'light') + '</article></section><section class="panel tablebox">' + cardhead('Poslední faktury', '', button('Všechny faktury', 'go:invoices', '', 'inline')) + tableInv(inv.slice(0, 5)) + '</section><br><section class="two"><article class="panel">' + cardhead('Nedávné platby', '') + (recent.length ? recent.slice(0,5).map(i => '<div class="entry"><div>' + link(i.id, i.customer) + '<p class="meta">' + date(i.date) + '</p></div><b>' + money(i.amount) + '</b></div>').join('') : empty('wallet', 'Zatím žádné úhrady', 'Přehled se doplní po první přijaté platbě.')) + '</article><article class="panel">' + cardhead('Poslední aktivita', '', button('Historie', 'go:history', '', 'inline')) + activity() + '</article></section>';
}
function activity() {
  const events = [...data.history.map(h => ({
    at: h.created,
    text: histName(h),
    act: 'audit:' + h.id
  })), ...data.findings.map(f => ({
    at: f.created,
    text: 'Nalezeno · ' + (f.facts.number || f.subject),
    act: 'finding:' + f.id
  })), ...data.invoices.map(i => ({
    at: i.created,
    text: 'Vystavena faktura ' + i.number,
    act: 'invoice:' + i.id
  }))];
  if (data.last) events.push({
    at: data.last,
    text: 'Dokončena kontrola schránky',
    act: 'go:payments'
  });
  return events.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5).map(e => '<div class="entry">' + button(e.text, e.act, '', 'inline') + '<small>' + stamp(e.at) + '</small></div>').join('') || empty('history', 'Zatím bez aktivity', 'Zde uvidíte vystavení faktur, nálezy a změny úhrad.');
}
function canvasCtx(c) {
  const r = c.getBoundingClientRect(),
    d = window.devicePixelRatio || 1;
  c.width = r.width * d;
  c.height = r.height * d;
  const ctx = c.getContext('2d');
  ctx.scale(d, d);
  return [ctx, r.width, r.height];
}
function draw() {
  const hero = $('#ribbon'),
    can = $('#chartCanvas');
  if (!hero || !can) return;
  let [h, w, z] = canvasCtx(hero);
  for (let i = 0; i < 38; i++) {
    h.beginPath();
    h.strokeStyle = 'rgba(230,184,220,' + (0.20 + 0.18 * Math.sin(i / 36 * Math.PI)) + ')';
    h.lineWidth = .85;
    for (let x = -1; x < w + 2; x += 2) {
      const t = x / w,
        y = z * (.94 - .67 * t + .13 * Math.sin(7 * t + i * .055)) + (i - 18) * 2.6 + (i - 18) * .9 * Math.sin(5 * t);
      if (x === -1) h.moveTo(x, y);else h.lineTo(x, y);
    }
    h.stroke();
  }
  const [c, cw, ch] = canvasCtx(can),
    end = new Date(data.today + 'T12:00:00Z');
  chartPoints = [];
  for (let i = months - 1; i >= 0; i--) {
    const m = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - i, 1)),
      key = m.toISOString().slice(0, 7);
    chartPoints.push({
      name: m.toLocaleDateString('cs-CZ', {
        month: 'short',
        timeZone: 'UTC'
      }).replace('.', ''),
      full: m.toLocaleDateString('cs-CZ', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC'
      }),
      amount: data.invoices.flatMap(v=>v.payments).filter(p=>p.date.startsWith(key)).reduce((s,p)=>s+p.amount,0)
    });
  }
  const max = Math.max(10000, ...chartPoints.map(p => p.amount)),
    unit = Math.pow(10, Math.floor(Math.log10(max))),
    top = Math.ceil(max / unit) * unit,
    l = 53,
    r = cw - 9,
    b = ch - 23,
    t = 12;
  c.font = '11px "Segoe UI",sans-serif';
  c.textAlign = 'right';
  for (let i = 0; i <= 3; i++) {
    const y = b - (b - t) * i / 3;
    c.fillStyle = '#817784';
    c.fillText(new Intl.NumberFormat('cs-CZ', {
      notation: 'compact',
      maximumFractionDigits: 1
    }).format(top * i / 3), l - 8, y + 3);
    c.beginPath();
    c.setLineDash([3, 4]);
    c.strokeStyle = '#e6dfe7';
    c.moveTo(l, y);
    c.lineTo(r, y);
    c.stroke();
  }
  c.setLineDash([]);
  chartPoints.forEach((p, i) => {
    p.x = l + (r - l) * i / (months - 1);
    p.y = b - (b - t) * p.amount / top;
  });
  c.beginPath();
  chartPoints.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y));
  c.strokeStyle = '#885997';
  c.lineWidth = 2;
  c.stroke();
  c.lineTo(r, b);
  c.lineTo(l, b);
  c.closePath();
  c.fillStyle = '#ab7db41f';
  c.fill();
  chartPoints.forEach((p, i) => {
    c.fillStyle = '#875996';
    c.beginPath();
    c.arc(p.x, p.y, 3, 0, Math.PI * 2);
    c.fill();
    if (cw > 420 || months < 12 || i % 2 === 0) {
      c.fillStyle = '#796f7b';
      c.textAlign = i === 0 ? 'left' : i === months - 1 ? 'right' : 'center';
      c.fillText(p.name, p.x, ch - 3);
    }
  });
  can.setAttribute('aria-label', chartPoints.map(p => p.full + ' ' + money(p.amount)).join(', '));
  can.onpointermove = e => {
    const x = e.clientX - can.getBoundingClientRect().left;
    showPoint(chartPoints.reduce((a, p) => Math.abs(p.x - x) < Math.abs(a.x - x) ? p : a, chartPoints[0]));
  };
  let pos = 0;
  can.onfocus = () => showPoint(chartPoints[pos]);
  can.onkeydown = e => {
    if (['ArrowRight', 'ArrowLeft'].includes(e.key)) {
      e.preventDefault();
      pos = Math.max(0, Math.min(months - 1, pos + (e.key === 'ArrowRight' ? 1 : -1)));
      showPoint(chartPoints[pos]);
    }
  };
}
function showPoint(p) {
  $('#chartTip').textContent = ' · ' + p.full + ' · ' + money(p.amount);
}
