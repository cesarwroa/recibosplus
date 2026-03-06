// ── Cargar PDF.js si no está disponible en la página ─────────────────────────
// Necesario en index.php (app principal) donde no está incluido por defecto.
(function() {
  if (typeof pdfjsLib !== 'undefined') return;
  var s = document.createElement('script');
  s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
  s.onload = function() {
    if (typeof pdfjsLib !== 'undefined') {
      pdfjsLib.GlobalWorkerOptions.workerSrc =
        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }
  };
  document.head.appendChild(s);
})();

(() => {
  'use strict';

  // ────────────────────────────────────────────────────────────────────────
  // RecibosPlus – Feature Patch v4.4.9
  // ────────────────────────────────────────────────────────────────────────
  // 1. Landing: tildes azules tipo "verified badge" (circulo azul relleno)
  // 2. RRHH puede crear otro usuario RRHH
  // 3. Empleado: guardar firma + reutilizar con clave + log + consent step
  // 4. RRHH: ver/descargar certificados medicos en historial
  // 5. Recordatorios automaticos (cron) – UI indicador
  // 6. SuperAdmin: contadores mensuales por empresa
  // 7. Consent step before signing (Ley 25.506)
  // 8. Upload file feedback (archivo cargado)
  // + PDF preview before signing
  // + Recibos tab + Mi Cuenta
  // + Fix sign_document fetch path
  // ────────────────────────────────────────────────────────────────────────

  console.log('[RP] rp-features-patch.js v4.4.9 cargado');

  // ── FIX: Interceptar fetch de login para persistir usuario en localStorage ──
  // El SPA React nunca guarda en localStorage, pero recibos.php y otras páginas
  // PHP lo necesitan. Este interceptor lo resuelve de forma transparente.
  if (!window.__rp_login_interceptor) {
    window.__rp_login_interceptor = true;
    const _origFetchLogin = window.fetch;
    window.fetch = function(input, init) {
      const prom = _origFetchLogin.apply(this, arguments);
      try {
        const url = (typeof input === 'string') ? input : (input && input.url ? input.url : '');
        const isLogin    = url && url.includes('action=login');
        const isRelogin  = url && url.includes('action=relogin_by_id');
        if (isLogin || isRelogin) {
          prom.then(function(resp) {
            if (!resp || !resp.ok) return;
            resp.clone().json().then(function(data) {
              if (data && data.ok && data.user) {
                try { localStorage.setItem('rp_user', JSON.stringify(data.user)); } catch(e) {}
                console.log('[RP] ✅ rp_user guardado en localStorage:', data.user.name, '/', data.user.role);
              }
            }).catch(function(){});
          }).catch(function(){});
        }
      } catch(e) {}
      return prom;
    };
  }

  // ── Hook global: cuando el servidor responde OK a una firma, forzar refresh de la card ──
  // Cubre casos donde el flujo de firma no pasa por el handler de arriba.
  if (!window.__rp_sign_refresh_hook) {
    window.__rp_sign_refresh_hook = true;
    const _origFetchSign = window.fetch;
    window.fetch = function(input, init) {
      const p = _origFetchSign.apply(this, arguments);
      try {
        const url = (typeof input === 'string') ? input : (input && input.url ? input.url : '');
        const isSign = url && (url.includes('action=sign_document') || url.includes('action=sign_with_saved') || url.includes('action=sign_recibo'));
        if (isSign) {
          p.then(resp => {
            try {
              resp.clone().json().then(j => {
                if (!j || !j.ok) return;
                // Extraer IDs del request
                let userId = null, docId = null;
                try {
                  const body = init && init.body;
                  if (body && body instanceof FormData) {
                    userId = body.get('user_id') || body.get('userId');
                    docId  = body.get('receipt_id') || body.get('doc_id') || body.get('document_id') || body.get('receiptId');
                  } else if (body && typeof body === 'string') {
                    const o = JSON.parse(body);
                    userId = o.user_id || o.userId;
                    docId  = o.receipt_id || o.doc_id || o.document_id || o.receiptId;
                  }
                } catch(_){/* ignore */}

                // Fallback: tomar usuario actual
                if (!userId) {
                  try { const u = getLSUser(); userId = u && u.id ? u.id : null; } catch(_){ }
                }

                if (userId) {
                  setTimeout(() => { try { __rpPostSignRestoreRobust(userId, docId || null); } catch(_) {} }, 140);
                }
              }).catch(()=>{});
            } catch(_){/* ignore */}
          }).catch(()=>{});
        }
      } catch(_){/* ignore */}
      return p;
    };
  }

  const API = '/api.php';
  const RECIBOS_URL = '/recibos.php';
  const ACCOUNT_URL = '/account.html';
  // Página real en el bundle: employee-mode.html (dejamos un alias modo-empleado.html por compatibilidad)
  const EMPLOYEE_MODE_URL = '/employee-mode.html';

  // ────────────────────────────────────────────────────────────────────────
  // Post-firma (Empleado): refrescar UI de "Mis Documentos" sin recargar
  // Evita el reload que te devuelve a la landing y, además, fuerza el update
  // de la card para que pase de PENDIENTE→FIRMADO.
  // ────────────────────────────────────────────────────────────────────────
  function __rpNorm(s){ return (s||'').toString().trim().toLowerCase(); }

  async function __rpFetchDocs(userId){
    try{
      const r = await fetch(`${API}?action=get_documents&user_id=${encodeURIComponent(userId)}&ts=${Date.now()}`, { cache:'no-store', headers:{'Cache-Control':'no-cache'} });
      const j = await r.json().catch(()=>null);
      return (j && j.ok && Array.isArray(j.data)) ? j.data : [];
    }catch{ return []; }
  }

  function __rpFindDocCard(doc){
    if (!doc) return null;
    const id = String(doc.id||'');

    // 1) Por data-attributes (si existen)
    const byData = document.querySelector(`[data-doc-id="${id}"], [data-document-id="${id}"], [data-id="${id}"]`);
    if (byData) return byData;

    // 2) Por texto visible "ALTA - 2026-02" / "BAJA - 2026-02"
    const label = `${String(doc.type||'').toUpperCase()} - ${String(doc.period||'')}`;
    const btns = Array.from(document.querySelectorAll('button,a'))
      .filter(b => (__rpNorm(b.textContent).includes('firmar') || __rpNorm(b.textContent).includes('ver firmado'))
        && !b.closest('[data-rp-no-sign-inject]'));

    for (const b of btns) {
      let n = b;
      for (let i=0;i<12 && n;i++) {
        const txt = (n.textContent||'');
        if (txt.includes(label) && /estado\s*:/i.test(txt)) return n;
        if (txt.includes(label) && (txt.toLowerCase().includes('pendiente') || txt.toLowerCase().includes('firmado'))) return n;
        n = n.parentElement;
      }
    }

    // 3) Fallback: buscar contenedor que incluya label
    const candidates = Array.from(document.querySelectorAll('div,section,article'))
      .filter(el => (el.textContent||'').includes(label) && !el.closest('[data-rp-no-sign-inject]'));
    candidates.sort((a,b) => (a.textContent||'').length - (b.textContent||'').length);
    return candidates[0] || null;
  }

  function __rpGetRowRoot(el){
  let n = el;
  for (let i=0;i<10 && n;i++){
    const hasEstado = /estado\s*:/i.test(n.textContent||'');
    const hasBtns = Array.from(n.querySelectorAll('button,a')).some(b => {
      const t = __rpNorm(b.textContent);
      return t.includes('firmar') || t.includes('ver firmado') || t.includes('ver original');
    });
    if (hasEstado && hasBtns) return n;
    n = n.parentElement;
  }
  return el;
}

function __rpPatchCardSigned(card, doc){
  if (!card || !doc) return false;

  const root = __rpGetRowRoot(card);

  // Estado: FIRMADO (actualizar todos los nodos "Estado:")
  // Solo text nodes — nunca element.textContent = (destruye hijos React)
  try {
    const _w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false);
    let _n;
    while ((_n = _w.nextNode())) {
      if (/estado\s*:/i.test(_n.textContent||'')) {
        _n.textContent = _n.textContent.replace(/estado\s*:\s*\S+/gi, 'Estado: FIRMADO');
      }
    }
  } catch(_){/* ignore */}

  // Ocultar botón FIRMAR (en el contenedor correcto)
  try {
    const firmarBtn = Array.from(root.querySelectorAll('button,a'))
      .find(b => __rpNorm(b.textContent).includes('firmar'));
    if (firmarBtn) firmarBtn.style.display = 'none';

    // Asegurar: ocultar cualquier otro botón de firmar dentro de la card
    try {
      Array.from(card.querySelectorAll('button,a')).forEach(bb => {
        if (__rpNorm(bb.textContent).includes('firmar')) bb.style.display = 'none';
      });
    } catch(_){}
  } catch(_){/* ignore */}

  const t = (root.textContent||'').toLowerCase();
  const hasVF = Array.from(root.querySelectorAll('button,a')).some(b => __rpNorm(b.textContent).includes('ver firmado'));
  const hasVO = Array.from(root.querySelectorAll('button,a')).some(b => __rpNorm(b.textContent).includes('ver original'));

  if (!hasVF || !hasVO) {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;margin-top:8px;';

    const aOrig = document.createElement('a');
    aOrig.textContent = '📄 Ver Original';
    aOrig.href = '/uploads/documents/' + (doc.file_path || '');
    aOrig.target = '_blank';
    aOrig.rel = 'noopener';
    aOrig.style.cssText = 'padding:6px 10px;border-radius:10px;background:#f1f5f9;color:#0f172a;font-weight:800;font-size:12px;text-decoration:none;border:1px solid #cbd5e1;';

    if (doc.signed_file_path) {
      const aFirmado = document.createElement('a');
      aFirmado.textContent = '✅ Ver Firmado';
      aFirmado.href = '/uploads/documents/' + doc.signed_file_path;
      aFirmado.target = '_blank';
      aFirmado.rel = 'noopener';
      aFirmado.style.cssText = 'padding:6px 10px;border-radius:10px;background:#16a34a;color:#fff;font-weight:800;font-size:12px;text-decoration:none;';
      wrap.appendChild(aFirmado);
    }
    wrap.appendChild(aOrig);

    // Intentar insertarlo dentro de la card visible (evita que quede en un div interno)
    const target = root.querySelector('div') || root;
    target.appendChild(wrap);
  }

  // Normalizar por si quedó el botón FIRMAR en otro nivel del DOM
  try { __rpNormalizeSignedCards(); } catch(_){}

  return true;
}

  async function __rpSoftRefreshEmployeeDocs(userId, docId){
    if (!userId || !docId) return;
    const maxTries = 12;
    for (let i=0;i<maxTries;i++){
      const docs = await __rpFetchDocs(userId);
      const doc = docs.find(d => String(d.id) === String(docId)) || null;
      const isSigned = !!(doc && (doc.is_signed == 1 || doc.is_signed === true || String(doc.status||'').toLowerCase() === 'firmado' || doc.signed_file_path || doc.signature_data));
      if (doc && isSigned) {
        const card = __rpFindDocCard(doc);
        if (card && __rpPatchCardSigned(card, doc)) return;
      }


  // ────────────────────────────────────────────────────────────────────────
  // POST-FIRMA ROBUSTO (Empleado)
  // - No recarga (evita volver a la landing)
  // - Fuerza volver a LISTA + MENÚS (selectedDoc = null)
  // - Re-fetch get_documents y setea docs en React (estado FIRMADO)
  // ────────────────────────────────────────────────────────────────────────

  function __rpGetReactRootFiber() {
    try {
      const rootEl = document.getElementById('root');
      if (!rootEl) return null;
      const k = Object.keys(rootEl).find(x => x.startsWith('__reactContainer$') || x.startsWith('__reactFiber$'));
      return k ? rootEl[k] : null;
    } catch (_) { return null; }
  }

  function __rpWalkFiberAll(root, cb) {
    const stack = [root];
    const seen = new Set();
    while (stack.length) {
      const f = stack.pop();
      if (!f || seen.has(f)) continue;
      seen.add(f);
      try { cb(f); } catch (_) {}
      if (f.child) stack.push(f.child);
      if (f.sibling) stack.push(f.sibling);
    }
  }

  function __rpCollectHooks(f) {
    const hooks = [];
    let h = f && f.memoizedState;
    let guard = 0;
    while (h && guard++ < 200) {
      hooks.push(h);
      h = h.next;
    }
    return hooks;
  }

  function __rpExtractDocId(o) {
    try {
      if (!o || typeof o !== 'object') return null;
      return o.id ?? o.doc_id ?? o.document_id ?? o.receipt_id ?? null;
    } catch (_) { return null; }
  }

  function __rpIsDocShape(o) {
    try {
      if (!o || typeof o !== 'object') return false;
      let score = 0;
      if ('id' in o || 'doc_id' in o || 'document_id' in o || 'receipt_id' in o) score += 2;
      if ('status' in o || 'estado' in o) score += 2;
      if ('type' in o || 'doc_type' in o || 'document_type' in o || 'tipo' in o) score += 1;
      if ('period' in o || 'periodo' in o || 'mes' in o || 'month' in o) score += 1;
      if ('file_path' in o || 'signed_file_path' in o || 'signature_data' in o) score += 1;
      return score >= 4;
    } catch (_) { return false; }
  }

  function __rpIsDocsArray(st) {
    try {
      if (!Array.isArray(st)) return false;
      if (st.length === 0) return true;
      return __rpIsDocShape(st[0]);
    } catch (_) { return false; }
  }

  function __rpMatchDocInState(st, docId) {
    try {
      if (docId == null) return false;
      const did = String(docId);
      if (st == null) return false;
      if ((typeof st === 'number' || typeof st === 'string') && String(st) === did) return true;
      if (typeof st === 'object') {
        if (__rpIsDocShape(st)) {
          const sid = __rpExtractDocId(st);
          return sid != null && String(sid) === did;
        }
        // wrappers comunes
        for (const k of ['doc','document','selectedDoc','receipt']) {
          const o = st && st[k];
          if (__rpIsDocShape(o)) {
            const sid = __rpExtractDocId(o);
            if (sid != null && String(sid) === did) return true;
          }
        }
      }
    } catch (_) {}
    return false;
  }

  function __rpFindEmployeeDispatchesByDocId(docId) {
    const root = __rpGetReactRootFiber();
    if (!root) return null;

    let best = null;
    let bestScore = -1;

    __rpWalkFiberAll(root, (f) => {
      if (!f || typeof f.type !== 'function') return;
      const hooks = __rpCollectHooks(f);
      if (!hooks.length) return;

      let setSelectedDoc = null;
      let setDocs = null;
      let setModalOpen = null;
      let hasDocMatch = false;
      let hasDocs = false;

      for (const h of hooks) {
        const st = h.memoizedState;
        const dispatch = h.queue && h.queue.dispatch;
        if (typeof dispatch !== 'function') continue;

        if (!setDocs && __rpIsDocsArray(st)) {
          setDocs = dispatch;
          hasDocs = true;
          continue;
        }

        if (!setModalOpen) {
          if (typeof st === 'boolean') setModalOpen = dispatch;
          else if (st && typeof st === 'object' && 'isOpen' in st) setModalOpen = dispatch;
        }

        if (!setSelectedDoc && __rpMatchDocInState(st, docId)) {
          setSelectedDoc = dispatch;
          hasDocMatch = true;
        }
      }

      // score
      let score = 0;
      if (hasDocMatch) score += 10;
      if (hasDocs && setDocs) score += 4;
      if (setModalOpen) score += 1;

      if (typeof setSelectedDoc === 'function' && score > bestScore) {
        bestScore = score;
        best = { setSelectedDoc, setDocs, setModalOpen };
      }
    });

    return best;
  }

  async function __rpPostSignRestoreRobust(userId, docId) {
    try {
      const txt = (document.body && (document.body.innerText || document.body.textContent) || '').toLowerCase();
      if (!txt.includes('mis documentos')) return;

      const uid = userId;
      const did = docId;

      let setters = (did != null) ? __rpFindEmployeeDispatchesByDocId(did) : null;

      // fallback: usar buscador anterior (si existe)
      if ((!setters || typeof setters.setSelectedDoc !== 'function') && typeof __rpFindEmployeeSettersSafe === 'function') {
        try {
          const s = __rpFindEmployeeSettersSafe(did || null);
          if (s && typeof s.setSelectedDoc === 'function') {
            setters = { setSelectedDoc: s.setSelectedDoc, setDocs: s.setDocs, setModalOpen: (s.setSignOpen || null) };
          }
        } catch (_) {}
      }

      if (!setters || typeof setters.setSelectedDoc !== 'function') {
        try { if (typeof __rpShowRecoverButton === 'function') __rpShowRecoverButton(); } catch (_) {}
        return;
      }

      try { console.log('[RP] post-firma robust: setters OK', { userId: uid, docId: did, hasSetDocs: typeof setters.setDocs === 'function' }); } catch (_) {}

      // Cerrar modal si podemos
      try { if (typeof setters.setModalOpen === 'function') setters.setModalOpen(false); } catch (_) {}

      // Volver a lista
      try { setters.setSelectedDoc(null); } catch (_) {}

      // Reintentos para evitar re-seteo
      let tries = 0;
      const timer = setInterval(() => {
        tries++;
        try { setters.setSelectedDoc(null); } catch (_) {}
        if (tries >= 25) clearInterval(timer);
      }, 120);

      // Refrescar docs en React
      if (uid && typeof setters.setDocs === 'function') {
        const docs = await __rpFetchDocs(uid);
        try { setters.setDocs(docs); } catch (_) {}
      }

      // Parche DOM por si React tarda
      try { if (uid) _refreshDocsAndPatchCard(uid, did || null); } catch (_) {}

    } catch (e) {
      try { console.warn('[RP] post-firma robust error:', e); } catch (_) {}
    }
  }
      await new Promise(r => setTimeout(r, 320));
    }
  }

  function __rpNormalizeSignedCards(){
  try {
    const firmarBtns = Array.from(document.querySelectorAll('button,a'))
      .filter(b => __rpNorm(b.textContent).includes('firmar') && !b.hasAttribute('data-rp-firmar-doc-id')
        && !b.closest('[data-rp-no-sign-inject]'));

    firmarBtns.forEach(btn => {
      let n = btn;
      for (let i=0;i<9 && n;i++){
        const txt = (n.textContent||'').toLowerCase();
        {
        const injectedVF = Array.from(n.querySelectorAll('[data-rp-doc-inj]'))
          .filter(el => el.textContent.toLowerCase().includes('ver firmado')).length;
        const totalVF = (txt.match(/ver firmado/g) || []).length;
        const hasVF = totalVF > injectedVF;
        const hasEstadoFirmado = /estado\s*:\s*firmado/i.test(txt);
        let hasSignedLink = false;
        try {
          hasSignedLink = Array.from(n.querySelectorAll('a')).some(a => {
            const h = ((a.getAttribute('href')||'') + '');
            return h.includes('/uploads/documents/signed/') || h.includes('/signed/') || h.includes('signed_');
          });
        } catch(_){ }

        // IMPORTANTE: solo actualizar TEXT NODES directamente — nunca hacer
        // element.textContent = porque destruye los hijos de React.
        const updateEstadoText = (container, newEstado) => {
          try {
            const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null, false);
            let node;
            while ((node = walker.nextNode())) {
              if (/estado\s*:/i.test(node.textContent||'')) {
                node.textContent = node.textContent.replace(/estado\s*:\s*\S+/gi, newEstado);
              }
            }
          } catch(_){}
        };

        if (hasVF || hasSignedLink) {
          btn.style.display = 'none';
          updateEstadoText(n, 'Estado: FIRMADO');
          break;
        } else if (hasEstadoFirmado) {
          updateEstadoText(n, 'Estado: PENDIENTE');
          break;
        }
        }
        n = n.parentElement;
      }
    });
  } catch(_){}
}

// Observar cambios del DOM para corregir cards firmadas que aún muestran "FIRMAR"
if (!window.__rp_signed_cards_observer) {
  window.__rp_signed_cards_observer = true;
  let _t = null;
  const obs = new MutationObserver(() => {
    clearTimeout(_t);
    _t = setTimeout(__rpNormalizeSignedCards, 120);
  });
  try { obs.observe(document.body, { childList:true, subtree:true }); } catch(_){}
  setTimeout(__rpNormalizeSignedCards, 800);
}

  function isRRHH(u){
    // RRHH puede venir como:
    // - role='rrhh' (nuevo)
    // - role='admin' con tenant_id (compatibilidad vieja)
    const r = roleLower(u);
    if (r === 'rrhh') return true;
    return r === 'admin' && u && u.tenant_id != null;
  }
  function isSuperAdmin(u){
    return roleLower(u) === 'superadmin';
  }

  function injectModoEmpleadoButton(u){
    try {
      if (!isRRHH(u) || isSuperAdmin(u)) return;
      if (document.querySelector('#rpModoEmpleadoBtn')) return;
      const p = String(location.pathname||'');
      if (p.includes('employee-mode') || p.includes('modo-empleado')) return;

      // Evitar que aparezca en la Home pública (cuando no está el panel).
      // Solo lo mostramos si detectamos el menú del panel (Nómina/Pedidos/Subida/etc.).
      const looksLikePanel = Array.from(document.querySelectorAll('a,button')).some(el => {
        const t = pickText(el);
        return t === 'nomina' || t === 'nómina' || t === 'pedidos' || t === 'subida' ||
               t === 'vacaciones y licencias' || t === 'adelantos' || t === 'recibos';
      });
      if (!looksLikePanel) return;

      const miCuenta = Array.from(document.querySelectorAll('a,button')).find(el => pickText(el) === 'mi cuenta');
      const salir = Array.from(document.querySelectorAll('a,button')).find(el => pickText(el) === 'salir' || pickText(el) === 'cerrar sesion' || pickText(el) === 'cerrar sesión');

      const btn = document.createElement('button');
      btn.id = 'rpModoEmpleadoBtn';
      btn.type = 'button';
      btn.textContent = 'Modo Empleado';
      // Estilo similar a los chips del header
      btn.style.cssText = 'margin-left:8px;padding:8px 12px;border-radius:999px;border:1px solid rgba(15,23,42,.18);background:#fff;font-weight:800;font-size:12px;cursor:pointer;white-space:nowrap;';
      btn.addEventListener('click', (e) => {
        // Guardar la URL exacta del panel RRHH para que "Volver a RRHH" funcione correctamente.
        try { localStorage.setItem('rp_rrhh_return_url', window.location.href); } catch {}

        // Preferimos abrir en overlay para no perder estado del panel y volver con "Cerrar"/"Volver".
        try {
          if (typeof openOverlay === 'function') {
            openOverlay(EMPLOYEE_MODE_URL, 'Modo Empleado');
            return;
          }
        } catch {}

        // Fallback: navegación normal.
        window.location.href = EMPLOYEE_MODE_URL;
      });

      // Intentar insertarlo SIEMPRE del lado derecho: antes de "Salir" o, si no existe,
      // al lado de "Mi cuenta" dentro del mismo contenedor.
      const targetParent = (salir && salir.parentElement) ? salir.parentElement : (miCuenta && miCuenta.parentElement ? miCuenta.parentElement : null);
      if (targetParent) {
        // Copiar clases si existen para integrarse mejor
        const ref = salir || miCuenta;
        if (ref && ref.className) btn.className = ref.className;
        if (salir && salir.parentElement === targetParent) targetParent.insertBefore(btn, salir);
        else if (miCuenta && miCuenta.parentElement === targetParent) targetParent.insertBefore(btn, miCuenta);
        else targetParent.appendChild(btn);
      } else {
        // Fallback: fixed top-right
        const wrap = document.createElement('div');
        wrap.style.cssText = 'position:fixed;top:14px;right:14px;z-index:9999;';
        wrap.appendChild(btn);
        document.body.appendChild(wrap);
      }
    } catch {}
  }

  // ══════════════════════════════════════════════════════════════════════════════
  // MULTI-EMPRESA RRHH: Selector de empresa para usuarios que gestionan varias
  // ══════════════════════════════════════════════════════════════════════════════
  let __rpCompaniesCache    = null;
  let __rpRRHHUsersCache    = null; // cache: [{id, name, cuil_dni, email, tenant_id, tenant_name}]
  let __rpCompanySwitcherInjected = false;

  // Precarga la lista de usuarios RRHH y la guarda en cache.
  // Permite al SuperAdmin recuperar el user_id por nombre de forma confiable.
  async function _loadRRHHUsersCache() {
    if (__rpRRHHUsersCache) return __rpRRHHUsersCache;
    try {
      const r = await fetch(API + '?action=get_rrhh_users', { cache: 'no-store' });
      const d = await r.json();
      if (d.ok && d.data) __rpRRHHUsersCache = d.data;
    } catch(e) {}
    return __rpRRHHUsersCache || [];
  }

  // Dado el nombre visible en una celda, intenta encontrar el user_id en el cache
  function _resolveUserIdByName(cellName) {
    if (!__rpRRHHUsersCache) return null;
    const normalized = (cellName || '').trim().toLowerCase();
    const match = __rpRRHHUsersCache.find(u =>
      (u.name || '').trim().toLowerCase() === normalized
    );
    return match ? parseInt(match.id) : null;
  }

  async function injectCompanySwitcher(u) {
    try {
      if (!isRRHH(u) || isSuperAdmin(u)) return;
      if (__rpCompanySwitcherInjected) return;

      // Obtener lista de empresas (usa cache o fetcha)
      if (!__rpCompaniesCache) {
        const resp = await fetch(API + '?action=get_rrhh_companies&user_id=' + encodeURIComponent(u.id), { cache: 'no-store' });
        const json = await resp.json().catch(() => null);
        if (!json || !json.ok || !Array.isArray(json.data) || json.data.length <= 1) return; // Solo 1 empresa = no mostrar
        __rpCompaniesCache = json.data;
      }

      if (!__rpCompaniesCache || __rpCompaniesCache.length <= 1) return;

      // Evitar duplicados
      if (document.getElementById('rpCompanySwitcher')) return;

      // Encontrar referencia en el header (botón Mi Cuenta o Salir)
      const miCuenta = Array.from(document.querySelectorAll('a,button')).find(el => pickText(el) === 'mi cuenta');
      const salir = Array.from(document.querySelectorAll('a,button')).find(el => pickText(el) === 'salir' || pickText(el) === 'cerrar sesion' || pickText(el) === 'cerrar sesión');

      const targetParent = (salir && salir.parentElement) ? salir.parentElement
        : (miCuenta && miCuenta.parentElement ? miCuenta.parentElement : null);
      if (!targetParent) return;

      __rpCompanySwitcherInjected = true;

      // Crear el selector de empresa
      const wrapper = document.createElement('div');
      wrapper.id = 'rpCompanySwitcher';
      wrapper.style.cssText = 'display:flex;align-items:center;gap:6px;margin-right:4px;';

      const lbl = document.createElement('span');
      lbl.style.cssText = 'font-size:11px;font-weight:700;color:#64748b;white-space:nowrap;';
      lbl.textContent = '🏢';

      const sel = document.createElement('select');
      sel.style.cssText = 'padding:6px 10px;border-radius:10px;border:1px solid #e2e8f0;background:#fff;font-size:12px;font-weight:700;cursor:pointer;max-width:160px;color:#0f172a;';

      const currentTenantId = String(u.tenant_id || '');
      __rpCompaniesCache.forEach(c => {
        const opt = document.createElement('option');
        opt.value = String(c.tenant_id);
        opt.textContent = c.tenant_name || 'Empresa';
        if (String(c.tenant_id) === currentTenantId) opt.selected = true;
        sel.appendChild(opt);
      });

      sel.addEventListener('change', async () => {
        const newTenantId = parseInt(sel.value, 10);
        const newCompany = __rpCompaniesCache.find(c => c.tenant_id === newTenantId);
        // Leer tenant activo DESDE localStorage (no del closure que puede estar stale)
        const activeTid = (() => { try { return parseInt(JSON.parse(localStorage.getItem('rp_user')||'null')?.tenant_id||'0',10); } catch(e){ return 0; } })();
        if (!newCompany || newTenantId === activeTid) return;

        sel.disabled = true;
        lbl.textContent = '⏳';

        try {
          // ── Llamar a relogin_by_id para obtener los datos del usuario con el nuevo tenant ──
          // Este endpoint valida que el usuario tenga acceso al tenant y devuelve el
          // objeto user completo (igual que login), sin necesitar contraseña.
          const resp = await fetch(API + '?action=relogin_by_id', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ user_id: u.id, tenant_id: newTenantId })
          });
          const data = await resp.json();

          if (!data.ok || !data.user) throw new Error(data.message || 'Error al cambiar empresa');

          const newUser = data.user;

          // 1. Actualizar localStorage — igual que hace el login normal
          localStorage.setItem('rp_user', JSON.stringify(newUser));

          // 2. Invalidar caches del patch
          __rpCompaniesCache = null;
          __rpCompanySwitcherInjected = false;

          // 3. Simular en React el mismo efecto que un login exitoso:
          //    Disparamos un evento personalizado que el patch intercepta para
          //    forzar el re-render del bundle React.
          //    La forma más confiable: disparar el mismo evento que genera el login.
          //    Como el bundle React responde al resultado de fetch('action=login'),
          //    vamos a simular esa respuesta creando un fake login event.
          
          // Buscar y llamar los setters de React state via fiber walk (con las coordenadas correctas)
          let updatedViaFiber = false;
          const rootEl = document.getElementById('root');
          const firstChild = rootEl?.firstChild;
          const fk2 = firstChild ? Object.keys(firstChild).find(k => k.startsWith('__reactFiber')) : null;
          if (fk2) {
            const walkForDispatch = (fiber, depth) => {
              if (!fiber || depth > 120) return;
              let ms = fiber.memoizedState;
              while (ms) {
                if (ms.queue?.dispatch) {
                  const val = ms.memoizedState;
                  if (val && typeof val === 'object' && !Array.isArray(val) && val !== null) {
                    const keys = Object.keys(val);
                    if (keys.includes('tenant_id') || keys.includes('role') || keys.includes('id')) {
                      try {
                        ms.queue.dispatch({ ...val, tenant_id: newTenantId, tenant_name: newCompany.tenant_name });
                        updatedViaFiber = true;
                      } catch(e) {}
                    }
                  }
                }
                ms = ms.next;
              }
              walkForDispatch(fiber.child, depth + 1);
              walkForDispatch(fiber.sibling, depth + 1);
            };
            walkForDispatch(firstChild[fk2], 0);
          }

          if (!updatedViaFiber) {
            // 4. Fallback: interceptar la próxima llamada que React haga internamente
            //    y hacer que el patch re-inyecte todo el UI con los nuevos datos.
            //    Forzamos el tick() para que re-inyecte el switcher y actualice headers.
            window.__rpForceNextLoginData = newUser;
          }

          // 5. Forzar re-ejecución del tick y click en "Actualizar" automáticamente
          setTimeout(() => {
            const tmp = document.createElement('span');
            document.body.appendChild(tmp);
            setTimeout(() => tmp.remove(), 50);

            setTimeout(() => {
              const stored2 = JSON.parse(localStorage.getItem('rp_user')||'null');
              if (!stored2) return;

              // Verificar si el dashboard está activo
              const hasDashboard = Array.from(document.querySelectorAll('button')).some(
                b => ['salir','cerrar sesion','cerrar sesión','nomina','nómina'].includes(
                  (b.textContent||'').trim().toLowerCase()
                )
              );
              if (!hasDashboard) {
                try { sessionStorage.setItem('rp_company_switch', '1'); } catch(e) {}
                window.location.reload();
                return;
              }

              lbl.textContent = '🏢';
              sel.disabled = false;

              // Actualizar el select para reflejar el tenant activo actual
              const activeTidNow = String(stored2.tenant_id || '');
              if (sel.value !== activeTidNow) sel.value = activeTidNow;

              // ── Forzar re-fetch de TODAS las vistas navegando por cada tab ──
              // React re-monta el componente cada vez que se hace click en un tab,
              // lo que fuerza un nuevo fetch con el tenant_id interceptado.
              const allNavBtns = Array.from(document.querySelectorAll('header a, header button, nav a, nav button'))
                .filter(el => {
                  const t = (el.textContent||'').replace(/\s+/g,' ').trim().toLowerCase();
                  return t && t.length < 30 &&
                    !['salir','mi cuenta','modo empleado','ingresar'].includes(t) &&
                    !el.closest('#rpCompanySwitcher');
                });

              // Tab activo actual (para volver a él al final)
              let activeBtn = null;
              for (const el of allNavBtns) {
                const cl = (el.className||'') + (el.getAttribute('aria-current')||'');
                if (cl.includes('active') || cl.includes('current') || cl.includes('font-bold') ||
                    cl.includes('text-blue') || cl.includes('border-b')) {
                  activeBtn = el;
                  break;
                }
              }
              // Fallback: primer tab es el activo
              if (!activeBtn && allNavBtns.length > 0) activeBtn = allNavBtns[0];

              // Función para clickear "Actualizar" si está visible
              const clickActualizar = () => {
                const btn = Array.from(document.querySelectorAll('button')).find(b => {
                  const t = (b.textContent || b.innerText || '').replace(/\s+/g,' ').trim().toLowerCase();
                  return t.includes('actualizar') || t === '↺' || t === '⟳' || t === '↻';
                });
                if (btn) btn.click();
              };

              // Visitar cada tab con delay para que React re-monte y refetchee
              const tabsToVisit = allNavBtns.filter(el => el !== activeBtn);
              let delay = 0;
              tabsToVisit.forEach(tab => {
                setTimeout(() => { tab.click(); setTimeout(clickActualizar, 250); }, delay);
                delay += 600;
              });
              // Volver al tab activo al final
              setTimeout(() => {
                if (activeBtn) { activeBtn.click(); setTimeout(clickActualizar, 300); }
              }, delay + 100);

            }, 500);
          }, 100);

        } catch(err) {
          console.error('[RP] Error cambiando empresa:', err);
          lbl.textContent = '🏢';
          sel.disabled = false;
          const curTid = (() => { try { return String(JSON.parse(localStorage.getItem('rp_user')||'null')?.tenant_id||''); } catch(e){ return ''; } })();
          sel.value = curTid || currentTenantId;
          alert('Error al cambiar empresa: ' + err.message);
        }
      });

      wrapper.appendChild(lbl);
      wrapper.appendChild(sel);

      // Insertar antes de Mi Cuenta o Salir
      const ref = miCuenta || salir;
      if (ref && ref.parentElement === targetParent) {
        targetParent.insertBefore(wrapper, ref);
      } else {
        targetParent.appendChild(wrapper);
      }
    } catch (e) {}
  }

  // También exponer función para asignar empresas desde SuperAdmin
  window.__rpAddCompanyAccess = async function(userId, tenantId) {
    const r = await fetch(API + '?action=add_rrhh_company_access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, tenant_id: tenantId })
    });
    return r.json();
  };
  window.__rpRemoveCompanyAccess = async function(userId, tenantId) {
    const r = await fetch(API + '?action=remove_rrhh_company_access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, tenant_id: tenantId })
    });
    return r.json();
  };

  function normalizeRoleLabels(u){
    try {
      if (!isRRHH(u)) return;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const n = walker.currentNode;
        if (!n || !n.nodeValue) continue;
        if (n.nodeValue.includes('(ADMIN)')) n.nodeValue = n.nodeValue.replace(/\(ADMIN\)/g, '(RRHH)');
      }
    } catch {}
  }

  function getLSUser() {
    try { return JSON.parse(localStorage.getItem('rp_user') || 'null'); } catch { return null; }
  }
  function roleLower(u) {
    return String((u && (u.role || u.rol)) || '').toLowerCase();
  }

  // ── Post-firma: reanudar vista sin re-login después de un reload ───────────
  // Solución robusta: tras firmar, forzamos reload y rehidratamos el estado del SPA
  // desde localStorage (rp_user). Evita que quede la UI “vacía” y evita re-logueo.
  const __RP_POST_SIGN_FLAG = 'rp_post_sign_reload';

  function __rpGetReactFiberFromDom(el) {
    if (!el) return null;
    const keys = Object.keys(el);
    const k = keys.find(k => k.startsWith('__reactFiber$')) || keys.find(k => k.startsWith('__reactContainer$'));
    return k ? el[k] : null;
  }

  function __rpWalkFiber(root, predicate) {
    const stack = [root];
    const seen = new Set();
    while (stack.length) {
      const n = stack.pop();
      if (!n || seen.has(n)) continue;
      seen.add(n);
      try { if (predicate(n)) return n; } catch (_) {}
      if (n.child) stack.push(n.child);
      if (n.sibling) stack.push(n.sibling);
    }
    return null;
  }

  function __rpGetHooksFromFiber(f) {
    const hooks = [];
    let h = f && f.memoizedState;
    while (h) { hooks.push(h); h = h.next; }
    return hooks;
  }

  function __rpGetDispatch(h) {
    try { return h && h.queue && (h.queue.dispatch || h.queue._dispatch); } catch (_) { return null; }
  }

  function __rpFindAppRootFiber() {
    const rootEl = document.getElementById('root');
    const rf = __rpGetReactFiberFromDom(rootEl);
    if (!rf) return null;

    const viewValues = new Set(['landing','login','superadmin','empleado','dashboard','cotizador','contacto']);
    return __rpWalkFiber(rf, (f) => {
      if (!f || typeof f.type !== 'function') return false;
      const hooks = __rpGetHooksFromFiber(f);
      if (hooks.length < 4) return false;
      const s0 = hooks[0].memoizedState;
      const s3 = hooks[3].memoizedState;
      return (typeof s0 === 'string' && viewValues.has(s0) && s3 && typeof s3 === 'object' && ('isOpen' in s3));
    });
  }

  function __rpSetAppState({ view, user, tenant }) {
    const appFiber = __rpFindAppRootFiber();
    if (!appFiber) return false;
    const hooks = __rpGetHooksFromFiber(appFiber);
    const dView = __rpGetDispatch(hooks[0]);
    const dUser = __rpGetDispatch(hooks[1]);
    const dTen  = __rpGetDispatch(hooks[2]);
    if (typeof dView === 'function') dView(view);
    if (typeof dUser === 'function') dUser(user);
    if (tenant !== undefined && typeof dTen === 'function') dTen(tenant);
    return true;
  }

  function __rpResumeAfterReloadIfNeeded() {
    let flag = null;
    try { flag = localStorage.getItem(__RP_POST_SIGN_FLAG); } catch (_) {}
    if (flag !== '1') return;

    try { localStorage.removeItem(__RP_POST_SIGN_FLAG); } catch (_) {}
    const u = getLSUser();
    if (!u || !u.role) return;

    // Esperar a que React monte el árbol
    setTimeout(() => {
      try {
        if (roleLower(u) === 'empleado') {
          __rpSetAppState({ view: 'empleado', user: u, tenant: null });
        } else if (roleLower(u) === 'superadmin') {
          __rpSetAppState({ view: 'superadmin', user: u, tenant: null });
        } else if (roleLower(u) === 'admin') {
          const tenant = u.tenant_id ? { id: u.tenant_id, name: u.tenant_name || '' } : null;
          __rpSetAppState({ view: 'dashboard', user: u, tenant });
        }
      } catch (_) {}
    }, 250);
  }

  __rpResumeAfterReloadIfNeeded();

  function normText(s) {
    return String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
  }
  function pickText(el) {
    return normText((el && (el.innerText || el.textContent)) || '');
  }
  function __rp_isVisible(el) {
    if (!el) return false;
    try {
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) return false;
      const cs = getComputedStyle(el);
      return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0';
    } catch { return false; }
  }

  function normalizeFileUrl(p){
    if(!p) return '';
    const s = String(p).trim();
    if(!s) return '';
    if(/^https?:\/\//i.test(s)) return s;
    if(s.startsWith('/')) return s;
    return '/' + s;
  }

  /* ═══════════════════════════════════════════════════════════════════════
     FEATURE 1 – Verified-badge checkmarks on landing
     ═══════════════════════════════════════════════════════════════════════ */
  function patchLandingCheckmarks() {
    document.querySelectorAll('div.rounded-full').forEach(wrapper => {
      if (wrapper.dataset.rpCheckPatched) return;
      const svg = wrapper.querySelector('svg');
      if (!svg) return;
      const path = svg.querySelector('path');
      if (!path) return;
      if (!(path.getAttribute('d') || '').includes('M5 13l4 4L19 7')) return;
      const sib = wrapper.parentElement && wrapper.parentElement.querySelector('span');
      if (!sib) return;
      const t = normText(sib.textContent);
      if (!t.includes('seguro') && !t.includes('firmas') && !t.includes('auditoria')) return;

      wrapper.dataset.rpCheckPatched = 'true';
      wrapper.className = '';
      wrapper.style.cssText =
        'width:24px;height:24px;min-width:24px;border-radius:50%;background:#2563eb;' +
        'display:flex;align-items:center;justify-content:center;' +
        'box-shadow:0 2px 8px rgba(37,99,235,0.25);';
      wrapper.innerHTML =
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none">' +
        '<path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z" fill="white"/></svg>';
    });
  }

  /* ═══════════════════════════════════════════════════════════════════════
     Overlay helper
     ═══════════════════════════════════════════════════════════════════════ */
  function openOverlay(url, title) {
    let ov = document.getElementById('rp-features-overlay');
    if (ov) ov.remove();
    ov = document.createElement('div');
    ov.id = 'rp-features-overlay';
    ov.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,.5);z-index:99999;display:flex;flex-direction:column;';
    const hdr = document.createElement('div');
    hdr.style.cssText = 'background:#fff;padding:12px 20px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #e5e7eb;flex-shrink:0;';
    hdr.innerHTML = '<span style="font-weight:800;font-size:16px;">'+title+'</span><button id="rp-ov-close" style="padding:6px 14px;border-radius:8px;border:none;background:#f1f5f9;font-weight:700;cursor:pointer;font-size:14px;">Cerrar ✕</button>';
    const ifr = document.createElement('iframe');
    ifr.src = url; ifr.style.cssText = 'flex:1;border:none;background:#fff;';
    ov.appendChild(hdr); ov.appendChild(ifr); document.body.appendChild(ov);
    document.getElementById('rp-ov-close').onclick = () => ov.remove();
    window.addEventListener('message', function h(e){ if(e.data&&e.data.type==='closeOverlay'){ov.remove();window.removeEventListener('message',h);} });
  }

  /* ═══════════════════════════════════════════════════════════════════════
     FEATURE 3 – Signature storage + reuse + log + consent step
     ═══════════════════════════════════════════════════════════════════════ */
  let signModalObserver = null;
  function patchEmployeeSignModal() {
    if (signModalObserver) return; // only one observer

    // Intercept sign_document fetch to use absolute path + better error handling
    if (!window._rpSignFetchPatched) {
      window._rpSignFetchPatched = true;
      const origFetch = window.fetch;
      window.fetch = function(url, opts) {
        let fixedUrl = url;
        const isSignReq = (typeof fixedUrl === 'string') && (
          fixedUrl.includes('action=sign_document') ||
          fixedUrl.includes('action=sign_with_saved') ||
          fixedUrl.includes('action=sign_recibo')
        );

        if (isSignReq && !fixedUrl.startsWith('/') && !fixedUrl.startsWith('http')) {
          fixedUrl = '/' + fixedUrl;
        }

        // ── INTERCEPCIÓN CLAVE: sign_document → sign_recibo con PDF client-side ──
        // React llama sign_document y el servidor falla con Imagick en Hostinger.
        // Interceptamos el REQUEST (no la respuesta) y lo redirigimos a firmar en el
        // navegador con pdf-lib y enviar a sign_recibo (que acepta PDF pre-firmado).
        if (
          typeof fixedUrl === 'string' &&
          fixedUrl.includes('action=sign_document') &&
          opts && opts.body instanceof FormData
        ) {
          const fd = opts.body;
          const userId   = fd.get('user_id')   || fd.get('uid')          || '0';
          const docId    = fd.get('doc_id')     || fd.get('document_id')  || fd.get('receipt_id') || '0';
          const password = fd.get('password')   || '';
          const sigDataFromField = fd.get('signature_data') || '';
          const saveSig  = fd.get('save_signature') || '0';

          // Ejecutar firmado client-side de forma asíncrona y devolver una Promise
          const clientSignPromise = (async () => {
            try {
              // ── 1. Obtener datos del documento ───────────────────────────────
              const docResp = await origFetch.call(window, '/api.php?action=get_documents&user_id=' + userId);
              const docData = await docResp.json();
              const doc = (docData.ok && docData.data)
                ? (docData.data.find(d => String(d.id) === String(docId)) || docData.data.find(d => d.status === 'pendiente'))
                : null;
              if (!doc) throw new Error('Documento no encontrado');

              // ── 2. Obtener imagen de firma del canvas o del campo ─────────────
              let sigDataUrl = null;
              // Buscar canvas en el modal activo
              const signModal = document.querySelector('[class*="fixed"][class*="inset-0"] canvas') ||
                                document.querySelector('canvas');
              if (signModal) sigDataUrl = signModal.toDataURL('image/png');
              if ((!sigDataUrl || sigDataUrl.length < 500) && sigDataFromField) {
                sigDataUrl = sigDataFromField.startsWith('data:') ? sigDataFromField : 'data:image/png;base64,' + sigDataFromField;
              }
              if (!sigDataUrl || sigDataUrl.length < 500) throw new Error('Firma vacía — dibujá tu firma antes de confirmar');

              // ── 3. Cargar pdf-lib si no está ─────────────────────────────────
              if (!window.PDFLib) {
                await new Promise((res, rej) => {
                  const s = document.createElement('script');
                  s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js';
                  s.onload = res; s.onerror = rej;
                  document.head.appendChild(s);
                });
              }
              const { PDFDocument, rgb } = window.PDFLib;

              // ── 4. Descargar PDF original ─────────────────────────────────────
              const fp = (doc.file_path || '').toString();
              let pdfUrl = fp;
              if (!pdfUrl.startsWith('/')) pdfUrl = '/uploads/documents/' + fp;
              const pdfResp = await origFetch.call(window, pdfUrl, { cache: 'no-store' });
              if (!pdfResp.ok) throw new Error('No se pudo cargar el PDF');
              const pdfBytes = await pdfResp.arrayBuffer();
              const pdfDoc  = await PDFDocument.load(pdfBytes);

              // ── 5. Incrustar firma en la página correcta ──────────────────────
              const sigBytes = await origFetch.call(window, sigDataUrl).then(r => r.arrayBuffer());
              const sigImg   = await pdfDoc.embedPng(sigBytes);
              const pages    = pdfDoc.getPages();
              const page     = pages[0];
              const { width, height } = page.getSize();
              const docType  = (doc.doc_type || doc.type || '').toLowerCase();
              const isConst  = ['alta','baja','constancia_alta','constancia_baja','constancia'].includes(docType);

              let sigX, sigY, sigW, sigH;
              if (isConst) {
                const xOffsetRatio = (3 / 21);
                const yTopRatio    = (16.55 / 29.7);
                sigW = Math.min(160, width * 0.22) * 0.70;
                sigH = Math.min(38,  height * 0.045) * 0.70;
                sigX = (width * 0.76) - (width * xOffsetRatio);
                sigY = (height * (1 - yTopRatio)) - sigH;
              } else {
                // Recibo de sueldo: usar el lado detectado por el servidor (signature_side)
                // 'left' = copia del empleado (izquierda) → xRatio 0.30
                // 'right' = copia del empleador (derecha) → xRatio 0.65
                // Para recibos: el empleado siempre firma el ORIGINAL (columna izquierda=left).
                // Solo usamos 'right' si está explícitamente marcado como tal (no es el default).
                const _rawSide = ((doc.signature_side || doc.signatureSide || '') + '').toLowerCase();
                const detectedSide = (_rawSide === 'right') ? 'right' : 'left';
                sigX = (detectedSide === 'left') ? width * 0.30 : width * 0.65;
                sigY = height * 0.095;
                sigW = 150; sigH = 40;
              }
              sigX = Math.max(5, Math.min(sigX, width - sigW - 5));
              sigY = Math.max(5, Math.min(sigY, height - sigH - 5));

              page.drawImage(sigImg, { x: sigX, y: sigY, width: sigW, height: sigH });
              const now = new Date();
              page.drawText(
                'Firmado: ' + now.toLocaleDateString('es-AR') + ' ' + now.toLocaleTimeString('es-AR', {hour:'2-digit',minute:'2-digit'}),
                { x: sigX, y: Math.max(5, sigY - 9), size: 7.5, color: rgb(0.35, 0.35, 0.35) }
              );

              const signedBytes = await pdfDoc.save();
              const signedBlob  = new Blob([signedBytes], { type: 'application/pdf' });

              // ── 6. Enviar a sign_recibo (que acepta PDF pre-firmado) ───────────
              const sigBlob = await origFetch.call(window, sigDataUrl).then(r => r.blob());
              const newFd   = new FormData();
              newFd.append('receipt_id', docId);
              newFd.append('user_id',    userId);
              newFd.append('password',   password);
              newFd.append('signature',  sigBlob, 'signature.png');
              newFd.append('signed_pdf', signedBlob, 'signed.pdf');
              if (saveSig === '1') newFd.append('save_signature', '1');

              const resp = await origFetch.call(window, '/api.php?action=sign_recibo', { method: 'POST', body: newFd });
              // Devolver respuesta cruda para que el código downstream la procese normalmente
              return resp;

            } catch (err) {
              console.error('[RP] sign_document intercept error:', err);
              // Si falla client-side, caer al backend original
              return origFetch.call(window, fixedUrl, opts);
            }
          })();

          return clientSignPromise.then((res) => {
            // Manejar respuesta igual que sign_recibo (post-sign UI)
            try {
              res.clone().json().then((j) => {
                if (j && j.ok) {
                  try { clearTimeout(__rpWatch); } catch (_) {}
                  try {
                    const uu = (typeof getLSUser === 'function') ? (getLSUser() || {}) : {};
                    let uid = uu.id || uu.user_id || null;
                    if (uid) __rpEmployeePostSignFix(uid, docId);
                  } catch(_) {}
                  _rpCloseModalViaFiber(() => {
                    const m = document.getElementById('signModal') ||
                              document.querySelector('[class*="fixed"][class*="inset-0"]');
                    if (m) { try { m.classList.add('hidden'); m.style.display='none'; m.remove(); } catch(e){} }
                    document.body.style.overflow = '';
                  });
                  try { setTimeout(() => { __rpPostSignRestoreDocsList(); }, 220); } catch(_) {}
                  if (typeof window.__rp_postSignRefresh === 'function') {
                    const uu = (typeof getLSUser === 'function') ? (getLSUser() || {}) : {};
                    window.__rp_postSignRefresh({ userId: uu.id || uu.user_id || null, docId });
                  } else {
                    document.dispatchEvent(new CustomEvent('rp:doc-signed', { detail: {} }));
                  }
                  try { setTimeout(() => { const uu = (typeof getLSUser==='function')?(getLSUser()||{}):{};  __rpSoftRefreshEmployeeDocs(uu.id||uu.user_id||null, docId); }, 120); } catch(_) {}
                }
              }).catch(() => {});
            } catch(e) {}
            return res;
          });
        }
        // ── FIN intercepción sign_document ──────────────────────────────────────

        return origFetch.call(this, fixedUrl, opts).then((res) => {
          try {
            const checkUrl = fixedUrl;
            const isSignResp = (typeof checkUrl === 'string') && (
              checkUrl.includes('action=sign_document') ||
              checkUrl.includes('action=sign_with_saved') ||
              checkUrl.includes('action=sign_recibo')
            );
            if (isSignResp) {
              res.clone().json().then((j) => {
                if (j && j.ok) {
              try { clearTimeout(__rpWatch); } catch (_) {}
              // ✅ POST-FIRMA (EMPLOYEE): volver a lista + refrescar docs en React (sin reloguear)
              try {
                const uu = (typeof getLSUser === 'function') ? (getLSUser() || {}) : {};
                let uid = uu.id || uu.user_id || null;
                let did = null;
                try {
                  const body = opts && opts.body;
                  if (body && body instanceof FormData) {
                    did = body.get('receipt_id') || body.get('doc_id') || body.get('document_id') || body.get('receiptId');
                    uid = uid || body.get('user_id') || body.get('uid');
                  } else if (body && typeof body === 'string') {
                    const o = JSON.parse(body);
                    did = o.receipt_id || o.doc_id || o.document_id || o.receiptId;
                    uid = uid || o.user_id || o.uid;
                  }
                } catch (_) {}
                if (uid) __rpEmployeePostSignFix(uid, did);
              } catch(_) {}

                  try {
                    const closeModal = () => {
                      // NO hacer btn.click() -- dispara handlers React que navegan al detalle.
                      const candidates = Array.from(document.querySelectorAll('[class*="fixed"][class*="inset-0"]'));
                      const m = document.getElementById('signModal') ||
                        candidates.find(el => {
                          const t = pickText(el);
                          return t.includes('confirmar firma') || t.includes('firma digital') || t.includes('consentimiento para firma');
                        });
                      if (!m) return;
                      try { m.classList.add('hidden'); m.style.display = 'none'; } catch(e) {}
                      try { m.remove(); } catch(e) {}
                      document.body.style.overflow = '';
                    };

                    // FIX: Cerrar modal usando el dispatcher de React guardado al clickear Firmar.
                    // Esto le dice a React "isModalOpen = false" y navega de vuelta a la lista.
                    _rpCloseModalViaFiber(closeModal);

                    try { setTimeout(() => { __rpPostSignRestoreDocsList(); }, 220); } catch(_) {}

                    // Hook de post-firma (sin reload: la SPA perdía la sesión)
                    if (typeof window.__rp_postSignRefresh === 'function') {
                      const uu = (typeof getLSUser === 'function') ? (getLSUser() || {}) : {};
                      // Intentar extraer docId del request (mejora el refresco puntual)
                      let did = null;
                      try {
                        const body = opts && opts.body;
                        if (body && body instanceof FormData) {
                          did = body.get('receipt_id') || body.get('doc_id') || body.get('document_id') || body.get('receiptId');
                        } else if (body && typeof body === 'string') {
                          const o = JSON.parse(body);
                          did = o.receipt_id || o.doc_id || o.document_id || o.receiptId;
                        }
                      } catch (_) {}
                      window.__rp_postSignRefresh({ userId: uu.id || uu.user_id || null, docId: did });
                    } else {
                      try { document.dispatchEvent(new CustomEvent('rp:doc-signed', { detail: {} })); } catch(e) {}
                    }
                  } catch (e) {}
                }
              }).catch(() => {});
            }
          } catch (e) {}
          return res;
        });
      };
    }

    signModalObserver = new MutationObserver(() => {
      // Buscar modales: tanto top-level (fixed/inset-0) como modales anidados (ej: dentro de Mis Recibos)
      const modalCandidates = new Set([
        ...document.querySelectorAll('[class*="fixed"][class*="inset-0"][class*="z-"]'),
        // Modal anidado de firma (dentro de otro modal, no tiene fixed/inset-0 propios)
        ...document.querySelectorAll('[class*="modal"], [class*="overlay"], [role="dialog"]'),
        // Buscar por contenido: cualquier div que tenga canvas + botón de firmar
        ...Array.from(document.querySelectorAll('canvas')).map(c => {
          // Subir hasta encontrar el contenedor del modal
          let el = c.parentElement;
          for (let i = 0; i < 8 && el; i++) {
            if (el.querySelector('button') && el.getBoundingClientRect().width > 300) return el;
            el = el.parentElement;
          }
          return null;
        }).filter(Boolean)
      ]);
      modalCandidates.forEach(modal => {

        // Asegurar que el bloque "Seguridad y Verificación" muestre las 4 líneas (no solo 2)
        try {
          const boxes = Array.from(modal.querySelectorAll('div')).filter(d => pickText(d).includes('seguridad y verificacion'));
          boxes.forEach(box => {
            const ul = box.querySelector('ul');
            if (!ul) return;
            const lis = ul.querySelectorAll('li');
            // Si está cortado (2 items), reemplazamos por el listado completo
            if (lis.length <= 2) {
              ul.innerHTML = '' +
                '<li>El sistema verificará que el PDF no ha sido modificado antes de firmar</li>' +
                '<li>Tu firma se guardará con fecha y hora precisa</li>' +
                '<li>Se registrará un log de auditoría completo de esta acción</li>' +
                '<li>El documento firmado tendrá un hash único para verificar su integridad</li>';
            }
          });
        } catch (e) {}

        if (modal.dataset.rpSigPatched) return;
        const canvas = modal.querySelector('canvas');
        const confirmBtn = Array.from(modal.querySelectorAll('button')).find(b => {
          const t = pickText(b).toLowerCase();
          return t.includes('confirmar firma') || t.includes('firmando') ||
                 t.includes('confirmar y firmar') || t === 'firmar' ||
                 t.includes('confirm') || t.includes('firmar');
        });
        // secBox es el recuadro amarillo de seguridad (puede no existir en constancias Alta/Baja)
        const secBox = modal.querySelector('[class*="bg-"][class*="fdf4"]');
        if (!canvas || !confirmBtn) return;
        // Detectar modal de firma: texto de liquidación/alta/baja/constancia O presencia de input de contraseña
        const modalText = pickText(modal);
        const pwdInput = modal.querySelector('input[type="password"]');
        const isSignModal = modalText.includes('acepta la liquidacion') || modalText.includes('acepta la liquidación') ||
                            modalText.includes('acepta el alta') || modalText.includes('acepta la constancia') ||
                            modalText.includes('firma manuscrita') || modalText.includes('firma digital') ||
                            modalText.includes('firmando digitalmente') || modalText.includes('recibo de haberes') ||
                            modalText.includes('dibuja tu firma') || modalText.includes('dibujá tu firma') ||
                            modalText.includes('confirmar y firmar') || modalText.includes('posiciones de firma') ||
                            !!pwdInput;
        if (!isSignModal) return;
        modal.dataset.rpSigPatched = 'true';
        const user = getLSUser(); if (!user) return;

        // ─── Collect all original sign content to wrap ───
        const scrollContainer = modal.querySelector('[class*="overflow-y-auto"]') || modal.querySelector('[class*="space-y"]') || (secBox ? secBox.closest('div[class*="p-6"], div[class*="p-10"]') : null);
        const originalContent = scrollContainer || (secBox ? secBox.parentElement : null) || modal;

        // ─── STEP 1: Consent overlay ───
        const consentDiv = document.createElement('div');
        consentDiv.id = 'rp-consent-step';
        consentDiv.style.cssText = 'padding:0;';
        consentDiv.innerHTML =
          '<div style="padding:24px;">' +
            // PDF preview container
            '<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;margin-bottom:20px;">' +
              '<div style="padding:12px 16px;background:#f1f5f9;border-bottom:1px solid #e2e8f0;display:flex;align-items:center;gap:8px;">' +
                '<span style="font-size:14px;">📄</span>' +
                '<span style="font-weight:800;font-size:12px;text-transform:uppercase;letter-spacing:.1em;color:#334155;">Vista previa del recibo</span>' +
              '</div>' +
              '<div id="rp-pdf-prev" style="height:50vh;min-height:300px;max-height:600px;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-weight:600;font-size:13px;">Cargando vista previa...</div>' +
            '</div>' +
            // Consent card
            '<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:16px;padding:24px;">' +
              '<h4 style="font-weight:900;font-size:16px;color:#0f172a;margin:0 0 6px;">Confirmar Firma Digital</h4>' +
              '<p style="font-size:13px;color:#64748b;margin:0 0 16px;">Por favor, confirmá que deseás firmar este recibo</p>' +
              '<div style="background:#fff;border:1px solid #bfdbfe;border-radius:12px;padding:20px;">' +
                '<div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;">' +
                  '<span style="font-size:18px;">📜</span>' +
                  '<span style="font-weight:700;font-size:14px;color:#1e293b;">Consentimiento para Firma Electrónica</span>' +
                '</div>' +
                '<p style="font-size:12px;color:#475569;margin:0 0 12px;line-height:1.5;">Al firmar este documento, usted declara y acepta que:</p>' +
                '<ul style="font-size:12px;color:#475569;padding-left:20px;margin:0 0 16px;line-height:1.8;list-style-type:disc;">' +
                  '<li>La firma electrónica tiene la misma validez legal que una firma manuscrita según la <b>Ley 25.506 de Firma Digital de Argentina</b>.</li>' +
                  '<li>Ha revisado completamente el contenido del documento antes de firmarlo.</li>' +
                  '<li>Comprende que esta acción es <b style="color:#0f172a;">irreversible</b> y tiene efectos legales vinculantes.</li>' +
                  '<li>La firma será registrada con fecha y hora precisa, junto con datos de seguridad para su verificación.</li>' +
                  '<li>Su identidad será verificada mediante autenticación con contraseña antes de procesar la firma.</li>' +
                  '<li>Se registrará un log de auditoría completo con información de seguridad (IP, dispositivo, sesión, etc.).</li>' +
                  '<li>El documento firmado tendrá un hash único para verificar su integridad y prevenir alteraciones.</li>' +
                '</ul>' +
              '</div>' +
              '<label id="rp-consent-label" style="display:flex;align-items:flex-start;gap:10px;cursor:pointer;margin-top:16px;padding:12px;border-radius:10px;transition:background .2s;">' +
                '<input type="checkbox" id="rp-consent-chk" style="width:18px;height:18px;margin-top:2px;accent-color:#2563eb;cursor:pointer;flex-shrink:0;" />' +
                '<span style="font-size:13px;color:#334155;font-weight:600;line-height:1.4;">Acepto y consiento la firma electrónica de este documento bajo los términos descritos anteriormente.</span>' +
              '</label>' +
            '</div>' +
            // Buttons
            '<div style="display:flex;gap:12px;margin-top:20px;">' +
              '<button id="rp-consent-cancel" style="flex:1;padding:14px;background:#f1f5f9;color:#64748b;border:none;border-radius:14px;font-weight:800;font-size:13px;cursor:pointer;transition:background .2s;">Cancelar</button>' +
              '<button id="rp-consent-accept" disabled style="flex:1;padding:14px;background:#2563eb;color:#fff;border:none;border-radius:14px;font-weight:800;font-size:13px;cursor:pointer;opacity:.4;transition:all .2s;">Continuar</button>' +
            '</div>' +
          '</div>';

        // ─── STEP 2: Mostrar UI de firma SOLO después del consentimiento (sin mover nodos React) ───
        const container = secBox ? secBox.parentElement : (scrollContainer || originalContent || modal);
        const elemsToHide = container ? Array.from(container.children) : [];

        // ✅ Si el modal se re-renderiza (React), evitamos pedir el consentimiento 2 veces.
        try {
          const until = parseInt(sessionStorage.getItem('rp_sig_consent_until') || '0', 10);
          if (Date.now() < until) {
            // Asegurar contenido visible
            elemsToHide.forEach(el => { el.style.display = ''; });
            // Inyectar UI de firma guardada directamente
            setTimeout(() => { try { injectSavedSigUI(modal, canvas, confirmBtn, user); } catch(e){} }, 0);
            return;
          }
        } catch (e) {}

        if (container) {
          // Insertar consentimiento antes del contenido existente
          container.insertBefore(consentDiv, container.firstChild);
          // Ocultar todo menos el consentimiento para evitar romper el DOM controlado por React
          elemsToHide.forEach(el => { if (el !== consentDiv) el.style.display = "none"; });
        }

        // Load PDF preview
        loadPdfPreview(user.id);

        // Consent checkbox logic
        const chk = document.getElementById('rp-consent-chk');
        const acceptBtn = document.getElementById('rp-consent-accept');
        const cancelBtn = document.getElementById('rp-consent-cancel');
        const consentLabel = document.getElementById('rp-consent-label');

        if (chk && acceptBtn) {
          chk.addEventListener('change', () => {
            acceptBtn.disabled = !chk.checked;
            acceptBtn.style.opacity = chk.checked ? '1' : '.4';
          });
          if (consentLabel) {
            consentLabel.addEventListener('mouseenter', () => { consentLabel.style.background = '#eff6ff'; });
            consentLabel.addEventListener('mouseleave', () => { consentLabel.style.background = 'transparent'; });
          }
        }
        if (acceptBtn) {
          acceptBtn.addEventListener('click', () => {
            // Recordar aceptación por unos minutos para sobrevivir a re-renders del modal.
            try { sessionStorage.setItem('rp_sig_consent_until', String(Date.now() + 5 * 60 * 1000)); } catch (e) {}
            consentDiv.style.display = 'none';
            if (container) { elemsToHide.forEach(function(el){ if (el !== consentDiv) el.style.display = ''; }); }
            // Fix canvas sizing after showing
            setTimeout(() => {
              if (canvas && canvas.getContext) {
                const rect = canvas.getBoundingClientRect();
                if (rect.width > 0 && rect.height > 0) {
                  const dpr = window.devicePixelRatio || 1;
                  canvas.width = rect.width * dpr;
                  canvas.height = rect.height * dpr;
                  const ctx = canvas.getContext('2d');
                  if (ctx) { ctx.scale(dpr, dpr); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 2.5; ctx.strokeStyle = '#1e293b'; }
                }
              }
            }, 200);

            // Inyectar UI de firma guardada SOLO en el paso de firma (con canvas)
            try { injectSavedSigUI(modal, canvas, confirmBtn, user); } catch (e) {}
          });
        }
        if (cancelBtn) {
          cancelBtn.addEventListener('click', () => {
            // Close the modal
            const closeBtn = modal.querySelector('button[class*="rounded"]');
            if (closeBtn && (pickText(closeBtn).includes('✕') || pickText(closeBtn) === '')) closeBtn.click();
            else modal.classList.add('hidden');
          });
        }

        // ─── Adjust existing elements for full width ───
        // Make the security box full width
        if (secBox) {
          secBox.style.marginLeft = '0';
          secBox.style.marginRight = '0';
          secBox.style.borderRadius = '16px';
        }

        // ── Habilitar "Confirmar y Firmar" cuando el usuario dibuja en el canvas ──
        // React deshabilita el botón hasta que detecta trazos, pero a veces
        // no lo habilita aunque el canvas tenga contenido. Lo monitoreamos nosotros.
        let _rpCanvasHasDrawing = false;
        const _rpEnableConfirmIfDrawn = () => {
          if (_rpCanvasHasDrawing) return;
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          // Buscar píxel no-transparente
          for (let i = 3; i < data.length; i += 4) {
            if (data[i] > 10) {
              _rpCanvasHasDrawing = true;
              confirmBtn.disabled = false;
              confirmBtn.style.opacity = '1';
              confirmBtn.style.pointerEvents = 'auto';
              return;
            }
          }
        };
        canvas.addEventListener('pointerup', () => setTimeout(_rpEnableConfirmIfDrawn, 50));
        canvas.addEventListener('mouseup',   () => setTimeout(_rpEnableConfirmIfDrawn, 50));
        canvas.addEventListener('touchend',  () => setTimeout(_rpEnableConfirmIfDrawn, 50));

        // (Firma guardada) Se inyecta luego del consentimiento para que no aparezca en el paso 1.

        // Fix canvas positioning: force resize after render to prevent top-left offset
        setTimeout(() => {
          if (canvas && canvas.getContext) {
            const rect = canvas.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
              const dpr = window.devicePixelRatio || 1;
              canvas.width = rect.width * dpr;
              canvas.height = rect.height * dpr;
              const ctx = canvas.getContext('2d');
              if (ctx) {
                ctx.scale(dpr, dpr);
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                ctx.lineWidth = 2.5;
                ctx.strokeStyle = '#1e293b';
              }
            }
          }
        }, 350);

      });
    });
    signModalObserver.observe(document.body, { childList: true, subtree: true });

    // También observar el iframe rpOverlayFrame (recibos.php) donde vive el modal de firma
    // cuando se abre desde "Mis Recibos de Sueldo"
    const _tryObserveIframe = () => {
      try {
        const ifr = document.getElementById('rpOverlayFrame');
        if (ifr && ifr.contentDocument && ifr.contentDocument.body) {
          signModalObserver.observe(ifr.contentDocument.body, { childList: true, subtree: true });
        }
      } catch(e) {}
    };
    _tryObserveIframe();
    // Retry after iframe loads
    setTimeout(_tryObserveIframe, 1500);
    setTimeout(_tryObserveIframe, 3000);
  }

  async function injectSavedSigUI(modal, canvas, confirmBtn, user) {
    // Guard: evitar doble inyección por elemento
    if (modal.dataset.rpSigInjected) return;
    modal.dataset.rpSigInjected = '1';
    // Guard adicional: si los elementos ya existen en ESTE modal, salir
    if (modal.querySelector('#rp-save-chk') || modal.querySelector('#rp-use-saved')) return;
    try {
      const res = await fetch(API + '?action=get_saved_signature&user_id=' + user.id);
      const data = await res.json();
      if (!data.ok) return;

      const pwdInput = modal.querySelector('input[type="password"]') || modal.querySelector('input[type="text"][placeholder*="••"]');
      const canvasWrap = canvas.closest('div[class*="relative"]') || canvas.parentElement;
      const btnWrap = confirmBtn.closest('div[class*="flex"][class*="gap"]') || confirmBtn.parentElement;
      if (!btnWrap || !btnWrap.parentElement) return;

      // Evitar duplicación del checkbox (algunos modales ya lo traen desde el HTML base)
      const hasSaveLabel = Array.from(modal.querySelectorAll('label')).some(l => (l.textContent || '').includes('Guardar mi firma para próximos documentos'));
      if (hasSaveLabel) return;

      const box = document.createElement('div');
      box.style.cssText = 'padding:0 24px;margin-bottom:12px;';

      if (data.has_signature) {
        const dt = data.data.created_at ? new Date(data.data.created_at).toLocaleDateString('es-AR') : '';
        box.innerHTML =
          '<div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:16px;padding:16px 20px;">' +
          '<div style="display:flex;align-items:center;gap:12px;margin-bottom:12px;">' +
          '<div style="width:36px;height:36px;border-radius:12px;background:#2563eb;display:flex;align-items:center;justify-content:center;"><svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" fill="white"/></svg></div>' +
          '<div><div style="font-weight:800;font-size:13px;color:#1e40af;">Firma guardada disponible</div><div style="font-size:11px;color:#3b82f6;">Guardada el ' + dt + '</div></div></div>' +
          '<div style="display:flex;gap:8px;">' +
          '<button id="rp-use-saved" style="flex:1;padding:12px;background:#2563eb;color:#fff;border:none;border-radius:12px;font-weight:800;font-size:11px;text-transform:uppercase;letter-spacing:.1em;cursor:pointer;">✍️ Usar Firma Guardada</button>' +
          '<button id="rp-draw-new" style="flex:1;padding:12px;background:#f1f5f9;color:#64748b;border:none;border-radius:12px;font-weight:800;font-size:11px;text-transform:uppercase;letter-spacing:.1em;cursor:pointer;">🖊️ Dibujar Nueva</button>' +
          '</div>' +
          '<div id="rp-saved-preview" style="display:none;margin-top:12px;text-align:center;"><img src="data:image/png;base64,' + data.data.signature_data + '" style="max-height:120px;border:1px solid #e2e8f0;border-radius:12px;background:#fff;padding:8px;" /></div></div>';
      } else {
        box.innerHTML =
          '<div style="display:flex;align-items:center;gap:10px;padding:12px 16px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;">' +
          '<input type="checkbox" id="rp-save-chk" checked style="width:18px;height:18px;accent-color:#2563eb;cursor:pointer;" />' +
          '<label for="rp-save-chk" style="font-size:12px;font-weight:700;color:#166534;cursor:pointer;">Guardar mi firma para próximos documentos</label></div>';
      }
      btnWrap.parentElement.insertBefore(box, btnWrap);

      // -- Saved-mode logic --
      let useSaved = false;
      if (data.has_signature) {
        const btnUse = modal.querySelector('#rp-use-saved');
        const btnDraw = modal.querySelector('#rp-draw-new');
        const previewDiv = modal.querySelector('#rp-saved-preview');
        const canvasSpace = canvasWrap.closest('div[class*="space"]');

        // ── Auto-activar firma guardada al mostrar la UI ──
        const activateSavedMode = () => {
          useSaved = true;
          if (canvasSpace) canvasSpace.style.display = 'none';
          if (previewDiv) previewDiv.style.display = 'block';
          if (btnUse) { btnUse.style.background = '#1d4ed8'; btnUse.style.color = '#fff'; }
          if (btnDraw) btnDraw.style.cssText = 'flex:1;padding:12px;background:#f1f5f9;color:#64748b;border:none;border-radius:12px;font-weight:800;font-size:11px;text-transform:uppercase;letter-spacing:.1em;cursor:pointer;';
          confirmBtn.disabled = false;
          confirmBtn.style.opacity = '1';
          confirmBtn.style.pointerEvents = 'auto';
        };

        // Activar inmediatamente
        activateSavedMode();

        if (btnUse) btnUse.onclick = activateSavedMode;
        if (btnDraw) btnDraw.onclick = () => {
          useSaved = false;
          if (canvasSpace) canvasSpace.style.display = '';
          if (previewDiv) previewDiv.style.display = 'none';
          if (btnDraw) { btnDraw.style.background = '#1d4ed8'; btnDraw.style.color = '#fff'; }
          if (btnUse) btnUse.style.cssText = 'flex:1;padding:12px;background:#f1f5f9;color:#64748b;border:none;border-radius:12px;font-weight:800;font-size:11px;text-transform:uppercase;letter-spacing:.1em;cursor:pointer;';
        };

        // Intercept confirm for saved mode
        confirmBtn.addEventListener('click', async (e) => {
          if (useSaved) {
          e.stopImmediatePropagation(); e.preventDefault();
          const pwd = pwdInput ? pwdInput.value : '';
          if (!pwd || pwd.length < 4) { alert('Ingresá tu contraseña para confirmar'); return; }
          const doc = await getCurrentPendingDoc(user.id);
          if (!doc) { alert('No se encontró el documento a firmar'); return; }
          confirmBtn.disabled = true; confirmBtn.textContent = 'Firmando...';
          const __rpWatch = setTimeout(() => {
            try { confirmBtn.disabled = false; confirmBtn.textContent = 'Confirmar Firma'; } catch (_) {}
            try { alert('La firma está tardando demasiado. Si no termina, reintentá.'); } catch (_) {}
          }, 30000);
          try {
            // ─── 1. Intentar generar PDF firmado client-side con pdf-lib ───
            let signedPdfBlob = null;
            const sigBase64 = data.data ? data.data.signature_data : null;
            if (sigBase64) {
              try {
                // Cargar pdf-lib dinámicamente si no está disponible
                if (!window.PDFLib) {
                  await new Promise((res, rej) => {
                    const s = document.createElement('script');
                    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js';
                    s.onload = res; s.onerror = rej;
                    document.head.appendChild(s);
                  });
                }
                const { PDFDocument, rgb } = window.PDFLib;
                const fp0 = (doc.file_path || '').toString();
                let pdfUrl = fp0;
                if (!pdfUrl) throw new Error('Documento sin file_path');
                if (pdfUrl.startsWith('uploads/')) pdfUrl = '/' + pdfUrl;
                if (!pdfUrl.startsWith('/')) pdfUrl = '/uploads/documents/' + pdfUrl;
                if (!pdfUrl.startsWith('/uploads/')) pdfUrl = '/uploads/documents/' + fp0;
                const pdfResp = await fetch(pdfUrl, { cache: 'no-store' });
                if (pdfResp.ok) {
                  const pdfBytes = await pdfResp.arrayBuffer();
                  const pdfDoc = await PDFDocument.load(pdfBytes);
                  const sigDataUrl = 'data:image/png;base64,' + sigBase64;
                  const sigImageBytes = await fetch(sigDataUrl).then(r => r.arrayBuffer());
                  const sigImage = await pdfDoc.embedPng(sigImageBytes);
                  const pages = pdfDoc.getPages();
                  const page = pages[0];
                  const { width, height } = page.getSize();
                  const docType = (doc.doc_type || doc.type || '').toLowerCase();
                  const isConstancia = ['alta','baja','constancia_alta','constancia_baja','constancia'].includes(docType);
                  let sigX, sigY, sigW, sigH;
                  if (isConstancia) {
                    // ✅ Ajuste solicitado para Altas/Bajas ARCA:
                    // - 2cm más arriba
                    // - 1cm más a la derecha
                    // A4: 21cm × 29.7cm
                    // (neto: 3cm a la izquierda, top a 17.0cm desde arriba)
                    const xOffsetRatio = (3 / 21);
                    const yTopRatio    = (16.55 / 29.7);

                    sigW = Math.min(160, width * 0.22) * 0.70;
                    sigH = Math.min(38, height * 0.045) * 0.70;
                    sigX = (width * 0.76) - (width * xOffsetRatio);
                    sigY = (height * (1 - yTopRatio)) - sigH;

                    sigX = Math.max(5, Math.min(sigX, width - sigW - 5));
                    sigY = Math.max(5, Math.min(sigY, height - sigH - 5));
                  } else {
                    // Recibo de sueldo: usar lado detectado (signature_side del doc)
                    const _rawSide2 = ((doc.signature_side || doc.signatureSide || '') + '').toLowerCase();
                    const detectedSide2 = (_rawSide2 === 'right') ? 'right' : 'left';
                    sigX = (detectedSide2 === 'left') ? width * 0.30 : width * 0.65;
                    sigY = height * 0.095;
                    sigW = 150; sigH = 40;
                  }
                  page.drawImage(sigImage, { x: sigX, y: sigY, width: sigW, height: sigH });
                  const now = new Date();
                  page.drawText('Firmado: ' + now.toLocaleDateString('es-AR') + ' ' + now.toLocaleTimeString('es-AR', {hour:'2-digit',minute:'2-digit'}),
                    { x: sigX, y: Math.max(5, sigY - 8), size: 7.5, color: rgb(0.35, 0.35, 0.35) });
                  const signedBytes = await pdfDoc.save();
                  signedPdfBlob = new Blob([signedBytes], { type: 'application/pdf' });
                }
              } catch(pdfErr) { console.warn('[RP] PDF-lib embedding falló, usando server-side:', pdfErr); }
            }

            // ─── 2. Enviar firma al servidor ───
            let j;
            if (signedPdfBlob && sigBase64) {
              // Usar sign_recibo con PDF firmado client-side (más confiable que Imagick)
              const sigResp = await fetch('data:image/png;base64,' + sigBase64);
              const sigBlob = await sigResp.blob();
              const fd = new FormData();
              fd.append('receipt_id', doc.id);
              fd.append('user_id', user.id);
              fd.append('password', pwd);
              fd.append('signature', sigBlob, 'signature.png');
              fd.append('signed_pdf', signedPdfBlob, 'signed.pdf');
              try {
                const ac1 = new AbortController();
                const t1 = setTimeout(() => { try { ac1.abort(); } catch (_) {} }, 25000);
                const r = await fetch(API + '?action=sign_recibo', { method: 'POST', body: fd, signal: ac1.signal });
                clearTimeout(t1);
                j = await r.json();
              } catch(ex) {
                throw new Error('Error enviando firma: ' + ex.message);
              }
            } else {
              // Fallback: sign_with_saved server-side
              try {
                const ac2 = new AbortController();
                  const t2 = setTimeout(() => { try { ac2.abort(); } catch (_) {} }, 25000);
                  const r = await fetch(API + '?action=sign_with_saved', {
                  method: 'POST', headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ receipt_id: doc.id, user_id: user.id, password: pwd }),
                  signal: ac2.signal
                });
                clearTimeout(t2);
                j = await r.json();
              } catch(ex) {
                throw new Error('Error de conexión: ' + ex.message);
              }
            }

            if (j && j.ok) {
              try { clearTimeout(__rpWatch); } catch (_) {}
              // Limpiar cache para forzar re-fetch fresco
              if (window._docCacheMap) delete window._docCacheMap[user.id];
              // FIX: Cerrar modal via React fiber (setModalOpen(false)) para que
              // React Router vuelva a la lista por su propio mecanismo.
              _rpCloseModalViaFiber(() => {
                const signModalEl = document.getElementById('signModal') || modal;
                try {
                  if (signModalEl) { signModalEl.classList.add('hidden'); signModalEl.remove(); }
                  document.body.style.overflow = '';
                } catch (_) {}
              });
              try { setTimeout(() => { __rpPostSignRestoreDocsList(); }, 260); } catch(_) {}
              // Intentar refrescar usando función expuesta por recibos.js
                    if (typeof window.__rp_postSignRefresh === 'function') {
                      window.__rp_postSignRefresh({ userId: user.id, docId: doc.id });
              } else {
                      // Disparar evento personalizado (fallback)
                      document.dispatchEvent(new CustomEvent('rp:doc-signed', { detail: { userId: user.id, docId: doc.id } }));
              }

              // ✅ Refresco real de la card en "Mis Documentos" (sin reload)
              // (el SPA no re-renderiza automáticamente, por eso quedaba como PENDIENTE)
              try { setTimeout(() => { __rpSoftRefreshEmployeeDocs(user.id, doc.id); }, 120); } catch (_) {}
              // Mostrar confirmación sin bloquear
              const toast = document.createElement('div');
              toast.textContent = '✅ Documento firmado exitosamente con tu firma guardada.';
              toast.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#065f46;color:#fff;padding:12px 24px;border-radius:12px;font-weight:800;font-size:13px;z-index:999999;box-shadow:0 4px 20px rgba(0,0,0,.2);';
              document.body.appendChild(toast);
              setTimeout(() => toast.remove(), 3000);
            } else {
              try { clearTimeout(__rpWatch); } catch (_) {}
              alert((j && j.message) || 'Error al firmar. Intentá nuevamente.');
              confirmBtn.disabled = false; confirmBtn.textContent = 'Confirmar Firma';
            }
          } catch(ex) {
            try { clearTimeout(__rpWatch); } catch (_) {}
            alert('Error al firmar: ' + (ex.message || 'Verificá tu conexión a internet'));
            confirmBtn.disabled = false; confirmBtn.textContent = 'Confirmar Firma';
          }
        
} else {
  // ─── Manual draw mode: generar PDF firmado client-side y enviarlo vía sign_recibo ───
  e.stopImmediatePropagation(); e.preventDefault();
  const pwd = pwdInput ? pwdInput.value : '';
  if (!pwd || pwd.length < 4) { alert('Ingresá tu contraseña para confirmar'); return; }
  const doc = await getCurrentPendingDoc(user.id);
  if (!doc) { alert('No se encontró el documento a firmar'); return; }

  // Buscar canvas de firma dentro del modal
  const signModalEl = document.getElementById('signModal') || modal;
  const canv = signModalEl ? signModalEl.querySelector('canvas') : null;
  if (!canv || typeof canv.toDataURL !== 'function') {
    alert('No se encontró el área de firma. Cerrá y volvé a intentar.');
    return;
  }
  const sigDataUrl = canv.toDataURL('image/png');
  if (!sigDataUrl || sigDataUrl.length < 2000) {
    alert('La firma está vacía. Dibujá tu firma y reintentá.');
    return;
  }

  confirmBtn.disabled = true; confirmBtn.textContent = 'Firmando...';
  const __rpWatch2 = setTimeout(() => {
    try { confirmBtn.disabled = false; confirmBtn.textContent = 'Confirmar Firma'; } catch (_) {}
    try { alert('La firma está tardando demasiado. Si no termina, reintentá.'); } catch (_) {}
  }, 30000);

  try {
    // Cargar pdf-lib dinámicamente si no está disponible
    if (!window.PDFLib) {
      await new Promise((res, rej) => {
        const s = document.createElement('script');
        s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js';
        s.onload = res; s.onerror = rej;
        document.head.appendChild(s);
      });
    }
    const { PDFDocument, rgb } = window.PDFLib;

    // Resolver URL del PDF original
    const fp0 = (doc.file_path || '').toString();
    let pdfUrl = fp0;
    if (!pdfUrl) throw new Error('Documento sin file_path');
    if (pdfUrl.startsWith('uploads/')) pdfUrl = '/' + pdfUrl;
    if (!pdfUrl.startsWith('/')) pdfUrl = '/uploads/documents/' + pdfUrl;
    if (!pdfUrl.startsWith('/uploads/')) pdfUrl = '/uploads/documents/' + fp0;

    const pdfResp = await fetch(pdfUrl, { cache: 'no-store' });
    if (!pdfResp.ok) throw new Error('No se pudo cargar el PDF para firmar');
    const pdfBytes = await pdfResp.arrayBuffer();
    const pdfDoc = await PDFDocument.load(pdfBytes);

    // Embed de firma
    const sigBytes = await fetch(sigDataUrl).then(r => r.arrayBuffer());
    const sigImg = await pdfDoc.embedPng(sigBytes);

    const pages = pdfDoc.getPages();
    const page = pages[0];
    const { width, height } = page.getSize();
    const docType = (doc.doc_type || doc.type || '').toLowerCase();
    const isConstancia = ['alta','baja','constancia_alta','constancia_baja','constancia'].includes(docType);

    let sigX, sigY, sigW, sigH;
    if (isConstancia) {
      const xOffsetRatio = (3 / 21);
      const yTopRatio    = (16.55 / 29.7);
      sigW = Math.min(160, width * 0.22) * 0.70;
      sigH = Math.min(38, height * 0.045) * 0.70;
      sigX = (width * 0.76) - (width * xOffsetRatio);
      sigY = (height * (1 - yTopRatio)) - sigH;
      sigX = Math.max(5, Math.min(sigX, width - sigW - 5));
      sigY = Math.max(5, Math.min(sigY, height - sigH - 5));
    } else {
      // Recibo de sueldo: usar lado detectado (signature_side del doc)
      const _rawSide3 = ((doc.signature_side || doc.signatureSide || '') + '').toLowerCase();
      const detectedSide3 = (_rawSide3 === 'right') ? 'right' : 'left';
      sigX = (detectedSide3 === 'left') ? width * 0.30 : width * 0.65;
      sigY = height * 0.095;
      sigW = 150; sigH = 40;
    }

    page.drawImage(sigImg, { x: sigX, y: sigY, width: sigW, height: sigH });
    const now = new Date();
    page.drawText('Firmado: ' + now.toLocaleDateString('es-AR') + ' ' + now.toLocaleTimeString('es-AR', {hour:'2-digit',minute:'2-digit'}),
      { x: sigX, y: Math.max(5, sigY - 8), size: 7.5, color: rgb(0.35, 0.35, 0.35) });

    const signedBytes = await pdfDoc.save();
    const signedPdfBlob = new Blob([signedBytes], { type: 'application/pdf' });
    const sigBlob = await fetch(sigDataUrl).then(r => r.blob());

    // Enviar al servidor
    const fd = new FormData();
    fd.append('receipt_id', doc.id);
    fd.append('user_id', user.id);
    fd.append('password', pwd);
    fd.append('signature', sigBlob, 'signature.png');
    fd.append('signed_pdf', signedPdfBlob, 'signed.pdf');

    const chk = modal.querySelector('#rp-save-chk');
    if (chk && chk.checked) fd.append('save_signature', '1');

    const ac = new AbortController();
    const t = setTimeout(() => { try { ac.abort(); } catch (_) {} }, 25000);
    const r = await fetch(API + '?action=sign_recibo', { method: 'POST', body: fd, signal: ac.signal });
    clearTimeout(t);
    const j = await r.json();

    if (j && j.ok) {
      try { clearTimeout(__rpWatch2); } catch (_) {}
      if (window._docCacheMap) delete window._docCacheMap[user.id];

      _rpCloseModalViaFiber(() => {
        try {
          if (signModalEl) { signModalEl.classList.add('hidden'); signModalEl.remove(); }
          document.body.style.overflow = '';
        } catch (_) {}
      });

      try { setTimeout(() => { __rpPostSignRestoreDocsList(); }, 260); } catch(_) {}
      if (typeof window.__rp_postSignRefresh === 'function') {
        window.__rp_postSignRefresh({ userId: user.id, docId: doc.id });
      } else {
        document.dispatchEvent(new CustomEvent('rp:doc-signed', { detail: { userId: user.id, docId: doc.id } }));
      }
      try { setTimeout(() => { __rpSoftRefreshEmployeeDocs(user.id, doc.id); }, 120); } catch (_) {}

      const toast = document.createElement('div');
      toast.textContent = '✅ Documento firmado exitosamente.';
      toast.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#065f46;color:#fff;padding:12px 24px;border-radius:12px;font-weight:800;font-size:13px;z-index:999999;box-shadow:0 4px 20px rgba(0,0,0,.2);';
      document.body.appendChild(toast);
      setTimeout(() => toast.remove(), 3000);
    } else {
      try { clearTimeout(__rpWatch2); } catch (_) {}
      alert((j && j.message) || 'Error al firmar. Intentá nuevamente.');
      confirmBtn.disabled = false; confirmBtn.textContent = 'Confirmar Firma';
    }
  } catch (ex) {
    try { clearTimeout(__rpWatch2); } catch (_) {}
    alert('Error al firmar: ' + (ex.message || 'Verificá tu conexión a internet'));
    confirmBtn.disabled = false; confirmBtn.textContent = 'Confirmar Firma';
  }
}
}, true);
      }

      // Patch fetch for save_signature flag (only if no saved sig yet)
      if (!data.has_signature && !window._rpFetchPatched) {
        window._rpFetchPatched = true;
        const orig = window.fetch;
        window.fetch = function(url, opts) {
          if (typeof url === 'string' && url.includes('action=sign_document') && opts && opts.body instanceof FormData) {
            const chk = modal.querySelector('#rp-save-chk');
            if (chk && chk.checked) opts.body.append('save_signature', '1');
          }
          return orig.apply(this, arguments);
        };
      }
    } catch (err) { console.warn('[RP] Saved sig UI error:', err); }
  }

  async function getCurrentPendingDoc(uid) {
    try {
      const r = await fetch(API + '?action=get_documents&user_id=' + uid);
      const d = await r.json();
      return d.ok && d.data ? d.data.find(x => x.status === 'pendiente') || null : null;
    } catch { return null; }
  }

  async function loadPdfPreview(uid) {
    try {
      const r = await fetch(API + '?action=get_documents&user_id=' + uid);
      const d = await r.json();
      if (!d.ok || !d.data) return;
      const p = d.data.find(x => x.status === 'pendiente');
      const el = document.getElementById('rp-pdf-prev');
      if (!el) return;
      if (p) el.innerHTML = '<iframe src="/uploads/documents/' + p.file_path + '" style="width:100%;height:100%;border:none;" title="Vista previa"></iframe>';
      else el.textContent = 'Sin documentos pendientes';
    } catch { const el = document.getElementById('rp-pdf-prev'); if (el) el.textContent = 'No se pudo cargar la vista previa'; }
  }

  /* ═══════════════════════════════════════════════════════════════════════
     FEATURE 2 – RRHH tabs + Mi Cuenta + Create RRHH
     ═══════════════════════════════════════════════════════════════════════ */
  function injectRecibosTab() {
    const u = getLSUser(); if (!u) return;
    if (!['admin','rrhh','superadmin'].includes(roleLower(u))) return;
    document.querySelectorAll('nav').forEach(nav => {
      if (nav.dataset.rpR) return;
      const btns = Array.from(nav.querySelectorAll('button'));
      if (!btns.some(b => pickText(b)==='nomina' || pickText(b)==='nómina') || !btns.some(b => pickText(b)==='subida')) return;
      if (btns.some(b => pickText(b)==='recibos')) return;
      nav.dataset.rpR = '1';
      const last = btns[btns.length-1]; if (!last) return;
      const tab = document.createElement('button');
      tab.textContent = 'Recibos'; tab.className = last.className; tab.style.cssText = last.style.cssText;
      tab.onclick = () => openOverlay(RECIBOS_URL, 'Recibos de Sueldo — Firma y Estado');
      last.parentElement.insertBefore(tab, last.nextSibling);
    });
  }

  function injectMiCuenta() {
    const u = getLSUser(); if (!u) return;
    if (!['admin','rrhh','superadmin'].includes(roleLower(u))) return;
    document.querySelectorAll('header').forEach(h => {
      if (h.dataset.rpMC) return;
      const btns = Array.from(h.querySelectorAll('button'));
      const salir = btns.find(b => pickText(b)==='salir' || pickText(b)==='cerrar sesion');
      if (!salir) return;
      if (btns.some(b => pickText(b)==='mi cuenta')) return;
      h.dataset.rpMC = '1';
      const btn = document.createElement('button');
      btn.textContent = 'Mi cuenta';
      btn.style.cssText = 'padding:8px 16px;border-radius:12px;background:#f1f5f9;font-weight:700;font-size:14px;color:#334155;border:none;cursor:pointer;transition:all .2s;';
      btn.onmouseenter = () => { btn.style.background='#e2e8f0'; };
      btn.onmouseleave = () => { btn.style.background='#f1f5f9'; };
      btn.onclick = () => openOverlay(ACCOUNT_URL, 'Mi Cuenta');
      salir.parentElement.insertBefore(btn, salir);
    });
  }

  function injectCreateRrhh() {
    if (document.getElementById('rp-crear-rrhh-btn')) return; // Ya inyectado
    const u = getLSUser(); if (!u) return;
    const r = roleLower(u); if (r !== 'admin' && r !== 'rrhh') return;

    // Detectar el botón "+ Habilitar Empleado" o variantes ("Habilitar Legajo", etc.)
    const allBtns = Array.from(document.querySelectorAll('button, a'));
    const hab = allBtns.find(b => {
      const t = pickText(b);
      return (t.includes('habilitar') && (t.includes('empleado') || t.includes('legajo')));
    });
    if (!hab) return;

    const container = hab.parentElement;
    if (!container) return;

    const btn = document.createElement('button');
    btn.id = 'rp-crear-rrhh-btn';
    btn.type = 'button';
    btn.textContent = '+ Crear Usuario RRHH';
    btn.style.cssText = 'padding:12px 24px;background:#2563eb;color:#fff;border-radius:16px;font-weight:900;font-size:10px;text-transform:uppercase;letter-spacing:.15em;border:none;cursor:pointer;box-shadow:0 10px 30px rgba(37,99,235,.2);transition:all .2s;margin-right:8px;';
    btn.onmouseenter = () => { btn.style.opacity = '.9'; btn.style.transform = 'translateY(-1px)'; };
    btn.onmouseleave = () => { btn.style.opacity = '1'; btn.style.transform = 'none'; };
    btn.onclick = () => {
      const tid = u.tenant_id;
      if (!tid) {
        alert('Error: tu usuario no tiene empresa asignada (tenant_id). Contactá al SuperAdmin.');
        return;
      }
      showCreateRrhhModal(tid);
    };
    container.insertBefore(btn, hab);
    console.log('✅ Botón "Crear Usuario RRHH" inyectado');
  }

  function showCreateRrhhModal(tid) {
    let m = document.getElementById('rp-cr-modal'); if (m) m.remove();
    m = document.createElement('div'); m.id = 'rp-cr-modal';
    m.style.cssText = 'position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:24px;';
    m.innerHTML =
      '<div style="position:absolute;inset:0;background:rgba(15,23,42,.6);backdrop-filter:blur(4px);" id="rp-cr-bg"></div>' +
      '<div style="position:relative;background:#fff;width:100%;max-width:500px;border-radius:2.5rem;padding:40px;box-shadow:0 32px 64px rgba(0,0,0,.15);">' +
        '<h2 style="font-size:24px;font-weight:900;color:#0f172a;margin-bottom:8px;">Nuevo Usuario RRHH</h2>' +
        '<p style="font-size:14px;color:#64748b;margin-bottom:24px;">Se enviarán las credenciales por email al nuevo usuario.</p>' +
        '<div id="rp-cr-err" style="display:none;padding:12px;background:#fef2f2;color:#dc2626;border:1px solid #fecaca;border-radius:12px;font-weight:700;font-size:12px;margin-bottom:16px;"></div>' +
        '<div id="rp-cr-success" style="display:none;padding:16px;background:#f0fdf4;color:#166534;border:1px solid #bbf7d0;border-radius:12px;font-weight:700;font-size:13px;margin-bottom:16px;"></div>' +
        '<div id="rp-cr-form" style="display:flex;flex-direction:column;gap:16px;">' +
          '<div><label style="display:block;font-size:10px;font-weight:900;color:#94a3b8;text-transform:uppercase;letter-spacing:.15em;margin-bottom:8px;">Nombre y Apellido</label><input id="rp-cr-name" type="text" placeholder="Ej: Juan Pérez" style="width:100%;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:16px;font-weight:700;outline:none;font-size:14px;box-sizing:border-box;" /></div>' +
          '<div><label style="display:block;font-size:10px;font-weight:900;color:#94a3b8;text-transform:uppercase;letter-spacing:.15em;margin-bottom:8px;">DNI (será el usuario de login)</label><input id="rp-cr-dni" type="text" placeholder="Ej: 30123456" style="width:100%;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:16px;font-weight:700;outline:none;font-size:14px;box-sizing:border-box;" /><p style="font-size:11px;color:#64748b;margin-top:4px;">Se generará una contraseña aleatoria y se enviará por email.</p></div>' +
          '<div><label style="display:block;font-size:10px;font-weight:900;color:#94a3b8;text-transform:uppercase;letter-spacing:.15em;margin-bottom:8px;">CUIL</label><input id="rp-cr-cuil" type="text" placeholder="Ej: 20-30123456-3" style="width:100%;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:16px;font-weight:700;outline:none;font-size:14px;box-sizing:border-box;" /></div>' +
          '<div><label style="display:block;font-size:10px;font-weight:900;color:#94a3b8;text-transform:uppercase;letter-spacing:.15em;margin-bottom:8px;">Email</label><input id="rp-cr-email" type="email" placeholder="ejemplo@empresa.com" style="width:100%;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:16px;font-weight:700;outline:none;font-size:14px;box-sizing:border-box;" /></div>' +
        '</div>' +
        '<div id="rp-cr-actions" style="display:flex;gap:12px;margin-top:24px;">' +
          '<button id="rp-cr-cancel" style="flex:1;padding:14px;background:#f1f5f9;color:#64748b;border-radius:12px;font-weight:700;border:none;cursor:pointer;font-size:14px;">Cancelar</button>' +
          '<button id="rp-cr-save" style="flex:1;padding:14px;background:#2563eb;color:#fff;border-radius:12px;font-weight:700;border:none;cursor:pointer;box-shadow:0 10px 30px rgba(37,99,235,.2);font-size:14px;">Crear Usuario</button>' +
        '</div></div>';
    document.body.appendChild(m);
    document.getElementById('rp-cr-bg').onclick = () => m.remove();
    document.getElementById('rp-cr-cancel').onclick = () => m.remove();
    document.getElementById('rp-cr-save').onclick = async () => {
      const n = document.getElementById('rp-cr-name').value.trim();
      const d = document.getElementById('rp-cr-dni').value.trim();
      const c = (document.getElementById('rp-cr-cuil')?.value || '').trim();
      const e = document.getElementById('rp-cr-email').value.trim();
      const er = document.getElementById('rp-cr-err');
      const sc = document.getElementById('rp-cr-success');
      er.style.display = 'none'; sc.style.display = 'none';
      if (!n || n.length < 3) { er.textContent = 'Nombre inválido (mínimo 3 caracteres)'; er.style.display = 'block'; return; }
      if (!d || d.length < 6 || !/^\d+$/.test(d)) { er.textContent = 'DNI inválido (solo números, mínimo 6 dígitos)'; er.style.display = 'block'; return; }
      if (c && c.length < 8) { er.textContent = 'CUIL inválido'; er.style.display = 'block'; return; }
      if (!e || !e.includes('@') || !e.includes('.')) { er.textContent = 'Email inválido'; er.style.display = 'block'; return; }
      const sb = document.getElementById('rp-cr-save'); sb.textContent = 'Creando…'; sb.disabled = true;
      try {
        const r = await fetch(API + '?action=create_rrhh_user', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: n, dni: d, cuil: c, email: e, tenant_id: tid })
        });
        let j;
            try { j = await r.json(); }
            catch(e){ const txt = await r.text(); throw new Error(`Respuesta inválida del servidor (). ` + (txt||"" ).slice(0,200)); }
        if (j.ok) {
          document.getElementById('rp-cr-form').style.display = 'none';
          let msg = '✅ Usuario RRHH creado exitosamente.';
          if (j.email_sent) {
            msg += ' Se envió un email con las credenciales a ' + e + '.';
          } else {
            msg += ' ⚠️ No se pudo enviar el email.';
            if (j.temp_password) {
              msg += '<br><br><b>Contraseña temporal:</b> <code style="background:#e2e8f0;padding:4px 8px;border-radius:6px;font-size:15px;user-select:all;">' + j.temp_password + '</code>';
              msg += '<br><span style="font-size:11px;color:#64748b;">Anotá esta contraseña y pasala al usuario manualmente.</span>';
            }
          }
          sc.innerHTML = msg;
          sc.style.display = 'block';
          document.getElementById('rp-cr-actions').innerHTML = '<button id="rp-cr-done" style="flex:1;padding:14px;background:#2563eb;color:#fff;border-radius:12px;font-weight:700;border:none;cursor:pointer;font-size:14px;">Cerrar</button>';
          document.getElementById('rp-cr-done').onclick = () => m.remove();
        } else {
          er.textContent = j.message || 'Error al crear el usuario';
          er.style.display = 'block';
          sb.textContent = 'Crear Usuario'; sb.disabled = false;
        }
      } catch (ex) {
        er.textContent = 'Error de conexión: ' + ex.message;
        er.style.display = 'block';
        sb.textContent = 'Crear Usuario'; sb.disabled = false;
      }
    };
  }

  /* ═══════════════════════════════════════════════════════════════════════
     FEATURE 4 – Certificate viewing in requests table
     ═══════════════════════════════════════════════════════════════════════ */
  function patchRequestsCerts() {
    const u = getLSUser(); if (!u) return;
    if (!['admin','rrhh','superadmin'].includes(roleLower(u))) return;

    document.querySelectorAll('table').forEach(table => {
      if (table.dataset.rpCert) return;
      const ths = Array.from(table.querySelectorAll('th'));
      if (!ths.some(th => pickText(th).includes('estado')) || !ths.some(th => pickText(th).includes('empleado')) || !ths.some(th => pickText(th).includes('tipo'))) return;
      if (ths.some(th => pickText(th).includes('certificado'))) return;
      table.dataset.rpCert = '1';

      const estTh = ths.find(th => pickText(th).includes('estado'));
      if (estTh) {
        const th = document.createElement('th');
        th.className = estTh.className;
        th.textContent = 'Certificado';
        estTh.parentElement.insertBefore(th, estTh.nextSibling);
      }

      // Observe rows
      const patchRows = () => {
        table.querySelectorAll('tbody tr').forEach(row => {
          if (row.dataset.rpCR2) return;
          row.dataset.rpCR2 = '1';
          const cells = row.querySelectorAll('td');
          if (cells.length < 4) return;
          const estCell = Array.from(cells).find(td => {
            const t = pickText(td).toLowerCase();
            // Detectar celdas de estado incluyendo cuando ya tienen el badge HTML de certificado pendiente
            return t==='pendiente'||t==='aprobado'||t==='rechazado'||t==='notificado'
              || t.includes('pendiente de aprobaci') || t.includes('certificado pendiente');
          });
          if (!estCell) return;
          const tipoCell = Array.from(cells).find(td => pickText(td).toLowerCase().includes('licencia'));
          const td = document.createElement('td');
          td.className = estCell.className;
          // Mostrar Ver si es licencia (con o sin cert ya cargado)
          if (tipoCell) {
            td.innerHTML = '<button class="rp-vcb" style="padding:6px 12px;background:#eff6ff;color:#2563eb;border:1px solid #bfdbfe;border-radius:8px;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;cursor:pointer;transition:all .2s;">📎 Ver</button>';
          } else {
            td.innerHTML = '<span style="color:#cbd5e1;font-size:10px;font-weight:600;">—</span>';
          }
          estCell.parentElement.insertBefore(td, estCell.nextSibling);
        });

        table.querySelectorAll('.rp-vcb').forEach(btn => {
          if (btn.dataset.rpC) return; btn.dataset.rpC = '1';
          btn.onclick = async () => {
            const row = btn.closest('tr');
            const cells = row ? Array.from(row.querySelectorAll('td')) : [];
            // Extraer datos de la fila para matching preciso
            const empName = cells[0] ? (cells[0].querySelector('div')?.textContent?.trim() || cells[0].textContent?.trim() || '') : '';
            // Extraer fechas y tipo de la fila
            const rowTexts = cells.map(c => (c.textContent || '').trim());
            const rowType = rowTexts.find(t => t.toLowerCase().includes('licencia') || t.toLowerCase().includes('vacaciones')) || '';
            // Buscar celdas con formato de fecha YYYY-MM-DD
            const dateRegex = /\d{4}-\d{2}-\d{2}/;
            const rowDates = rowTexts.filter(t => dateRegex.test(t));
            const rowStartDate = rowDates[0] || '';

            try {
              const r = await fetch(API+'?action=get_requests&tenant_id='+u.tenant_id);
              const d = await r.json();
              if (!d.ok||!d.data) return;

              // Matching preciso: nombre + tipo + fecha de inicio + tiene adjunto
              let match = d.data.find(x =>
                x.user_name === empName &&
                (x.type||'').toLowerCase() === rowType.toLowerCase() &&
                (x.start_date||'') === rowStartDate &&
                x.file_attachment
              );
              // Fallback: solo nombre + tipo + adjunto (por si las fechas no matchean exacto)
              if (!match) {
                match = d.data.find(x =>
                  x.user_name === empName &&
                  (x.type||'').toLowerCase().includes('licencia') &&
                  x.file_attachment
                );
              }

              if (match && match.file_attachment && match.id) {
                const viewUrl = API + '?action=view_request_attachment&tenant_id=' + encodeURIComponent(u.tenant_id) + '&request_id=' + encodeURIComponent(match.id);
                const dlUrl   = API + '?action=download_request_attachment&tenant_id=' + encodeURIComponent(u.tenant_id) + '&request_id=' + encodeURIComponent(match.id);
                const fp = normalizeFileUrl(match.file_attachment);
                const ext = (fp.split('?')[0].split('#')[0].split('.').pop() || '').toLowerCase();
                showCertModal(viewUrl, dlUrl, ['jpg','jpeg','png','gif','webp'].includes(ext)?'image':'pdf', empName);
              } else alert('No se encontró adjunto para esta solicitud.');
            } catch { alert('Error al buscar adjunto'); }
          };
        });
      };
      const obs = new MutationObserver(patchRows);
      const tb = table.querySelector('tbody');
      if (tb) { obs.observe(tb, { childList:true, subtree:true }); setTimeout(patchRows, 600); }
    });
  }

  window.showCertModal = showCertModal;
  function showCertModal(viewUrl, downloadUrl, type, name) {
    let m = document.getElementById('rp-cert-m'); if (m) m.remove();
    m = document.createElement('div'); m.id = 'rp-cert-m';
    m.style.cssText = 'position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:24px;';

    // CSS para spinner
    if (!document.getElementById('rp-cert-spin-style')) {
      const st = document.createElement('style');
      st.id = 'rp-cert-spin-style';
      st.textContent = '@keyframes rp-cert-spin { to { transform: rotate(360deg); } }';
      document.head.appendChild(st);
    }

    // Para imágenes usamos <img>, para PDF usamos <object> con fallback <iframe>
    let contentHtml;
    if (type === 'image') {
      contentHtml =
        '<div id="rp-cm-loader" style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;z-index:2;">' +
          '<div style="width:36px;height:36px;border:3px solid #e5e7eb;border-top-color:#2563eb;border-radius:50%;animation:rp-cert-spin .8s linear infinite;"></div>' +
          '<span style="font-size:13px;color:#64748b;font-weight:600;">Cargando certificado…</span></div>' +
        '<img id="rp-cm-content" src="'+viewUrl+'" style="max-width:100%;max-height:70vh;border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.1);position:relative;z-index:1;" />';
    } else {
      // PDF: usamos <object> que es más compatible para renderizar PDFs inline.
      // Fallback: si <object> falla, mostramos link de descarga.
      contentHtml =
        '<div id="rp-cm-loader" style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;z-index:2;">' +
          '<div style="width:36px;height:36px;border:3px solid #e5e7eb;border-top-color:#2563eb;border-radius:50%;animation:rp-cert-spin .8s linear infinite;"></div>' +
          '<span style="font-size:13px;color:#64748b;font-weight:600;">Cargando certificado…</span></div>' +
        '<object id="rp-cm-content" data="'+viewUrl+'" type="application/pdf" style="width:100%;height:70vh;border:none;border-radius:16px;position:relative;z-index:1;background:#fff;">' +
          '<iframe src="'+viewUrl+'#toolbar=1&navpanes=0" style="width:100%;height:70vh;border:none;border-radius:16px;background:#fff;" allow="fullscreen"></iframe>' +
        '</object>';
    }

    m.innerHTML =
      '<div style="position:absolute;inset:0;background:rgba(15,23,42,.6);backdrop-filter:blur(4px);" id="rp-cm-bg"></div>' +
      '<div style="position:relative;background:#fff;width:100%;max-width:900px;border-radius:2rem;overflow:hidden;box-shadow:0 32px 64px rgba(0,0,0,.2);display:flex;flex-direction:column;max-height:90vh;">' +
        '<div style="padding:20px 28px;border-bottom:1px solid #e2e8f0;display:flex;align-items:center;justify-content:space-between;background:#f8fafc;flex-shrink:0;">' +
          '<div><div style="font-weight:900;font-size:16px;color:#0f172a;">📋 Certificado Médico</div><div style="font-size:12px;color:#64748b;font-weight:600;">'+name+'</div></div>' +
          '<div style="display:flex;gap:8px;">' +
            '<a href="'+downloadUrl+'" target="_blank" style="padding:8px 16px;background:#2563eb;color:#fff;text-decoration:none;border-radius:10px;font-weight:800;font-size:11px;text-transform:uppercase;letter-spacing:.05em;display:inline-flex;align-items:center;gap:4px;">⬇ Descargar</a>' +
            '<a href="'+viewUrl+'" target="_blank" style="padding:8px 16px;background:#eff6ff;color:#2563eb;text-decoration:none;border:1.5px solid #2563eb;border-radius:10px;font-weight:800;font-size:11px;text-transform:uppercase;letter-spacing:.05em;display:inline-flex;align-items:center;gap:4px;">↗ Abrir en pestaña</a>' +
            '<button id="rp-cm-close" style="padding:8px 16px;background:#f1f5f9;color:#64748b;border:none;border-radius:10px;font-weight:800;font-size:11px;text-transform:uppercase;cursor:pointer;">Cerrar</button>' +
          '</div>' +
        '</div>' +
        '<div style="position:relative;flex:1;min-height:0;padding:0;display:flex;align-items:center;justify-content:center;background:#f1f5f9;overflow:hidden;">'+contentHtml+'</div>' +
      '</div>';
    document.body.appendChild(m);

    // Ocultar loader cuando cargue el contenido
    const contentEl = document.getElementById('rp-cm-content');
    const loaderEl = document.getElementById('rp-cm-loader');
    if (contentEl && loaderEl) {
      const hideLoader = () => { loaderEl.style.display = 'none'; };
      if (type === 'image') {
        contentEl.onload = hideLoader;
        contentEl.onerror = () => {
          loaderEl.innerHTML = '<span style="font-size:14px;color:#94a3b8;font-weight:600;">No se pudo cargar la imagen. Usá el botón Descargar.</span>';
        };
      } else {
        // Para <object>, no hay evento confiable de "load", usar timeout
        contentEl.onload = hideLoader;
        setTimeout(hideLoader, 3000);
      }
      // Fallback timeout
      setTimeout(() => {
        if (loaderEl.style.display !== 'none') {
          loaderEl.style.display = 'none';
        }
      }, 8000);
    }

    document.getElementById('rp-cm-bg').onclick = () => m.remove();
    document.getElementById('rp-cm-close').onclick = () => m.remove();
    // Cerrar con Escape
    const escH = (e) => { if (e.key === 'Escape') { m.remove(); document.removeEventListener('keydown', escH); } };
    document.addEventListener('keydown', escH);
  }

  /* ═══════════════════════════════════════════════════════════════════════
     FEATURE 6 – SuperAdmin monthly counters per company (solo recibos)
     ═══════════════════════════════════════════════════════════════════════ */
  function injectMonthlyCounters() {
    const u = getLSUser(); if (!u || roleLower(u)!=='superadmin') return;
    let target = null;
    document.querySelectorAll('h1').forEach(h => { if (pickText(h).includes('infraestructura global')) target = h; });
    if (!target) return;
    const main = target.closest('main') || target.closest('div[class*="container"]');
    if (!main || main.dataset.rpMC2) return;
    main.dataset.rpMC2 = '1';

    const sec = document.createElement('div');
    sec.id = 'rp-ms'; sec.style.cssText = 'margin-top:32px;';
    sec.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px;">' +
        '<div><h2 style="font-size:24px;font-weight:900;color:#0f172a;margin:0;">📊 Recibos Cargados por Empresa</h2><p style="font-size:13px;color:#64748b;margin:4px 0 0;">Cantidad de recibos cargados en el mes seleccionado</p></div>' +
        '<div style="display:flex;align-items:center;gap:12px;">' +
          '<input type="month" id="rp-mf" value="'+new Date().toISOString().slice(0,7)+'" style="padding:10px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;font-weight:700;font-size:13px;color:#334155;outline:none;cursor:pointer;" />' +
          '<button id="rp-mr" style="padding:10px 20px;background:#2563eb;color:#fff;border:none;border-radius:12px;font-weight:800;font-size:11px;text-transform:uppercase;letter-spacing:.1em;cursor:pointer;">Consultar</button>' +
        '</div></div>' +
      '<div id="rp-mg" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:16px;"><div style="padding:40px;text-align:center;color:#94a3b8;font-weight:600;font-size:14px;grid-column:1/-1;">Cargando datos...</div></div>';
    main.appendChild(sec);

    const load = async () => {
      const month = document.getElementById('rp-mf').value;
      const grid = document.getElementById('rp-mg');
      grid.innerHTML = '<div style="padding:40px;text-align:center;color:#94a3b8;font-weight:600;grid-column:1/-1;">Cargando...</div>';
      try {
        const r = await fetch(API+'?action=get_monthly_stats&month='+month);
        const d = await r.json();
        if (!d.ok||!d.data||!d.data.length) { grid.innerHTML='<div style="padding:40px;text-align:center;color:#94a3b8;font-weight:600;grid-column:1/-1;">No hay datos para este período.</div>'; return; }
        grid.innerHTML = d.data.map(c => {
          const rv=parseInt(c.recibos)||0;
          return '<div class="stat-card" style="background:#fff;border:1px solid #e2e8f0;border-radius:1.5rem;padding:24px;transition:all .3s;'+(rv>0?'box-shadow:0 4px 20px rgba(0,0,0,.04);':'opacity:.7;')+'">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;">' +
              '<div style="font-weight:900;font-size:15px;color:#0f172a;text-transform:uppercase;letter-spacing:.02em;">'+c.tenant_name+'</div>' +
              '<div style="padding:4px 12px;background:'+(rv>0?'#eff6ff':'#f8fafc')+';color:'+(rv>0?'#2563eb':'#94a3b8')+';border-radius:20px;font-weight:800;font-size:11px;">'+rv+' recibos</div></div>' +
            '<div style="text-align:center;padding:20px 12px;background:#f8fafc;border-radius:12px;">' +
              '<div style="font-size:40px;font-weight:900;color:#2563eb;">'+rv+'</div>' +
              '<div style="font-size:11px;font-weight:800;color:#94a3b8;text-transform:uppercase;letter-spacing:.1em;margin-top:4px;">Recibos cargados</div>' +
            '</div></div>';
        }).join('');
      } catch(e) { grid.innerHTML='<div style="padding:40px;text-align:center;color:#ef4444;font-weight:600;grid-column:1/-1;">Error: '+e.message+'</div>'; }
    };
    document.getElementById('rp-mr').onclick = load;
    document.getElementById('rp-mf').onchange = load;
    setTimeout(load, 500);
  }

  /* ═══════════════════════════════════════════════════════════════════════
     FIX – Landing page white text on light backgrounds
     ═══════════════════════════════════════════════════════════════════════ */
  function fixLandingTextColors() {
    const keywords = [
      'que estás buscando', 'que estas buscando',
      'una sola plataforma',
      'recibosplus', 'conoce más sobre'
    ];
    const allEls = document.querySelectorAll('h1, h2, h3, h4, p, span, a, div');
    allEls.forEach(el => {
      if (el.dataset.rpColorFixed) return;
      const txt = (el.textContent || '').toLowerCase().trim();
      // Only fix if this element's text matches a keyword phrase
      const match = keywords.some(k => txt.includes(k));
      if (!match) return;
      // Check if computed color is white/near-white on a light background
      const style = window.getComputedStyle(el);
      const color = style.color;
      // Parse rgb values
      const m = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (!m) return;
      const r = parseInt(m[1]), g = parseInt(m[2]), b = parseInt(m[3]);
      // If text color is very light (close to white)
      if (r > 220 && g > 220 && b > 220) {
        // Check if background is also light
        let bgEl = el;
        let bgColor = 'rgba(0, 0, 0, 0)';
        while (bgEl && bgEl !== document.body) {
          const bg = window.getComputedStyle(bgEl).backgroundColor;
          if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') { bgColor = bg; break; }
          bgEl = bgEl.parentElement;
        }
        const bm = bgColor.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        if (bm) {
          const br = parseInt(bm[1]), bg2 = parseInt(bm[2]), bb = parseInt(bm[3]);
          // If background is light, fix text color
          if (br > 200 && bg2 > 200 && bb > 200) {
            el.style.setProperty('color', '#0f172a', 'important');
            el.dataset.rpColorFixed = '1';
          }
        }
      }
    });
  }

  /* ═══════════════════════════════════════════════════════════════════════
     FIX – Mis Documentos (empleado): formato roto en cards de documentos
     React renderiza "recibo - 2026-03Estado: PENDIENTE" sin espacios.
     También arregla que el ícono aparezca como "□" (cuadrado vacío).
  ═══════════════════════════════════════════════════════════════════════ */
  /* ═══════════════════════════════════════════════════════════════════════
     FIX – Password fields: hide text + eye toggle
     ═══════════════════════════════════════════════════════════════════════ */
  function patchPasswordFields() {
    // Find all password inputs + text inputs that look like password fields
    document.querySelectorAll('input[type="password"], input[type="text"]').forEach(inp => {
      if (inp.dataset.rpEyePatched) return;
      // Detect password-like fields: type=password OR placeholder with dots/password hints
      const ph = (inp.placeholder || '').toLowerCase();
      const isPassword = inp.type === 'password' ||
        ph.includes('••') || ph.includes('**') || ph.includes('contraseña') || ph.includes('clave') || ph.includes('password');
      if (!isPassword) return;
      // Ensure it's type password
      if (inp.type !== 'password') inp.type = 'password';
      inp.dataset.rpEyePatched = '1';

      // Wrap input if not already wrapped
      const parent = inp.parentElement;
      if (!parent) return;
      const wrapper = document.createElement('div');
      wrapper.style.cssText = 'position:relative;display:inline-flex;align-items:center;width:100%;';
      parent.insertBefore(wrapper, inp);
      wrapper.appendChild(inp);
      inp.style.paddingRight = '40px';

      // Eye toggle button
      const eyeBtn = document.createElement('button');
      eyeBtn.type = 'button';
      eyeBtn.tabIndex = -1;
      eyeBtn.style.cssText = 'position:absolute;right:8px;top:50%;transform:translateY(-50%);background:none;border:none;cursor:pointer;padding:4px;display:flex;align-items:center;justify-content:center;color:#94a3b8;z-index:2;';
      eyeBtn.title = 'Mostrar/ocultar contraseña';
      const eyeOpen = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
      const eyeClosed = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
      eyeBtn.innerHTML = eyeOpen;

      eyeBtn.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        if (inp.type === 'password') {
          inp.type = 'text';
          eyeBtn.innerHTML = eyeClosed;
          eyeBtn.style.color = '#2563eb';
        } else {
          inp.type = 'password';
          eyeBtn.innerHTML = eyeOpen;
          eyeBtn.style.color = '#94a3b8';
        }
        inp.focus();
      });
      wrapper.appendChild(eyeBtn);
    });
  }

  // Remove placeholder labels like "Sin categoría" from employee list rows.
  function normalizeCategoryLabels() {
    const re = /^\s*sin\s+categor(?:ia|ía)\s*$/i;
    document.querySelectorAll('span,small,div,p').forEach(el => {
      if (!el) return;
      // Evitar tocar labels de formularios
      if (el.tagName === 'LABEL') return;
      const t = (el.textContent || '').trim();
      if (!t) return;
      if (re.test(t)) {
        el.textContent = '';
      }
    });
  }

  /* ═══════════════════════════════════════════════════════════════════════
     FIX – Certificate pending status: show "Certificado pendiente de aprobación RRHH"
     ═══════════════════════════════════════════════════════════════════════ */
  function patchCertificateStatusLabels() {
    // For employee view: patch document status labels
    document.querySelectorAll('div, span, td').forEach(el => {
      if (el.dataset.rpCertLabel) return;
      // Nunca modificar los items de nuestra lista inyectada
      if (el.closest('#rp-emp-solicitudes-list')) return;
      if (el.dataset.rpNoCert) return;
      const t = (el.textContent || '').trim().toLowerCase();
      // Only match standalone "pendiente" text in status contexts
      if (t !== 'pendiente') return;
      // Check if this is near a certificate/licencia context
      const row = el.closest('tr') || el.closest('div[class*="flex"]') || el.closest('div[class*="rounded"]');
      if (!row) return;
      const rowText = (row.textContent || '').toLowerCase();
      if (rowText.includes('licencia') || rowText.includes('certificado') || rowText.includes('médic') || rowText.includes('medic')) {
        el.dataset.rpCertLabel = '1';
        // Replace or augment the status text
        if (el.tagName === 'TD' || el.tagName === 'SPAN' || el.tagName === 'DIV') {
          const orig = el.innerHTML;
          if (!orig.includes('pendiente de aprobaci')) {
            el.innerHTML = '<span style="display:inline-flex;align-items:center;gap:6px;padding:4px 12px;background:#fef3c7;color:#92400e;border:1px solid #fde68a;border-radius:20px;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;">⏳ Certificado pendiente de aprobación RRHH</span>';
            // Borrar el flag de la fila para que patchRequestsCerts la re-evalúe con el nuevo texto
            if (row && row.dataset) { delete row.dataset.rpCR2; }
          }
        }
      }
    });
  }

  /* ═══════════════════════════════════════════════════════════════════════
     FIX – Masked password modal (replaces browser prompt for passwords)
     ═══════════════════════════════════════════════════════════════════════ */
  function createMaskedPrompt(message) {
    return new Promise((resolve) => {
      let m = document.getElementById('rp-pwd-modal'); if (m) m.remove();
      m = document.createElement('div'); m.id = 'rp-pwd-modal';
      m.style.cssText = 'position:fixed;inset:0;z-index:200000;display:flex;align-items:center;justify-content:center;padding:24px;';
      m.innerHTML =
        '<div style="position:absolute;inset:0;background:rgba(15,23,42,.6);backdrop-filter:blur(4px);"></div>' +
        '<div style="position:relative;background:#fff;width:100%;max-width:420px;border-radius:2rem;padding:32px;box-shadow:0 32px 64px rgba(0,0,0,.2);">' +
          '<p style="font-size:14px;color:#334155;font-weight:600;margin-bottom:16px;">' + message + '</p>' +
          '<div style="position:relative;">' +
            '<input id="rp-pwd-inp" type="password" style="width:100%;padding:14px 44px 14px 16px;background:#f8fafc;border:2px solid #e2e8f0;border-radius:16px;font-weight:700;font-size:14px;outline:none;box-sizing:border-box;" placeholder="••••••" autocomplete="off" />' +
            '<button id="rp-pwd-eye" type="button" style="position:absolute;right:12px;top:50%;transform:translateY(-50%);background:none;border:none;cursor:pointer;padding:4px;color:#94a3b8;display:flex;align-items:center;" title="Mostrar/ocultar">' +
              '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>' +
            '</button>' +
          '</div>' +
          '<div style="display:flex;gap:8px;margin-top:20px;">' +
            '<button id="rp-pwd-ok" style="flex:1;padding:14px;background:#2563eb;color:#fff;border:none;border-radius:12px;font-weight:800;font-size:13px;cursor:pointer;">Aceptar</button>' +
            '<button id="rp-pwd-cancel" style="flex:1;padding:14px;background:#f1f5f9;color:#64748b;border:none;border-radius:12px;font-weight:800;font-size:13px;cursor:pointer;">Cancelar</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(m);

      const inp = document.getElementById('rp-pwd-inp');
      const eyeBtn = document.getElementById('rp-pwd-eye');
      inp.focus();

      eyeBtn.onclick = () => {
        if (inp.type === 'password') {
          inp.type = 'text';
          eyeBtn.style.color = '#2563eb';
        } else {
          inp.type = 'password';
          eyeBtn.style.color = '#94a3b8';
        }
        inp.focus();
      };

      const close = (val) => { m.remove(); resolve(val); };
      document.getElementById('rp-pwd-ok').onclick = () => close(inp.value);
      document.getElementById('rp-pwd-cancel').onclick = () => close(null);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') close(inp.value); if (e.key === 'Escape') close(null); });
    });
  }

  // Provide async masked password prompt for SuperAdmin operations
  window.__rpAskPassword = createMaskedPrompt;

  /* ═══════════════════════════════════════════════════════════════════════
     FIX – First-login password change via fetch intercept
     Instead of overriding window.prompt (which breaks the sync flow),
     we intercept the login API response. When first_login=1, we show
     our own modal, call change_password, then return the response
     with first_login=0 so the Vite bundle never calls prompt().
     ═══════════════════════════════════════════════════════════════════════ */

  // ── Modal: empleado no registrado → confirmar alta ─────────────────────────
  function __rp_showPendingRegistrationDialog(cuil, name, dni) {
    return new Promise((resolve) => {
      // Quitar modal previo si existe
      const prev = document.getElementById('__rp_pendingRegModal');
      if (prev) prev.remove();

      const overlay = document.createElement('div');
      overlay.id = '__rp_pendingRegModal';
      overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:99999;display:flex;align-items:center;justify-content:center;font-family:inherit';

      const cuilFmt = cuil.length === 11
        ? cuil.slice(0,2)+'-'+cuil.slice(2,10)+'-'+cuil.slice(10)
        : cuil;

      overlay.innerHTML = `
        <div style="background:#fff;border-radius:16px;padding:32px;max-width:460px;width:90%;box-shadow:0 20px 60px rgba(0,0,0,0.3)">
          <div style="display:flex;align-items:center;gap:12px;margin-bottom:20px">
            <div style="background:#fef3c7;border-radius:50%;width:44px;height:44px;display:flex;align-items:center;justify-content:center;font-size:22px;flex-shrink:0">⚠️</div>
            <div>
              <div style="font-size:17px;font-weight:700;color:#1e293b">Empleado no registrado</div>
              <div style="font-size:13px;color:#64748b">Se detectaron los siguientes datos en el PDF</div>
            </div>
          </div>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:16px;margin-bottom:20px">
            <table style="width:100%;font-size:14px;border-collapse:collapse">
              <tr><td style="color:#64748b;padding:4px 0;width:80px">CUIL</td><td style="font-weight:700;color:#0f172a">${cuilFmt}</td></tr>
              <tr><td style="color:#64748b;padding:4px 0">DNI</td><td style="font-weight:700;color:#0f172a">${dni || '—'}</td></tr>
              <tr>
                <td style="color:#64748b;padding:4px 0;vertical-align:top">Nombre</td>
                <td>
                  <input id="__rp_empNameInput" type="text" value="${name}" placeholder="Apellido y Nombre" 
                    style="width:100%;border:1px solid #cbd5e1;border-radius:6px;padding:5px 8px;font-size:14px;font-weight:600;color:#0f172a;box-sizing:border-box;margin-bottom:6px">
                </td>
              </tr>
              <tr>
                <td style="color:#64748b;padding:4px 0;vertical-align:top">Email <span style="color:#ef4444">*</span></td>
                <td>
                  <input id="__rp_empEmailInput" type="email" value="" placeholder="correo@ejemplo.com" 
                    style="width:100%;border:1px solid #cbd5e1;border-radius:6px;padding:5px 8px;font-size:14px;color:#0f172a;box-sizing:border-box">
                  <div id="__rp_empEmailErr" style="color:#ef4444;font-size:11px;margin-top:2px;display:none">El email es obligatorio para enviar el acceso.</div>
                </td>
              </tr>
            </table>
            <div style="margin-top:10px;font-size:12px;color:#3b82f6;font-weight:600">
              📧 Se enviará un mail de bienvenida con las credenciales de acceso.
            </div>
          </div>
          <div style="font-size:14px;color:#374151;margin-bottom:20px">
            ¿Deseás registrar este empleado y procesar el documento?
          </div>
          <div style="display:flex;gap:12px;justify-content:flex-end">
            <button id="__rp_pendingNo" style="padding:10px 20px;border-radius:8px;border:1px solid #e2e8f0;background:#fff;color:#64748b;font-weight:600;cursor:pointer;font-size:14px">
              No — No procesar
            </button>
            <button id="__rp_pendingYes" style="padding:10px 20px;border-radius:8px;border:none;background:#2563eb;color:#fff;font-weight:700;cursor:pointer;font-size:14px">
              Sí — Registrar y procesar
            </button>
          </div>
        </div>
      `;

      document.body.appendChild(overlay);

      document.getElementById('__rp_pendingNo').onclick = () => {
        overlay.remove();
        resolve(false);
      };
      document.getElementById('__rp_pendingYes').onclick = () => {
        const empName  = document.getElementById('__rp_empNameInput').value.trim();
        const empEmail = document.getElementById('__rp_empEmailInput').value.trim();
        const emailErr = document.getElementById('__rp_empEmailErr');
        if (!empEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(empEmail)) {
          emailErr.style.display = 'block';
          document.getElementById('__rp_empEmailInput').style.borderColor = '#ef4444';
          return;
        }
        overlay.remove();
        resolve({ name: empName, email: empEmail });
      };
    });
  }

  function createFirstLoginModal() {
    return new Promise((resolve) => {
      let m = document.getElementById('rp-firstlogin-modal'); if (m) m.remove();
      m = document.createElement('div'); m.id = 'rp-firstlogin-modal';
      m.style.cssText = 'position:fixed;inset:0;z-index:200000;display:flex;align-items:center;justify-content:center;padding:24px;';
      m.innerHTML =
        '<div style="position:absolute;inset:0;background:rgba(15,23,42,.85);backdrop-filter:blur(6px);"></div>' +
        '<div style="position:relative;background:#fff;width:100%;max-width:440px;border-radius:2.5rem;padding:40px;box-shadow:0 32px 64px rgba(0,0,0,.25);">' +
          // Icon
          '<div style="width:64px;height:64px;background:#f3e8ff;border-radius:16px;display:flex;align-items:center;justify-content:center;margin:0 auto 20px;">' +
            '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#7c3aed" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>' +
          '</div>' +
          '<h2 style="text-align:center;font-size:22px;font-weight:900;color:#0f172a;margin-bottom:4px;">Seguridad Requerida</h2>' +
          '<p style="text-align:center;font-size:13px;color:#94a3b8;margin-bottom:28px;">Por seguridad de la empresa, cambiá tu contraseña temporal por una personal.</p>' +
          // Error container
          '<div id="rp-fl-error" style="display:none;padding:12px 16px;background:#fef2f2;border:1px solid #fecaca;border-radius:12px;color:#dc2626;font-size:12px;font-weight:700;margin-bottom:16px;"></div>' +
          // New password field
          '<label style="display:block;font-size:10px;font-weight:900;color:#94a3b8;text-transform:uppercase;letter-spacing:0.1em;margin-bottom:6px;">Nueva Contraseña</label>' +
          '<div style="position:relative;margin-bottom:16px;">' +
            '<input id="rp-fl-pwd1" type="password" style="width:100%;padding:14px 44px 14px 16px;background:#f8fafc;border:2px solid #e2e8f0;border-radius:16px;font-weight:700;font-size:14px;outline:none;box-sizing:border-box;" placeholder="Mínimo 6 caracteres" autocomplete="new-password" />' +
            '<button id="rp-fl-eye1" type="button" style="position:absolute;right:12px;top:50%;transform:translateY(-50%);background:none;border:none;cursor:pointer;padding:4px;color:#94a3b8;display:flex;align-items:center;" title="Mostrar/ocultar">' +
              '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>' +
            '</button>' +
          '</div>' +
          // Confirm password field
          '<label style="display:block;font-size:10px;font-weight:900;color:#94a3b8;text-transform:uppercase;letter-spacing:0.1em;margin-bottom:6px;">Repetir Contraseña</label>' +
          '<div style="position:relative;margin-bottom:24px;">' +
            '<input id="rp-fl-pwd2" type="password" style="width:100%;padding:14px 44px 14px 16px;background:#f8fafc;border:2px solid #e2e8f0;border-radius:16px;font-weight:700;font-size:14px;outline:none;box-sizing:border-box;" placeholder="Repetí la contraseña" autocomplete="new-password" />' +
            '<button id="rp-fl-eye2" type="button" style="position:absolute;right:12px;top:50%;transform:translateY(-50%);background:none;border:none;cursor:pointer;padding:4px;color:#94a3b8;display:flex;align-items:center;" title="Mostrar/ocultar">' +
              '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>' +
            '</button>' +
          '</div>' +
          // Button
          '<button id="rp-fl-ok" style="width:100%;padding:16px;background:linear-gradient(135deg,#7c3aed,#a855f7);color:#fff;border:none;border-radius:14px;font-weight:900;font-size:13px;text-transform:uppercase;letter-spacing:0.15em;cursor:pointer;box-shadow:0 8px 24px rgba(124,58,237,0.25);">Activar Cuenta</button>' +
        '</div>';
      document.body.appendChild(m);

      const pwd1 = document.getElementById('rp-fl-pwd1');
      const pwd2 = document.getElementById('rp-fl-pwd2');
      const eye1 = document.getElementById('rp-fl-eye1');
      const eye2 = document.getElementById('rp-fl-eye2');
      const errEl = document.getElementById('rp-fl-error');
      pwd1.focus();

      function toggleEye(inp, btn) {
        if (inp.type === 'password') { inp.type = 'text'; btn.style.color = '#7c3aed'; }
        else { inp.type = 'password'; btn.style.color = '#94a3b8'; }
        inp.focus();
      }
      eye1.onclick = () => toggleEye(pwd1, eye1);
      eye2.onclick = () => toggleEye(pwd2, eye2);

      function showErr(msg) { errEl.textContent = msg; errEl.style.display = 'block'; }

      function trySubmit() {
        const p1 = pwd1.value, p2 = pwd2.value;
        if (p1.length < 6) { showErr('La contraseña debe tener al menos 6 caracteres.'); pwd1.focus(); return; }
        if (p1 !== p2) { showErr('Las contraseñas no coinciden.'); pwd2.focus(); return; }
        m.remove();
        resolve(p1);
      }

      document.getElementById('rp-fl-ok').onclick = trySubmit;
      pwd2.addEventListener('keydown', (e) => { if (e.key === 'Enter') trySubmit(); });
      pwd1.addEventListener('keydown', (e) => { if (e.key === 'Enter') pwd2.focus(); });
    });
  }

  // Intercept fetch to handle first-login password change BEFORE the Vite bundle sees it
  const _rpOriginalFetch = window.fetch;

  // ── Extracción de texto del PDF en el navegador (PDF.js) ─────────────────────
  // Espera a que pdfjsLib esté disponible (puede cargarse async desde el script del tope)
  function _rpWaitForPdfJs(timeout) {
    return new Promise(function(resolve) {
      if (typeof pdfjsLib !== 'undefined') { resolve(pdfjsLib); return; }
      var waited = 0;
      var interval = setInterval(function() {
        waited += 100;
        if (typeof pdfjsLib !== 'undefined') {
          clearInterval(interval);
          if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
            pdfjsLib.GlobalWorkerOptions.workerSrc =
              'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
          }
          resolve(pdfjsLib);
        } else if (waited >= (timeout || 5000)) {
          clearInterval(interval);
          resolve(null);
        }
      }, 100);
    });
  }

  async function _rpExtractPdfText(file) {
    try {
      const lib = await _rpWaitForPdfJs(5000);
      if (!lib) { console.warn('[RP] pdfjsLib no disponible tras 5s'); return ''; }
      const ab  = await file.arrayBuffer();
      const pdf = await lib.getDocument({ data: new Uint8Array(ab) }).promise;
      let text  = '';
      for (let i = 1; i <= Math.min(pdf.numPages, 2); i++) {
        const pg      = await pdf.getPage(i);
        const content = await pg.getTextContent();
        text += content.items.map(it => it.str).join(' ') + '\n';
      }
      console.log('[RP] PDF extraído OK. Primeros 200 chars:', text.substring(0, 200));
      return text;
    } catch (e) {
      console.warn('[RP] PDF.js extraction error:', e);
      return '';
    }
  }

  // Parsea datos de cualquier PDF laboral: constancias ARCA, recibos, certificados.
  // Extrae CUIL/DNI del CONTENIDO del PDF, no del nombre del archivo.
  function _rpParseConstanciaData(text) {
    const r = { cuil: '', cuil_raw: '', dni: '', name: '', employer_cuit_raw: '' };
    if (!text) return r;

    // ── CUIL formateado: "CUIL: 20-39561856-4" o "CUIL: 20395618564" ──
    const cm = text.match(/CUIL\s*[:\-]?\s*(\d{2})[\s\-]?(\d{7,8})[\s\-]?(\d)/i);
    if (cm) {
      const raw = cm[1] + cm[2] + cm[3];
      if (raw.length === 11 && ['20','23','24','27'].includes(cm[1])) {
        r.cuil_raw = raw;
        r.cuil     = cm[1] + '-' + cm[2] + '-' + cm[3];
        r.dni      = cm[2];
      }
    }

    // ── DNI solo (recibos que tienen "DNI: 39561856" o "D.N.I.: 39561856") ──
    if (!r.cuil_raw) {
      const dm = text.match(/D\.?N\.?I\.?\s*[:\-]?\s*(\d{7,8})(?!\d)/i);
      if (dm) {
        r.dni = dm[1];
        // Buscar CUIL que contenga ese DNI
        const cuilWithDni = text.match(new RegExp('(20|23|24|27)[\\s\\-]?' + dm[1] + '[\\s\\-]?(\\d)', 'i'));
        if (cuilWithDni) {
          r.cuil_raw = cuilWithDni[1] + dm[1] + cuilWithDni[2];
          r.cuil = cuilWithDni[1] + '-' + dm[1] + '-' + cuilWithDni[2];
        }
      }
    }

    // ── Nombre: "Apellido y nombre:" (constancias) o "Apellido:" + "Nombre:" (recibos) ──
    const nm1 = text.match(/Apellido\s+y\s+nombre\s*[:\-]?\s*([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑa-záéíóúñ\s,\.]{3,60}?)(?:\s{2,}|CUIL|$)/im);
    if (nm1) { r.name = nm1[1].trim(); }

    // ── CUIT del empleador ──
    const ec = text.match(/CUIT\s*[:\-]?\s*(\d{2})[\s\-]?(\d{7,8})[\s\-]?(\d)/i);
    if (ec) {
      const raw = ec[1] + ec[2] + ec[3];
      if (raw.length === 11) r.employer_cuit_raw = raw;
    }

    console.log('[RP] Datos extraídos del PDF:', JSON.stringify(r));
    return r;
  }

  window.fetch = async function(...args) {
    let url  = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url ? args[0].url : '');
    let opts = args[1] || {};

    // ── SuperAdmin: persistir/inyectar tenant_id (modo Supervisar) ─────────────
    const __rpGetRole = () => {
      try {
        const u = JSON.parse(localStorage.getItem('rp_user') || 'null');
        return (u && (u.effective_role || u.role)) ? String(u.effective_role || u.role) : '';
      } catch (e) { return ''; }
    };
    const __rpIsSuperAdmin = __rpGetRole() === 'superadmin';
    const __rpGetActiveTenantId = () => {
      const v = localStorage.getItem('rp_active_tenant_id');
      const n = v ? parseInt(v, 10) : NaN;
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    const __rpSetActiveTenantId = (tid, name) => {
      try {
        if (tid) localStorage.setItem('rp_active_tenant_id', String(tid));
        if (name) localStorage.setItem('rp_active_tenant_name', String(name));
      } catch (e) {}
    };
    const __rpExtractTenantIdFromUrl = (u) => {
      if (!u) return null;
      const m = String(u).match(/[?&]tenant_id=(\d+)/);
      return m ? parseInt(m[1], 10) : null;
    };
    const __rpExtractTenantIdFromBody = (body) => {
      try {
        if (!body) return null;
        if (body instanceof FormData) {
          const v = body.get('tenant_id');
          const n = v ? parseInt(String(v), 10) : NaN;
          return Number.isFinite(n) && n > 0 ? n : null;
        }
        if (typeof body === 'string') {
          // JSON o querystring
          try {
            const j = JSON.parse(body);
            const n = j && j.tenant_id ? parseInt(String(j.tenant_id), 10) : NaN;
            return Number.isFinite(n) && n > 0 ? n : null;
          } catch (e) {}
          const m = body.match(/(^|&)tenant_id=(\d+)/);
          return m ? parseInt(m[2], 10) : null;
        }
      } catch (e) {}
      return null;
    };

    // Guardar tenant_id si viene en la request (para usarlo en uploads posteriores)
    const _tidUrl = __rpExtractTenantIdFromUrl(url);
    const _tidBody = __rpExtractTenantIdFromBody(opts && opts.body);
    if (_tidUrl || _tidBody) __rpSetActiveTenantId(_tidUrl || _tidBody);

    // Si es upload y falta tenant_id, inyectar último tenant activo
    try {
      const isUploadAny = url.includes('action=upload_');
      if (__rpIsSuperAdmin && isUploadAny && opts && opts.body instanceof FormData) {
        if (!opts.body.has('tenant_id')) {
          const at = __rpGetActiveTenantId();
          if (at) {
            opts.body.append('tenant_id', String(at));
            args[1] = opts;
            console.log('[RP] tenant_id inyectado en upload:', at);
          }
        }
      }
    } catch (e) {}


    // ── PRE-REQUEST: Leer contenido del PDF antes de subirlo ──────────────────
    // Para TODOS los tipos de documento PDF (alta, baja, recibos, certificados),
    // extraemos el CUIL/nombre del CONTENIDO del PDF con PDF.js en el browser.
    // Esto elimina la dependencia de que el nombre del archivo contenga el CUIL.
    if (url.includes('action=upload_zip') && opts && opts.body instanceof FormData) {
      const fileEntry = opts.body.get('file');
      const docType   = opts.body.get('doc_type') || '';
      const isActualPdf = fileEntry && fileEntry.name && fileEntry.name.toLowerCase().endsWith('.pdf');

      if (isActualPdf && typeof fileEntry.arrayBuffer === 'function') {
        try {
          const pdfText   = await _rpExtractPdfText(fileEntry);
          const pdfData   = _rpParseConstanciaData(pdfText);
          const newFd     = new FormData();
          for (const [k, v] of opts.body.entries()) newFd.append(k, v);
          // Siempre enviar datos extraídos del PDF si los encontramos
          if (pdfData.cuil_raw)          newFd.set('pdf_cuil',          pdfData.cuil_raw);
          if (pdfData.name)              newFd.set('pdf_name',          pdfData.name);
          if (pdfData.dni)               newFd.set('pdf_dni',           pdfData.dni);
          if (pdfData.employer_cuit_raw) newFd.set('pdf_employer_cuit', pdfData.employer_cuit_raw);
          opts = { ...opts, body: newFd };
          // Constancias ARCA → redirigir a upload_constancia
          if (docType === 'alta' || docType === 'baja') {
            url = url.replace('action=upload_zip', 'action=upload_constancia');
            console.log('[RP] → upload_constancia | CUIL:', pdfData.cuil || 'no detectado');
          } else {
            console.log('[RP] → upload_zip con pdf_cuil:', pdfData.cuil_raw || 'no detectado');
          }
          args = [url, opts];
        } catch(e) {
          console.warn('[RP] Error leyendo PDF:', e);
        }
      }
    }

    // Inject signature_side on upload endpoints (RRHH/SuperAdmin)
    try {
      const isUpload = url.includes('action=upload_zip') || url.includes('action=upload_recibo_pdf') || url.includes('action=upload_constancia');
      if (isUpload && opts && opts.body && (opts.body instanceof FormData)) {
        const side = window.__rp_get_sig_side ? window.__rp_get_sig_side() : null;
        if (side && !opts.body.has('signature_side')) {
          opts.body.append('signature_side', side);
        }
        args[1] = opts;
      }
    } catch (e) {}

    // ── RRHH multi-empresa: reemplazar tenant_id en TODAS las llamadas a api.php ──
    // Cuando el RRHH cambia de empresa, React sigue usando su tenant_id interno (viejo).
    // Forzamos que todas las llamadas usen el tenant_id del localStorage (el nuevo).
    try {
      if (url.includes('api.php') && !url.includes('action=login') && !url.includes('action=relogin_by_id')) {
        const lsUser = (() => { try { return JSON.parse(localStorage.getItem('rp_user') || 'null'); } catch(e) { return null; } })();
        const lsRole = lsUser ? String(lsUser.effective_role || lsUser.role || '').toLowerCase() : '';
        const isRRHH = lsRole === 'rrhh' || lsRole === 'admin';
        if (isRRHH && lsUser && lsUser.tenant_id) {
          const lsTid = parseInt(lsUser.tenant_id, 10);
          // Reemplazar tenant_id en URL si difiere
          const urlTid = (() => { const m = url.match(/[?&]tenant_id=(\d+)/); return m ? parseInt(m[1],10) : null; })();
          if (urlTid && urlTid !== lsTid) {
            url = url.replace(/([?&]tenant_id=)\d+/, '$1' + lsTid);
            args[0] = url;
          }
          // Reemplazar tenant_id en body (FormData o JSON)
          if (opts && opts.body) {
            if (opts.body instanceof FormData) {
              const fd = opts.body;
              const bodyTid = fd.get('tenant_id');
              if (bodyTid && parseInt(bodyTid, 10) !== lsTid) {
                const newFd = new FormData();
                for (const [k, v] of fd.entries()) newFd.append(k, k === 'tenant_id' ? String(lsTid) : v);
                opts = { ...opts, body: newFd };
                args[1] = opts;
              }
            } else if (typeof opts.body === 'string') {
              try {
                const j = JSON.parse(opts.body);
                if (j && j.tenant_id && parseInt(j.tenant_id,10) !== lsTid) {
                  j.tenant_id = lsTid;
                  opts = { ...opts, body: JSON.stringify(j) };
                  args[1] = opts;
                }
              } catch(e) {}
            }
          }
        }
      }
    } catch(e) {}

    const response = await _rpOriginalFetch.apply(this, args);

    // ── Detectar empleado no registrado al subir PDF ──────────────────────────
    if (url.includes('action=upload_zip') || url.includes('action=upload_recibo_pdf') || url.includes('action=upload_constancia')) {
      try {
        const clonedUp = response.clone();
        const dataUp = await clonedUp.json();
        // ── CUIT del empleador no coincide con el de la empresa ──
        if (dataUp.ok === false && dataUp.cuit_mismatch) {
          window.__rp_showCuitMismatchAlert(dataUp.message || 'El CUIT del empleador en el PDF no coincide con el CUIT registrado en esta empresa.');
          return new Response(JSON.stringify({ ok: false, message: dataUp.message }), {
            status: 200, headers: { 'Content-Type': 'application/json' }
          });
        }

        if (dataUp.ok === 'pending_registration') {
          // Mostrar diálogo de confirmación
          const cuil = dataUp.cuil || '';
          const name = dataUp.name || '(nombre no detectado)';
          const dni  = dataUp.dni  || '';
          const confirmed = await __rp_showPendingRegistrationDialog(cuil, name, dni);
          if (!confirmed) {
            return new Response(JSON.stringify({ ok: false, message: '⚠️ Archivo no procesado. El empleado no fue registrado.' }), {
              status: 200, headers: { 'Content-Type': 'application/json' }
            });
          }
          // Reenviar con confirm_create=1
          const originalOpts = args[1] || {};
          const originalFd = originalOpts.body;
          const newFd = new FormData();
          if (originalFd instanceof FormData) {
            for (const [k, v] of originalFd.entries()) newFd.append(k, v);
          }
          newFd.set('confirm_create', '1');
          newFd.set('emp_name', confirmed.name || name);
          newFd.set('emp_email', confirmed.email || '');
          if (dataUp.tmp_file) newFd.set('tmp_file', dataUp.tmp_file);
          // También pasar datos para el alta
          newFd.set('emp_cuil', dataUp.cuil || '');
          newFd.set('emp_dni', dataUp.dni || '');
          const confirmResp = await _rpOriginalFetch(args[0], { ...originalOpts, body: newFd });
          return confirmResp;
        }
      } catch(e) {}
    }

    // Detect login API call
    if (url.includes('action=login')) {
      try {
        const cloned = response.clone();
        const data = await cloned.json();

        if (data.ok && data.user && (data.user.first_login === 1 || data.user.first_login === true || data.user.first_login === '1')) {
          // Show our custom first-login password change modal
          const newPassword = await createFirstLoginModal();
          if (newPassword) {
            // Call change_password API
            const cpResp = await _rpOriginalFetch('api.php?action=change_password', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ user_id: data.user.id, new_password: newPassword })
            });
            const cpData = await cpResp.json();
            if (cpData.ok) {
              // Return modified response with first_login=0 so Vite bundle skips prompt()
              data.user.first_login = 0;
              return new Response(JSON.stringify(data), {
                status: 200,
                statusText: 'OK',
                headers: { 'Content-Type': 'application/json' }
              });
            } else {
              // Password change failed
              return new Response(JSON.stringify({ ok: false, message: cpData.message || 'No se pudo cambiar la contraseña.' }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' }
              });
            }
          } else {
            // User cancelled - return error
            return new Response(JSON.stringify({ ok: false, message: 'Debés cambiar la contraseña en el primer ingreso.' }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' }
            });
          }
        }
      } catch (e) {
        // If JSON parse fails, return original response
        console.warn('[RP] Could not parse login response:', e);
      }

      // For non-first-login, return the original response (body is still readable
      // because we only consumed the clone, not the original)
      return response;
    }

    // Mark nomina refresh after bulk import / alta manual
    try {
      const isBulk = url.includes('action=bulk_import_employees');
      const isAdd = url.includes('action=add_employee');
      if (isBulk || isAdd) {
        const cloned2 = response.clone();
        cloned2.json().then(data => {
          if (data && (data.ok === true)) {
            try { sessionStorage.setItem('rp_nomina_refresh', '1'); } catch(e) {}
          }
        }).catch(()=>{});
      }
    } catch (e) {}

    return response;
  };

  function patchFirstLoginPrompt() {
    // No-op: first-login is now handled by the fetch interceptor above
  }

  /* ═══════════════════════════════════════════════════════════════════════
     FIX – Override old "mismo DNI" hint text (safety net for cached versions)
     ═══════════════════════════════════════════════════════════════════════ */
  function fixOldPasswordHintText() {
    document.querySelectorAll('p, span, div, small').forEach(el => {
      if (el.dataset.rpHintFixed) return;
      const t = (el.textContent || '').trim();
      if (t.includes('mismo DNI') && t.includes('primer ingreso')) {
        el.dataset.rpHintFixed = '1';
        el.textContent = 'Se generará una contraseña aleatoria y se enviará por email.';
        el.style.color = '#64748b';
        el.style.fontSize = '11px';
      }
    });
  }


  /* ═══════════════════════════════════════════════════════════════════════
     FEATURE 8 – Upload file feedback (show "Archivo cargado" on selection)
     ═══════════════════════════════════════════════════════════════════════ */
  let uploadObserverActive = false;
  function patchUploadFeedback() {
    if (uploadObserverActive) return;
    uploadObserverActive = true;

    // Observe for file inputs in upload sections
    const checkInputs = () => {
      document.querySelectorAll('input[type="file"][accept*=".zip"], input[type="file"][accept*=".pdf"]').forEach(input => {
        if (input.dataset.rpUploadPatched) return;
        input.dataset.rpUploadPatched = '1';

        input.addEventListener('change', () => {
          if (!input.files || !input.files.length) return;
          const file = input.files[0];
          const sizeKB = (file.size / 1024).toFixed(0);
          const sizeMB = (file.size / (1024 * 1024)).toFixed(1);
          const sizeStr = file.size > 1024 * 1024 ? sizeMB + ' MB' : sizeKB + ' KB';

          // Find the parent drop zone or container
          const dropZone = input.closest('div[class*="border-dashed"], div[class*="dashed"]') || input.parentElement;
          if (!dropZone) return;

          // Remove any previous feedback
          const prev = dropZone.parentElement.querySelector('#rp-upload-feedback');
          if (prev) prev.remove();

          // Create feedback element
          const fb = document.createElement('div');
          fb.id = 'rp-upload-feedback';
          fb.style.cssText = 'margin-top:12px;padding:14px 20px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:16px;display:flex;align-items:center;gap:12px;animation:fadeIn .3s ease;';
          fb.innerHTML =
            '<div style="width:40px;height:40px;border-radius:12px;background:#2563eb;display:flex;align-items:center;justify-content:center;flex-shrink:0;">' +
              '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" fill="white"/></svg>' +
            '</div>' +
            '<div>' +
              '<div style="font-weight:800;font-size:13px;color:#1e40af;">✅ Archivo cargado correctamente</div>' +
              '<div style="font-size:11px;color:#3b82f6;margin-top:2px;">' + file.name + ' (' + sizeStr + ')</div>' +
            '</div>';

          dropZone.parentElement.insertBefore(fb, dropZone.nextSibling);

          // Also update the drop zone visual
          dropZone.style.borderColor = '#93c5fd';
          dropZone.style.background = '#eff6ff';
          const icon = dropZone.querySelector('div[class*="text-4xl"], span[class*="text-4xl"]');
          if (icon) icon.textContent = '✅';
          const label = dropZone.querySelector('p[class*="font-black"]');
          if (label) label.textContent = 'Archivo seleccionado';
          const sublabel = dropZone.querySelector('p[class*="italic"], p[class*="text-slate-300"]');
          if (sublabel) sublabel.textContent = file.name;
        });
      });
    };

    // Run periodically and on mutations
    setInterval(checkInputs, 2000);
    checkInputs();
  }

  // Selector de lado de firma REMOVIDO — ahora el servidor auto-detecta desde el PDF
  // Se mantienen stubs vacíos para compatibilidad con recibos.js
  window.__rp_get_sig_side = function() { return ''; };
  window.__rp_set_sig_side = function() {};
  function ensureSigSideUI() {} // No-op: la detección es automática en el servidor

    // ───────────────────────────────────────────────────────────────────────────
  // Nómina refresh (una vez) después de carga masiva / alta manual
  // ───────────────────────────────────────────────────────────────────────────
  function maybeRefreshNominaOnce() {
    let flag = null;
    try { flag = sessionStorage.getItem('rp_nomina_refresh'); } catch(e) {}
    if (!flag) return;

    // Si hay un modal visible (p.ej. aún procesando carga masiva), no recargamos todavía.
    const hasOpenDialog = Array.from(document.querySelectorAll('[role="dialog"], .modal-content, .swal2-container, .fixed.inset-0'))
      .some(__rp_isVisible);
    if (hasOpenDialog) return;

    // En algunas pantallas, “volver a Nómina” es SPA y no marca el menú como activo.
    // Para garantizar que se vea el alta masiva, recargamos UNA vez cuando el flag está presente.
    try { sessionStorage.removeItem('rp_nomina_refresh'); } catch(e) {}
    if (window.__rp_nomina_reloaded_once) return;
    window.__rp_nomina_reloaded_once = true;
    setTimeout(() => {
      try {
        // En lugar de recargar toda la página (puede devolver al home), intentamos refrescar Nómina sin perder sesión.
        if (typeof window.__rp_force_refresh_employees === 'function') {
          window.__rp_force_refresh_employees();
          return;
        }
        // Fallback: intentar re-disparar la navegación a Nómina (si existe un botón/link)
        const els = Array.from(document.querySelectorAll('a,button'))
          .filter(el => el && el.textContent && /(nómina|nomina)/i.test(el.textContent) && __rp_isVisible(el));
        if (els[0]) { els[0].click(); return; }
      } catch(e) {}
    }, 350);
  }

  // ───────────────────────────────────────────────────────────────────────────
  // SuperAdmin: gestión de multi-empresa para usuarios RRHH
  // ───────────────────────────────────────────────────────────────────────────
  function showManageCompaniesModal(userId, userName) {
    let m = document.getElementById('rp-mc-modal'); if (m) m.remove();
    m = document.createElement('div'); m.id = 'rp-mc-modal';
    m.style.cssText = 'position:fixed;inset:0;z-index:100001;display:flex;align-items:center;justify-content:center;padding:24px;';
    const uName = (userName || 'RRHH').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    m.innerHTML =
      '<div style="position:absolute;inset:0;background:rgba(15,23,42,.6);backdrop-filter:blur(4px);" id="rp-mc-bg"></div>' +
      '<div style="position:relative;background:#fff;width:100%;max-width:520px;border-radius:2rem;padding:36px;box-shadow:0 32px 64px rgba(0,0,0,.18);">' +
        '<h2 style="font-size:20px;font-weight:900;color:#0f172a;margin-bottom:4px;">&#127968; Empresas de ' + uName + '</h2>' +
        '<p style="font-size:13px;color:#64748b;margin-bottom:20px;">Asigná o quitá acceso a empresas adicionales para este usuario RRHH.</p>' +
        '<div id="rp-mc-list" style="max-height:220px;overflow-y:auto;margin-bottom:16px;"></div>' +
        '<hr style="border:none;border-top:1px solid #e2e8f0;margin:16px 0;">' +
        '<p style="font-size:13px;font-weight:700;color:#374151;margin-bottom:10px;">Agregar empresa:</p>' +
        '<div style="display:flex;gap:8px;">' +
          '<select id="rp-mc-sel" style="flex:1;padding:10px 12px;border:1px solid #e2e8f0;border-radius:12px;font-size:13px;"><option value="">Cargando...</option></select>' +
          '<button id="rp-mc-add" style="padding:10px 18px;background:#2563eb;color:#fff;border:none;border-radius:12px;font-weight:800;font-size:13px;cursor:pointer;">Agregar</button>' +
        '</div>' +
        '<div style="display:flex;justify-content:flex-end;margin-top:20px;">' +
          '<button id="rp-mc-close" style="padding:10px 20px;border-radius:12px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:800;font-size:13px;cursor:pointer;">Cerrar</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(m);
    document.getElementById('rp-mc-bg').onclick = () => m.remove();
    document.getElementById('rp-mc-close').onclick = () => m.remove();
    const listEl = document.getElementById('rp-mc-list');
    const selEl = document.getElementById('rp-mc-sel');

    async function refreshMcList() {
      listEl.innerHTML = '<div style="color:#94a3b8;font-size:12px;padding:8px;">Cargando...</div>';
      try {
        const [compR, tenR] = await Promise.all([
          fetch(API + '?action=get_rrhh_companies&user_id=' + encodeURIComponent(userId)).then(r => r.json()),
          fetch(API + '?action=get_tenants').then(r => r.json()),
        ]);
        const assigned = (compR.ok && compR.data) ? compR.data : [];
        const allTenants = (tenR.ok && tenR.data) ? tenR.data : [];
        listEl.innerHTML = '';
        if (!assigned.length) {
          listEl.innerHTML = '<div style="color:#94a3b8;font-size:12px;padding:8px;">Sin empresas asignadas.</div>';
        } else {
          assigned.forEach(c => {
            const row = document.createElement('div');
            row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#f8fafc;border-radius:10px;margin-bottom:6px;';
            const nameSpan = document.createElement('span');
            nameSpan.style.cssText = 'font-size:13px;font-weight:700;color:#0f172a;';
            nameSpan.textContent = (c.tenant_name || 'Empresa') + (c.is_primary ? ' (Principal)' : '');
            row.appendChild(nameSpan);
            if (!c.is_primary) {
              const btnR = document.createElement('button');
              btnR.textContent = '\u2715 Quitar';
              btnR.style.cssText = 'padding:4px 10px;background:#fef2f2;color:#dc2626;border:none;border-radius:8px;font-size:11px;font-weight:800;cursor:pointer;';
              btnR.onclick = async () => {
                btnR.disabled = true;
                await window.__rpRemoveCompanyAccess(userId, c.tenant_id);
                await refreshMcList();
              };
              row.appendChild(btnR);
            }
            listEl.appendChild(row);
          });
        }
        const assignedIds = new Set(assigned.map(c => c.tenant_id));
        const available = allTenants.filter(t => !assignedIds.has(parseInt(t.id)));
        selEl.innerHTML = available.length
          ? '<option value="">\u2014 Seleccionar empresa \u2014</option>' + available.map(t => '<option value="' + t.id + '">' + (t.name || 'Empresa') + '</option>').join('')
          : '<option value="">Todas las empresas ya asignadas</option>';
      } catch (e) {
        listEl.innerHTML = '<div style="color:#dc2626;font-size:12px;padding:8px;">Error al cargar.</div>';
      }
    }

    document.getElementById('rp-mc-add').onclick = async () => {
      const tid = parseInt(selEl.value);
      if (!tid) return;
      const btn = document.getElementById('rp-mc-add');
      btn.disabled = true; btn.textContent = '...';
      await window.__rpAddCompanyAccess(userId, tid);
      btn.disabled = false; btn.textContent = 'Agregar';
      await refreshMcList();
    };
    refreshMcList();
  }

  // ── Guarda el userId del último botón Editar clickeado en tabla RRHH ───────
  // Se usa para recuperar el ID cuando se abre el modal de edición.
  let __rpLastEditedUserId   = null;
  let __rpLastEditedUserName = null;

  // ── Inyectar botón "🏢 Empresas" en cada fila de la tabla RRHH ────────────
  // Se inyectan 2 puntos de entrada para el SuperAdmin:
  //   1. Botón "🏢" directo en cada fila (acceso rápido sin abrir editar)
  //   2. Botón "🏢 Gestionar Empresas" dentro del modal "Editar Usuario RRHH"
  function patchRRHHListWithCompanyBtn() {
    const u = getLSUser();
    if (!u || !isSuperAdmin(u)) return;

    // ── Punto 1: botón en cada fila ──────────────────────────────────────────
    document.querySelectorAll('table tbody tr').forEach(row => {
      if (row.dataset.rpMcInjected) return;
      const cells = Array.from(row.querySelectorAll('td'));
      if (cells.length < 2) return;
      const actionsCell = cells[cells.length - 1];
      const btns = Array.from(actionsCell.querySelectorAll('button'));
      if (!btns.length) return;
      row.dataset.rpMcInjected = '1';

      // Capturar userId: primero data-attrs, luego React fiber, luego cache API
      function extractUserIdFromRow(row, btns) {
        // a) data attribute directo
        if (row.dataset.userId) return { id: parseInt(row.dataset.userId), name: cells[0]?.textContent.trim() || 'RRHH' };
        if (row.dataset.id)     return { id: parseInt(row.dataset.id),     name: cells[0]?.textContent.trim() || 'RRHH' };

        // b) React fiber en la fila o sus celdas
        for (const el of [row, ...cells]) {
          const fk = Object.keys(el).find(k => k.startsWith('__reactFiber') || k.startsWith('__reactInternalInstance'));
          if (fk) {
            let fiber = el[fk];
            for (let depth = 0; depth < 20 && fiber; depth++) {
              const props = fiber.memoizedProps || fiber.pendingProps || {};
              if (props && (props.userId || props.user_id || props.id)) {
                const id = parseInt(props.userId || props.user_id || props.id);
                if (id > 0) return { id, name: cells[0]?.textContent.trim() || 'RRHH' };
              }
              fiber = fiber.return;
            }
          }
        }

        // c) Cache de la API get_rrhh_users — resolución por nombre
        const nameFromCell = cells[0]?.textContent.trim() || '';
        if (nameFromCell && __rpRRHHUsersCache) {
          const id = _resolveUserIdByName(nameFromCell);
          if (id) return { id, name: nameFromCell };
        }

        return null;
      }

      const parsed = extractUserIdFromRow(row, btns);
      const btnCmp = document.createElement('button');
      btnCmp.textContent = '🏢';
      btnCmp.title = 'Gestionar empresas de este usuario RRHH';
      btnCmp.style.cssText = 'margin-left:4px;padding:5px 9px;background:#eff6ff;color:#2563eb;border:1px solid #bfdbfe;border-radius:8px;font-size:13px;cursor:pointer;font-weight:900;';
      btnCmp.onclick = (e) => {
        e.stopPropagation();
        // Recalcular en el click (la tabla puede re-renderizarse y el valor previo quedar nulo)
        const live = extractUserIdFromRow(row, btns);
        if (live && live.id) {
          showManageCompaniesModal(live.id, live.name);
        } else if (parsed && parsed.id) {
          showManageCompaniesModal(parsed.id, parsed.name);
        } else {
          // Último recurso: usar el ID guardado por los listeners de editar
          const fallbackId = __rpLastEditedUserId;
          if (fallbackId) {
            showManageCompaniesModal(fallbackId, cells[0]?.textContent.trim() || 'RRHH');
          } else {
            alert('No se pudo obtener el ID. Primero abrí "Editar" en este usuario, cerrá el modal y volvé a intentar.');
          }
        }
      };
      actionsCell.appendChild(btnCmp);

      // Instalar listener en botones nativos para capturar userId al abrir editar
      btns.forEach(b => {
        if (!b.dataset.rpCaptureUid) {
          b.dataset.rpCaptureUid = '1';
          b.addEventListener('click', () => {
            if (parsed && parsed.id) {
              __rpLastEditedUserId   = parsed.id;
              __rpLastEditedUserName = parsed.name;
            }
          }, { passive: true });
        }
      });
    });

    // ── Punto 2: botón dentro del modal "Editar Usuario RRHH" ────────────────
    // Se detecta cuando aparece el modal con ese título y se inyecta el botón.
    if (!document.querySelector('#rp-mc-edit-btn')) {
      const heading = Array.from(document.querySelectorAll('h1,h2,h3,h4,p,span,div')).find(el => {
        const t = (el.innerText || el.textContent || '').trim();
        return t === 'Editar Usuario RRHH' || t === 'Editar usuario RRHH';
      });
      if (heading) {
        // Subir al contenedor del modal
        let container = heading.parentElement;
        for (let i = 0; i < 12 && container && container !== document.body; i++) {
          const cs = window.getComputedStyle(container);
          if (cs.position === 'fixed' || cs.position === 'absolute') break;
          const cn = (container.className || '').toString();
          if (/fixed|modal|dialog|overlay/i.test(cn)) break;
          container = container.parentElement;
        }
        const root = (container && container !== document.body) ? container : document.body;

        // Buscar los botones Cancelar/Guardar al fondo del modal
        const cancelBtn = Array.from(root.querySelectorAll('button')).find(b =>
          /cancelar|cancel/i.test(b.textContent.trim())
        );
        const insertTarget = cancelBtn ? cancelBtn.closest('div') || cancelBtn.parentElement : null;

        if (insertTarget && !insertTarget.querySelector('#rp-mc-edit-btn')) {
          const btnEmp = document.createElement('button');
          btnEmp.id = 'rp-mc-edit-btn';
          btnEmp.textContent = '🏢 Gestionar Empresas';
          btnEmp.style.cssText = 'width:100%;margin-bottom:10px;padding:12px;background:#eff6ff;color:#2563eb;border:1.5px solid #bfdbfe;border-radius:12px;font-size:13px;font-weight:900;cursor:pointer;';
          btnEmp.onclick = () => {
            // Fuente 1: nombre en el primer input del modal (el más confiable)
            const nameInput = root.querySelector('input[type="text"],input:not([type])');
            const nameVal   = nameInput?.value?.trim() || '';
            let uid  = (nameVal && __rpRRHHUsersCache) ? _resolveUserIdByName(nameVal) : null;
            // Fuente 2: cache del último editado
            if (!uid) uid = __rpLastEditedUserId;
            const uname = nameVal || __rpLastEditedUserName || 'RRHH';
            if (!uid) {
              alert('No se pudo obtener el ID del usuario. Cerrá y volvé a abrir el modal de edición.');
              return;
            }
            showManageCompaniesModal(uid, uname);
          };
          insertTarget.insertBefore(btnEmp, insertTarget.firstChild);
        }
      }
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // SuperAdmin: agregar campo CUIL al modal nativo "Nuevo Usuario RRHH" y
  // asegurar que se envíe al backend aunque el front original no lo mande.
  // ───────────────────────────────────────────────────────────────────────────
  function patchSuperAdminRRHHModalCUIL() {
    // ── 1) Encontrar el modal nativo de "Nuevo Usuario RRHH" con detección robusta ──
    // Estrategia: buscar el heading con ese texto y subir en el árbol DOM para
    // encontrar el contenedor del modal (position: fixed, absolute, o clase fixed/modal)
    if (!document.querySelector('#rp-sa-cuil')) {
      // Buscar heading con texto de RRHH
      const heading = Array.from(document.querySelectorAll('h1,h2,h3,h4,p,span')).find(el => {
        const t = (el.innerText || el.textContent || '').trim();
        return t.includes('Nuevo Usuario RRHH') || t.includes('Nuevo usuario RRHH') || t === 'Nuevo RRHH';
      });

      if (heading) {
        // Subir buscando el contenedor de modal
        let container = heading.parentElement;
        for (let i = 0; i < 12 && container && container !== document.body; i++) {
          const cs = window.getComputedStyle(container);
          if (cs.position === 'fixed' || cs.position === 'absolute') break;
          // O si tiene clase que indica modal
          const cn = (container.className || '').toString();
          if (/fixed|modal|dialog|overlay/i.test(cn)) break;
          container = container.parentElement;
        }

        // Buscar el input de DNI dentro del contenedor encontrado
        const searchRoot = container && container !== document.body ? container : document.body;
        const dniInput = Array.from(searchRoot.querySelectorAll('input')).find(i =>
          /\d{7,8}/.test(i.getAttribute('placeholder') || '') ||
          /DNI/i.test((i.closest('div, label')?.querySelector('label, span')?.innerText || '')) ||
          /DNI/i.test((i.previousElementSibling?.innerText || ''))
        );

        // Si no encontramos DNI por placeholder, buscar por label cercano
        const allInputs = Array.from(searchRoot.querySelectorAll('input[type="text"],input:not([type])'));
        const targetInput = dniInput || allInputs[1]; // segundo input suele ser DNI

        const dniBox = targetInput ? (targetInput.closest('div') || targetInput.parentElement) : null;
        if (dniBox && dniBox.parentElement && !dniBox.parentElement.querySelector('#rp-sa-cuil')) {
          const wrap = document.createElement('div');
          wrap.innerHTML =
            '<label style="display:block;font-size:10px;font-weight:900;color:#94a3b8;text-transform:uppercase;letter-spacing:.15em;margin:14px 0 8px;">CUIL</label>'+
            '<input id="rp-sa-cuil" type="text" placeholder="Ej: 20-30123456-3" autocomplete="off" style="width:100%;padding:16px;background:#f8fafc;border:2px solid #bfdbfe;border-radius:16px;font-weight:700;outline:none;font-size:14px;box-sizing:border-box;transition:border-color .2s;" />'+
            '<p style="font-size:11px;color:#94a3b8;margin:4px 0 0;">Formato: XX-XXXXXXXX-X (opcional)</p>';
          dniBox.parentElement.insertBefore(wrap, dniBox.nextSibling);
          console.log('[RP] ✅ Campo CUIL inyectado en modal RRHH');
        }
      }
    }

    // ── 2) Interceptar fetch para agregar cuil al create_rrhh_user ──
    if (window.__rp_fetch_cuil_patched) return;
    window.__rp_fetch_cuil_patched = true;
    const orig = window.fetch;
    if (typeof orig !== 'function') return;

    window.fetch = function(input, init) {
      try {
        const url = (typeof input === 'string') ? input : (input && input.url) ? input.url : '';
        if (url && url.includes('api.php') && url.includes('action=create_rrhh_user') && init && init.body) {
          const cuil = (document.getElementById('rp-sa-cuil')?.value || document.getElementById('rp-cr-cuil')?.value || '').trim();
          if (cuil) {
            if (typeof init.body === 'string') {
              try {
                const obj = JSON.parse(init.body);
                if (!obj.cuil) obj.cuil = cuil;
                init.body = JSON.stringify(obj);
              } catch(e) {}
            } else if (init.body instanceof FormData) {
              if (!init.body.get('cuil')) init.body.set('cuil', cuil);
            }
          }
        }
      } catch(e) {}
      return orig.apply(this, arguments);
    };
  }

  // ─────────────────────────────────────────────────────────────────────────
  // FEATURE: Empleado puede ver documentos firmados (altas/bajas/cert)
  // Detecta el modal de React que muestra un doc firmado e inyecta botones
  // de "Ver PDF firmado" y "Descargar"
  // ─────────────────────────────────────────────────────────────────────────
  // ─────────────────────────────────────────────────────────────────────────
  // VISOR DE PDF (empleado y admin): abre overlay fullscreen con toggle
  // Original / Firmado + botón descargar
  // ─────────────────────────────────────────────────────────────────────────
  function openDocViewer(origUrl, signedUrl, label, startWith) {
    let m = document.getElementById('rp-emp-doc-viewer');
    if (m) m.remove();
    m = document.createElement('div');
    m.id = 'rp-emp-doc-viewer';
    m.style.cssText = 'position:fixed;inset:0;z-index:999999;display:flex;flex-direction:column;';

    const hasSignedUrl = !!(signedUrl && signedUrl !== origUrl);
    // startWith='orig' → mostrar original primero; default → mostrar firmado si existe
    const initialUrl   = (startWith === 'orig') ? origUrl : (hasSignedUrl ? signedUrl : origUrl);

    m.innerHTML =
      '<div style="background:#0f172a;padding:10px 18px;display:flex;align-items:center;justify-content:space-between;flex-shrink:0;gap:8px;">' +
        '<span style="font-weight:900;font-size:14px;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">📄 ' + label + '</span>' +
        '<div style="display:flex;gap:6px;flex-shrink:0;">' +
          (hasSignedUrl
            ? '<button id="rp-edv-btn-orig"   style="padding:6px 12px;border-radius:8px;border:1.5px solid #475569;background:transparent;font-weight:800;font-size:11px;color:#94a3b8;cursor:pointer;">📄 Original</button>' +
              '<button id="rp-edv-btn-signed" style="padding:6px 12px;border-radius:8px;border:none;background:#10b981;font-weight:800;font-size:11px;color:#fff;cursor:pointer;">✅ Firmado</button>'
            : '') +
          '<a id="rp-edv-btn-dl" href="' + initialUrl + '" target="_blank" style="padding:6px 12px;border-radius:8px;border:none;background:#2563eb;font-weight:800;font-size:11px;color:#fff;cursor:pointer;text-decoration:none;">⬇ Descargar</a>' +
          '<button id="rp-edv-btn-close" style="padding:6px 12px;border-radius:8px;border:none;background:#334155;font-weight:800;font-size:11px;color:#f8fafc;cursor:pointer;">✕ Cerrar</button>' +
        '</div>' +
      '</div>' +
      '<iframe id="rp-edv-frame" src="' + initialUrl + '" style="flex:1;border:none;background:#f1f5f9;" allow="fullscreen"></iframe>';

    document.body.appendChild(m);

    const frame = document.getElementById('rp-edv-frame');
    const dlBtn = document.getElementById('rp-edv-btn-dl');

    document.getElementById('rp-edv-btn-close').onclick = () => m.remove();
    document.addEventListener('keydown', function esc(e) {
      if (e.key === 'Escape') { m.remove(); document.removeEventListener('keydown', esc); }
    });

    if (hasSignedUrl) {
      const btnOrig   = document.getElementById('rp-edv-btn-orig');
      const btnSigned = document.getElementById('rp-edv-btn-signed');

      btnOrig.onclick = () => {
        frame.src  = origUrl;
        dlBtn.href = origUrl;
        btnOrig.style.background   = '#1e293b'; btnOrig.style.color   = '#f8fafc';
        btnSigned.style.background = 'transparent'; btnSigned.style.color = '#94a3b8';
      };
      btnSigned.onclick = () => {
        frame.src  = signedUrl;
        dlBtn.href = signedUrl;
        btnSigned.style.background = '#10b981'; btnSigned.style.color = '#fff';
        btnOrig.style.background   = 'transparent'; btnOrig.style.color = '#94a3b8';
      };
    }
  }

  // ─────────────────────────────────────────────────────────────────────────
  // FEATURE: Inyecta botones "Ver" en las cards de documentos (ALTA/BAJA/CERT)
  // tanto en vista empleado como en la vista del admin/superadmin.
  // ─────────────────────────────────────────────────────────────────────────
  // Cache global para que otros parches (p.ej. firma) puedan invalidarlo y refrescar UI
  const _docCacheMap = window._docCacheMap = window._docCacheMap || {}; // { [userId]: [doc, ...] }

  async function _getDocCache(userId) {
    if (_docCacheMap[userId]) return _docCacheMap[userId];
    try {
      const r = await fetch(API + '?action=get_documents&user_id=' + encodeURIComponent(userId));
      const d = await r.json();
      _docCacheMap[userId] = d.ok && Array.isArray(d.data) ? d.data : [];
    } catch { _docCacheMap[userId] = []; }
    return _docCacheMap[userId];
  }

  // Interceptar respuestas get_documents del SPA para poblar el cache automáticamente
  // y re-inyectar botones cuando React carga docs de un empleado
  let _docFetchIntercepted = false;
  function _interceptDocFetch() {
    if (_docFetchIntercepted) return;
    _docFetchIntercepted = true;
    const _origFetch2 = window.fetch;
    window.fetch = async function(input, init) {
      const url = typeof input === 'string' ? input : (input?.url || '');
      const prom = _origFetch2.apply(this, arguments);
      if (url.includes('action=get_documents') && url.includes('user_id=')) {
        const uid = new URLSearchParams((url.split('?')[1] || '')).get('user_id');
        if (uid) {
          prom.then(async (resp) => {
            try {
              const clone = resp.clone();
              const d = await clone.json();
              if (d.ok && Array.isArray(d.data) && d.data.length) {
                _docCacheMap[uid] = d.data;
                setTimeout(() => _injectDocViewButtons(uid), 400);
              }
            } catch {}
          }).catch(() => {});
        }
      }
      return prom;
    };
  }

  // Inyecta botones de Ver en cada card de documento visible en el DOM
  async function _injectDocViewButtons(userId) {
    if (!userId) return;
    const docs = await _getDocCache(userId);
    if (!docs.length) return;

    const periodRe = /\d{4}-\d{2}/;
    const allDivs  = Array.from(document.querySelectorAll('div,li,article'));

    // ── FIX Bug 3: rastrear qué docs ya fueron asignados a una card ──────────
    // (evita que dos cards con mismo periodo/tipo apunten al mismo doc)
    const matchedDocIds = new Set();

    for (const card of allDivs) {
      if (card.dataset.rpDocInj) continue;
      if (card.querySelector('[data-rp-doc-inj]')) continue;

      const txt = (card.innerText || '').trim();
      if (txt.length > 300 || txt.length < 5) continue;

      const txtLow = txt.toLowerCase();
      const isDocCard = (txtLow.includes('alta') || txtLow.includes('baja') || txtLow.includes('certificado'))
                        && periodRe.test(txt);
      if (!isDocCard) continue;

      // ── FIX: Ignorar si algún descendiente ya matchea (no inyectar en el ancestro) ──
      const hasMatchingChild = Array.from(card.querySelectorAll('div,li,article')).some(child => {
        const ct = (child.innerText || '').trim();
        if (ct.length > 300 || ct.length < 5) return false;
        const ctl = ct.toLowerCase();
        return periodRe.test(ct) &&
               (ctl.includes('alta') || ctl.includes('baja') || ctl.includes('certificado'));
      });
      if (hasMatchingChild) continue; // Este es un ancestro, el hijo más específico será procesado

      const periodMatch = txt.match(periodRe);
      const period = periodMatch ? periodMatch[0] : null;

      // ── FIX Bug 3: excluir docs ya asignados a otra card ─────────────────
      let doc = period ? docs.find(d => !matchedDocIds.has(d.id) && (d.period || '') === period) : null;
      if (!doc && period) {
        doc = docs.find(d =>
          !matchedDocIds.has(d.id) &&
          (d.period || '').includes(period) &&
          (txtLow.includes((d.type || '').toLowerCase()) || txtLow.includes((d.doc_type || '').toLowerCase()))
        );
      }
      if (!doc && docs.length === 1 && !matchedDocIds.has(docs[0].id)) doc = docs[0];
      if (!doc || !doc.file_path) continue;

      matchedDocIds.add(doc.id); // Marcar este doc como ya asignado

      const origUrl   = '/uploads/documents/' + doc.file_path;
      const signedUrl = doc.signed_file_path ? '/uploads/documents/' + doc.signed_file_path : null;
      const label     = ((doc.doc_type || doc.type || 'Documento').toUpperCase() + ' ' + (doc.period || '')).trim();

      card.dataset.rpDocInj = '1';
      // Marcar identidad del documento para post-firma (evita fallos de matching por texto)
      try {
        card.dataset.rpDocId = String(doc.id || '');
        card.dataset.rpDocType = String(doc.type || doc.doc_type || '');
        card.dataset.rpDocPeriod = String(doc.period || '');
      } catch (_) {}

      const bar = document.createElement('div');
      bar.setAttribute('data-rp-doc-inj', '1');
      bar.style.cssText = 'display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;';

      if (signedUrl) {
        const btnSigned = document.createElement('button');
        btnSigned.textContent = '✅ Ver Firmado';
        btnSigned.style.cssText = 'padding:6px 12px;border-radius:8px;border:none;background:#065f46;color:#fff;font-weight:800;font-size:11px;cursor:pointer;';
        btnSigned.onclick = (e) => { e.stopPropagation(); openDocViewer(origUrl, signedUrl, label); };
        bar.appendChild(btnSigned);
      }

      const btnOrig = document.createElement('button');
      btnOrig.textContent = signedUrl ? '📄 Ver Original' : '👁 Ver Documento';
      btnOrig.style.cssText = 'padding:6px 12px;border-radius:8px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:800;font-size:11px;color:#334155;cursor:pointer;';
      // ── FIX Bug 4: pasar startWith='orig' para que abra el original, no el firmado ──
      btnOrig.onclick = (e) => { e.stopPropagation(); openDocViewer(origUrl, signedUrl, label, 'orig'); };
      bar.appendChild(btnOrig);

      // ── NUEVO: si el doc NO está firmado, inyectar botón "Firmar" ────────
      if (!signedUrl) {
        const btnFirmar = document.createElement('button');
        btnFirmar.textContent = '✍️ Firmar';
        btnFirmar.setAttribute('data-rp-firmar-doc-id', String(doc.id || ''));
        btnFirmar.style.cssText = 'padding:6px 12px;border-radius:8px;border:none;background:#1d4ed8;color:#fff;font-weight:800;font-size:11px;cursor:pointer;';
        btnFirmar.onclick = (e) => {
          e.stopPropagation();
          // FIX: Guardar URL actual y dispatchers React ANTES de abrir el modal.
          // Después de firmar, usaremos setModalOpen(false) para cerrar el modal
          // desde dentro de React (no history.back() que va a Google).
          // Guardar URL + estado completo del history para restaurar post-firma
          window._rpPreModalUrl = window.location.href;
          window._rpPreModalState = window.history.state ? JSON.parse(JSON.stringify(window.history.state)) : null;
          window._rpSetModalOpen = null; // se llenará abajo si encontramos el fiber
          // ── Estrategia: extraer los dispatchers de React directamente del fiber ──
          // El componente principal tiene:
          //   hookIdx 0 → [isModalOpen, setIsModalOpen]  →  f(!0) abre el modal
          //   hookIdx 1 → [selectedDoc, setSelectedDoc]  →  H(q) establece el doc
          try {
            let searchEl = card;
            for (let attempt = 0; attempt < 5 && searchEl; attempt++) {
              const fk = Object.keys(searchEl).find(k => k.startsWith('__reactFiber'));
              if (fk) {
                let fiber = searchEl[fk];
                for (let depth = 0; depth < 40 && fiber; depth++) {
                  const ms = fiber.memoizedState;
                  if (ms && ms.queue && typeof ms.memoizedState === 'boolean') {
                    const h0 = ms;
                    const h1 = ms.next;
                    if (h1 && h1.queue && (h1.memoizedState === null || typeof h1.memoizedState === 'object')) {
                      const setModalOpen   = h0.queue.dispatch;
                      const setSelectedDoc = h1.queue.dispatch;
                      if (typeof setModalOpen === 'function' && typeof setSelectedDoc === 'function') {
                        // Guardar AMBOS dispatchers para restaurar lista post-firma
                        // setModalOpen(false) cierra modal pero setSelectedDoc(null) vuelve a la lista
                        window._rpSetModalOpen = setModalOpen;
                        window._rpSetSelectedDoc = setSelectedDoc;
                        setSelectedDoc(doc);
                        setModalOpen(true);
                        return;
                      }
                    }
                  }
                  fiber = fiber.return;
                }
              }
              searchEl = searchEl.parentElement;
            }
          } catch(ex) {
            console.warn('[RP] btnFirmar fiber dispatch failed:', ex);
          }
          // Fallback: buscar botón React oculto y restaurarlo
          const allFirmarBtns = Array.from(document.querySelectorAll('button,a'))
            .filter(b => {
              if (b === btnFirmar || b.hasAttribute('data-rp-firmar-doc-id')) return false;
              if (b.closest && b.closest('[data-rp-doc-inj]')) return false;
              const t = (b.textContent || '').trim().toLowerCase();
              return t.includes('firmar') && !t.includes('ver') && !t.includes('✅');
            });
          const best = allFirmarBtns[0];
          if (best) {
            if (best.style.display === 'none') best.style.removeProperty('display');
            best.click();
          }
        };
        bar.appendChild(btnFirmar);
      }
      // ────────────────────────────────────────────────────────────────────

      card.appendChild(bar);

      // ── Actualizar texto Estado cuando el doc está firmado ───────────────
      if (signedUrl) {
        try {
          // Usar TreeWalker para solo modificar text nodes (no destruir elementos hijos)
          const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT, null, false);
          let tnode;
          while ((tnode = walker.nextNode())) {
            if (/estado\s*:/i.test(tnode.textContent)) {
              tnode.textContent = tnode.textContent.replace(/estado\s*:\s*\S+/i, 'Estado: FIRMADO');
            }
          }
        } catch(_) {}
      }
      // ─────────────────────────────────────────────────────────────────────
    }
  }
  // - React no re-renderiza la lista de documentos automáticamente al firmar.
  // - Solución: re-fetch get_documents, actualizar cache y parchear la card en DOM.
  // ─────────────────────────────────────────────────────────────────────────


  // ─── FIX: Cerrar modal de firma via React fiber post-firma ───────────────────
  // Después de una firma exitosa, llamamos setModalOpen(false) usando el dispatcher
  // que guardamos cuando el usuario clickeó "Firmar". Esto permite que React Router
  // vuelva a la lista de documentos por su propio mecanismo de navegación,
  // sin necesidad de history.back() (que podría ir a Google) ni location.reload()
  // (que destruye la sesión SPA).
  function _rpCloseModalViaFiber(fallbackClose) {
    // ESTRATEGIA: Resetear el estado interno de React para volver a la lista.
    //
    // El componente tiene dos estados que controlan la vista:
    //   - isModalOpen (bool)    → true = modal visible
    //   - selectedDoc (object)  → != null = modo detalle (sin lista)
    //
    // Para volver a la LISTA completa necesitamos:
    //   1. setModalOpen(false)  → cierra el modal
    //   2. setSelectedDoc(null) → React vuelve a renderizar la lista
    //
    // NO usar PopStateEvent ni history.back() — rompen React o van a Google.

    // Si no tenemos dispatchers (porque cambió el orden de hooks en React),
    // intentar recuperarlos en caliente desde el DOM/fiber.
    try {
      if (typeof window._rpSetSelectedDoc !== 'function' || typeof window._rpSetModalOpen !== 'function') {
        const found = (typeof __rpFindEmployeeDispatchersSafe === 'function') ? __rpFindEmployeeDispatchersSafe() : null;
        if (found) {
          if (typeof window._rpSetModalOpen !== 'function' && typeof found.setModalOpen === 'function') window._rpSetModalOpen = found.setModalOpen;
          if (typeof window._rpSetSelectedDoc !== 'function' && typeof found.setSelectedDoc === 'function') window._rpSetSelectedDoc = found.setSelectedDoc;
        }
      }
    } catch(_) {}

    // PASO 1: Reset de estado React via fiber dispatchers
    try {
      if (typeof window._rpSetModalOpen === 'function') {
        console.log('[RP] setModalOpen(false)');
        window._rpSetModalOpen(false);
      }
      // NO limpiar dispatchers: los reutilizamos post-firma para restaurar la lista
    } catch(e) {
      console.warn('[RP] setModalOpen error:', e);
    }

    // PASO 2: setSelectedDoc(null) → vuelve a la lista
    // Hacerlo con un pequeño delay para que React procese el paso 1 primero
    setTimeout(() => {
      try {
        if (typeof window._rpSetSelectedDoc === 'function') {
          console.log('[RP] setSelectedDoc(null) — restaurando lista');
          window._rpSetSelectedDoc(null);
        }
        // NO limpiar dispatchers: los reutilizamos post-firma para restaurar la lista
      } catch(e) {
        console.warn('[RP] setSelectedDoc error:', e);
      }

      // PASO 3: Limpiar DOM del modal por si quedó algún residuo
      try {
        const m = document.getElementById('signModal') ||
          Array.from(document.querySelectorAll('[class*="fixed"][class*="inset-0"]'))
            .find(el => (el.textContent||'').toLowerCase().includes('firma'));
        if (m) { m.classList.add('hidden'); m.remove(); }
        document.body.style.overflow = '';
      } catch(_) {}

      // PASO 3b: fallback DOM personalizado del llamador
      try {
        if (typeof fallbackClose === 'function') fallbackClose();
      } catch(_) {}

    }, 100);
  }
  // ────────────────────────────────────────────────────────────────────────
  // FIX POST-FIRMA: evitar quedar en vista detalle (sin menú ni lista)
  // Problema observado: luego de firmar, React deja selectedDoc seteado y
  // renderiza solo el último documento. Al recargar/relog se arregla.
  // Solución: forzar setSelectedDoc(null) de forma robusta (con reintentos)
  // y recuperar dispatchers desde el fiber si no quedaron guardados.
  // ────────────────────────────────────────────────────────────────────────

  
  // ────────────────────────────────────────────────────────────────────────
  // FIX POST-FIRMA (EMPLOYEE): además de volver a la lista, actualizar el estado
  // del documento (pendiente → firmado) SIN reloguear.
  //
  // Causa: el componente zh (modo empleado) hace fetch de documentos SOLO al montar:
  //   useEffect(() => fetch(get_documents)..., [])
  // Por eso, tras firmar, React sigue mostrando el doc como "pendiente".
  //
  // Solución: tras respuesta OK de sign_document, localizar setters React:
  //   - setSignOpen(false)
  //   - setSelectedDoc(null)
  //   - setDocs(nuevoListado)   ← re-fetch get_documents y setear estado
  // ────────────────────────────────────────────────────────────────────────

  function __rpLooksLikeDocsArray(arr){
    try {
      if (!Array.isArray(arr)) return false;
      if (arr.length === 0) return true; // array vacío es válido para docs
      const o = arr[0];
      if (!o || typeof o !== 'object') return false;
      const hasStatus = ('status' in o) || ('estado' in o);
      const hasType   = ('type' in o) || ('doc_type' in o) || ('document_type' in o) || ('tipo' in o);
      const hasPeriod = ('period' in o) || ('periodo' in o) || ('mes' in o) || ('month' in o);
      const hasPath   = ('file_path' in o) || ('signed_file_path' in o);
      const hasId     = ('id' in o) || ('doc_id' in o) || ('document_id' in o) || ('receipt_id' in o);
      return hasStatus && (hasType || hasPath) && (hasPeriod || hasId);
    } catch(_) { return false; }
  }

  function __rpTryGetEmployeeSettersFromFiber(fiber, wantedDocId){
    // Devuelve setters de zh:
    //   setSignOpen (bool)   → normalmente true cuando el modal está abierto
    //   setSelectedDoc (obj) → doc seleccionado
    //   setDocs (array)      → listado de documentos M
    const looksLikeDoc = (o) => {
      try {
        if (!o || typeof o !== 'object') return false;
        const hasStatus = ('status' in o) || ('estado' in o);
        const hasType   = ('type' in o) || ('doc_type' in o) || ('document_type' in o) || ('tipo' in o);
        const hasPeriod = ('period' in o) || ('periodo' in o) || ('mes' in o) || ('month' in o) || ('fecha' in o) || ('date' in o);
        const hasFile   = ('file_path' in o) || ('signed_file_path' in o) || ('signedFilePath' in o) || ('pdf' in o);
        const hasId     = ('id' in o) || ('doc_id' in o) || ('document_id' in o) || ('receipt_id' in o);
        return (hasStatus && (hasType || hasFile) && (hasPeriod || hasId));
      } catch(_) { return false; }
    };

    try {
      let f = fiber;
      for (let depth = 0; depth < 120 && f; depth++) {
        const ms = f.memoizedState;
        if (ms) {
          let hook = ms;
          let setSignOpen = null;
          let setSelectedDoc = null;
          let setDocs = null;

          // Preferencia: si algún boolean está en true, suele ser el modal (R)
          let trueBoolSetter = null;

          for (let hop = 0; hop < 80 && hook; hop++) {
            const dispatch = hook.queue && hook.queue.dispatch;
            const st = hook.memoizedState;

            if (typeof dispatch === 'function') {
              if (typeof st === 'boolean') {
                if (st === true && !trueBoolSetter) trueBoolSetter = dispatch;
                if (!setSignOpen) setSignOpen = dispatch;
              } else if (!setSelectedDoc && looksLikeDoc(st)) {
                try {
                  if (wantedDocId != null) {
                    const sid = (st && (st.id ?? st.doc_id ?? st.document_id ?? st.receipt_id))
                    if (sid == null || String(sid) !== String(wantedDocId)) {
                      hook = hook.next;
                      continue;
                    }
                  }
                } catch(_){ }

                setSelectedDoc = dispatch;
              } else if (!setDocs && __rpLooksLikeDocsArray(st)) {
                setDocs = dispatch;
              }
            }

            hook = hook.next;
          }

          if (trueBoolSetter) setSignOpen = trueBoolSetter;
          if (typeof setSelectedDoc === 'function' && typeof setDocs === 'function') {
            return { setSignOpen: (typeof setSignOpen === 'function' ? setSignOpen : null), setSelectedDoc, setDocs };
          }
        }
        f = f.return;
      }
    } catch(_) {}
    return null;
  }

  function __rpFindEmployeeSettersSafe(wantedDocId){
    const bases = [];
    try { const r = document.getElementById('root'); if (r) bases.push(r); } catch(_) {}
    bases.push(document.body);

    for (const base of bases) {
      if (!base) continue;
      let node = base;
      let walker = null;
      try { walker = document.createTreeWalker(base, NodeFilter.SHOW_ELEMENT); } catch(_) { walker = null; }
      let checked = 0;
      while (node && checked < 2500) {
        checked++;
        try {
          const fk = Object.keys(node).find(k => k.startsWith('__reactFiber'));
          if (fk) {
            const res = __rpTryGetEmployeeSettersFromFiber(node[fk], wantedDocId);
            if (res) return res;
          }
        } catch(_) {}
        node = walker ? walker.nextNode() : null;
      }
    }
    return null;
  }

  async function __rpEmployeeRefetchDocsAndSet(uid, setDocs){
    if (!uid || typeof setDocs !== 'function') return false;
    try {
      const r = await fetch(API + '?action=get_documents&user_id=' + encodeURIComponent(uid) + '&_=' + Date.now(), { cache: 'no-store' });
      const d = await r.json();
      if (d && d.ok && Array.isArray(d.data)) {
        try { setDocs(d.data); } catch(_) {}
        try { _docCacheMap[uid] = d.data; } catch(_) {}
        return true;
      }
    } catch(e) {
      console.warn('[RP] post-firma: no se pudo refrescar docs (React setDocs):', e);
    }
    return false;
  }

  function __rpEmployeePostSignFix(uid, docId){
    // Ejecutar luego de OK de firma: volver a la lista + refrescar docs (estado firmado)
    const doIt = async () => {
      const setters = __rpFindEmployeeSettersSafe(docId || null);
      if (!setters) return;

      try { if (typeof setters.setSignOpen === 'function') setters.setSignOpen(false); } catch(_) {}
      try { setters.setSelectedDoc(null); } catch(_) {}

      // Reintentos cortos: a veces React re-setea selectedDoc un instante
      let n=0;
      const t = setInterval(() => {
        n++;
        try { setters.setSelectedDoc(null); } catch(_) {}
        if (n >= 12) clearInterval(t);
      }, 120);

      // Refetch docs y setear estado en React (sin reloguear)
      await __rpEmployeeRefetchDocsAndSet(uid, setters.setDocs);

      // Además, parche DOM por si React tarda
      try {
        if (uid) _refreshDocsAndPatchCard(uid, docId || null);
      } catch(_) {}
    };

    // Delay para correr DESPUÉS del callback interno del modal (W.ok ? f() : ...)
    setTimeout(() => { doIt(); }, 180);
    // Segundo intento un poco más tarde, por si el DOM/fiber todavía no está listo
    setTimeout(() => { doIt(); }, 700);
  }
function __rpNeedsDocsListRestore(){
    try {
      const t = (document.body && document.body.innerText ? document.body.innerText : '').toLowerCase();
      const hasTitle = t.includes('mis documentos');
      const hasMenus = t.includes('nueva solicitud') || t.includes('vacaciones') || t.includes('mis recibos') || t.includes('adelanto de sueldo');
      // Si estamos dentro de Mis Documentos pero NO están los menús laterales, es vista detalle/bug
      return hasTitle && !hasMenus;
    } catch(_) {
      return false;
    }
  }

  function __rpTryGetDispatchersFromFiber(fiber){
    // Busca dispatchers de React (useState/useReducer) sin asumir orden de hooks.
    // Objetivo: obtener setSelectedDoc (doc object) y, si existe, setModalOpen (bool).
    const looksLikeDoc = (o) => {
      try {
        if (!o || typeof o !== 'object') return false;
        const hasStatus = ('status' in o) || ('estado' in o);
        const hasType   = ('type' in o) || ('doc_type' in o) || ('document_type' in o) || ('tipo' in o);
        const hasPeriod = ('period' in o) || ('periodo' in o) || ('mes' in o) || ('month' in o) || ('fecha' in o) || ('date' in o);
        const hasFile   = ('file_path' in o) || ('signed_file_path' in o) || ('signedFilePath' in o) || ('pdf' in o);
        const hasId     = ('id' in o) || ('doc_id' in o) || ('document_id' in o) || ('receipt_id' in o);
        return (hasStatus && (hasType || hasFile) && (hasPeriod || hasId));
      } catch(_) { return false; }
    };

    try {
      let f = fiber;
      for (let depth = 0; depth < 90 && f; depth++) {
        const ms = f.memoizedState;
        if (ms) {
          let hook = ms;
          let setModalOpen = null;
          let setSelectedDoc = null;

          // Recorremos hooks del componente
          for (let hop = 0; hop < 60 && hook; hop++) {
            const dispatch = hook.queue && hook.queue.dispatch;
            const st = hook.memoizedState;
            if (typeof dispatch === 'function') {
              if (!setModalOpen && typeof st === 'boolean') {
                setModalOpen = dispatch;
              }
              // En el bug, selectedDoc suele ser un objeto doc (no null), entonces lo detectamos por shape.
              if (!setSelectedDoc && looksLikeDoc(st)) {
                setSelectedDoc = dispatch;
              }
            }
            hook = hook.next;
          }

          if (typeof setSelectedDoc === 'function') {
            return { setModalOpen: (typeof setModalOpen === 'function' ? setModalOpen : null), setSelectedDoc };
          }
        }
        f = f.return;
      }
    } catch(_) {}
    return null;
  }

  function __rpFindEmployeeDispatchersSafe(){
    const bases = [];
    try { const r = document.getElementById('root'); if (r) bases.push(r); } catch(_) {}
    try { const m = document.querySelector('main'); if (m) bases.push(m); } catch(_) {}
    bases.push(document.body);

    for (const base of bases) {
      if (!base) continue;
      let node = base;
      let walker = null;
      try { walker = document.createTreeWalker(base, NodeFilter.SHOW_ELEMENT); } catch(_) { walker = null; }
      let checked = 0;
      while (node && checked < 1800) {
        checked++;
        try {
          const fk = Object.keys(node).find(k => k.startsWith('__reactFiber'));
          if (fk) {
            const res = __rpTryGetDispatchersFromFiber(node[fk]);
            if (res) return res;
          }
        } catch(_) {}
        node = walker ? walker.nextNode() : null;
      }
    }
    return null;
  }

  function __rpRestoreDocsListOnce(){
    // Preferimos los setters reales del componente Empleado (zh):
    // setSignOpen(false) y setSelectedDoc(null). Esto evita quedar atrapado en vista detalle.
    try {
      const setters = __rpFindEmployeeSettersSafe(null);
      if (setters) {
        try { if (typeof setters.setSignOpen === 'function') setters.setSignOpen(false); } catch(_) {}
        try { if (typeof setters.setSelectedDoc === 'function') setters.setSelectedDoc(null); } catch(_) {}
        return;
      }
    } catch(_) {}

    // Fallback: dispatchers guardados al clickear "Firmar" (si existen)
    let setModalOpen = (typeof window._rpSetModalOpen === 'function') ? window._rpSetModalOpen : null;
    let setSelectedDoc = (typeof window._rpSetSelectedDoc === 'function') ? window._rpSetSelectedDoc : null;

    if (!setModalOpen || !setSelectedDoc) {
      const found = __rpFindEmployeeDispatchersSafe();
      if (found) {
        if (!setModalOpen) setModalOpen = found.setModalOpen;
        if (!setSelectedDoc) setSelectedDoc = found.setSelectedDoc;
      }
    }

    try { if (typeof setModalOpen === 'function') setModalOpen(false); } catch(_) {}
    try { if (typeof setSelectedDoc === 'function') setSelectedDoc(null); } catch(_) {}
  }


  function __rpPostSignRestoreDocsList(){
    // Reintentos: React a veces vuelve a setear selectedDoc luego de la respuesta OK
    const started = Date.now();
    let tries = 0;
    const timer = setInterval(() => {
      tries++;
      __rpRestoreDocsListOnce();
      if (!__rpNeedsDocsListRestore()) {
        clearInterval(timer);
      } else if (Date.now() - started > 8000 || tries > 40) {
        clearInterval(timer);
        // No navegamos ni recargamos. Solo dejamos un botón de recuperación persistente.
        try { __rpShowRecoverButton(); } catch(_) {}
      }
    }, 200);

    // Watcher corto por si vuelve a romperse un instante después
    try {
      const obs = new MutationObserver(() => {
        if (__rpNeedsDocsListRestore()) __rpRestoreDocsListOnce();
      });
      obs.observe(document.body, { childList: true, subtree: true });
      setTimeout(() => { try { obs.disconnect(); } catch(_) {} }, 5500);
    } catch(_) {}
  }

  function __rpRestorePreModalRoute(){
    try {
      const url = window._rpPreModalUrl;
      if (!url) return;
      const st = window._rpPreModalState || window.history.state || null;
      window.history.replaceState(st, '', url);
      try { window.dispatchEvent(new PopStateEvent('popstate', { state: st })); } catch(_) {
        try { window.dispatchEvent(new PopStateEvent('popstate')); } catch(__){}
      }
    } catch(_) {}
  }

  function __rpShowRecoverButton(){
    try {
      if (!__rpNeedsDocsListRestore()) return;
      if (document.getElementById('rp-recover-docs-btn')) return;
      const b = document.createElement('button');
      b.id = 'rp-recover-docs-btn';
      b.type = 'button';
      b.textContent = '↩ Volver a Mis Documentos';
      b.style.cssText = 'position:fixed;bottom:18px;left:18px;z-index:999999;padding:10px 14px;border-radius:999px;border:1px solid rgba(15,23,42,.2);background:#fff;font-weight:900;font-size:12px;cursor:pointer;box-shadow:0 10px 26px rgba(2,6,23,.15);';
      b.onclick = () => {
        try { __rpRestoreDocsListOnce(); } catch(_){}
        let n=0; const t=setInterval(()=>{ n++; try{ __rpRestoreDocsListOnce(); }catch(_){ }
          if(!__rpNeedsDocsListRestore()||n>60) { clearInterval(t); try{ b.remove(); }catch(_){} }
        }, 180);
      };
      document.body.appendChild(b);
      setTimeout(()=>{ try{ if(!__rpNeedsDocsListRestore()) b.remove(); }catch(_){} }, 60000);
    } catch(_) {}
  }

  // ────────────────────────────────────────────────────────────────────────────

  // - React no re-renderiza la lista de documentos automáticamente al firmar.
  // - Solución: re-fetch get_documents, actualizar cache y parchear la card en DOM.
  // ─────────────────────────────────────────────────────────────────────────

  // ─── FIX: Bloquear navegación interna de React post-firma ──────────────────
  // React tiene handlers propios que, al recibir respuesta OK de sign, navegan
  // a una vista de detalle del documento. Interceptamos pushState/replaceState
  // temporalmente para impedirlo, y usamos MutationObserver para recuperar la
  // lista si React logra cambiar el DOM de todos modos.
  let _rpNavBlockTimer = null;
  // (funciones de navegación eliminadas — reemplazadas por _rpCloseModalViaFiber)

  async function _refreshDocsAndPatchCard(uid, signedDocId) {
    if (!uid) return;
    // Reintentar: a veces el hosting tarda en persistir signed_file_path
    const maxTries = 10;
    for (let i = 0; i < maxTries; i++) {
      try {
        const r = await fetch(API + '?action=get_documents&user_id=' + encodeURIComponent(uid) + '&_=' + Date.now(), { cache: 'no-store' });
        const d = await r.json();
        if (d && d.ok && Array.isArray(d.data)) {
          _docCacheMap[uid] = d.data;
          let patched = false;

          if (signedDocId) {
            const doc = d.data.find(x => String(x.id) === String(signedDocId));
            if (doc && doc.signed_file_path) { _forceMarkCardSigned(doc); patched = true; }
          } else {
            d.data
              .filter(x => x && x.signed_file_path)
              .slice(0, 12)
              .forEach(x => { _forceMarkCardSigned(x); patched = true; });
          }

          setTimeout(() => _injectDocViewButtons(uid), 250);
          if (patched) return;
        }
      } catch (e) {
        console.warn('[RP] postSign refresh falló:', e);
      }
      await new Promise(r => setTimeout(r, 300));
    }
  }

  function _forceMarkCardSigned(doc) {
    try {
      const typeLow = String(doc.type || doc.doc_type || '').toLowerCase();
      const period = String(doc.period || '').trim();
      if (!typeLow || !period) return;

      // Buscar la card más específica (evitar ancestros)
      let target = null;

      // 1) Si la card ya fue indexada por el inyector, usar match directo por ID
      try {
        const direct = document.querySelector('[data-rp-doc-id="' + String(doc.id) + '"]');
        if (direct) target = direct;
      } catch (_) {}

      if (!target) {
        const periodRe = /\d{4}-\d{2}/;
        const nodes = Array.from(document.querySelectorAll('div,li,article'));

        for (const el of nodes) {
        const t = (el.innerText || '').trim();
        if (t.length < 5 || t.length > 350) continue;
        const tl = t.toLowerCase();
        if (!periodRe.test(t) || !tl.includes(period.toLowerCase()) || !tl.includes(typeLow)) continue;

        const hasMatchingChild = Array.from(el.querySelectorAll('div,li,article')).some(child => {
          const ct = (child.innerText || '').trim();
          if (ct.length < 5 || ct.length > 350) return false;
          const ctl = ct.toLowerCase();
          return periodRe.test(ct) && ctl.includes(period.toLowerCase()) && ctl.includes(typeLow);
        });
        if (hasMatchingChild) continue;

        // Preferir card que todavía dice pendiente o que tiene botón firmar
        const hasFirmarBtn = Array.from(el.querySelectorAll('button')).some(b => (pickText(b) || '').toLowerCase().includes('firmar'));
        const saysPend = tl.includes('pendiente');
        target = el;
          if (hasFirmarBtn || saysPend) break;
        }
      }

      if (!target) return;

      // Evitar trabajo si ya está visualmente firmado
      const already = ((target.innerText || '').toLowerCase().includes('ver firmado') || (target.innerText || '').toLowerCase().includes('estado: firmado'));
      if (already) return;

      target.dataset.rpSignedPatched = '1';

      const origUrl = '/uploads/documents/' + doc.file_path;
      const signedUrl = doc.signed_file_path ? '/uploads/documents/' + doc.signed_file_path : null;
      const label = ((doc.doc_type || doc.type || 'Documento').toUpperCase() + ' ' + (doc.period || '')).trim();

      // Actualizar textos de estado — sólo TEXT NODES para no destruir hijos React
      try {
        const _walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT, null, false);
        let _node;
        while ((_node = _walker.nextNode())) {
          const tx = (_node.textContent || '').trim();
          if (!tx) continue;
          if (/estado\s*:/i.test(tx)) {
            _node.textContent = _node.textContent.replace(/estado\s*:\s*\S+/gi, 'Estado: FIRMADO');
          } else if (/^pendiente$/i.test(tx)) {
            _node.textContent = 'FIRMADO';
          }
        }
      } catch (_) {}

      // Ocultar botón "Firmar" si existe
      try {
        Array.from(target.querySelectorAll('button,a')).forEach(b => {
          const bt = (pickText(b) || '').toLowerCase();
          if (bt.includes('firmar')) {
            b.style.display = 'none';
          }
        });
      } catch (_) {}

      // Re-etiquetar "Ver Documento" → "Ver Firmado" y agregar "Ver Original"
      try {
        const btns = Array.from(target.querySelectorAll('button,a'));
        const btnVerDoc = btns.find(b => {
          const bt = (pickText(b) || '').toLowerCase();
          return bt.includes('ver') && bt.includes('document');
        });

        if (btnVerDoc && signedUrl) {
          btnVerDoc.textContent = '✅ Ver Firmado';
          btnVerDoc.style.background = '#065f46';
          btnVerDoc.style.color = '#fff';
          btnVerDoc.style.border = 'none';
          btnVerDoc.onclick = (e) => { e.stopPropagation(); openDocViewer(origUrl, signedUrl, label); };
        }

        // Evitar duplicar
        const alreadyOrig = btns.some(b => (pickText(b) || '').toLowerCase().includes('original'));
        if (!alreadyOrig) {
          const btnOrig = document.createElement('button');
          btnOrig.textContent = '📄 Ver Original';
          btnOrig.style.cssText = (btnVerDoc && btnVerDoc.getAttribute('style'))
            ? btnVerDoc.getAttribute('style').replace('#065f46', '#f8fafc')
            : 'padding:6px 12px;border-radius:8px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:800;font-size:11px;color:#334155;cursor:pointer;';
          btnOrig.style.background = '#f8fafc';
          btnOrig.style.color = '#334155';
          btnOrig.style.border = '1px solid #cbd5e1';
          btnOrig.onclick = (e) => { e.stopPropagation(); openDocViewer(origUrl, signedUrl, label, 'orig'); };

          // Insertar cerca del botón ver
          if (btnVerDoc && btnVerDoc.parentElement) {
            btnVerDoc.parentElement.insertBefore(btnOrig, btnVerDoc.nextSibling);
          } else {
            target.appendChild(btnOrig);
          }
        }
      } catch (_) {}

      // Evitar que el inyector duplique botones en esta card
      try { target.dataset.rpDocInj = '1'; } catch (_) {}
    } catch (e) {
      console.warn('[RP] no se pudo parchear card firmada:', e);
    }
  }

  let _empDocViewerPatched = false;
  function patchEmployeeSignedDocViewer(user) {
    if (_empDocViewerPatched) return;
    _empDocViewerPatched = true;
    _interceptDocFetch();
    _injectDocViewButtons(user.id);

    // Exponer refresh soft para que el flujo de firma pueda actualizar la card sin recargar la SPA
    window.__rp_postSignRefresh = (payload = {}) => {
      const uid = payload.userId || user.id;
      const did = payload.docId || null;
      _refreshDocsAndPatchCard(uid, did);
    };
    if (!window._rpPostSignEvtBound) {
      window._rpPostSignEvtBound = true;
      document.addEventListener('rp:doc-signed', (e) => {
        const uid = e?.detail?.userId;
        if (uid) _refreshDocsAndPatchCard(uid, e?.detail?.docId || null);
      });
    }

    const observer = new MutationObserver(() => {
      clearTimeout(observer._t);
      observer._t = setTimeout(() => _injectDocViewButtons(user.id), 400);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // FEATURE: Admin/RRHH/SuperAdmin puede ver documentos firmados de empleados
  // ─────────────────────────────────────────────────────────────────────────
  let _adminDocViewerPatched = false;
  function patchAdminSignedDocViewer(user) {
    if (_adminDocViewerPatched) return;
    _adminDocViewerPatched = true;
    _interceptDocFetch(); // Interceptar fetch para capturar docs de cualquier empleado
    _injectDocViewButtons(user.id);
    const observer = new MutationObserver(() => {
      clearTimeout(observer._t);
      observer._t = setTimeout(async () => {
        // Detectar si hay paneles con data-user-id (inyectados por supervise.php etc.)
        document.querySelectorAll('[data-user-id],[data-uid]').forEach(panel => {
          const uid = panel.dataset.userId || panel.dataset.uid;
          if (uid) _injectDocViewButtons(uid);
        });
        _injectDocViewButtons(user.id);
      }, 500);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }


  function tick() {
    const u = getLSUser();
    patchSuperAdminRRHHModalCUIL();
    patchLandingCheckmarks(); // Feature 1: always
    fixLandingTextColors();   // Fix: white text on light bg
    patchPasswordFields();    // Fix: password eye toggle
    normalizeCategoryLabels();
    fixOldPasswordHintText(); // Fix: safety override old "mismo DNI" text
    patchFirstLoginPrompt();  // Fix: mask password prompts
    if (!u) return;
    const r = roleLower(u);

    // RRHH: botón para ver el panel en modo empleado + etiquetas de rol
    injectModoEmpleadoButton(u);
    injectCompanySwitcher(u); // Multi-empresa: selector de empresa en header
    normalizeRoleLabels(u);
    const hdgs = Array.from(document.querySelectorAll('h1,h2,h3')).map(pickText);
    const isLand = Array.from(document.querySelectorAll('button,a')).some(b => pickText(b)==='ingresar' && !Array.from(document.querySelectorAll('button')).some(x => pickText(x)==='salir'));
    const isLogin = hdgs.some(t => t.includes('acceso seguro'));

    // Si venimos de un cambio de empresa (sessionStorage flag), no cortamos en landing:
    // la app React puede mostrar el landing mientras rehidrata la sesión.
    // Esperamos un poco más hasta que aparezca el dashboard.
    const isCompanySwitch = (() => { try { return sessionStorage.getItem('rp_company_switch') === '1'; } catch(e) { return false; } })();
    if (isCompanySwitch && (isLand || isLogin)) {
      // Si la URL cambió o el dashboard ya cargó, limpiar el flag
      const hasDashboard = Array.from(document.querySelectorAll('button')).some(b => pickText(b)==='salir' || pickText(b)==='cerrar sesion');
      if (hasDashboard) {
        try { sessionStorage.removeItem('rp_company_switch'); } catch(e) {}
      }
      // Mientras tanto, NO cortamos — seguimos ejecutando el resto de tick()
    } else if (isLand || isLogin) {
      return;
    }

    if (r==='empleado') patchEmployeeSignModal();
    if (r==='empleado') patchEmployeeSignedDocViewer(u);
    if (r==='empleado') patchCertificateStatusLabels(); // Fix: cert pending labels for employees
    if (['admin','rrhh','superadmin'].includes(r)) { injectRecibosTab(); injectMiCuenta(); patchUploadFeedback(); ensureSigSideUI(); maybeRefreshNominaOnce(); patchAdminSignedDocViewer(u); }
    if (r==='admin'||r==='rrhh') injectCreateRrhh();
    if (['admin','rrhh','superadmin'].includes(r)) { patchRequestsCerts(); patchCertificateStatusLabels(); setTimeout(patchRequestsCerts, 400); }
    if (r === 'superadmin') {
      // Pre-cargar cache de usuarios RRHH para que el botón 🏢 pueda resolver IDs por nombre
      _loadRRHHUsersCache();
      patchRRHHListWithCompanyBtn();
    }
    if (r==='superadmin') { injectMonthlyCounters(); watchTenantModals(); patchTenantEditButtons(); loadTenantCuits().then(patchTenantTableCuit); }
  }


  // ══════════════════════════════════════════════════════════════════════════════
  // PATCH: Campo CUIT en modales de empresa (Nueva Empresa / Editar Empresa)
  // ══════════════════════════════════════════════════════════════════════════════

  // Formatea CUIT: "20394861234" → "20-39486123-4"
  function formatCuit(v) {
    const d = v.replace(/\D/g, '').slice(0, 11);
    if (d.length <= 2) return d;
    if (d.length <= 10) return d.slice(0,2) + '-' + d.slice(2);
    return d.slice(0,2) + '-' + d.slice(2,10) + '-' + d.slice(10,11);
  }

  function injectCuitIntoTenantModal(modal) {
    // Evitar doble inyección
    if (modal.querySelector('[data-rp-cuit-field]')) return;

    // Buscar el input de nombre de empresa
    const nameInput = modal.querySelector('input[placeholder*="Ej:"], input[placeholder*="empresa"], input[placeholder*="CLUB"]');
    if (!nameInput) return;

    // Buscar el card interno del modal (div blanco) — NO el overlay
    // Estrategia: subir desde el input buscando el div que es hijo directo del flex-center
    // El modal card es: div.relative.bg-white dentro de div.fixed.inset-0.flex
    const modalCard = (function() {
      // Buscar el contenedor blanco real del modal
      let el = nameInput.parentElement;
      while (el && el !== document.body) {
        // El card tiene bg-white y es hijo directo del overlay flex
        if (el.classList.contains('bg-white') || el.style.background === 'white' ||
            (el.parentElement && el.parentElement.classList && 
             Array.from(el.parentElement.classList).some(c => c.includes('fixed')))) {
          return el;
        }
        el = el.parentElement;
      }
      return null;
    })();

    if (!modalCard) return;

    // Leer CUIT existente si hay data attr
    const existingCuit = modal.getAttribute('data-rp-existing-cuit') || '';

    const cuitWrapper = document.createElement('div');
    cuitWrapper.style.cssText = 'margin-top:16px;';
    cuitWrapper.innerHTML = `
      <label data-rp-cuit-field style="display:block;font-size:10px;font-weight:900;color:#94a3b8;text-transform:uppercase;letter-spacing:.1em;margin-bottom:8px;">
        CUIT del Empleador <span style="color:#ef4444">*</span>
      </label>
      <input
        id="rp-tenant-cuit-input"
        data-rp-cuit-field
        type="text"
        inputmode="numeric"
        maxlength="13"
        placeholder="Ej: 30-12345678-9"
        value="${existingCuit}"
        style="width:100%;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:16px;font-weight:700;font-size:14px;outline:none;box-sizing:border-box;"
      />
      <div id="rp-cuit-hint" style="font-size:11px;color:#94a3b8;margin-top:4px;">
        11 dígitos. Lo encontrás en el comprobante de inscripción en AFIP/ARCA.
      </div>
    `;

    const cuitInput = cuitWrapper.querySelector('#rp-tenant-cuit-input');
    cuitInput.addEventListener('input', function() {
      this.value = formatCuit(this.value);
    });

    // Insertar DENTRO del card, después del input de nombre
    // Buscar los botones (Cancelar/Guardar) dentro del card para insertar antes
    const btnsDiv = Array.from(modalCard.querySelectorAll('div')).find(function(d) {
      return d.children.length >= 2 &&
             Array.from(d.children).some(c => c.tagName === 'BUTTON' && /cancelar/i.test(c.textContent));
    });

    if (btnsDiv) {
      modalCard.insertBefore(cuitWrapper, btnsDiv);
    } else {
      // Fallback: insertar al final del card
      modalCard.appendChild(cuitWrapper);
    }
  }

  // Observer dedicado para modales de empresa con reintentos
  // (React puede renderizar el contenido del modal asincrónicamente)
  function tryInjectCuitInModals() {
    document.querySelectorAll('[class*="fixed"][class*="inset"]').forEach(function(modal) {
      const title = modal.querySelector('h2');
      if (!title) return;
      const txt = title.textContent.toLowerCase();
      if (!txt.includes('empresa')) return;
      injectCuitIntoTenantModal(modal);
    });
  }

  let _tenantModalObs = null;
  function watchTenantModals() {
    if (_tenantModalObs) return;
    _tenantModalObs = new MutationObserver(function(mutations) {
      // Cuando el DOM cambia, intentar inyectar inmediatamente y con delays
      // para cubrir el caso donde React renderiza el input asincrónicamente
      tryInjectCuitInModals();
      setTimeout(tryInjectCuitInModals, 100);
      setTimeout(tryInjectCuitInModals, 300);
      setTimeout(tryInjectCuitInModals, 600);
    });
    _tenantModalObs.observe(document.body, { childList: true, subtree: true });
  }

  // Interceptar create_tenant y update_tenant para incluir CUIT
  (function patchTenantFetch() {
    const _origFetch = window.fetch;
    window.fetch = async function(url, opts) {
      const urlStr = (typeof url === 'string' ? url : (url.url || '')).toString();
      if ((urlStr.includes('create_tenant') || urlStr.includes('update_tenant')) && opts && opts.body) {
        let body;
        try { body = JSON.parse(opts.body); } catch(e) { body = null; }
        if (body !== null) {
          // Buscar el input de CUIT inyectado
          const cuitInput = document.getElementById('rp-tenant-cuit-input');
          if (cuitInput) {
            const rawCuit = cuitInput.value.replace(/\D/g, '');
            if (rawCuit !== '' && rawCuit.length !== 11) {
              alert('⚠️ El CUIT debe tener 11 dígitos. Revisá el campo CUIT del Empleador.');
              return new Response(JSON.stringify({ ok: false, message: 'CUIT inválido' }), {
                status: 200, headers: { 'Content-Type': 'application/json' }
              });
            }
            body.cuit = rawCuit;
            opts = Object.assign({}, opts, { body: JSON.stringify(body) });
          }
        }
      }
      return _origFetch.call(this, url, opts);
    };
  })();

  // Cuando se abre modal de EDITAR empresa, precargar el CUIT existente
  // Interceptamos los datos que pasan al modal desde la tabla de tenants
  function patchTenantEditButtons() {
    document.querySelectorAll('button').forEach(function(btn) {
      if (btn.getAttribute('data-rp-cuit-patched')) return;
      const txt = (btn.textContent || '').trim().toLowerCase();
      if (txt !== 'editar') return;
      const row = btn.closest('tr');
      if (!row) return;
      btn.setAttribute('data-rp-cuit-patched', '1');
      btn.addEventListener('click', function() {
        // Buscar el CUIT desde el atributo data o desde la celda CUIT inyectada en la tabla
        const cuitData = btn.getAttribute('data-tenant-cuit')
          || row.querySelector('[data-rp-cuit-label]')?.getAttribute('data-cuit-raw')
          || '';
        if (!cuitData) return;
        // Reintentos para cubrir el renderizado asincrónico de React
        [200, 400, 700, 1100].forEach(function(delay) {
          setTimeout(function() {
            const input = document.getElementById('rp-tenant-cuit-input');
            if (input && !input.value && cuitData) input.value = formatCuit(cuitData);
          }, delay);
        });
      });
    });
  }

  // Mostrar CUIT en la tabla de empresas (junto al nombre)
  // Cache de CUITs por nombre de empresa (llenado desde get_tenants)
  const _rpTenantCuitMap = {};

  // Cache de IDs por nombre (Supervisar)
  const _rpTenantIdByName = {};

  function loadTenantCuits() {
    if (Object.keys(_rpTenantCuitMap).length > 0) return Promise.resolve();
    return fetch('/api.php?action=get_tenants')
      .then(r => r.json())
      .then(d => {
        if (d.ok && d.data) {
          d.data.forEach(function(t) {
            if (t.cuit) _rpTenantCuitMap[t.name] = t.cuit;
            if (t.cuit) _rpTenantCuitMap[t.id]   = t.cuit;
            if (t.name && t.id != null) _rpTenantIdByName[t.name] = t.id;
          });
        }
      }).catch(function(){});
  }

  function patchTenantTableCuit() {
    document.querySelectorAll('tr').forEach(function(row) {
      if (row.getAttribute('data-rp-cuit-shown')) return;
      const tds = row.querySelectorAll('td');
      if (tds.length < 3) return;
      // Detectar si es fila de tenant (tiene botón "Supervisar")
      const hasSupervisar = Array.from(row.querySelectorAll('button')).some(b => b.textContent.includes('Supervisar'));
      if (!hasSupervisar) return;
      row.setAttribute('data-rp-cuit-shown', '1');

      const firstTd = tds[0];
      if (firstTd.querySelector('[data-rp-cuit-label]')) return;

      const nameDiv = firstTd.querySelector('.font-bold, div');
      const tenantName = (nameDiv ? nameDiv.textContent : firstTd.textContent).trim();
      const cuitRaw = _rpTenantCuitMap[tenantName] || '';

      const cuitLabel = document.createElement('div');
      cuitLabel.setAttribute('data-rp-cuit-label', '1');
      cuitLabel.setAttribute('data-cuit-raw', cuitRaw);
      cuitLabel.style.cssText = 'font-size:10px;color:#94a3b8;font-family:monospace;margin-top:2px;';
      cuitLabel.textContent = cuitRaw ? formatCuit(cuitRaw) : '—';
      firstTd.appendChild(cuitLabel);

      // Also patch the Editar button of this row with cuit data
      row.querySelectorAll('button').forEach(function(btn) {
        if ((btn.textContent||'').trim().toLowerCase() === 'editar' && cuitRaw) {
          btn.setAttribute('data-tenant-cuit', cuitRaw);
        }
      });
    });
  }

  

  // Capturar tenant activo al hacer click en "Supervisar" (SuperAdmin)
  if (!window.__rp_supervisar_capture) {
    window.__rp_supervisar_capture = true;
    document.addEventListener('click', function(ev) {
      const btn = ev.target && ev.target.closest ? ev.target.closest('button') : null;
      if (!btn) return;
      const t = (btn.textContent || '');
      if (t.indexOf('Supervisar') === -1) return;
      const row = btn.closest('tr');
      if (!row) return;
      const firstTd = row.querySelector('td');
      if (!firstTd) return;
      const nameDiv = firstTd.querySelector('.font-bold, div');
      const tenantName = (nameDiv ? nameDiv.textContent : firstTd.textContent).trim();
      if (!tenantName) return;
      loadTenantCuits().then(function() {
        const tid = _rpTenantIdByName[tenantName] || null;
        if (tid) {
          try {
            localStorage.setItem('rp_active_tenant_id', String(tid));
            localStorage.setItem('rp_active_tenant_name', String(tenantName));
          } catch (e) {}
          console.log('[RP] Tenant activo capturado por Supervisar:', tid, tenantName);
        }
      });
    }, true);
  }
// ── Mostrar aviso de CUIT mismatch de forma clara ──────────────────────────
  function __rp_showCuitMismatchAlert(message) {
    // Crear modal de error
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:rgba(15,23,42,.6);backdrop-filter:blur(4px);';
    overlay.innerHTML = `
      <div style="background:#fff;border-radius:28px;padding:40px;max-width:480px;width:90%;box-shadow:0 32px 64px rgba(0,0,0,.12);text-align:center;">
        <div style="width:64px;height:64px;background:#fef2f2;border-radius:50%;display:flex;align-items:center;justify-content:center;margin:0 auto 20px;font-size:28px;">⚠️</div>
        <h3 style="font-size:18px;font-weight:900;color:#0f172a;margin:0 0 12px;text-transform:uppercase;letter-spacing:.03em;">
          CUIT no coincide
        </h3>
        <p style="color:#64748b;font-size:14px;font-weight:600;line-height:1.6;margin:0 0 24px;">${message}</p>
        <button id="rp-cuit-alert-ok"
          style="background:#0f172a;color:#fff;border:none;padding:14px 32px;border-radius:14px;font-weight:900;font-size:12px;text-transform:uppercase;letter-spacing:.1em;cursor:pointer;">
          Entendido
        </button>
      </div>
    `;
    document.body.appendChild(overlay);
    overlay.querySelector('#rp-cuit-alert-ok').addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  }
  window.__rp_showCuitMismatchAlert = __rp_showCuitMismatchAlert;


  const obs = new MutationObserver(() => { clearTimeout(obs._t); obs._t = setTimeout(tick, 300); });
  function boot() {
    // ── Inyectar CSS global para fixes de UI ────────────────────────────────
    if (!document.getElementById('rp-global-fixes-css')) {
      const style = document.createElement('style');
      style.id = 'rp-global-fixes-css';
      style.textContent = `
        /* Fix: columna EMPLEADO no recorta el nombre - min-width y overflow visible */
        table td:first-child,
        table td:nth-child(1) {
          min-width: 140px !important;
          overflow: visible !important;
          text-overflow: unset !important;
          white-space: nowrap !important;
          padding-left: 8px !important;
        }
        table td:first-child > *,
        table td:nth-child(1) > * {
          overflow: visible !important;
          text-overflow: unset !important;
          white-space: nowrap !important;
          min-width: 0 !important;
        }
        /* Fix: nombre del empleado dentro de la celda no debe clipear por la izquierda */
        table td:first-child > div > *:first-child,
        table td:nth-child(1) > div > *:first-child {
          display: block !important;
          overflow: visible !important;
        }
      `;
      document.head.appendChild(style);
    }
    obs.observe(document.body, { childList:true, subtree:true }); setInterval(tick, 2000); tick();
    // Fix periódico para nombre truncado — aplica inline styles directamente
    setInterval(() => {
      document.querySelectorAll('table tbody tr td:first-child').forEach(td => {
        td.style.setProperty('overflow', 'visible', 'important');
        td.style.setProperty('text-overflow', 'unset', 'important');
        td.style.setProperty('white-space', 'normal', 'important');
        td.style.setProperty('min-width', '110px', 'important');
        td.style.setProperty('max-width', 'none', 'important');
        // Fix hijos con clase truncate (Tailwind)
        td.querySelectorAll('.truncate, [class*="truncate"]').forEach(el => {
          el.style.setProperty('overflow', 'visible', 'important');
          el.style.setProperty('text-overflow', 'unset', 'important');
          el.style.setProperty('white-space', 'normal', 'important');
        });
      });
    }, 800);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else setTimeout(boot, 500);
})();
