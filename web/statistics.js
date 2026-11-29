const selectedInvoices = new Set();
let lastChecked = '', invoicePeriod = { from:'',to:'' };
let accounting = { mode:'month', month:'', quarter:'' }, accountingPreview = null;
function accountingPeriod() {
  return accounting.mode === 'quarter' ? accounting.quarter : accounting.month;
}
function accountingPreviewView() {
  if (!accountingPreview) return '<p class="meta">Zvolte období a klikněte na „Připravit podklady“.</p>';
  const table = rows => '<div class="scroll"><table><thead><tr><th>Sazba</th><th>Základ</th><th>DPH</th><th>Celkem</th></tr></thead><tbody>'+rows.map(row => '<tr><td>'+esc(row.rate == null ? 'Bez DPH' : row.rate+' %')+'</td><td>'+money(row.net)+'</td><td>'+money(row.tax)+'</td><td>'+money(row.gross)+'</td></tr>').join('')+'</tbody></table></div>';
  return '<p class="hint"><b>'+esc(accountingPreview.period.label)+'</b> · '+esc(accountingPreview.period.start)+' až '+esc(accountingPreview.period.end)+'</p>'+table(accountingPreview.vat)+
    '<p class="meta">Dokladů: '+accountingPreview.rows.length+'. '+(accountingPreview.missing.length ? 'Chybí rozpis DPH u: '+esc(accountingPreview.missing.join(', '))+'.' : 'Všechny doklady obsahují položky pro výpočet DPH.')+'</p>';
}
function accountingPanel() {
  if (!accounting.month) {
    accounting.month = data.today.slice(0,7);
    accounting.quarter = data.today.slice(0,4)+'-Q'+(Math.floor((Number(data.today.slice(5,7))-1)/3)+1);
  }
  const quarterOptions = Array.from({length:8},(_,index) => {
    const month = new Date(data.today+'T12:00:00Z'); month.setUTCMonth(month.getUTCMonth()-index*3);
    const key = month.getUTCFullYear()+'-Q'+(Math.floor(month.getUTCMonth()/3)+1);
    return [key,key.replace('-Q',' · ')+'. čtvrtletí'];
  });
  return '<section class="panel accounting-panel">'+cardhead('Podklady pro účetní','DPH a doklady potřebné pro zpracování kontrolního hlášení.')+
    '<form id="accountingForm" class="flow"><div class="finance-filters">'+reportSelect('accountingMode','Období',[['month','Měsíční DPH'],['quarter','Kvartální DPH']],accounting.mode)+
    (accounting.mode === 'quarter' ? reportSelect('accountingQuarter','Čtvrtletí',quarterOptions,accounting.quarter) : field('accountingMonth','Měsíc','month',accounting.month))+
    '</div><div class="formfoot"><button class="btn">Připravit podklady</button>'+button('Odeslat účetní e‑mailem','accountingEmail','mail','primary')+'</div></form><div id="accountingPreview">'+accountingPreviewView()+'</div></section>';
}
function selectionTotals(rows) {
  const out={amount:0,net:0,gross:0,received:0,open:0,unknown:0,paid:0,count:rows.length};
  for(const i of rows) {
    out.amount+=i.amount; out.received+=i.received; out.open+=i.amount-i.received;
    if(i.paid)out.paid++;
    const items=i.document?.items || [];
    out.gross+=items.length?invoiceSum(items,false).subtotal:i.amount;
    if(items.length)out.net+=items.reduce((sum,line)=>sum+invoiceLineTotals(line).net,0);
    else out.unknown++;
  }
  return out;
}
function valuesGrid(entries) {
  return '<dl class="finance-values">'+entries.map(([label,v])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl>';
}
function selectionPanel(rows) {
  const s=selectionTotals(rows);
  return valuesGrid([['Počet faktur',s.count],['Celkem k úhradě',money(s.amount)],['Bez DPH',s.unknown===s.count&&s.count?'—':money(s.net)],['S DPH před zaokrouhlením',money(s.gross)],['Uhrazeno',money(s.received)],['Zbývá uhradit',money(s.open)],['Plně zaplacené',s.paid+' z '+s.count]])+
    (s.unknown?'<p class="meta">U '+s.unknown+' faktur chybí rozpis položek. Součet bez DPH zahrnuje pouze doložené základy.</p>':'');
}
function selectedPanel() {
  const rows=data.invoices.filter(i=>selectedInvoices.has(i.id));
  return rows.length?'<section class="panel selection-panel"><div class="card-head"><h2>Vybrané faktury</h2>'+button('Zrušit výběr','clearInvoices')+'</div>'+selectionPanel(rows)+'</section>':'';
}
function invoicePeriodRows() {return data.invoices.filter(i=>(!invoicePeriod.from||i.issued>=invoicePeriod.from)&&(!invoicePeriod.to||i.issued<=invoicePeriod.to));}
function periodSummary() {
  return '<details class="panel period-panel"><summary>Souhrn všech faktur za období</summary><div class="finance-filters">'+field('invoiceFrom','Vystaveno od','date',invoicePeriod.from)+field('invoiceTo','Vystaveno do','date',invoicePeriod.to)+'</div><div id="periodSummary">'+periodResult()+'</div></details>';
}
function periodResult(){return invoicePeriod.from && invoicePeriod.to && invoicePeriod.from>invoicePeriod.to?'<p role="alert">Konec období musí být po jeho začátku.</p>':selectionPanel(invoicePeriodRows());}
function refreshSelection(){
  $('#selectionPanel').innerHTML=selectedPanel();
  const rows=invoiceRows(), count=rows.filter(i=>selectedInvoices.has(i.id)).length;
  const all=$('#selectVisible');
  if(all){all.checked=!!rows.length&&count===rows.length;all.indeterminate=count>0&&count<rows.length;}
  document.querySelectorAll('[data-invoice-check]').forEach(el=>el.checked=selectedInvoices.has(el.dataset.invoiceCheck));
}
function selectRow(el,shift){
  const ids=invoiceRows().map(i=>i.id),id=el.dataset.invoiceCheck;
  const a=ids.indexOf(lastChecked),b=ids.indexOf(id);
  const range=shift&&a>=0?ids.slice(Math.min(a,b),Math.max(a,b)+1):[id];
  for(const key of range) if(el.checked)selectedInvoices.add(key);else selectedInvoices.delete(key);
  lastChecked=id;refreshSelection();
}

const report={basis:'received',status:'all',customer:'',period:'6',from:'',to:'',year:'',first:'',second:''};
const monthName = n => new Date(Date.UTC(2000,n-1,15)).toLocaleDateString('cs-CZ',{month:'long',timeZone:'UTC'});
function periodEvents(invoices,basis){
  return invoices.flatMap(i=>basis==='issued'?[{date:i.issued,amount:i.amount}]:i.payments);
}
function reportBuckets(events,from,to,size){
  const result=new Map();
  for(const e of events) if(e.date>=from && e.date<=to){
    const key=e.date.slice(0,size);result.set(key,(result.get(key)||0)+e.amount);
  }
  return result;
}
function compareIncome(events,first,second){
  const buckets=reportBuckets(events,'0001','9999-12-31',7);
  const months=Array.from({length:12},(_,m)=>{
    const suffix='-'+String(m+1).padStart(2,'0');
    return {label:monthName(m+1),values:[buckets.get(first+suffix)||0,buckets.get(second+suffix)||0]};
  });
  const sums=[0,1].map(j=>months.reduce((v,row)=>v+row.values[j],0));
  return {months,sums,diff:sums[1]-sums[0],percent:sums[0]?(sums[1]-sums[0])*100/sums[0]:null};
}
function reportSelect(name,label,options,active) {
  return '<label>'+esc(label)+'<select name="'+esc(name)+'" data-report="'+name+'">'+options.map(([key,text])=>'<option value="'+esc(key)+'"'+(String(key)===String(active)?' selected':'')+'>'+esc(text)+'</option>').join('')+'</select></label>';
}
function barChart(rows,series) {
  const max=rows.reduce((largest,r)=>Math.max(largest,...r.values),1);
  return '<div class="bars" aria-label="Graf částek v Kč">'+rows.map(r=>'<div class="bar-row"><b>'+esc(r.label)+'</b><div>'+r.values.map((v,j)=>'<div class="bar-line" aria-label="'+esc(series[j]+', '+r.label+': '+money(v))+'"><div class="bar-track"><i class="bar-'+j+'" style="width:'+v/max*100+'%"></i></div><span>'+esc(money(v))+'</span></div>').join('')+'</div></div>').join('')+'</div>';
}
function monthOffset(day,offset){
  const d=new Date(day+'T12:00:00Z');d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+offset);return d.toISOString().slice(0,10);
}
function reportCustomerKey(i){return i.contact_id || 'name:'+i.customer;}
function statisticsPage(){
  const current=Number(data.today.slice(0,4));
  if(!report.first){report.first=String(current-1);report.second=report.year=String(current);report.from=monthOffset(data.today,-5);report.to=data.today;}
  const years=new Set([current-1,current,...[report.year,report.first,report.second].map(Number)]);
  const customers=new Map(data.contacts.map(c=>[c.id,c.name]));
  for(const i of data.invoices){
    if(!customers.has(reportCustomerKey(i)))customers.set(reportCustomerKey(i),i.customer);
    years.add(Number(i.issued.slice(0,4)));for(const p of i.payments)years.add(Number(p.date.slice(0,4)));
  }
  const yearOptions=[...years].sort((a,b)=>b-a).map(y=>[y,y]);
  const invoices=data.invoices.filter(i=>(!report.customer||reportCustomerKey(i)===report.customer)&&(report.status==='all'||(report.status==='debt'?!i.paid:status(i)===report.status)));
  const events=periodEvents(invoices,report.basis);
  const series=report.basis==='issued'?'Vystavená částka':'Přijaté úhrady';
  const filters=reportSelect('basis','Zobrazení',[['received','Skutečně přijaté platby'],['issued','Vystavené faktury']],report.basis)+
    reportSelect('status','Stav faktury dnes',[['all','Všechny faktury'],['paid','Zaplacené'],['debt','Nezaplacené i částečně uhrazené'],['overdue','Po splatnosti']],report.status)+
    reportSelect('customer','Odběratel',[['','Všichni odběratelé'],...[...customers].sort((a,b)=>a[1].localeCompare(b[1],'cs'))],report.customer)+
    reportSelect('period','Období',[['3','3 měsíce'],['6','6 měsíců'],['12','12 měsíců'],['custom','Vlastní období'],['year','Vybraný rok'],['annual','Roční přehled'],['compare','Porovnání dvou roků']],report.period);
  let controls='',body='';
  if(report.period==='compare'){
    controls=reportSelect('first','První rok',yearOptions,report.first)+reportSelect('second','Druhý rok',yearOptions,report.second);
    const c=compareIncome(events,report.first,report.second);
    body=valuesGrid([[report.first,money(c.sums[0])],[report.second,money(c.sums[1])],['Rozdíl',money(c.diff)],['Změna',c.percent===null?'— (nulový základ)':cz(c.percent)+' %']])+
      '<h3>Celkem za rok</h3>'+barChart([report.first,report.second].map((y,j)=>({label:y,values:[c.sums[j]]})),[series])+
      '<h3>Jednotlivé měsíce</h3><div class="bar-legend"><span>'+esc(report.first)+'</span><span>'+esc(report.second)+'</span></div>'+barChart(c.months,[report.first,report.second]);
  }else{
    let from,to;
    if(report.period==='custom'){
      controls=field('reportFrom','Od','date',report.from)+field('reportTo','Do','date',report.to);from=report.from;to=report.to;
    }else if(report.period==='annual'){
      from=Math.min(...years)+'-01-01';to=Math.max(...years)+'-12-31';
    }else if(report.period==='year'){
      controls=reportSelect('year','Rok',yearOptions,report.year);from=report.year+'-01-01';to=report.year+'-12-31';
    }else {from=monthOffset(data.today,1-Number(report.period));to=data.today;}
    if(!from||!to||from>to)body='<p role="alert">Zvolte platný začátek a konec období.</p>';
    else{
      const annual=report.period==='annual'||Number(to.slice(0,4))-Number(from.slice(0,4))>5;
      const buckets=reportBuckets(events,from,to,annual?4:7),rows=[];
      if(annual){for(let y=Number(from.slice(0,4));y<=Number(to.slice(0,4));y++)rows.push({label:String(y),values:[buckets.get(String(y))||0]});}
      else{
        for(let key=from.slice(0,7);key<=to.slice(0,7);key=monthOffset(key+'-01',1).slice(0,7))
          rows.push({label:monthName(Number(key.slice(5)))+' '+key.slice(0,4),values:[buckets.get(key)||0]});
      }
      body=valuesGrid([[series,money(rows.reduce((s,r)=>s+r.values[0],0))],['Období',date(from)+' – '+date(to)]])+barChart(rows,[series]);
    }
  }
  return head('Statistiky','Vystavené částky podle data vystavení a přijaté peníze podle data jednotlivých úhrad.')+
    accountingPanel()+'<section class="panel finance-filters">'+filters+controls+'</section><section class="panel report-chart"><h2>'+esc(series)+'</h2>'+body+'</section>';
}
