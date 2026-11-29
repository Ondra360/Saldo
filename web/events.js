let pendingBackup = null;
function closeModal() {
  pendingBackup = null;
  if ($('#modal').open) $('#modal').close();
}
function searchResults(term) {
  const t = term.trim().toLocaleLowerCase();
  const a = [...data.invoices.map(i => ({
    a: 'invoice:' + i.id,
    s: i.number + ' · ' + i.customer + ' · ' + money(i.amount)
  })), ...data.findings.map(f => ({
    a: 'finding:' + f.id,
    s: (f.subject || 'E-mail') + ' · ' + f.sender
  }))].filter(x => x.s.toLocaleLowerCase().includes(t)).slice(0, 30);
  $('#searchHits').innerHTML = a.length ? a.map(x => button(x.s, x.a)).join('') : '<p class="meta">Žádný odpovídající záznam.</p>';
}
async function ask(q) {
  chat.push({
    me: true,
    text: q
  });
  render();
  let reply;
  try {
    reply = await api('assistant', {
      question: q
    });
    if (reply.more) {
      await runScan();
      reply.text = 'Kontrola připojené schránky byla dokončena.';
    }
  } catch (e) {
    reply = {
      text: e.message
    };
  }
  chat.push(reply);
  await refresh();
  $('.chatlog .bubble:last-child')?.scrollIntoView({
    block: 'nearest'
  });
}
async function runScan() {
  if (busyScan) return;
  busyScan = true;
  try {
    let more = true;
    while (more) {
      const r = await api('scan', {});
      more = r.more;
      if (more) toast('Načítám další dávku zpráv…');
    }
    await refresh();
    toast('Kontrola e-mailů dokončena.');
  } finally {
    busyScan = false;
  }
}
async function action(val) {
  const [a, id, extra] = val.split(':');
  if (a === 'backupExport') {
    const response = await fetch('/api/backup');
    if (!response.ok) throw Error((await response.json()).error || 'Export se nezdařil.');
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Saldo-zaloha-' + new Date().toISOString().slice(0,10) + '.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url),60000);
    return;
  }
  if (a === 'backupChoose') {
    pendingBackup = null;
    modal('Import zálohy','<label>Soubor ze stejného účtu Saldo (JSON, nejvýše 12 MB)<input id="backupFile" type="file" accept=".json,application/json"></label><div class="formfoot">'+button('Zkontrolovat soubor','backupPreview','','primary')+'</div>');
    return;
  }
  if (a === 'backupPreview') {
    const file = $('#backupFile').files[0];
    if (!file || file.size > 12 * 1024 * 1024) throw Error('Vyberte zálohu do 12 MB.');
    let backup;
    try { backup = JSON.parse(await file.text()); } catch { throw Error('Soubor není platný JSON.'); }
    const {counts,exportedAt} = await api('backup-preview',backup);
    if (!$('#modal').open || $('#backupFile')?.files[0] !== file) return;
    pendingBackup = backup;
    modal('Obnovit účet ze zálohy?', '<p>Záloha z ' + esc(new Date(exportedAt).toLocaleString('cs-CZ')) +
      ' nahradí současné údaje tohoto účtu. Změny provedené po exportu se ztratí.</p><p class="sub">Faktury (' + counts.invoices +
      '), odběratelé (' + counts.contacts + '), dodavatelé (' + counts.suppliers + '), nálezy (' + counts.findings + '), historie (' + counts.history +
      ')</p><div class="formfoot">' + button('Zrušit','close') + button('Nahradit data zálohou','backupRestore','','primary') + '</div>');
    return;
  }
  if (a === 'backupRestore') {
    if (!pendingBackup) throw Error('Vyberte soubor zálohy znovu.');
    await api('backup-restore',pendingBackup);
    closeModal();
    await refresh();
    toast('Data účtu byla obnovena.');
    return;
  }
  if (a === 'logout') {
    const result = await fetch('/account/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
    if (!result.ok) throw Error('Odhlášení se nezdařilo.');
    location.replace('/');
    return;
  }
  if (['pickBuyer','contactEdit','askDeleteContact','deleteContact'].includes(a)) return directoryAction(a,id);
  if (['supplierEdit','supplierAres','supplierAresPick','supplierDefault','askDeleteSupplier','deleteSupplier'].includes(a)) return supplierAction(a,id);
  if (a === 'accountingEmail') {
    const period = accountingPeriod();
    if (!period) throw new Error('Nejprve zvolte období účetního reportu.');
    modal('Odeslat podklady účetní','<form id="accountingEmailForm" class="flow"><p class="hint">Odešle se přehled DPH a seznam dokladů za '+esc(period)+'. Před prvním odesláním znovu připojte Gmail, aby aplikace získala oprávnění posílat e‑maily.</p>'+field('accountingEmail','E-mail účetní','email','','required maxlength="180" autocomplete="email"')+'<div class="formfoot">'+button('Zrušit','close')+'<button class="btn primary">Odeslat e-mail</button></div></form>');
    return;
  }
  if (a==='selectAllInvoices' || a==='clearInvoices') {
    selectedInvoices.clear();
    if(a==='selectAllInvoices')for(const i of data.invoices)selectedInvoices.add(i.id);
    refreshSelection(); return;
  }
  if (a === 'close') {
    closeModal();
    return;
  }
  if (a === 'menu') {
    document.body.classList.toggle('navopen');
    return;
  }
  if (a === 'go' || a === 'jump') {
    closeModal();
    go(id, extra || 'all');
    return;
  }
  if (a === 'filter') {
    filter = id;
    render();
    return;
  }
  if (a === 'new') {
    newInvoice();
    return;
  }
  if (a === 'invoice') {
    invoiceDetail(id);
    return;
  }
  if (a === 'linkDocument') {
    const f=data.findings.find(row=>row.id===id);
    const options=data.invoices.map(i=>'<option value="'+esc(i.id)+'">'+esc(i.number+' · '+i.customer)+'</option>').join('');
    modal('Přiřadit fakturu z e-mailu','<form id="linkDocumentForm" data-finding="'+esc(id)+'" class="flow"><p>Vyberte fakturu, ke které se má uložit příloha „'+esc(f?.subject || '')+'“.</p><label>Faktura<select class="full" name="invoice" required><option value="">Vyberte fakturu</option>'+options+'</select></label><div class="formfoot">'+button('Zrušit','close')+'<button class="btn primary">Přiřadit doklad</button></div></form>');
    return;
  }
  if (a === 'finding') {
    findingDetail(id);
    return;
  }
  if (a === 'audit') {
    auditDetail(id);
    return;
  }
  if (a === 'settle') {
    settleForm(id);
    return;
  }
  if (a === 'confirm') {
    settleForm(data.findings.find(f => f.id === id)?.invoice, id);
    return;
  }
  if (a === 'print') {
    window.print();
    return;
  }
  if (a === 'editDoc') {
    editDocument(id);
    return;
  }
  if (a === 'addItem') {
    const form = $('#modal form');
    const lines = form.querySelector('.invoice-lines');
    if (lines.children.length >= 50) throw new Error('Na fakturu lze přidat nejvýše 50 položek.');
    lines.insertAdjacentHTML('beforeend', itemEditor());
    lines.lastElementChild.querySelector('input').focus();
    updateInvoiceSum(form);
    return;
  }
  if (a === 'undoAsk') {
    modal('Vrátit změnu úhrady?', '<p>Obnovíte předchozí stav faktury. Vrácení se uloží do historie.</p><div class="formfoot">' + button('Zrušit', 'close') + button('Vrátit změnu', 'undo:' + id, 'history', 'primary') + '</div>');
    return;
  }
  if (a === 'undo') {
    await api('undo', {
      id
    });
    closeModal();
    await refresh();
    toast('Předchozí stav byl obnoven.');
    return;
  }
  if (a === 'mailsetup') {
    closeModal();
    go('settings');
    if (!data.configured) setup();else await action('connect');
    return;
  }
  if (a === 'connect') {
    if (!data.configured) {
      setup();
      return;
    }
    const r = await api('connect', {});
    location.assign(r.url);
    return;
  }
  if (a === 'setup') {
    setup();
    return;
  }
  if (a === 'disconnectAsk') {
    modal('Odpojit schránku?', '<p>Ukončíte přístup ke Gmailu i pravidelné kontroly této schránky.</p><div class="formfoot">' + button('Zrušit', 'close') + button('Odpojit Gmail', 'disconnect', 'mail', 'primary') + '</div>');
    return;
  }
  if (a === 'disconnect') {
    await api('disconnect', {});
    labels = null;
    closeModal();
    await refresh();
    toast('Gmail byl odpojen.');
    return;
  }
  if (a === 'scan') {
    await runScan();
    return;
  }
  if (a === 'labels') {
    labels = await api('labels');
    const container = document.querySelector('[name=folder]')?.closest('.checks');
    if (container) {
      const selected = [...container.querySelectorAll(':checked')].map(x => x.value);
      container.innerHTML = labels.map(l => '<label class="check"><input type="checkbox" name="folder" value="' + esc(l.id) + '"' + checked(selected.includes(l.id)) + '>' + esc(l.name) + '</label>').join('');
    }
    return;
  }
  if (a === 'prompt') {
    await ask(prompts[Number(id)]);
    return;
  }
  if (a === 'search') {
    modal('Vyhledávání', '<input id="globalSearch" aria-label="Vyhledat v evidenci" placeholder="Faktura, odběratel nebo zpráva…"><div class="linklist" id="searchHits"></div>');
    searchResults('');
    $('#globalSearch').focus();
    return;
  }
  if (a === 'notifications') {
    const fs = unread();
    modal('Upozornění', fs.length ? '<div class="linklist">' + fs.map(f => button(f.subject || 'Nový nález', 'finding:' + f.id, 'mail')).join('') + '</div>' : empty('bell', 'Žádná nová upozornění', data.settings.notify ? 'Nově nalezené doklady se zobrazí zde.' : 'Upozornění jsou vypnutá v nastavení.'));
    try {
      localStorage.setItem('saldo-notices', new Date().toISOString());
    } catch {}
    render();
    return;
  }
}
function showErr(e, form) {
  const target = $('#modal').open ? $('#modal .formerr') : form?.querySelector('.formerr');
  if (target) target.textContent = e.message;else toast(e.message);
}
document.addEventListener('click', async e => {
  if(e.target.matches('[data-invoice-check]')){selectRow(e.target,e.shiftKey);return;}
  if (e.target.closest('.remove-item')) {
    const form = e.target.closest('form');
    e.target.closest('.item-editor').remove();
    updateInvoiceSum(form);
    return;
  }
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  btn.disabled = true;
  try {
    await action(btn.dataset.act);
  } catch (err) {
    showErr(err);
  } finally {
    btn.disabled = false;
  }
});
document.addEventListener('submit', async e => {
  const form = e.target;
  e.preventDefault();
  if (form.dataset.busy) return;
  form.dataset.busy = '1';
  const submit = form.querySelector('button:not([type=button])');
  if (submit) submit.disabled = true;
  const fd = new FormData(form),
    v = Object.fromEntries(fd.entries());
  try {
    if (form.getAttribute('id') === 'newForm') {
      v.amount = Math.round(Number(v.amount) * 100);
      const { number, vs, customer, amount, issued, due, description } = v;
      const buyer=readBuyer(form), doc=collectDocument(form);
      doc.buyerDetails=billingAddress(buyer);
      const r = await api('invoice', { number, vs, customer, amount, issued, due, description, buyer, document:doc });
      closeModal();
      await refresh();
      invoiceDetail(r.id);
      toast('Faktura byla vytvořena.');
    }
    if (form.getAttribute('id') === 'docForm') {
      const id = form.dataset.id;
      await api('invoice-document', { id, version: form.dataset.version || null, document: collectDocument(form) });
      await refresh();
      invoiceDetail(id);
      toast('Údaje dokladu byly uloženy.');
    }
    if (form.getAttribute('id') === 'payForm') {
      const result=await api('pay', {...v,amount:Math.round(Number(v.amount)*100),requestId:form.dataset.request});
      closeModal();
      await refresh();
      if(result.attachment){
        const link=document.createElement('a');
        link.href='/api/attachment?finding='+encodeURIComponent(result.attachment.finding)+'&attachment='+encodeURIComponent(result.attachment.attachment);
        link.download='';document.body.append(link);link.click();link.remove();
        toast('Úhrada byla uložena a PDF příloha se stahuje.');
      }else toast('Úhrada byla uložena.');
    }
    if (form.getAttribute('id') === 'linkDocumentForm') {
      await api('link-document',{finding:form.dataset.finding,invoice:v.invoice});
      closeModal();await refresh();toast('Faktura z e-mailu byla přiřazena.');
    }
    if(form.id==='contactForm'){
      await api('contact',{...readBuyer(form),id:form.dataset.id,version:form.dataset.version});
      closeModal();await refresh();toast('Odběratel byl uložen.');
    }
    if(form.id==='supplierForm'){
      await api('supplier',{...readSupplier(form),id:form.dataset.id,version:form.dataset.version});
      closeModal();await refresh();toast('Dodavatel byl uložen.');
    }
    if(form.id==='accountingForm'){
      accounting.mode=form.elements.accountingMode.value;
      accounting.month=form.elements.accountingMonth?.value || accounting.month;
      accounting.quarter=form.elements.accountingQuarter?.value || accounting.quarter;
      accountingPreview=await api('accounting-report',{period:accountingPeriod()});
      $('#accountingPreview').innerHTML=accountingPreviewView();
    }
    if(form.id==='accountingEmailForm'){
      await api('accounting-email',{period:accountingPeriod(),email:form.elements.accountingEmail.value.trim()});
      closeModal();toast('Podklady byly odeslány účetní.');
    }
    if (form.getAttribute('id') === 'settingsForm') {
      const lines = k => v[k].split(/[\n,;]+/).map(x => x.trim()).filter(Boolean);
      await api('settings', {
        ...v,
        ...Object.fromEntries(['auto', 'review', 'notify', 'model', 'scanSent'].map(k => [k, fd.has(k)])),
        folders: fd.getAll('folder'),
        senders: lines('senders'),
        trusted: lines('trusted')
      });
      await refresh();
      toast('Nastavení je uloženo.');
    }
    if (form.getAttribute('id') === 'chatForm') await ask(v.question);
  } catch (err) {
    showErr(err, form);
  } finally {
    delete form.dataset.busy;
    if (submit) submit.disabled = false;
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'filterText') {
    query = e.target.value;
    $('#invoiceRows').innerHTML = tableInv(invoiceRows(),true);refreshSelection();
  }
  if(e.target.matches('#newForm [name=customer]'))searchBuyer(e.target.form);
  if(e.target.matches('#newForm [name=termDays], #newForm [name=issued]')){
    const form=e.target.form, days=Number(form.elements.termDays.value);
    if(Number.isInteger(days)&&days>=0&&days<=365&&form.elements.issued.value){const due=new Date(form.elements.issued.value+'T12:00:00Z');due.setUTCDate(due.getUTCDate()+days);form.elements.due.value=due.toISOString().slice(0,10);}
  }
  if(e.target.id==='directoryQuery')$('#directoryRows').innerHTML=directoryRows(e.target.value);
  if (e.target.id === 'globalSearch') searchResults(e.target.value);
});
document.addEventListener('change', e => {
  const target=e.target;
  if(target.id==='selectVisible'){
    for(const i of invoiceRows())if(target.checked)selectedInvoices.add(i.id);else selectedInvoices.delete(i.id);
    refreshSelection();
  }
  if(target.matches('#payForm [name=id]')){
    const form=target.form;form.elements.amount.value=paymentDefault(target.value,data.findings.find(f=>f.id===form.elements.finding.value));
  }
  if(target.matches('#newForm [name=supplierId], #docForm [name=supplierId]')) applySupplierToDocument(target.form,target.value);
  if(['invoiceFrom','invoiceTo'].includes(target.name)){
    invoicePeriod[target.name==='invoiceFrom'?'from':'to']=target.value;$('#periodSummary').innerHTML=periodResult();
  }
  if(target.dataset.report){
    report[target.dataset.report]=target.value;
    if(report.first===report.second && ['first','second'].includes(target.dataset.report)){
      const other=target.dataset.report==='first'?'second':'first';
      report[other]=[...target.options].find(o=>o.value!==target.value).value;
    }
    render();
  }
  if(target.dataset.report==='accountingMode'){
    accounting.mode=target.value;accountingPreview=null;render();
  }
  if(target.name==='reportFrom'||target.name==='reportTo'){report[target.name==='reportFrom'?'from':'to']=target.value;render();}
  if (e.target.id === 'months') {
    months = Number(e.target.value);
    render();
  }
});
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && data) {
    e.preventDefault();
    action('search');
  }
  if (e.key === 'Escape') document.body.classList.remove('navopen');
});
$('#veil').onclick = () => document.body.classList.remove('navopen');
$('#modal').addEventListener('click', e => {
  if (e.target !== e.currentTarget) return;
  const r = e.target.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeModal();
});
window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0, 0);
});
window.addEventListener('resize', () => {
  if (page === 'dashboard') draw();
});
async function boot() {
  try {
    await refresh();
    if (location.hash.includes('?connected')) toast('Gmail byl připojen.');
    if (location.hash.includes('?oauth-error')) {
      const message = new URLSearchParams(location.hash.split('?')[1] || '').get('oauth-error');
      toast(message || 'Google připojení nedokončil. Zkontrolujte souhlas a návratovou adresu.');
    }
  } catch (e) {
    $('#main').innerHTML = '<h1>Saldo</h1><p class="sub">' + esc(e.message) + '</p><div class="actions"><button class="btn" id="retry">Načíst znovu</button></div>';
    $('#retry').onclick = boot;
  }
}
boot();
