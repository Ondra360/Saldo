const supplierLabels = {address:'Adresa a sídlo',ico:'IČO',dic:'DIČ',email:'E-mail',phone:'Telefon',account:'Číslo účtu / IBAN',constant:'Konstantní symbol',issuer:'Vystavil/a',register:'Text v zápatí'};
let supplierAresOptions = [];
function supplierDetailsText(s) {
  return [s.address,s.ico && 'IČO: '+s.ico,s.dic && 'DIČ: '+s.dic,s.email,s.phone].filter(Boolean).join('\n');
}
function supplierDocument(s) {
  return s ? {supplier:s.name,sellerDetails:supplierDetailsText(s),account:s.account || '',method:s.method || 'Převodem',constant:s.constant || '',issuer:s.issuer || '',register:s.register || '',taxDocument:s.taxDocument === true,items:[]} : {items:[]};
}
function matchingSupplier(doc) {
  return data.suppliers.find(s => s.name === doc.supplier && (s.account || '') === (doc.account || '') && supplierDetailsText(s) === (doc.sellerDetails || ''));
}
function supplierPicker(doc) {
  const current = matchingSupplier(doc)?.id || '';
  return '<label class="wide">Dodavatel<select class="full" name="supplierId"><option value="">Vlastní údaje ve faktuře</option>'+data.suppliers.map(s => '<option value="'+esc(s.id)+'"'+(s.id===current?' selected':'')+'>'+esc(s.name+(s.default?' · výchozí':''))+'</option>').join('')+'</select><span class="fieldnote">Výběr doplní údaje a účet firmy. Na již vystavené faktuře zůstane uložený původní snímek.</span></label>';
}
function supplierField(name,label,value='',attrs='') {
  return name==='register' || name==='address' ? '<label class="wide">'+label+'<textarea name="supplier_'+name+'" maxlength="600" '+attrs+'>'+esc(value)+'</textarea></label>' : field('supplier_'+name,label,name==='email'?'email':'text',value,attrs);
}
function supplierPanel() {
  const rows = data.suppliers.length ? data.suppliers.map(s => '<div class="entry"><div><b>'+esc(s.name)+'</b><p class="meta">'+esc([s.default?'Výchozí dodavatel':'',s.account,s.ico && 'IČO '+s.ico].filter(Boolean).join(' · '))+'</p></div><div class="actions">'+(s.default?'':button('Nastavit výchozí','supplierDefault:'+s.id,'','inline'))+button('Upravit','supplierEdit:'+s.id,'','inline')+'</div></div>').join('') : empty('building','Zatím žádný dodavatel','Přidejte svoji firmu. Její údaje a účet se pak předvyplní do nových faktur.');
  return '<section class="panel">'+cardhead('Dodavatelé','Vaše firmy, jejich fakturační údaje a účty.',button('Přidat dodavatele','supplierEdit','plus','primary'))+rows+'</section>';
}
function supplierEditor(id) {
  const s = data.suppliers.find(row => row.id === id) || {};
  modal(s.id?'Upravit dodavatele':'Nový dodavatel','<form id="supplierForm" data-id="'+esc(s.id)+'" data-version="'+esc(s.version)+'" class="flow"><div class="formgrid"><label class="wide">Najít v ARES<input name="supplierLookup" value="'+esc(s.ico || '')+'" placeholder="Název firmy nebo osmimístné IČO" maxlength="180"></label><div class="wide">'+button('Načíst údaje z ARES','supplierAres','search')+'<div id="supplierAresResults" class="linklist"></div></div>'+field('supplier_name','Název dodavatele','text',s.name || '','required maxlength="180"')+supplierField('account','Číslo účtu / IBAN',s.account || '','maxlength="60"')+supplierField('address','Adresa a sídlo',s.address || '')+supplierField('ico','IČO',s.ico || '','pattern="[0-9]{8}" maxlength="8"')+supplierField('dic','DIČ',s.dic || '','maxlength="30"')+supplierField('email','E-mail',s.email || '')+supplierField('phone','Telefon',s.phone || '')+'<label>Forma úhrady<select name="supplier_method" class="full">'+['Převodem','Hotově','Kartou'].map(value => '<option'+((s.method || 'Převodem')===value?' selected':'')+'>'+value+'</option>').join('')+'</select></label>'+supplierField('constant','Konstantní symbol',s.constant || '','maxlength="10"')+supplierField('issuer','Vystavil/a',s.issuer || '')+supplierField('register','Text v zápatí',s.register || '')+'<label class="check"><input name="supplier_taxDocument" type="checkbox"'+(s.taxDocument?' checked':'')+'>Označovat faktury jako daňový doklad</label><label class="check"><input name="supplier_default" type="checkbox"'+(s.default || !data.suppliers.length?' checked':'')+'>Používat jako výchozího dodavatele</label></div><div class="formfoot">'+(s.id?button('Smazat dodavatele','askDeleteSupplier:'+s.id):'')+'<button class="btn primary">Uložit dodavatele</button></div></form>');
}
function readSupplier(form) {
  const value = key => form.elements['supplier_'+key]?.value.trim() || '';
  return {name:form.elements.supplier_name.value.trim(),...Object.fromEntries(Object.keys(supplierLabels).map(key => [key,value(key)])),method:form.elements.supplier_method.value,taxDocument:form.elements.supplier_taxDocument.checked,default:form.elements.supplier_default.checked};
}
function applySupplierToDocument(form,id) {
  const s = data.suppliers.find(row => row.id === id);
  if (!s) return;
  const doc = supplierDocument(s);
  for (const key of ['supplier','sellerDetails','account','method','constant','issuer','register','taxDate']) if (form.elements[key]) form.elements[key].value = doc[key] || '';
  form.elements.taxDocument.checked = doc.taxDocument;
}
async function supplierAction(action,id) {
  if (action === 'supplierEdit') return supplierEditor(id);
  if (action === 'supplierAres') {
    const form = $('#supplierForm'), rows = await api('ares',{query:form.elements.supplierLookup.value});
    supplierAresOptions = rows;
    $('#supplierAresResults').innerHTML = rows.length ? rows.map((row,index) => button(row.name+' · IČO '+row.ico,'supplierAresPick:'+index)).join('') : '<p class="meta">V ARES nebyla nalezena žádná odpovídající firma.</p>';
    return;
  }
  if (action === 'supplierAresPick') {
    const form = $('#supplierForm'), row = supplierAresOptions[Number(id)];
    if (!form || !row) return;
    form.elements.supplier_name.value = row.name;
    form.elements.supplier_ico.value = row.ico || '';
    form.elements.supplier_dic.value = row.dic || '';
    form.elements.supplier_address.value = [row.street,[row.zip,row.city].filter(Boolean).join(' '),row.country].filter(Boolean).join('\n');
    $('#supplierAresResults').innerHTML = '';
    return;
  }
  if (action === 'supplierDefault') {
    const s = data.suppliers.find(row => row.id === id);
    await api('supplier-default',{id:s.id,version:s.version});
    await refresh(); toast('Výchozí dodavatel byl změněn.'); return;
  }
  if (action === 'askDeleteSupplier') {
    const s = data.suppliers.find(row => row.id === id);
    return modal('Smazat dodavatele?','<p>'+esc(s.name)+' bude odebrán ze seznamu. Vystavené faktury si ponechají původní údaje.</p><div class="formfoot">'+button('Zpět','supplierEdit:'+id)+button('Smazat dodavatele','deleteSupplier:'+id,'','primary')+'</div>');
  }
  if (action === 'deleteSupplier') {
    const s = data.suppliers.find(row => row.id === id);
    await api('supplier-delete',{id:s.id,version:s.version}); closeModal(); await refresh(); toast('Dodavatel byl smazán.');
  }
}
