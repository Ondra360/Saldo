const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff'
  }
});
async function handler(req, env) {
  const url = new URL(req.url), path = url.pathname;
  const local = env?.localIdentity === true;
  if (!local && path.startsWith('/account/')) return hostedAccount(req, env, url);
  const needsOwner = path === '/' || (!Object.hasOwn(assets, path) && path !== '/jobs/scan');
  const o = local ? req.headers.get('oai-authenticated-user-id') : needsOwner ? await hostedOwner(req, env) : null;
  if (path === '/' && req.method === 'GET' && !o) return new Response(loginHtml, {
    headers: {'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"}
  });
  if (assets[path] && req.method === 'GET') {
    const [type, body] = assets[path];
    return new Response(body, {
      headers: {
        'Content-Type': type + '; charset=utf-8',
        'Cache-Control': path === '/' ? 'private, no-store' : 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'"
      }
    });
  }
  if (path === '/jobs/scan' && req.method === 'POST') {
    check(env.JOB_SECRET && req.headers.get('authorization') === 'Bearer ' + env.JOB_SECRET, 'Přístup odepřen.', 403);
    await tick(env);
    return json({
      ok: true
    });
  }
  check(o, 'Přihlaste se do aplikace.', 401);
  if (path === '/oauth/callback') {
    try {
      await callback(env, o, url);
      return Response.redirect(url.origin + '/#settings?connected', 303);
    } catch (e) {
      const message = e instanceof AppError ? e.message : 'Google připojení nedokončil. Zkontrolujte souhlas a návratovou adresu.';
      return Response.redirect(url.origin + '/#settings?oauth-error='+encodeURIComponent(message), 303);
    }
  }
  if (path === '/api/state' && req.method === 'GET') return json(await snapshot(env, o));
  if (path === '/api/backup' && req.method === 'GET') return exportBackup(env,o);
  if (path === '/api/attachment' && req.method === 'GET') return downloadFindingAttachment(env, o, url.searchParams.get('finding'), url.searchParams.get('attachment'));
  if (path === '/api/labels' && req.method === 'GET') {
    const p = await profile(env.DB, o);
    return json((await gmail(await access(env, o, p), 'labels')).labels.map(({
      id,
      name
    }) => ({
      id,
      name
    })));
  }
  check(path.startsWith('/api/') && req.method === 'POST', 'Stránka nebyla nalezena.', 404);
  check(req.headers.get('origin') === url.origin && req.headers.get('content-type')?.startsWith('application/json'), 'Neplatný původ požadavku.', 403);
  const raw = await req.text();
  const invoiceRequest = path === '/api/invoice' || path === '/api/invoice-document';
  const backupRequest = ['/api/backup-preview','/api/backup-restore'].includes(path);
  check(backupRequest ? backupEncoder.encode(raw).length <= backupLimit : raw.length < (invoiceRequest ? 64000 : 16000), 'Požadavek je příliš velký.', 413);
  let b;
  try {
    b = JSON.parse(raw);
  } catch {
    throw new AppError('Neplatný požadavek.');
  }
  check(b && typeof b === 'object', 'Neplatný požadavek.');
  const db = env.DB;
  if (backupRequest) return json(await importBackup(env,o,b,path === '/api/backup-preview'));
  if (path === '/api/invoice') return json({
    id: await addInvoice(db, o, b)
  }, 201);
  if (path === '/api/invoice-document') {
    await saveInvoiceDocument(db, o, b);
    return json({ ok: true });
  }
  if (path === '/api/ares') return json(await aresSearch(b.query));
  if (path === '/api/accounting-report') return json(await accountingReport(db,o,b.period));
  if (path === '/api/accounting-email') {
    const report = await accountingReport(db,o,b.period);
    await emailAccountingReport(env,o,clean(b.email,180),report);
    return json({ok:true});
  }
  if (path === '/api/contact' || path === '/api/contact-delete') return json({ id:await changeContact(db,o,b,path.endsWith('-delete')) });
  if (path === '/api/supplier' || path === '/api/supplier-delete') return json({ id:await changeSupplier(db,o,b,path.endsWith('-delete')) });
  if (path === '/api/supplier-default') {
    await selectDefaultSupplier(db,o,b);
    return json({ ok:true });
  }
  if (path === '/api/pay') {
    let f = null;
    if (b.finding) {
      f = await sql(db, 'SELECT * FROM findings WHERE owner=? AND id=?', o, b.finding).first();
      check(f, 'Nález nebyl nalezen.', 404);
    }
    await settle(db, o, b.id, b.date, f, false, null, b.amount ?? null, b.requestId ?? null);
    const files = f ? JSON.parse(f.facts).files || [] : [];
    const attachment = files.findIndex(file => file?.id && (file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '')));
    return json({
      ok: true,
      attachment: attachment >= 0 ? { finding: f.id, attachment } : null
    });
  }
  if (path === '/api/undo') {
    await undo(db, o, b.id);
    return json({
      ok: true
    });
  }
  if (path === '/api/link-document') {
    await linkDocument(db, o, b.finding, b.invoice);
    return json({ ok: true });
  }
  if (path === '/api/settings') {
    const s = verifySettings(b);
    check(!s.model || env.OPENAI_API_KEY, 'Nejprve nastavte OPENAI_API_KEY.');
    await profile(db, o);
    await sql(db, 'UPDATE profile SET settings=?,cursor=NULL,scan_id=NULL,scan_until=0 WHERE owner=?', JSON.stringify(s), o).run();
    return json({
      ok: true
    });
  }
  if (path === '/api/connect') return json({
    url: await connect(env, o, url.origin)
  });
  if (path === '/api/disconnect') {
    await disconnect(env, o);
    return json({
      ok: true
    });
  }
  if (path === '/api/scan') return json(await scan(env, o));
  if (path === '/api/assistant') return json(await answer(env, o, clean(b.question, 1500)));
  throw new AppError('Stránka nebyla nalezena.', 404);
}
export default {
  async fetch(req, env) {
    try {
      return await handler(req, env);
    } catch (e) {
      return json({
        error: e instanceof AppError ? e.message : 'Operaci se nepodařilo dokončit. Zkuste ji zopakovat.'
      }, e instanceof AppError ? e.status : 500);
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(tick(env));
  }
};
