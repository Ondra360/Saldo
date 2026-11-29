const buyerLabels = {ico:'IČO',dic:'DIČ',street:'Ulice a číslo',city:'Město',zip:'PSČ',country:'Stát',email:'E-mail',note:'Další fakturační údaje'};
const searchKey = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
function buyerFields(c = {}) {
  return Object.entries(buyerLabels).map(([k,label]) => k === 'note' ? '<label class="wide">'+label+'<textarea name="buyer_note" maxlength="600">'+esc(c.note)+'</textarea></label>' :
    field('buyer_'+k,label,k === 'email' ? 'email' : 'text',c[k] || '', 'maxlength="180"')).join('');
}
function buyerPicker() {
  return '<div class="wide buyer-picker">'+field('customer','Odběratel · jméno, firma nebo IČO','text','','required maxlength="180" autocomplete="off" aria-controls="buyerSuggestions"')+
    '<div id="buyerSuggestions" aria-live="polite"></div><details id="buyerManual"><summary>Vytvořit odběratele ručně</summary><div class="formgrid">'+buyerFields()+'</div></details></div>';
}
function readBuyer(form) {
  const buyer = {name:form.elements.customer.value.trim(),id:form.dataset.buyer || undefined};
  if(buyer.id)buyer.version=form.dataset.buyerVersion;
  for (const key of Object.keys(buyerLabels)) buyer[key]=form.elements['buyer_'+key].value.trim();
  return buyer;
}
function billingAddress(c) {
  return [c.street,[c.zip,c.city].filter(Boolean).join(' '),c.country,c.ico && 'IČO: '+c.ico,c.dic && 'DIČ: '+c.dic,c.email,c.note].filter(Boolean).join('\n');
}
let lookupGeneration = 0, lookupTimer, buyerOptions = [];
const registerCache = new Map();
function findCustomers(term) {
  const needle=searchKey(term);
  return data.contacts.filter(c => [c.name,c.ico,c.email,c.city].some(v=>searchKey(v).includes(needle)));
}
function drawSuggestions(own, registry, hint) {
  const el=$('#buyerSuggestions');
  if (!el) return;
  const used=new Set(own.filter(c=>c.ico).map(c=>c.ico));
  buyerOptions=[...own,...registry.filter(c=>!used.has(c.ico))];
  el.innerHTML=buyerOptions.map((c,index)=>'<button type="button" class="buyer-option" data-act="pickBuyer:'+index+'"><b>'+esc(c.name)+'</b><small>'+esc([c.ico && 'IČO '+c.ico,c.city,c.id?'Adresář':'ARES'].filter(Boolean).join(' · '))+'</small></button>').join('')+(hint?'<small class="lookup-info">'+esc(hint)+'</small>':'');
}
function searchBuyer(form) {
  clearTimeout(lookupTimer);
  const gen=++lookupGeneration, term=form.elements.customer.value.trim();
  if (form.dataset.buyer || form.dataset.picked) {
    if(form.dataset.manual!=='yes')for (const k of Object.keys(buyerLabels)) form.elements['buyer_'+k].value='';
    delete form.dataset.buyer; delete form.dataset.picked;
  }
  if (!term || form.dataset.manual === 'yes') { drawSuggestions([],[],'');return; }
  const own=findCustomers(term).slice(0,8);
  const eligible=term.length>=3 && (!/^\d+$/.test(term)||term.length===8);
  drawSuggestions(own,[],eligible?'Vyhledávám v ARES…':(/^\d+$/.test(term)?'Pro ARES zadejte celé osmimístné IČO.':''));
  if (!eligible) return;
  const key=searchKey(term);
  lookupTimer=setTimeout(async()=>{
    try {
      let result=registerCache.get(key);
      if (!result || Date.now()-result.time>300000) {
        result={rows:await api('ares',{query:term}),time:Date.now()};
        if(registerCache.size>=100) registerCache.delete(registerCache.keys().next().value);
        registerCache.set(key,result);
      }
      if(form.isConnected && gen===lookupGeneration) drawSuggestions(own,result.rows,own.length||result.rows.length?'':'Žádná shoda. Odběratele můžete zadat ručně.');
    } catch(err) {if(form.isConnected && gen===lookupGeneration) drawSuggestions(own,[],err.message);}
  },320);
}
function pickBuyer(index) {
  const form=$('#newForm'), c=buyerOptions[index];
  if(!form||!c)return;
  ++lookupGeneration; clearTimeout(lookupTimer);
  form.dataset.buyer=c.id||''; form.dataset.buyerVersion=c.version||''; form.dataset.picked='yes'; form.elements.customer.value=c.name;
  for(const k of Object.keys(buyerLabels))form.elements['buyer_'+k].value=c[k]||'';
  drawSuggestions([],[],'');
  $('#buyerManual summary').textContent='Fakturační údaje odběratele';
  $('#buyerManual').open=true;
}
document.addEventListener('toggle',e=>{
  if(e.target.id!=='buyerManual')return;
  const form=e.target.closest('form');
  form.dataset.manual=e.target.open?'yes':'';
  if(e.target.open){++lookupGeneration;clearTimeout(lookupTimer);drawSuggestions([],[],'');}
},true);
function directoryRows(term='') {
  const rows=findCustomers(term);
  return rows.length?rows.map(c=>'<div class="entry"><div><b>'+esc(c.name)+'</b><p class="meta">'+esc([c.ico&&'IČO '+c.ico,c.city,c.email].filter(Boolean).join(' · '))+'</p></div>'+button('Upravit','contactEdit:'+c.id)+'</div>').join(''):empty('building','Žádní odběratelé','Kontakt můžete přidat ručně nebo při vystavení faktury.');
}
function directoryPage() {
  return head('Odběratelé','Uložené fakturační údaje pro další faktury.',button('Nový odběratel','contactEdit','plus','primary'))+
    '<div class="toolbar"><input id="directoryQuery" class="filter" placeholder="Jméno, firma nebo IČO" aria-label="Vyhledat odběratele"></div><section class="panel" id="directoryRows">'+directoryRows()+'</section>';
}
function contactEditor(id) {
  const c=data.contacts.find(v=>v.id===id)||{};
  modal(c.id?'Upravit odběratele':'Nový odběratel','<form id="contactForm" data-id="'+esc(c.id)+'" data-version="'+esc(c.version)+'"><div class="formgrid"><div class="wide">'+field('customer','Jméno nebo název firmy','text',c.name||'','required maxlength="180"')+'</div>'+buyerFields(c)+'</div><div class="formfoot">'+(c.id?button('Smazat kontakt','askDeleteContact:'+c.id):'')+'<button class="btn primary">Uložit odběratele</button></div></form>');
}
async function directoryAction(a,id) {
  if(a==='pickBuyer')pickBuyer(Number(id));
  if(a==='contactEdit')contactEditor(id);
  if(a==='askDeleteContact'){
    const c=data.contacts.find(v=>v.id===id);
    modal('Smazat odběratele?', '<p>'+esc(c.name)+' bude odebrán z adresáře. Vystavené faktury si ponechají původní údaje.</p><div class="formfoot">'+button('Zpět','contactEdit:'+id)+button('Smazat kontakt','deleteContact:'+id,'','primary')+'</div>');
  }
  if(a==='deleteContact'){
    const c=data.contacts.find(v=>v.id===id);
    await api('contact-delete',{id,version:c.version});closeModal();await refresh();toast('Kontakt byl smazán.');
  }
}
