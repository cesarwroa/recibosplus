(() => {
  const API = '/api.php';

  function qs(sel, root=document){ return root.querySelector(sel); }
  function qsa(sel, root=document){ return Array.from(root.querySelectorAll(sel)); }

  function toast(msg){
    const t = qs('#toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(window.__rpToastT);
    window.__rpToastT = setTimeout(()=> t.classList.add('hidden'), 2200);
  }

  async function fetchJSON(url, opts){
    const res = await fetch(url, opts);
    const txt = await res.text();
    let j = null;
    try { j = JSON.parse(txt); } catch { /* ignore */ }
    if (!res.ok) throw new Error((j && j.error) || txt || 'Error');
    if (j && j.ok === false) throw new Error(j.error || 'Error');
    return j;
  }

  function getLSUser(){
    try {
      const raw = localStorage.getItem('rp_user');
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }

  function uid(u){
    return (u && (u.user_id || u.id || u.uid)) ? String(u.user_id || u.id || u.uid) : '';
  }

  function tenantId(u){
    return (u && (u.tenant_id || u.tenantId || u.tenant)) ? String(u.tenant_id || u.tenantId || u.tenant) : '';
  }

  function setUserBadge(u){
    const el = qs('#userBadge');
    if (!el) return;
    const name = (u && (u.name || u.username || u.user_name)) ? String(u.name || u.username || u.user_name) : 'Usuario';
    const role = (u && (u.role || u.rol)) ? String(u.role || u.rol) : '';
    el.textContent = `${name}${role ? ' ('+role.toUpperCase()+')' : ''}`;
  }

  function fmtRange(e){
    const s = e.start_date;
    const ed = e.end_date && e.end_date !== e.start_date ? ` a ${e.end_date}` : '';
    return `${s}${ed}`;
  }

  function chip(isSeen){
    // Usamos clases propias para evitar overrides globales que dejan texto blanco
    return isSeen
      ? '<span class="rp-chip rp-chip-seen">Visto</span>'
      : '<span class="rp-chip rp-chip-new">Nuevo</span>';
  }

  function renderCard(e){
    const isSeen = String(e.is_seen || '0') === '1';
    const title = `${e.event_type}: ${e.title}`;
    const desc = (e.description || '').trim();
    return `
      <div class="border rounded-2xl p-4 hover:bg-gray-50 transition" data-seen="${isSeen?1:0}" data-id="${e.id}">
        <div class="flex items-start justify-between gap-3">
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              <div class="text-base font-semibold text-gray-900">${escapeHtml(title)}</div>
              ${chip(isSeen)}
            </div>
            <div class="text-sm text-gray-600 mt-1">${escapeHtml(fmtRange(e))}</div>
            ${desc ? `<div class="text-sm text-gray-700 mt-2 line-clamp-2">${escapeHtml(desc)}</div>` : ''}
          </div>
          <button class="rp-view px-3 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold shadow hover:opacity-95">Ver</button>
        </div>
      </div>
    `;
  }

  function escapeHtml(s){
    return String(s || '')
      .replaceAll('&','&amp;')
      .replaceAll('<','&lt;')
      .replaceAll('>','&gt;')
      .replaceAll('"','&quot;')
      .replaceAll("'",'&#39;');
  }

  function openModal(e){
    const modal = qs('#modal');
    if (!modal) return;

    qs('#modalTitle').textContent = `${e.event_type}: ${e.title}`;
    qs('#modalSub').textContent = fmtRange(e);

    const body = qs('#modalBody');
    const desc = (e.description || '').trim();
    body.innerHTML = `
      ${desc ? `<div class="text-sm text-gray-800 whitespace-pre-wrap">${escapeHtml(desc)}</div>` : '<div class="text-sm text-gray-600">Sin descripción.</div>'}
    `;

    modal.classList.remove('hidden');
    modal.classList.add('flex');

    // marcar visto automáticamente
    tryMarkSeen(e);
  }

  function closeModal(){
    const modal = qs('#modal');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  let CTX = { user:null, tenant_id:'', user_id:'', filter:'all', events:[] };

  async function tryMarkSeen(e){
    if (!CTX.user_id || !CTX.tenant_id) return;
    if (String(e.is_seen || '0') === '1') return;

    try {
      await fetchJSON(`${API}?action=mark_event_seen`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenant_id: Number(CTX.tenant_id), user_id: Number(CTX.user_id), event_id: Number(e.id) })
      });
      e.is_seen = 1;
      // actualizar card local
      const card = qs(`[data-id="${e.id}"]`);
      if (card) {
        card.setAttribute('data-seen','1');
        const chips = card.querySelectorAll('span');
        // reemplazamos el chip rápido
        const chipEl = card.querySelector('span');
        if (chipEl) chipEl.outerHTML = chip(true);
      }
      // pedir refresco del badge al padre
      try { window.parent && window.parent.postMessage('rp_events_refresh_badge', '*'); } catch {}
      applyFilter();
    } catch (err) {
      // no bloquear UX
      console.warn('[Eventos] mark seen error', err);
    }
  }

  function applyFilter(){
    const list = qs('#eventsList');
    const empty = qs('#eventsEmpty');
    if (!list) return;

    const f = CTX.filter;
    const cards = qsa('[data-id]', list);
    let visible = 0;
    for (const c of cards) {
      const seen = c.getAttribute('data-seen') === '1';
      const show = (f === 'all') || (f === 'new' && !seen) || (f === 'seen' && seen);
      c.style.display = show ? '' : 'none';
      if (show) visible++;
    }
    if (empty) empty.classList.toggle('hidden', visible !== 0);
  }

  async function loadEvents(){
    const { tenant_id, user_id } = CTX;
    const list = qs('#eventsList');
    if (!list) return;

    const data = await fetchJSON(`${API}?action=get_events&tenant_id=${encodeURIComponent(tenant_id)}&user_id=${encodeURIComponent(user_id)}`);
    const rows = (data && data.data) ? data.data : [];
    CTX.events = rows;

    list.innerHTML = rows.map(renderCard).join('');

    // handlers
    list.addEventListener('click', (ev) => {
      const btn = ev.target.closest('.rp-view');
      if (!btn) return;
      const card = ev.target.closest('[data-id]');
      if (!card) return;
      const id = Number(card.getAttribute('data-id'));
      const e = CTX.events.find(x => Number(x.id) === id);
      if (e) openModal(e);
    });

    applyFilter();
  }

  function setupFilters(){
    const btns = qsa('.rp-filter');
    btns.forEach(b => {
      b.addEventListener('click', () => {
        CTX.filter = b.getAttribute('data-filter') || 'all';
        btns.forEach(x => x.classList.remove('bg-blue-600','text-white','border-blue-600'));
        b.classList.add('bg-blue-600','text-white','border-blue-600');
        applyFilter();
      });
    });
    // default
    const def = btns.find(b => b.getAttribute('data-filter') === 'all');
    if (def) def.click();
  }

  function setupModal(){
    const m = qs('#modal');
    const x = qs('#modalClose');
    if (x) x.addEventListener('click', closeModal);
    if (m) m.addEventListener('click', (e) => { if (e.target === m || e.target.classList.contains('bg-black/40')) closeModal(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
  }

  async function init(){
    const u = getLSUser();
    if (!u) {
      toast('Sesión no encontrada');
      return;
    }
    CTX.user = u;
    CTX.user_id = uid(u);
    CTX.tenant_id = tenantId(u);
    setUserBadge(u);

    setupFilters();
    setupModal();
    await loadEvents();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
