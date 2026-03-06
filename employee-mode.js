(() => {
  const API = '/api.php';
  // Volver al panel RRHH (Nómina)
  // En algunos despliegues el panel RRHH no es ruteable por URL (SPA), por lo que el
  // retorno debe priorizar:
  // 1) cerrar overlay si estamos embebidos
  // 2) volver al referrer / URL guardada
  // 3) history.back()
  // 4) fallback '/'
  const FALLBACK_URL = '/';

  function getUser() {
    try { return JSON.parse(localStorage.getItem('rp_user') || 'null'); } catch { return null; }
  }

  // Guardar URL de retorno cuando existe referrer válido (evita caer en la home)
  try {
    const ref = (document.referrer || '').toString();
    if (ref && ref.includes(location.origin) && !/employee-mode\.html/i.test(ref)) {
      localStorage.setItem('rp_rrhh_return_url', ref);
    }
  } catch { /* ignore */ }

  function closeOverlayIfEmbedded(){
    try {
      if (window.parent && window.parent !== window) {
        const btn = window.parent.document.getElementById('rpOverlayClose');
        if (btn) { btn.click(); return true; }
      }
    } catch { /* ignore */ }
    return false;
  }

  function goBackRRHH(){
    // Si está embebido en overlay, cerrarlo y listo.
    if (closeOverlayIfEmbedded()) return;

    // Si tenemos URL guardada por el botón/entrada previa, usarla.
    try {
      const saved = (localStorage.getItem('rp_rrhh_return_url') || '').toString();
      if (saved && saved.includes(location.origin) && !/employee-mode\.html/i.test(saved)) {
        location.href = saved;
        return;
      }
    } catch { /* ignore */ }

    // Fallback: referrer directo
    try {
      const ref = (document.referrer || '').toString();
      if (ref && ref.includes(location.origin) && !/employee-mode\.html/i.test(ref)) {
        location.href = ref;
        return;
      }
    } catch { /* ignore */ }

    // Último: history
    if (window.history && window.history.length > 1) {
      window.history.back();
      return;
    }

    location.href = FALLBACK_URL;
  }

  function qs(sel){ return document.querySelector(sel); }
  function el(id){ return document.getElementById(id); }

  function showMsg(type, text){
    const box = el('msg');
    if (!box) return;
    if (!text){ box.innerHTML=''; return; }
    const cls = type === 'ok' ? 'ok' : 'err';
    box.innerHTML = `<div class="${cls}">${text}</div>`;
  }

  function setActive(tab){
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    el('tab-vac').style.display = tab === 'vac' ? '' : 'none';
    el('tab-adv').style.display = tab === 'adv' ? '' : 'none';
    el('tab-hist').style.display = tab === 'hist' ? '' : 'none';
  }

  async function fetchJson(url, opts){
    const res = await fetch(url, opts);
    const txt = await res.text();
    let data = null;
    try { data = JSON.parse(txt); } catch { data = { ok:false, message: txt }; }
    if (!res.ok || data?.ok === false) {
      const msg = data?.message || `HTTP ${res.status}`;
      throw new Error(msg);
    }
    return data;
  }

  async function loadHistory(){
    const u = getUser();
    if (!u) { showMsg('err','No hay sesión.'); return; }

    const tenant_id = u.tenant_id;
    const user_id = u.user_id || u.id; // algunos entornos guardan id
    if (!tenant_id || !user_id) { showMsg('err','Falta tenant_id o user_id en sesión.'); return; }

    try {
      const req = await fetchJson(`${API}?action=get_requests&tenant_id=${encodeURIComponent(tenant_id)}&user_id=${encodeURIComponent(user_id)}`);
      const items = (req.data || []);
      el('reqList').innerHTML = items.length ? items.map(r => {
        const st = (r.status || 'pendiente').toUpperCase();
        const type = (r.type || '').toUpperCase();
        const sd = (r.start_date || '').slice(0,10);
        const ed = (r.end_date || '').slice(0,10);
        return `<div class="item"><b>${type}</b> <span class="badge">${st}</span><div style="margin-top:6px;color:#6b7280;font-size:13px">${sd} → ${ed}</div><div style="margin-top:6px;font-size:13px">${(r.comments||'').toString().replace(/</g,'&lt;')}</div></div>`;
      }).join('') : '<div class="muted">Sin solicitudes.</div>';
    } catch (e) {
      el('reqList').innerHTML = `<div class="err">${e.message}</div>`;
    }

    try {
      const adv = await fetchJson(`${API}?action=get_advances&tenant_id=${encodeURIComponent(tenant_id)}&user_id=${encodeURIComponent(user_id)}`);
      const items = (adv.data || []);
      el('advList').innerHTML = items.length ? items.map(a => {
        const st = (a.status || 'pendiente').toUpperCase();
        const amt = a.amount != null ? Number(a.amount).toLocaleString('es-AR') : '';
        const dt = (a.created_at || '').toString().slice(0,19).replace('T',' ');
        return `<div class="item"><b>$ ${amt}</b> <span class="badge">${st}</span><div style="margin-top:6px;color:#6b7280;font-size:13px">${dt}</div><div style="margin-top:6px;font-size:13px">${(a.comments||'').toString().replace(/</g,'&lt;')}</div></div>`;
      }).join('') : '<div class="muted">Sin adelantos.</div>';
    } catch (e) {
      el('advList').innerHTML = `<div class="err">${e.message}</div>`;
    }
  }

  // --- init
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (t && t.id === 'btnBackRRHH') {
      e.preventDefault();
      goBackRRHH();
    }
  });

  async function sendRequest(){
    showMsg('', '');
    const u = getUser();
    if (!u) { showMsg('err','No hay sesión.'); return; }
    const tenant_id = u.tenant_id;
    const user_id = u.user_id || u.id;
    if (!tenant_id || !user_id) { showMsg('err','Falta tenant_id o user_id en sesión.'); return; }

    const type = (el('reqType').value || '').trim();
    const start_date = el('reqStart').value;
    const end_date = el('reqEnd').value;
    if (!start_date || !end_date) { showMsg('err','Completá desde y hasta.'); return; }

    const fd = new FormData();
    fd.append('action', 'add_request');
    fd.append('tenant_id', tenant_id);
    fd.append('user_id', user_id);
    fd.append('type', type);
    fd.append('start_date', start_date);
    fd.append('end_date', end_date);
    fd.append('comments', el('reqComments').value || '');

    const f = el('reqFile').files && el('reqFile').files[0];
    if (f) fd.append('file_attachment', f);

    try {
      await fetchJson(API, { method:'POST', body: fd });
      showMsg('ok','Solicitud enviada.');
      el('reqComments').value='';
      el('reqFile').value='';
      await loadHistory();
      setActive('hist');
    } catch (e) {
      showMsg('err', e.message);
    }
  }

  async function sendAdvance(){
    showMsg('', '');
    const u = getUser();
    if (!u) { showMsg('err','No hay sesión.'); return; }
    const tenant_id = u.tenant_id;
    const user_id = u.user_id || u.id;
    if (!tenant_id || !user_id) { showMsg('err','Falta tenant_id o user_id en sesión.'); return; }

    const amount = el('advAmount').value;
    if (!amount || Number(amount) <= 0) { showMsg('err','Ingresá un monto válido.'); return; }

    const fd = new FormData();
    fd.append('action', 'add_advance');
    fd.append('tenant_id', tenant_id);
    fd.append('user_id', user_id);
    fd.append('amount', amount);
    fd.append('comments', el('advComments').value || '');

    const f = el('advFile').files && el('advFile').files[0];
    if (f) fd.append('file_attachment', f);

    try {
      await fetchJson(API, { method:'POST', body: fd });
      showMsg('ok','Adelanto solicitado.');
      el('advComments').value='';
      el('advAmount').value='';
      el('advFile').value='';
      await loadHistory();
      setActive('hist');
    } catch (e) {
      showMsg('err', e.message);
    }
  }

  // volver a RRHH
  const backBtn = document.getElementById('btnBackRRHH');
  if (backBtn) backBtn.addEventListener('click', (e) => {
    e.preventDefault();
    goBackRRHH();
  });

  // init
  document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => {
    setActive(b.dataset.tab);
    if (b.dataset.tab === 'hist') loadHistory();
  }));

  el('btnSendReq').addEventListener('click', sendRequest);
  el('btnSendAdv').addEventListener('click', sendAdvance);
  ['btnReload1','btnReload2','btnReload3'].forEach(id => el(id).addEventListener('click', loadHistory));

  // precarga historial
  loadHistory();

})();