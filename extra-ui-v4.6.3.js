(() => {
  'use strict';

  // Modal de contraseÃ±a global (evita prompt visible)
  if (typeof window.__rpAskPassword !== 'function') {
    window.__rpAskPassword = (titleText) => new Promise((resolve) => {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:999999;';
      wrap.innerHTML = `
        <div style="width:min(420px,92vw);background:#fff;border-radius:16px;box-shadow:0 20px 60px rgba(0,0,0,.25);padding:16px 16px 14px;">
          <div style="font-weight:900;font-size:16px;color:#0f172a;margin-bottom:10px;">${titleText || 'ConfirmÃ¡ tu contraseÃ±a'}</div>
          <div style="display:flex;gap:8px;align-items:center;">
            <input id="rpPwd" type="password" autocomplete="current-password" style="flex:1;padding:10px 12px;border:1px solid #e5e7eb;border-radius:12px;font-size:14px;outline:none;" placeholder="ContraseÃ±a" />
            <button id="rpEye" type="button" style="padding:10px 12px;border:1px solid #e5e7eb;border-radius:12px;background:#f8fafc;font-weight:900;cursor:pointer;">ðŸ‘</button>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;">
            <button id="rpCancel" type="button" style="padding:9px 14px;border-radius:12px;border:1px solid #e5e7eb;background:#fff;font-weight:800;cursor:pointer;">Cancelar</button>
            <button id="rpOk" type="button" style="padding:9px 14px;border-radius:12px;border:none;background:#0f172a;color:#fff;font-weight:900;cursor:pointer;">Aceptar</button>
          </div>
        </div>
      `;
      document.body.appendChild(wrap);
      const inp = wrap.querySelector('#rpPwd');
      const eye = wrap.querySelector('#rpEye');
      const ok  = wrap.querySelector('#rpOk');
      const cancel = wrap.querySelector('#rpCancel');
      const cleanup = (val) => { wrap.remove(); resolve(val); };
      eye.addEventListener('click', () => {
        inp.type = inp.type === 'password' ? 'text' : 'password';
        eye.textContent = inp.type === 'password' ? 'ðŸ‘' : 'ðŸ™ˆ';
      });
      cancel.addEventListener('click', () => cleanup(''));
      ok.addEventListener('click', () => cleanup(inp.value || ''));
      wrap.addEventListener('click', (e) => { if (e.target === wrap) cleanup(''); });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok.click(); });
      setTimeout(() => inp.focus(), 30);
    });
  }

  // ------------------------------------------------------------
  // RecibosPlus - UI helpers
  // Convertir inputs de contraseÃ±a visibles (type=text) a password + ojito
  function enhancePasswordInputs() {
    const candidates = Array.from(document.querySelectorAll('input'))
      .filter(inp => {
        const t = (inp.getAttribute('type') || '').toLowerCase();
        if (t !== 'text' && t !== 'password') return false;
        const key = ((inp.name || '') + ' ' + (inp.id || '') + ' ' + (inp.placeholder || '')).toLowerCase();
        return key.includes('password') || key.includes('contraseÃ±a') || key.includes('contrasena');
      });
    for (const inp of candidates) {
      // ya tiene toggle?
      if (inp.dataset.rpEyeApplied === '1') continue;
      inp.dataset.rpEyeApplied = '1';
      inp.setAttribute('type', 'password');
      // wrapper
      const parent = inp.parentElement;
      if (!parent) continue;
      // Evitar duplicar si ya hay un botÃ³n pegado
      if (parent.querySelector('.rp-eye-btn')) continue;
      // Si el input es full-width, usamos position relative
      if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rp-eye-btn';
      btn.textContent = 'ðŸ‘';
      btn.style.cssText = 'position:absolute;right:10px;top:50%;transform:translateY(-50%);border:1px solid #e5e7eb;background:#f8fafc;border-radius:10px;padding:6px 8px;font-weight:900;cursor:pointer;';
      btn.addEventListener('click', () => {
        inp.type = inp.type === 'password' ? 'text' : 'password';
        btn.textContent = inp.type === 'password' ? 'ðŸ‘' : 'ðŸ™ˆ';
      });
      parent.appendChild(btn);
      // agregar padding-right para que no se pise
      const pr = parseInt(getComputedStyle(inp).paddingRight || '0', 10);
      if (pr < 52) inp.style.paddingRight = '52px';
    }
  }

  function initPasswordEnhancer(){
    enhancePasswordInputs();
    // Re-aplicar en UIs dinÃ¡micas (modales/overlays/SPA)
    try{
      const moPw = new MutationObserver((mutations)=>{
        for(const m of mutations){
          if(m.addedNodes && m.addedNodes.length){
            enhancePasswordInputs();
            break;
          }
        }
      });
      moPw.observe(document.documentElement, { childList: true, subtree: true });
    }catch(e){}
    // Safety-net por si algunos inputs aparecen tarde
    setTimeout(enhancePasswordInputs, 800);
    setTimeout(enhancePasswordInputs, 2500);
  }

  document.addEventListener('DOMContentLoaded', initPasswordEnhancer);

  // v4.6.4 - ACTUALIZADO
  // - Guarda sesiÃ³n en localStorage (rp_user) al loguear
  // - Agrega acceso a "Carga masiva" (RRHH/SuperAdmin) - ESTILO VERDE/EXCEL
  // - Evita que "Vacaciones y Licencias" saque del sistema: abre en overlay/iframe
  // - Botones "Gestionar" en nÃ³mina por empleado
  // - CorrecciÃ³n de "Solicitudes en Curso" para empleados (fix detecciÃ³n de box)
  // - Fix color violeta en "Subir documentos"
  // ------------------------------------------------------------

  console.log('âœ… RecibosPlus extra-ui-v4.6.4 cargado correctamente');

  const LS_KEY_USER = 'rp_user';

  // --- Utils
  function safeJsonParse(s) {
    try { return JSON.parse(s); } catch { return null; }
  }

  function getLSUser() {
    return safeJsonParse(localStorage.getItem(LS_KEY_USER) || 'null');
  }

  function setLSUser(u) {
    try {
      if (!u) {
        localStorage.removeItem(LS_KEY_USER);
      } else {
        // NormalizaciÃ³n histÃ³rica: RRHH se llegÃ³ a guardar como 'admin'.
        // Si tiene tenant_id, lo tratamos como RRHH para que no aparezcan permisos de admin/superadmin.
        const role = String((u && (u.role || u.rol)) || '').toLowerCase();
        const tenant = u && (u.tenant_id || u.tenantId);
        if (role === 'admin' && tenant) { u.role = 'rrhh'; }
        localStorage.setItem(LS_KEY_USER, JSON.stringify(u));
      }
    } catch { /* ignore */ }
  }

  function roleLower(u) {
    return String((u && (u.role || u.rol)) || '').toLowerCase();
  }

  // HeurÃ­stica: algunos logins no guardan rp_user. Inferimos el rol a partir
  // del texto visible del header (por ejemplo: "ROA CESAR - RRHH").
  function inferRoleFromUI() {
    try {
      const txt = normText(document.body ? document.body.innerText : '');
      if (txt.includes(' - superadmin') || txt.includes('superadmin')) return 'superadmin';
      if (txt.includes(' - rrhh') || txt.includes(' rrhh')) return 'rrhh';
      if (txt.includes(' - admin') || txt.includes(' admin')) return 'admin';
      if (txt.includes(' - empleado') || txt.includes(' empleado')) return 'empleado';
    } catch { /* ignore */ }
    return '';
  }

  // --- Hook global fetch para capturar sesiÃ³n del bundle React (Vite)
  // El front no persiste el user en localStorage (rp_user). Para que los parches
  // de "Solicitudes en curso" y overlays funcionen, interceptamos:
  // - api.php?action=login -> guarda el user devuelto
  // - cualquier llamada a api.php con tenant_id/user_id en query -> backfill
  function installFetchHook() {
    try {
      if (window.__rpFetchHookInstalled) return;
      window.__rpFetchHookInstalled = true;
      const _fetch = window.fetch;
      if (typeof _fetch !== 'function') return;

      window.fetch = async function(input, init) {
        const url = (typeof input === 'string') ? input : (input && input.url) ? input.url : '';
        const resp = await _fetch.apply(this, arguments);

        try {
          if (url && url.includes('api.php')) {
            const abs = new URL(url, window.location.origin);
            const sp = abs.searchParams;
            const action = normText(sp.get('action') || '');
            const tenant_id = sp.get('tenant_id');
            const user_id = sp.get('user_id');

            // Backfill bÃ¡sico por query params
            if (tenant_id || user_id) {
              const cur = getLSUser() || {};
              if (tenant_id) cur.tenant_id = Number(tenant_id);
              if (user_id) cur.id = Number(user_id);
              if (!cur.role) cur.role = inferRoleFromUI() || 'empleado';
              setLSUser(cur);
            }

            // Captura de login
            if (action === 'login') {
              try {
                const j = await resp.clone().json().catch(() => null);
                if (j && j.ok && j.user) setLSUser(j.user);
              } catch { /* ignore */ }
            }
          }
        } catch { /* ignore */ }

        return resp;
      };
    } catch { /* ignore */ }
  }

  function backfillUserFromPerformance() {
    try {
      const u = getLSUser();
      if (u && (u.tenant_id || u.tenantId) && (u.id || u.user_id)) return;
      if (!window.performance || !performance.getEntriesByType) return;
      const ents = performance.getEntriesByType('resource') || [];
      const hit = ents.map(e => e && e.name).find(n => n && n.includes('api.php') && n.includes('tenant_id='));
      if (!hit) return;
      const abs = new URL(hit, window.location.origin);
      const tenant_id = abs.searchParams.get('tenant_id');
      const user_id = abs.searchParams.get('user_id');
      if (!tenant_id && !user_id) return;
      const cur = getLSUser() || {};
      if (tenant_id) cur.tenant_id = Number(tenant_id);
      if (user_id) cur.id = Number(user_id);
      if (!cur.role) cur.role = inferRoleFromUI() || 'empleado';
      setLSUser(cur);
    } catch { /* ignore */ }
  }

  function canBulk(role) {
    const r = String(role || '').toLowerCase();
    return r === 'admin' || r === 'rrhh' || r === 'superadmin';
  }

  function normText(s) {
    return String(s || '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ');
  }

  function pickText(el) {
    return normText((el && (el.innerText || el.textContent)) || '');
  }

  function isLoggedLikely() {
    // Preferimos rp_user, pero tambiÃ©n detectamos un "Salir" visible
    if (getLSUser()) return true;
    const buttons = Array.from(document.querySelectorAll('button, a'));
    return buttons.some(b => pickText(b) === 'salir' || pickText(b) === 'cerrar sesion');
  }

  function isDashboardUI() {
    // Evita inyectar accesos en la home pÃºblica o en el portal de Empleado
    // cuando quedÃ³ rp_user en localStorage.
    const els = Array.from(document.querySelectorAll('button, a'));

    const isPublicHome =
      els.some(b => pickText(b) === 'ingresar') ||
      els.some(b => pickText(b) === 'soluciones') ||
      els.some(b => pickText(b) === 'caracteristicas') ||
      els.some(b => pickText(b) === 'nosotros') ||
      els.some(b => pickText(b) === 'contacto');

    if (isPublicHome) return false;

    // Si hay usuario logueado y el rol es RRHH/Admin/SuperAdmin, consideramos dashboard
    // aunque el menÃº sea solo Ã­conos (sin texto) o haya cambiado el markup del SPA.
    const u = getLSUser();
    const role = roleLower(u);

    const hs = Array.from(document.querySelectorAll('h1,h2,h3')).map(pickText);
    const isEmployeePortal = hs.some(t => t.includes('mis documentos') || t.includes('mi recibosplus')) ||
      Array.from(document.querySelectorAll('button')).some(b => pickText(b).includes('vacaciones') && pickText(b).includes('licencia'));

    if (isEmployeePortal) return false;

    if (u && ['rrhh','admin','superadmin'].includes(role)) return true;

    // Fallback (por si no hay rp_user): heurÃ­stica por textos visibles.
    const hasAdminTabs = els.some(b => {
      const t = pickText(b);
      return t === 'nomina' || t === 'nÃ³mina' || t === 'pedidos' || t === 'subida' || t === 'vacaciones y licencias';
    });
    const hasAdminHeadings = hs.some(t =>
      t.includes('nomina de empleados') ||
      t.includes('nÃ³mina de empleados') ||
      t.includes('subida categorizada') ||
      t.includes('pedidos')
    );

    return hasAdminTabs || hasAdminHeadings;
  }

  function isLoginUI() {
    // HeurÃ­stica robusta para detectar pantalla de login (evitar inyecciones de botones)
    try {
      const btns = Array.from(document.querySelectorAll('button, a')).map(pickText);
      if (btns.some(t => t === 'verificar identidad')) return true;

      const hs = Array.from(document.querySelectorAll('h1,h2,h3')).map(pickText);
      if (hs.some(t => t.includes('acceso seguro'))) return true;

      const labels = Array.from(document.querySelectorAll('label')).map(pickText);
      if (labels.some(t => t.includes('documento') && t.includes('dni')) && labels.some(t => t.includes('contrasena'))) {
        return true;
      }
    } catch { /* ignore */ }
    return false;
  }

  function hasLogoutControl() {
    try {
      const buttons = Array.from(document.querySelectorAll('button, a'));
      return buttons.some(b => {
        const t = pickText(b);
        return t === 'salir' || t === 'cerrar sesion';
      });
    } catch { return false; }
  }

  function isPublicLandingUI() {
    try {
      const els = Array.from(document.querySelectorAll('button, a'));
      return (
        els.some(b => pickText(b) === 'ingresar') &&
        (
          els.some(b => pickText(b) === 'soluciones') ||
          els.some(b => pickText(b) === 'caracteristicas') ||
          els.some(b => pickText(b) === 'nosotros') ||
          els.some(b => pickText(b) === 'contacto')
        )
      );
    } catch { return false; }
  }

  function isEmployeePortalUI() {
    try {
      const hs = Array.from(document.querySelectorAll('h1,h2,h3')).map(pickText);
      return hs.some(t => t.includes('mis documentos') || t.includes('mi recibosplus'));
    } catch { return false; }
  }

  function shouldShowEmployeeEventsUI() {
    if (!isEmployeeContext()) return false;
    if (isLoginUI()) return false;
    if (isPublicLandingUI()) return false;
    if (!isLoggedLikely()) return false;
    // Exigir seÃ±ales reales de sesiÃ³n activa para evitar "arrastre" por localStorage.
    return hasLogoutControl() || isEmployeePortalUI();
  }

  function removeFloatingButton() {
    const el = document.getElementById('rp-float-bulk');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  function removeInjectedBulk() {
    removeFloatingButton();
    const h = document.getElementById('rp-bulk-header');
    if (h && h.parentNode) h.parentNode.removeChild(h);
    const t = document.getElementById('rp-bulk-tab');
    if (t && t.parentNode) t.parentNode.removeChild(t);
  }

  // Elimina elementos repetidos en los menÃºs de navegaciÃ³n basados en su texto. Ãštil para
  // prevenir que aparezcan mÃºltiples accesos a una misma secciÃ³n (como "Carga masiva").
  function dedupeByLabel(label) {
    if (!label) return;
    const els = Array.from(document.querySelectorAll('button, a')).filter(el => {
      return pickText(el) === normText(label);
    });
    if (els.length > 1) {
      // conservamos la primera apariciÃ³n y eliminamos las demÃ¡s
      els.slice(1).forEach(el => el.parentElement && el.parentElement.removeChild(el));
    }
  }

  // En la home/panel institucional, se pidiÃ³ eliminar el texto "Dashboard Institucional"
  // (solo el texto). Lo removemos por coincidencia exacta para no afectar otros labels.
  function removeDashboardInstitucionalLabel() {
    try {
      const nodes = Array.from(document.querySelectorAll('div,span,p'));
      nodes.forEach(n => {
        const t = (n.textContent || '').trim();
        if (t === 'Dashboard Institucional') {
          n.remove();
        }
      });
    } catch { /* ignore */ }
  }

  // --- Fetch patch: guarda rp_user cuando se loguea
  (function patchFetch() {
    const originalFetch = window.fetch;
    if (typeof originalFetch !== 'function') return;
    if (window.__RP_FETCH_PATCHED__) return;
    window.__RP_FETCH_PATCHED__ = true;

    window.fetch = async function patchedFetch(input, init) {
      const url = typeof input === 'string' ? input : (input && input.url) ? input.url : '';

      // capturar tenant_id desde URL o body (para superadmin)
      let tenantIdFromCall = 0;
      try {
        const u = new URL(url, window.location.origin);
        const t = Number(u.searchParams.get('tenant_id') || 0);
        if (t) tenantIdFromCall = t;
      } catch { /* ignore */ }

      if (!tenantIdFromCall && init && init.body && typeof init.body === 'string') {
        // body JSON
        try {
          const b = JSON.parse(init.body);
          const t = Number(b.tenant_id || 0);
          if (t) tenantIdFromCall = t;
        } catch { /* ignore */ }
      }

      const res = await originalFetch(input, init);

      // si es login, guardamos el user
      if (typeof url === 'string' && url.includes('api.php') && url.includes('action=login')) {
        try {
          const clone = res.clone();
          const j = await clone.json();
          if (j && j.ok && j.user) {
            setLSUser(j.user);
          }
        } catch { /* ignore */ }
      }

      // si ya hay rp_user y es superadmin, persistimos tenant_id usado
      if (tenantIdFromCall) {
        const u = getLSUser();
        if (u && roleLower(u) === 'superadmin') {
          if (Number(u.tenant_id || 0) !== tenantIdFromCall) {
            u.tenant_id = tenantIdFromCall;
            setLSUser(u);
          }
        }
      }

      return res;
    };
  })();

  // --- Overlay (para no salir del sistema)
  function ensureOverlay() {
    let root = document.getElementById('rpOverlay');
    if (root) return root;

    root = document.createElement('div');
    root.id = 'rpOverlay';
    root.style.cssText = [
      'position:fixed',
      'inset:0',
      'background:rgba(0,0,0,0.35)',
      'display:none',
      'z-index:999999',
      'align-items:center',
      'justify-content:center',
      'padding:18px'
    ].join(';');

    const panel = document.createElement('div');
    panel.id = 'rpOverlayPanel';
    panel.style.cssText = [
      'width:min(1180px, 100%)',
      'height:min(90vh, 900px)',
      'background:#fff',
      'border-radius:18px',
      'box-shadow:0 20px 60px rgba(0,0,0,0.25)',
      'overflow:hidden',
      'display:flex',
      'flex-direction:column'
    ].join(';');

    const top = document.createElement('div');
    top.style.cssText = [
      'display:flex',
      'align-items:center',
      'justify-content:space-between',
      'padding:10px 12px',
      'border-bottom:1px solid #e5e7eb',
      'background:#fff'
    ].join(';');

    const title = document.createElement('div');
    title.id = 'rpOverlayTitle';
    title.style.cssText = 'font-family:system-ui, -apple-system, Segoe UI, Roboto, Arial; font-weight:700; color:#111827; font-size:14px;';
    title.textContent = 'RecibosPlus';

    const close = document.createElement('button');
    close.id = 'rpOverlayClose';
    close.type = 'button';
    close.textContent = 'Cerrar';
    close.style.cssText = [
      'border:1px solid #e5e7eb',
      'background:#fff',
      'color:#111827',
      'border-radius:12px',
      'padding:8px 12px',
      'font-weight:700',
      'cursor:pointer'
    ].join(';');
    close.addEventListener('click', () => {
      root.style.display = 'none';
      const iframe = document.getElementById('rpOverlayFrame');
      if (iframe) iframe.src = 'about:blank';
      document.body.style.overflow = '';
      // Siempre refrescar "Solicitudes en Curso" al cerrar el overlay
      setTimeout(() => { renderEmployeePendingInBox().catch(() => {}); }, 300);
      setTimeout(() => { updatePedidosBadge().catch(() => {}); }, 400);

      // Si venimos de una carga masiva, refrescamos la nÃ³mina sin recargar la pÃ¡gina.
      try {
        const ts = localStorage.getItem('rp_nomina_refresh');
        if (ts) {
          localStorage.removeItem('rp_nomina_refresh');
          try { window.dispatchEvent(new CustomEvent('rp_nomina_refresh', { detail: { ts } })); } catch (e) {}

          // Fallback: cambiar de pestaÃ±a y volver a NÃ³mina para forzar re-render.
          const els = Array.from(document.querySelectorAll('a,button'));
          const norm = (s) => (s || '').toString().trim().toLowerCase();
          const findContains = (t) => els.find(el => norm(el.textContent).includes(t));
          const tabNomina = findContains('nÃ³mina') || findContains('nomina');
          const tabOther = findContains('pedidos') || findContains('adelantos') || findContains('recibos');
          if (tabNomina && tabOther && tabOther !== tabNomina) {
            tabOther.click();
            setTimeout(() => { try { tabNomina.click(); } catch (e) {} }, 160);
          } else if (tabNomina) {
            try { tabNomina.click(); } catch (e) {}
          }
        }
      } catch (e) {}
    });

    top.appendChild(title);
    top.appendChild(close);

    const iframe = document.createElement('iframe');
    iframe.id = 'rpOverlayFrame';
    iframe.style.cssText = 'width:100%; height:100%; border:0;';
    iframe.setAttribute('loading', 'eager');

    panel.appendChild(top);
    panel.appendChild(iframe);
    root.appendChild(panel);

    // click fuera cierra
    root.addEventListener('click', (e) => {
      if (e.target === root) close.click();
    });

    // ESC cierra
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && root.style.display !== 'none') close.click();
    });

    // Permitir cerrar/abrir desde iframes (bulk/vacaciones/gestionar)
    window.addEventListener('message', (ev) => {
      try {
        // compat: string
        if (ev && ev.data === 'rp_overlay_close') {
          close.click();
          return;
        }
        // nuevo: objeto {type:'closeOverlay'} o {type:'openOverlay', url, title}
        if (!ev || !ev.data || typeof ev.data !== 'object') return;

        // SeÃ±al enviada desde Carga Masiva (bulk-employees.js)
        if (ev.data.type === 'rp_bulk_import_done') {
          try { localStorage.setItem('rp_nomina_refresh', String(Date.now())); } catch (e) {}
          return;
        }
        if (ev.data.type === 'closeOverlay') {
          close.click();
          return;
        }
        if (ev.data.type === 'openOverlay' && ev.data.url) {
          openOverlay(String(ev.data.url), String(ev.data.title || 'RecibosPlus'));
        }
      } catch { /* ignore */ }
    });

    document.body.appendChild(root);
    return root;
  }

  function openOverlay(url, titleText) {
    const root = ensureOverlay();
    const title = document.getElementById('rpOverlayTitle');
    const iframe = document.getElementById('rpOverlayFrame');
    if (!iframe) return;

    if (title) title.textContent = titleText || 'RecibosPlus';
    iframe.onload = () => {
      // Ocultar botones "Cerrar" duplicados dentro del iframe (si existen)
      try {
        const doc = iframe.contentDocument;
        if (!doc) return;
        const closes = Array.from(doc.querySelectorAll('button, a')).filter(b => {
          const t = (b.textContent || '').trim().toLowerCase();
          return t === 'cerrar' || t === 'close';
        });
        if (closes.length > 1) {
          // Dejamos el primero visible, ocultamos el resto
          closes.slice(1).forEach(b => { b.style.display = 'none'; });
        }
      } catch { /* ignore */ }
    };
    iframe.src = url;
    root.style.display = 'flex';
    document.body.style.overflow = 'hidden';
  }

  // --- Inject: botÃ³n en header (si existe)
  function injectHeaderButton(label, onClick) {
    const existing = Array.from(document.querySelectorAll('button, a'))
      .find(el => pickText(el) === normText(label));
    if (existing) return;

    // Buscamos el botÃ³n "Salir" para insertar antes. Si no existe (SPA/Ã­cono), usamos
    // "Mi cuenta" como ancla; si tampoco, el primer botÃ³n visible.
    const all = Array.from(document.querySelectorAll('button, a'));
    const logoutBtn = all.find(el => pickText(el) === 'salir' || pickText(el) === 'cerrar sesion');
    const myAccountBtn = all.find(el => pickText(el) === 'mi cuenta' || pickText(el) === 'perfil');
    const anchor = logoutBtn || myAccountBtn || all.find(el => (el.offsetParent !== null));
    if (!anchor || !anchor.parentElement) return;

    const btn = document.createElement('button');
    const key = normText(label);
    if (key === 'carga masiva') btn.id = 'rp-bulk-header';
    if (key === 'adelantos') btn.id = 'rp-adv-header';
    btn.type = 'button';
    btn.textContent = label;
    // Estilo especial para "Carga masiva" (verde/blanco estilo Excel)
    if (key === 'carga masiva') {
      btn.style.cssText = [
        'margin-right:10px',
        'padding:8px 12px',
        'border:2px solid #217346',
        'border-radius:12px',
        'background:#fff',
        'color:#217346',
        'font-weight:800',
        'font-size:12px',
        'cursor:pointer'
      ].join(';');
    } else {
      btn.style.cssText = [
        'margin-right:10px',
        'padding:8px 12px',
        'border:1px solid #e5e7eb',
        'border-radius:12px',
        'background:#fff',
        'font-weight:800',
        'font-size:12px',
        'cursor:pointer'
      ].join(';');
    }
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onClick();
    });

    anchor.parentElement.insertBefore(btn, anchor);
  }

  // Variante: inserta el botÃ³n a la izquierda del bloque Empresa/Usuario cuando
  // existe (evita que quede pegado a "Salir"). Si no puede, cae al comportamiento normal.
  function injectHeaderButtonLeftOfUserBlock(label, onClick) {
    const existing = Array.from(document.querySelectorAll('button, a'))
      .find(el => pickText(el) === normText(label));
    if (existing) return;

    // Detectar un nodo que contenga el usuario/rol ("- RRHH" / "- EMPLEADO")
    const nodes = Array.from(document.querySelectorAll('div, span, p, li'));
    const userNode = nodes.find(n => {
      const t = normText(n.textContent || '');
      return t.includes('rrhh') || t.includes('empleado') || t.includes('admin') || t.includes('superadmin');
    });

    // Subimos a un contenedor razonable
    let anchor = userNode;
    for (let i = 0; i < 4 && anchor && anchor.parentElement; i++) {
      // si el padre es flex / header, lo usamos
      const st = window.getComputedStyle(anchor.parentElement);
      if (st && (st.display === 'flex' || st.display === 'grid')) {
        anchor = anchor.parentElement;
        break;
      }
      anchor = anchor.parentElement;
    }

    if (!anchor || !anchor.parentElement) {
      // fallback
      injectHeaderButton(label, onClick);
      return;
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.style.cssText = [
      'margin-right:10px',
      'padding:8px 12px',
      'border:1px solid #e5e7eb',
      'border-radius:12px',
      'background:#fff',
      'font-weight:800',
      'font-size:12px',
      'cursor:pointer'
    ].join(';');
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onClick();
    });

    // Insertar el botÃ³n a la izquierda del bloque de usuario/empresa
    anchor.parentElement.insertBefore(btn, anchor);
  }

  // BotÃ³n "Empleado" para RRHH: abre un portal tipo empleado (vacaciones/licencias/adelantos)
  function isSuperAdminUI() {
    try {
      const t = (document.title || '').toLowerCase();
      if (t.includes('consola central') || t.includes('super administr')) return true;
      const b = (document.body?.innerText || '').toLowerCase();
      return b.includes('consola central') && b.includes('super');
    } catch { return false; }
  }

  // RRHH en este sistema usa role "admin" (no "rrhh"). Mostramos el botÃ³n en contexto de empresa,
  // evitando el panel SuperAdmin.
  function isRRHHContext() {
    try {
      const u = getLSUser();
      const role = roleLower(u);
      if (isSuperAdminUI()) return false;
      if (role === 'rrhh' || role === 'admin') return true;
      // Fallback: si el UI lo indica
      const t = (document.body?.innerText || '').toLowerCase();
      return t.includes('rrhh');
    } catch { return false; }
  }

  function injectRRHHEmpleadoButton() {
    try {
      if (!isRRHHContext()) return;
      if (!isDashboardUI() || !isLoggedLikely()) return;

      // ya existe?
      if (document.getElementById('rp-btn-empleado')) return;

      const btn = document.createElement('button');
      btn.id = 'rp-btn-empleado';
      btn.type = 'button';
      btn.textContent = 'Modo empleado';
      btn.style.cssText = [
        'margin-left:10px',
        'padding:8px 12px',
        'border:1px solid #e5e7eb',
        'border-radius:999px',
        'background:#fff',
        'font-weight:800',
        'font-size:12px',
        'cursor:pointer',
        'line-height:1'
      ].join(';');

      btn.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        openOverlay('/employee-mode.php?embed=1', 'Modo Empleado (RRHH)');
      });      // UbicaciÃ³n pedida: entre "Recibos" y el bloque de empresa/usuario.
      // Preferencia: insertarlo antes del botÃ³n "Mi cuenta" (si existe) para que siempre sea visible.
      const tenantName = (window.__rp_user?.tenant_name || window.__rp_user?.tenant || window.__rp_user?.empresa || '').toString().trim();
      const header = document.querySelector('header') || document.querySelector('nav') || document.body;
      const nodes = Array.from(header.querySelectorAll('a,button,div,span,p')).filter(n => n && n.offsetParent !== null);

      const miCuenta = nodes.find(n => {
        const t = (n.innerText || '').trim().toLowerCase();
        return (n.tagName === 'A' || n.tagName === 'BUTTON') && t === 'mi cuenta';
      });
      if (miCuenta && miCuenta.parentElement) {
        miCuenta.parentElement.insertBefore(btn, miCuenta);
        return;
      }

      // Fallback: Buscamos un ancla visible (tenant/badge o texto con RRHH) y lo insertamos ANTES.
      const needle = tenantName && tenantName.length>=2 ? tenantName.toLowerCase() : '';
      let target = null;
      for (const n of nodes) {
        const t = (n.innerText || '').trim().toLowerCase();
        if (!t) continue;
        if (needle && (t === needle || (t.includes(needle) && t.length <= 40))) { target = n; break; }
        if (t.includes('rrhh') && t.length <= 40) { target = n; break; }
      }
      if (!target) {
        const recibosTab = nodes.find(n => (n.tagName==='A' || n.tagName==='BUTTON') && /recibos/i.test(n.innerText||''));
        if (recibosTab && recibosTab.nextElementSibling) target = recibosTab.nextElementSibling;
      }
      target = target ? (target.closest('div') || target) : null;
      if (target && target.parentElement) {
        target.parentElement.insertBefore(btn, target);
      } else {
        // fallback
        injectHeaderButtonLeftOfUserBlock('Modo empleado', () => openOverlay('/employee-mode.php?embed=1', 'Modo Empleado (RRHH)'));
      }
    } catch { /* ignore */ }
  }

  // Exponer para otros scripts (y evitar ReferenceError si cambia el orden de carga)
  try { window.injectRRHHEmpleadoButton = injectRRHHEmpleadoButton; } catch (e) {}

  // Compat: algunas versiones llamaban a `injectRRHHEmpleadoButton()` sin prefijo `window.`.
  // Creamos un alias global seguro.
  try {
    // eslint-disable-next-line no-var
    if (typeof injectRRHHEmpleadoButton === 'function') {
      // Define en window tambiÃ©n un alias con nombre simple.
      window.injectRRHHEmpleadoButtonName = injectRRHHEmpleadoButton;
    }
  } catch (e) {}

  // --- Inject: tab/link en la barra superior
  function injectTab(label, onClick) {
    // si ya existe uno similar, lo reusa
    const all = Array.from(document.querySelectorAll('button, a'));
    const exists = all.find(el => pickText(el) === normText(label));
    if (exists) return;

    // localizar barra: donde estÃ©n "nomina" y "pedidos"
    const nominaEl = all.find(el => pickText(el) === 'nomina' || pickText(el) === 'nÃ³mina');
    const pedidosEl = all.find(el => pickText(el) === 'pedidos');
    const subidaEl = all.find(el => pickText(el) === 'subida');

    const base = nominaEl || pedidosEl || subidaEl;
    if (!base || !base.parentElement) return;

    const btn = document.createElement('button');
    const key = normText(label);
    if (key === 'carga masiva') btn.id = 'rp-bulk-tab';
    if (key === 'adelantos') btn.id = 'rp-adv-tab';
    btn.type = 'button';
    btn.textContent = label;
    btn.style.cssText = [
      'padding:10px 16px',
      'border-radius:9999px',
      'border:1px solid #e5e7eb',
      'background:#fff',
      'font-weight:800',
      'font-size:12px',
      'cursor:pointer'
    ].join(';');
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onClick();
    });

    base.parentElement.appendChild(btn);
  }

  // ------------------------------------------------------------
  // EMPLEADO: MenÃº "ðŸ“… Eventos" con badge de NO vistos
  // - Click abre overlay /events.php
  // - Badge se actualiza por API get_events_unseen_count
  const RP_EVENTS_BADGE_ID = 'rp-events-badge';
  const RP_EVENTS_BTN_ID = 'rp-btn-events';

  function isEmployeeContext() {
    try {
      const u = getLSUser();
      const role = roleLower(u);
      return role === 'employee' || role === 'empleado';
    } catch { return false; }
  }

  function getTenantId(u){
    return (u && (u.tenant_id || u.tenantId || u.tenant)) ? String(u.tenant_id || u.tenantId || u.tenant) : '';
  }

  function getUserId(u){
    return (u && (u.user_id || u.id || u.uid)) ? String(u.user_id || u.id || u.uid) : '';
  }

  async function updateEventsBadge() {
    try {
      if (!shouldShowEmployeeEventsUI()) {
        const badge = document.getElementById(RP_EVENTS_BADGE_ID);
        if (badge) {
          badge.textContent = '';
          badge.style.display = 'none';
        }
        return;
      }
      const u = getLSUser();
      const tenant_id = getTenantId(u);
      const user_id = getUserId(u);
      if (!tenant_id || !user_id) return;

      const url = `/api.php?action=get_events_unseen_count&tenant_id=${encodeURIComponent(tenant_id)}&user_id=${encodeURIComponent(user_id)}`;
      const res = await fetch(url);
      const j = await res.json().catch(() => null);
      const cnt = (j && typeof j.count !== 'undefined') ? parseInt(j.count, 10) : 0;
      const badge = document.getElementById(RP_EVENTS_BADGE_ID);
      if (!badge) return;
      if (cnt > 0) {
        badge.textContent = String(cnt);
        badge.style.display = 'inline-flex';
      } else {
        badge.textContent = '';
        badge.style.display = 'none';
      }
    } catch { /* ignore */ }
  }

  function removeEmployeeEventsButton() {
    try {
      if (window.__rpEventsBadgeTimer) {
        clearInterval(window.__rpEventsBadgeTimer);
        window.__rpEventsBadgeTimer = null;
      }
    } catch { /* ignore */ }
    try {
      const byId = document.getElementById(RP_EVENTS_BTN_ID);
      if (byId && byId.parentElement) byId.parentElement.removeChild(byId);
    } catch { /* ignore */ }
    try {
      const badge = document.getElementById(RP_EVENTS_BADGE_ID);
      if (badge && badge.parentElement) badge.parentElement.removeChild(badge);
    } catch { /* ignore */ }
    try {
      Array.from(document.querySelectorAll('button, a')).forEach(el => {
        const t = pickText(el);
        if (t === 'eventos' || t.includes('eventos')) {
          if (!t.includes('vacaciones') && !t.includes('licencias')) {
            el.remove();
          }
        }
      });
    } catch { /* ignore */ }
  }

  function injectEmployeeEventsButton() {
    try {
      if (!shouldShowEmployeeEventsUI()) {
        removeEmployeeEventsButton();
        return;
      }
      if (document.getElementById(RP_EVENTS_BTN_ID)) return;

      const u = getLSUser();
      const tenant_id = getTenantId(u);
      const user_id = getUserId(u);
      if (!tenant_id || !user_id) return;

      const btn = document.createElement('button');
      btn.id = RP_EVENTS_BTN_ID;
      btn.dataset.rpEventsInjected = '1';
      btn.type = 'button';
      btn.style.cssText = [
        'margin-right:10px',
        'padding:8px 12px',
        'border:1px solid #e5e7eb',
        'border-radius:12px',
        'background:#fff',
        'font-weight:800',
        'font-size:12px',
        'cursor:pointer',
        'display:inline-flex',
        'align-items:center',
        'gap:8px'
      ].join(';');

      btn.innerHTML = `
        <span style="line-height:1">Eventos</span>
        <span id="${RP_EVENTS_BADGE_ID}" style="display:none;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 6px;border-radius:999px;background:#2563eb;color:#fff;font-weight:900;font-size:11px;line-height:18px;">0</span>
      `;

      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openOverlay('/events.php?embed=1', 'Eventos');
      });

      injectHeaderButtonLeftOfUserBlock('Eventos', () => openOverlay('/events.php?embed=1', 'Eventos'));

      // Reemplazamos el botÃ³n inyectado por uno con badge (si el helper creÃ³ otro)
      const existing = Array.from(document.querySelectorAll('button, a')).find(el => pickText(el) === normText('Eventos'));
      if (existing && existing !== btn && existing.parentElement) {
        existing.replaceWith(btn);
      }

      // primera actualizaciÃ³n
      updateEventsBadge();

      // refresco periÃ³dico
      if (!window.__rpEventsBadgeTimer) {
        window.__rpEventsBadgeTimer = setInterval(updateEventsBadge, 60000);
      }

      // refresco on-demand desde overlays
      window.addEventListener('message', (ev) => {
        if (ev && ev.data === 'rp_events_refresh_badge') updateEventsBadge();
      });
    } catch { /* ignore */ }
  }

  // ------------------------------------------------------------
  // FIX MODAL FIRMA: al tildar la 1ra casilla, avanzar al paso 2 (sin scroll)
  function installFirmaModalNoScrollFix() {
    try {
      if (window.__rpFirmaNoScrollFixInstalled) return;
      window.__rpFirmaNoScrollFixInstalled = true;

      const textOf = (el) => (el && (el.textContent || el.innerText) || '').trim().toLowerCase();
      const isSignatureModal = (root) => {
        const t = textOf(root);
        return t.includes('firma') && (t.includes('consent') || t.includes('acepto') || t.includes('tÃ©rminos') || t.includes('terminos') || t.includes('continuar'));
      };
      const findContinueButton = (modal) => {
        const btns = Array.from(modal.querySelectorAll('button'));
        return btns.find(b => {
          const t = textOf(b);
          return t === 'continuar' || t === 'siguiente' || t.includes('continuar');
        });
      };
      const findFirstConsentCheckbox = (modal) => {
        const inputs = Array.from(modal.querySelectorAll('input[type="checkbox"]'));
        return inputs[0] || null;
      };
      const lockScroll = (modal) => {
        const scrollers = Array.from(modal.querySelectorAll('*'))
          .filter(el => {
            const cs = window.getComputedStyle(el);
            return (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight;
          });
        scrollers.forEach(el => {
          el.style.overflowY = 'hidden';
          el.scrollTop = 0;
        });
      };
      const bind = (modal) => {
        if (modal.__rpFirmaFixBound) return;
        modal.__rpFirmaFixBound = true;
        const cb = findFirstConsentCheckbox(modal);
        if (!cb) return;
        cb.addEventListener('change', () => {
          if (!cb.checked) return;
          lockScroll(modal);
          const cont = findContinueButton(modal);
          if (cont) setTimeout(() => { try { cont.click(); } catch {} }, 50);
        }, { passive: true });
      };

      const obs = new MutationObserver(() => {
        const candidates = Array.from(document.querySelectorAll('div, section, main'))
          .filter(el => el && el.offsetParent !== null);
        for (const el of candidates) {
          if (isSignatureModal(el)) bind(el);
        }
      });
      obs.observe(document.documentElement, { childList: true, subtree: true });
    } catch { /* ignore */ }
  }

  function ensureFloatingButton(label, onClick) {
    const id = 'rp-float-bulk';
    if (document.getElementById(id)) return;
    const btn = document.createElement('button');
    btn.id = id;
    btn.type = 'button';
    btn.textContent = label;
    btn.setAttribute('style', [
      'position:fixed',
      'right:18px',
      'bottom:18px',
      'z-index:99999',
      // Cambiamos color a azul para la nueva paleta
      'background:#2563eb',
      'color:#fff',
      'padding:10px 14px',
      'border-radius:999px',
      'border:0',
      'box-shadow:0 10px 24px rgba(0,0,0,.18)',
      'font-weight:700',
      'font-size:12px',
      'letter-spacing:.02em',
      'cursor:pointer'
    ].join(';'));
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onClick();
    });
    document.body.appendChild(btn);
  }

  // --- Override del tab existente "Vacaciones y Licencias"
  function bindVacationsTabToOverlay() {
    const els = Array.from(document.querySelectorAll('button, a'));
    const vac = els.find(el => {
      const t = pickText(el);
      return t.includes('vacaciones') && (t.includes('licencias') || t.includes('licencia'));
    }) || els.find(el => pickText(el) === 'vacaciones');

    if (!vac) return;

    // Cambiar etiqueta del tab (mismo botÃ³n) a 2 renglones:
    // "Calendario" + "Eventos, Vacaciones y Licencias"
    try {
      if (!vac.__rpLabelCalendar) {
        vac.__rpLabelCalendar = true;
        vac.innerHTML = '<span style="display:block; font-weight:800;">Calendario</span>' +
                        '<span style="display:block; font-size:11px; opacity:.95;">Eventos, Vacaciones y Licencias</span>';
        vac.style.lineHeight = '1.05';
        vac.style.paddingTop = '8px';
        vac.style.paddingBottom = '8px';
      }
    } catch { /* ignore */ }

    if (vac.__rpBoundOverlay) return;
    vac.__rpBoundOverlay = true;

    vac.addEventListener('click', (e) => {
      if (!isLoggedLikely()) return;
      e.preventDefault();
      e.stopPropagation();
      openOverlay('/vacations.php', 'Vacaciones y Licencias');
    }, true);
  }

  function init() {
    // Necesario para que el portal React guarde rp_user y asÃ­ podamos
    // cargar solicitudes pendientes / overlays para empleados.
    installFetchHook();
    backfillUserFromPerformance();

    // Actualizamos las URLs con querystring para forzar refresco del cachÃ©
    const BULK_URL = '/bulk-employees.php?v=20260211_02';
    const ADV_URL  = '/advances.php?v=20260211_02';
    // Usamos path absoluto para evitar problemas si el portal se sirve desde subcarpetas.
    const API = '/api.php';

    function bindEmployeeVacationsToOverlay() {
      // Portal Empleado: botÃ³n "Vacaciones / Licencia" â†’ overlay
      const btns = Array.from(document.querySelectorAll('button, a'));
      const vacBtn = btns.find(el => {
        const t = pickText(el);
        return t.includes('vacaciones') && t.includes('licencia');
      });
      if (!vacBtn || vacBtn.__rpBoundOverlay) return;
      vacBtn.__rpBoundOverlay = true;
      vacBtn.addEventListener('click', (e) => {
        if (!isLoggedLikely()) return;
        e.preventDefault();
        e.stopPropagation();
        openOverlay('/vacations.php', 'Vacaciones y Licencias');
      }, true);
    }

    function injectEmployeeAdvanceButton() {
      // Portal Empleado: agrega botÃ³n "Adelanto de sueldo" en la tarjeta de Nueva solicitud
      const hs = Array.from(document.querySelectorAll('h1,h2,h3')).map(pickText);
      const isEmp = hs.some(t => t.includes('mis documentos') || t.includes('mi recibosplus'));
      if (!isEmp) return;
      const wrap = Array.from(document.querySelectorAll('*')).find(el => pickText(el).includes('nueva solicitud'));
      if (!wrap) return;
      if (document.getElementById('rp-emp-advance-btn')) return;

      const btn = document.createElement('button');
      btn.id = 'rp-emp-advance-btn';
      btn.type = 'button';
      btn.textContent = 'ADELANTO DE SUELDO';
      // Usamos azul en lugar de violeta (#7c3aed) para la nueva paleta
      btn.style.cssText = 'margin-top:10px; width:100%; padding:12px 16px; border-radius:14px; background:#2563eb; color:#fff; font-weight:800; font-size:12px; cursor:pointer;';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openOverlay(ADV_URL, 'Adelanto de sueldo');
      });

      // Intento insertar debajo del botÃ³n de vacaciones si existe
      const vacBtn = Array.from(wrap.querySelectorAll('button')).find(b => pickText(b).includes('vacaciones') && pickText(b).includes('licencia'));
      if (vacBtn && vacBtn.parentElement) {
        vacBtn.parentElement.appendChild(btn);
      } else {
        wrap.appendChild(btn);
      }
    }

    // Portal Empleado: agrega botÃ³n "MIS RECIBOS" para acceder a la firma digital
    function injectEmployeeRecibosButton() {
      const hs = Array.from(document.querySelectorAll('h1,h2,h3')).map(pickText);
      const isEmp = hs.some(t => t.includes('mis documentos') || t.includes('mi recibosplus'));
      if (!isEmp) return;
      if (document.getElementById('rp-emp-recibos-btn')) return;

      const wrap = Array.from(document.querySelectorAll('*')).find(el => pickText(el).includes('nueva solicitud'));
      if (!wrap) return;

      const btn = document.createElement('button');
      btn.id = 'rp-emp-recibos-btn';
      btn.type = 'button';
      btn.textContent = 'ðŸ“„ MIS RECIBOS DE SUELDO';
      btn.style.cssText = 'margin-top:10px; width:100%; padding:14px 16px; border-radius:14px; background:linear-gradient(135deg,#0f172a,#1e3a5f); color:#fff; font-weight:800; font-size:13px; cursor:pointer; letter-spacing:0.03em; border:none;';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openOverlay('/recibos.php', 'Mis Recibos de Sueldo');
      });

      // Insertar al principio de la tarjeta
      const advBtn = document.getElementById('rp-emp-advance-btn');
      if (advBtn && advBtn.parentElement) {
        advBtn.parentElement.insertBefore(btn, advBtn);
      } else {
        const vacBtn = Array.from(wrap.querySelectorAll('button')).find(b => pickText(b).includes('vacaciones') && pickText(b).includes('licencia'));
        if (vacBtn && vacBtn.parentElement) {
          vacBtn.parentElement.appendChild(btn);
        } else {
          wrap.appendChild(btn);
        }
      }
    }

    // En NÃ³mina: agrega un botÃ³n â€œCarga masivaâ€ al lado de â€œHabilitar empleadoâ€ (RRHH/SuperAdmin)
    function injectBulkInlineNearEnable() {
      try {
        const u = getLSUser();
        if (!u) return;
        const role = roleLower(u);
        if (!['rrhh','admin','superadmin'].includes(role)) return;
        // Solo en panel/dashboard
        if (!isDashboardUI()) return;

        if (document.getElementById('rp-bulk-inline')) return;

        const btn = Array.from(document.querySelectorAll('button, a')).find(el => {
          const t = (el.textContent || '').trim().toLowerCase();
          return t.includes('habilitar') && (t.includes('empleado') || t.includes('legajo'));
        });
        if (!btn) return;
        const container = btn.parentElement;
        if (!container) return;

        const inline = document.createElement('button');
        inline.id = 'rp-bulk-inline';
        inline.type = 'button';
        inline.textContent = 'Carga masiva';
        // Estilos verde/blanco estilo Excel
        inline.style.marginLeft = '10px';
        inline.style.padding = '10px 14px';
        inline.style.borderRadius = '10px';
        inline.style.border = '2px solid #217346';
        inline.style.background = '#fff';
        inline.style.color = '#217346';
        inline.style.fontSize = '13px';
        inline.style.fontWeight = '700';
        inline.style.cursor = 'pointer';
        inline.addEventListener('click', () => openOverlay(BULK_URL, 'Carga masiva de empleados'));
        // Insertar al lado del botÃ³n "Habilitar empleado"
        if (btn.insertAdjacentElement) {
          btn.insertAdjacentElement('afterend', inline);
        } else {
          container.appendChild(inline);
        }
      } catch { /* ignore */ }
    }

    // En NÃ³mina: agrega botÃ³n â€œGestionarâ€ (editar / suspender / baja / eliminar) por empleado
    function injectEmployeeManageButtonsInNomina() {
      try {
        const u = getLSUser();
        if (!u) return;
        const role = roleLower(u);
        if (!['rrhh','admin','superadmin'].includes(role)) return;
        if (!isDashboardUI()) return;

        // Buscamos acciones de "Subir Documentos" y colgamos al lado un botÃ³n Gestionar.
        console.log("ðŸ” INICIANDO bÃºsqueda de botones para inyectar Gestionar...");
        console.log("   Usuario:", JSON.stringify(getLSUser()));
        console.log("   isDashboardUI:", isDashboardUI());
        
        const allButtons = Array.from(document.querySelectorAll('button, a'));
        console.log(`ðŸ”Ž Total de botones/links en pÃ¡gina: ${allButtons.length}`);
        
        // Mostrar TODOS los botones para debug completo
        console.log("ðŸ“‹ LISTADO COMPLETO DE BOTONES:");
        allButtons.forEach((btn, i) => {
          const txt = (btn.textContent || '').trim();
          if (txt.length > 0 && txt.length < 100) {
            console.log(`   ${i}: "${txt}"`);
          }
        });
        
        // BÃºsqueda MUY AMPLIA - cualquier cosa que mencione documentos
        const uploadBtns = allButtons.filter(el => {
          const text = (el.textContent || '').trim();
          const lower = text.toLowerCase();
          
          // Buscar cualquier menciÃ³n de "document" o "subir"
          const hasDocument = lower.includes('document');
          const hasSubir = lower.includes('subir');
          const hasArrow = text.includes('â†’') || text.includes('->');
          
          const match = (hasDocument || hasSubir) && text.length < 100;
          
          if (match) {
            console.log(`   âœ…âœ…âœ… MATCH ENCONTRADO: "${text}"`);
          }
          
          return match;
        });
        
        console.log(`ðŸ“‹ Total de botones que coinciden: ${uploadBtns.length}`);
        uploadBtns.forEach((up) => {
          const row = up.closest('tr') || up.closest('li') || up.closest('div');
          if (!row) return;
          if (row.querySelector('.rp-gestionar-emp')) return;

          const infoText = (row.textContent || '');
          // Keep only digits/letters separators for easier extraction
          const cleanText = infoText.replace(/[^0-9A-Za-z#\/\-\s]/g, ' ').replace(/\s+/g, ' ').trim();
          // Prefer CUIL (11 digits) if present; otherwise fallback to DNI (7/8 digits)
          const cuilMatch = cleanText.match(/\b(\d{11})\b/);
          const dniMatch  = cleanText.match(/\b(\d{7,8})\b/);
          const identifier = cuilMatch ? cuilMatch[1] : (dniMatch ? dniMatch[1] : '');
          const legajoMatch = cleanText.match(/#\s*([A-Za-z0-9\/\-]{1,10})/);
          const legajo = legajoMatch ? legajoMatch[1] : '';
          const nameEl = row.querySelector('strong, b, [class*="font-bold"], [class*="font-semibold"]');
          const empName = nameEl ? nameEl.textContent.trim() : '';

          const wrap = document.createElement('span');
          // Usar estilos inline mÃ­nimos para no depender de clases Tailwind (por compatibilidad)
          wrap.className = 'rp-gestionar-wrap';
          wrap.style.display = 'inline-flex';
          wrap.style.alignItems = 'center';
          wrap.style.gap = '8px';
          wrap.style.marginLeft = '8px';

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'rp-gestionar-emp px-3 py-2 rounded-lg text-sm font-semibold bg-slate-900 text-white hover:bg-slate-800';
          btn.textContent = 'Gestionar';
          btn.addEventListener('click', () => {
            const q = new URLSearchParams();
            // employee-manage.js uses the 'dni' param as a generic identifier (dni/cuil)
            if (identifier) q.set('dni', identifier);
            if (legajo) q.set('legajo', legajo);
            if (empName) q.set('name', empName);
            openOverlay(`/employee-manage.php?${q.toString()}`, 'Gestionar empleado');
          });
          wrap.appendChild(btn);
          // Insertar al lado del link "Subir documentos" de forma robusta
          try {
            up.insertAdjacentElement('afterend', wrap);
          } catch {
            up.parentElement && up.parentElement.appendChild(wrap);
          }
        });
      } catch { /* ignore */ }
    }

    // Recolorear enlaces/botones "Subir documentos" que tengan color violeta/pÃºrpura
    function fixSubirDocumentosColor() {
      try {
        const els = Array.from(document.querySelectorAll('a, button'));
        els.forEach(el => {
          const txt = (el.textContent || '').trim().toLowerCase();
          if (txt.includes('subir') && txt.includes('document')) {
            const cs = window.getComputedStyle(el);
            const color = cs.color || '';
            // Detectar tonos violeta/pÃºrpura (rgb con R alto, G bajo, B alto)
            const m = color.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
            if (m) {
              const r = parseInt(m[1]), g = parseInt(m[2]), b = parseInt(m[3]);
              // Si parece violeta (R > 100, B > 100, G < R y G < B)
              if (r > 100 && b > 100 && g < r && g < b) {
                el.style.color = '#2563eb';
              }
            }
            // TambiÃ©n forzar si tiene clases purple/violet
            const cls = el.className || '';
            if (cls.includes('purple') || cls.includes('violet')) {
              el.style.color = '#2563eb';
            }
          }
        });
      } catch { /* ignore */ }
    }

    function yyyymm(d) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      return `${y}-${m}`;
    }

    async function fetchJson(url, opts={}) {
      const r = await fetch(url, opts);
      let j = null;
      try {
        j = await r.json();
      } catch (e) {
        // si la respuesta no es JSON, forzamos error para que el caller entre en catch
        throw e;
      }
      // Si el HTTP no fue OK o el backend devolviÃ³ ok:false, lo tratamos como error
      if (!r.ok || (j && j.ok === false)) {
        const msg = (j && (j.message || j.error)) || ('HTTP ' + r.status);
        throw new Error(msg);
      }
      return j;
    }

    function injectEmployeeCalendarButton() {
      try {
        const u = getLSUser();
        if (!u || !['employee','empleado'].includes(roleLower(u))) return;
        if (document.querySelector('[data-rp-emp-cal="1"]')) return;

        // Buscar botÃ³n "MI CUENTA" en el header y agregar "CALENDARIO" a la izquierda
        const btns = Array.from(document.querySelectorAll('button,a'));
        const myAccount = btns.find(b => pickText(b).replace(/\s+/g,' ').toLowerCase() === 'mi cuenta');
        if (!myAccount || !myAccount.parentElement) return;

        const calBtn = document.createElement('button');
        calBtn.type = 'button';
        calBtn.textContent = 'CALENDARIO';
        calBtn.setAttribute('data-rp-emp-cal', '1');
        calBtn.style.cssText = 'margin-right:10px; padding:10px 14px; border-radius:12px; border:1px solid #2563eb; background:#fff; color:#2563eb; font-weight:800; font-size:12px; cursor:pointer;';
        calBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          openOverlay('/vacations.php', 'Calendario');
        });

        myAccount.parentElement.insertBefore(calBtn, myAccount);
      } catch {
        // ignore
      }
    }

    async function renderEmployeePendingInBox() {
      try {
        // Solo en portal del empleado
        const txtBody = (document.body && (document.body.innerText || '')) || '';
        const isEmployeePortal = /\bmis\s+documentos\b/i.test(txtBody) || /\bmi\s+recibosplus\b/i.test(txtBody) || /\bempleado\b/i.test(txtBody);
        if (!isEmployeePortal) return;

        // Si ya estÃ¡ renderizando (tiene un flag en proceso), no lanzar otra vez
        // Pero si lleva mÃ¡s de 5 segundos, resetear el flag para evitar que quede trabado
        const existingList = document.getElementById('rp-emp-solicitudes-list');
        if (existingList && existingList.dataset.rpLoading === '1') {
          const loadStart = parseInt(existingList.dataset.rpLoadStart || '0');
          if (Date.now() - loadStart < 5000) return;
          existingList.dataset.rpLoading = '0';
        }

        // Encontrar el card/box "SOLICITUDES EN CURSO"
        // Buscar el H4/heading con texto EXACTO "Solicitudes en Curso" (evita matchear divs contenedores)
        const allHeadings = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6,p,span,small,strong,div'));
        const titleEl = allHeadings.find(el => {
          const t = (el.textContent || '').trim();
          return /^solicitudes\s+en\s+curso$/i.test(t);
        });
        if (!titleEl) return;

        // El card es el contenedor inmediato con bg/border/radius (subir mÃ¡x 4 niveles)
        let box = titleEl.parentElement || titleEl;
        for (let i = 0; i < 4 && box && box.parentElement; i++) {
          const cs = window.getComputedStyle(box);
          const hasRadius = parseFloat(cs.borderRadius || '0') >= 8;
          const hasBorder = cs.borderStyle && cs.borderStyle !== 'none';
          const hasBg = cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent';
          if (hasRadius && (hasBorder || hasBg)) break;
          box = box.parentElement;
        }

        // El contenedor columna es el padre del card
        const outerContainer = box.parentElement || box;

        // Detectar mensaje vacÃ­o (soporta: "tienes", "tenes", "tenÃ©s")
        const emptyMsg = Array.from(box.querySelectorAll('*')).find(n => {
          const t = (n.textContent || '').trim();
          return /no\s+ti?[eÃ©]n[eÃ©]s\s+solicitudes/i.test(t);
        });

        // Reusar o crear el contenedor de items â€” siempre como sibling del card
        let list = document.getElementById('rp-emp-solicitudes-list');
        if (!list) {
          list = document.createElement('div');
          list.id = 'rp-emp-solicitudes-list';
          list.style.marginTop = '10px';
        }
        // Asegurarse de que estÃ© en la posiciÃ³n correcta (despuÃ©s del card)
        if (list.parentElement !== outerContainer || list.previousElementSibling !== box) {
          if (box.nextSibling) {
            outerContainer.insertBefore(list, box.nextSibling);
          } else {
            outerContainer.appendChild(list);
          }
        }

        // Asegurar que el contenedor pueda crecer
        try {
          outerContainer.style.overflow = 'visible';
          outerContainer.style.height = 'auto';
          outerContainer.style.maxHeight = 'none';
        } catch { /* ignore */ }

        // Cargar pendientes del empleado (vacaciones/licencias + adelantos)
        if (list) { list.dataset.rpLoading = '1'; list.dataset.rpLoadStart = String(Date.now()); }
        const u = getLSUser();
        const tenant_id = u && (u.tenant_id || u.tenantId);
        const user_id = u && (u.user_id || u.id || u.uid);
        if (!tenant_id || !user_id) { if (list) list.dataset.rpLoading = '0'; return; }

        let reqData = null;
        let advData = null;
        try {
          reqData = await fetchJson(`${API}?action=get_requests&tenant_id=${encodeURIComponent(tenant_id)}&user_id=${encodeURIComponent(user_id)}`);
        } catch (e) { reqData = { data: [] }; }

        try {
          advData = await fetchJson(`${API}?action=get_advances&tenant_id=${encodeURIComponent(tenant_id)}&user_id=${encodeURIComponent(user_id)}`);
        } catch (e) { advData = { data: [] }; }

        const reqRows = (reqData && (reqData.data || reqData.requests || reqData.items)) || [];
        const advRows = (advData && (advData.data || advData.advances || advData.items)) || [];

        const statusIsOpen = (st) => {
          const s = String(st || '').toLowerCase().trim();
          if (!s) return true;// vacio => pendiente
          return !['aprobado','rechazado','cancelado','cancelada'].includes(s);
        };

        const reqOpen = (Array.isArray(reqRows) ? reqRows : []).filter(r => statusIsOpen(r && r.status));
        const advOpen = (Array.isArray(advRows) ? advRows : []).filter(a => statusIsOpen(a && a.status));

        const items = []
          .concat(reqOpen.map(r => ({ __kind:'request', __id: `req-${r.id}`, ...r })))
          .concat(advOpen.map(a => ({ __kind:'advance', __id: `adv-${a.id}`, ...a })));

        items.sort((a,b) => {
          const da = Date.parse(a.created_at || a.created || a.date || '') || 0;
          const db = Date.parse(b.created_at || b.created || b.date || '') || 0;
          return db - da;
        });

        if (!items.length) {
          if (emptyMsg) emptyMsg.style.display = '';
          list.innerHTML = '';
          return;
        }

        if (emptyMsg) emptyMsg.style.display = 'none';

        const fmtMoney = (v) => {
          try {
            // El valor viene de SQL como "500000.00" (punto decimal inglÃ©s)
            // Detectar si termina en .XX o ,XX para preservar decimales
            const s = String(v).replace(/[^0-9.,]/g,'').trim();
            const m = s.match(/^([\d.,]+)[.,](\d{2})$/);
            let n;
            if (m) {
              n = parseFloat(m[1].replace(/[.,]/g,'') + '.' + m[2]);
            } else {
              n = parseFloat(s.replace(/[.,]/g,''));
            }
            if (!isFinite(n)) return String(v);
            return n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          } catch { return String(v); }
        };

        // Formatear fecha "2026-02-20" â†’ "20/02/26"
        const fmtDate = (s) => {
          if (!s) return '';
          const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
          return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : s;
        };

        const guessDetail = (r) => {
          // Adelantos: mostrar monto
          if (r && r.__kind === 'advance') {
            const monto = r.amount || r.monto || '';
            return '$ ' + fmtMoney(monto);
          }
          // Vacaciones/Licencias: mostrar rango formateado
          const desde = r.start_date || r.date_from || r.desde || r.from || '';
          const hasta = r.end_date || r.date_to || r.hasta || r.to || '';
          if (desde && hasta) return `${fmtDate(desde)} al ${fmtDate(hasta)}`;
          return fmtDate(desde || hasta || '').trim();
        };

        const typeLabel = (r) => {
          if (r && r.__kind === 'advance') return 'ADELANTO DE SUELDO';
          const raw = String(r.type || r.tipo || r.request_type || 'SOLICITUD').toLowerCase();
          if (raw.includes('vaca')) return 'VACACIONES';
          if (raw.includes('lic')) return 'LICENCIA';
          return String(r.type || r.tipo || 'SOLICITUD').toUpperCase();
        };

        const html = items.slice(0, 10).map((r, idx) => {
          const title = typeLabel(r);
          const detail = guessDetail(r);
          const id = r.__id || (r.__kind === 'advance' ? ('adv-' + String(r.id || idx)) : ('req-' + String(r.id || idx)));
          return (
            '<div data-rp-req-id="' + String(id) + '" data-rp-kind="' + String(r.__kind || '') + '" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border:1px solid rgba(15,23,42,.08);border-radius:12px;background:#fff;margin-top:10px;overflow:hidden;">' +
              '<div style="flex:1;min-width:0;overflow:hidden;">' +
                '<div style="font-weight:800;font-size:11px;letter-spacing:.3px;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + title + '</div>' +
                (detail ? ('<div style="margin-top:2px;font-size:11px;font-weight:600;color:#475569;white-space:nowrap;">' + escapeHtml(detail) + '</div>') : '') +
              '</div>' +
              '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">' +
                '<span style="display:inline-block;padding:3px 8px;border-radius:999px;background:#fff6dd;border:1px solid #ffe3a3;font-size:10px;font-weight:900;color:#8a5b00;white-space:nowrap;" data-rp-no-cert="1" data-rp-cert-label="1">PENDIENTE</span>' +
                '<button type="button" data-rp-req-open="' + String(id) + '" style="padding:6px 10px;border-radius:8px;border:1px solid rgba(15,23,42,.12);background:#fff;font-weight:900;font-size:11px;cursor:pointer;white-space:nowrap;">Ver</button>' +
              '</div>' +
            '</div>'
          );
        }).join('');

        list.innerHTML = html;
        if (list) list.dataset.rpLoading = '0';

        Array.from(list.querySelectorAll('button[data-rp-req-open]')).forEach(btn => {
          if (btn._rpBound) return;
          btn._rpBound = true;
          btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const row = btn.closest('[data-rp-req-id]');
            const kind = row ? (row.getAttribute('data-rp-kind') || '') : '';
            if (kind === 'advance') {
              openOverlay('/advances.php', 'Adelanto de sueldo');
            } else {
              openOverlay('/vacations.php', 'Vacaciones / Licencia');
            }
          });
        });
      } catch (e) { /* ignore */ }
    }

    function escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\"/g, '&quot;')
        .replace(/'/g, '&#039;');
    }

function renderEmployeePendingOverlay() {
  try {
    if (document.getElementById('rp-pending-overlay')) return;
    const txtBody = (document.body && (document.body.innerText || '')) || '';
    const isEmployeePortal = /\bmis\s+documentos\b/i.test(txtBody) || /\bmi\s+recibosplus\b/i.test(txtBody) || /\bempleado\b/i.test(txtBody);
    if (!isEmployeePortal) return;

    const overlay = document.createElement('div');
    overlay.id = 'rp-pending-overlay';
    overlay.style.position = 'fixed';
    overlay.style.right = '18px';
    overlay.style.bottom = '90px';
    overlay.style.width = '320px';
    overlay.style.maxHeight = '45vh';
    overlay.style.overflow = 'auto';
    overlay.style.zIndex = '9999';
    overlay.style.background = '#fff';
    overlay.style.border = '1px solid rgba(0,0,0,.08)';
    overlay.style.borderRadius = '14px';
    overlay.style.boxShadow = '0 10px 30px rgba(0,0,0,.12)';
    overlay.style.padding = '12px 12px 10px';

    overlay.innerHTML = '' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px;">' +
        '<div style="font-weight:700;font-size:14px;">Solicitudes pendientes</div>' +
        '<button id="rp-pending-overlay-close" type="button" style="border:0;background:transparent;font-size:18px;line-height:18px;cursor:pointer;">&times;</button>' +
      '</div>' +
      '<div id="rp-pending-overlay-body" style="font-size:13px;color:#111;">Cargando...</div>';

    document.body.appendChild(overlay);

    const btnClose = document.getElementById('rp-pending-overlay-close');
    if (btnClose) btnClose.addEventListener('click', () => {
      try { clearInterval(overlay._rpTimer); } catch(e) {}
      overlay.remove();
    });

    async function refresh() {
      const body = document.getElementById('rp-pending-overlay-body');
      if (!body) return;
      const url = `${API}?action=get_requests`;
      let data = null;
      try { data = await fetchJson(url); } catch (e) { body.innerHTML = 'No se pudo cargar solicitudes.'; return; }
      const rows = (data && (data.requests || data.data || data.items)) || (Array.isArray(data) ? data : []);
      if (!rows || rows.length === 0) {
        body.innerHTML = '<div style="color:#667; padding:6px 0;">No tenÃ©s solicitudes pendientes.</div>';
        return;
      }
      const html = rows.slice(0, 10).map(r => {
        const tipo = String(r.type || r.tipo || 'Solicitud').toUpperCase();
        const desde = r.date_from || r.desde || r.from || '';
        const hasta = r.date_to || r.hasta || r.to || '';
        const monto = r.amount || r.monto || '';
        const cert = r.cert_status || r.certificado_estado || r.certificate_status || '';
        const detalle = monto ? ('$ ' + monto) : ((desde && hasta) ? (desde + ' a ' + hasta) : (desde || hasta || ''));
        const certLine = cert ? ('<div style=\'margin-top:4px;font-size:12px;color:#444;\'>Certificado: <b>' + String(cert).toUpperCase() + '</b></div>') : '';
        return '' +
          '<div style="border:1px solid rgba(0,0,0,.06);border-radius:12px;padding:10px;margin:8px 0;">' +
            '<div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start;">' +
              '<div style="font-weight:700;font-size:13px;">' + tipo + '</div>' +
              '<span style="display:inline-block;padding:3px 8px;border-radius:999px;background:#fff6dd;border:1px solid #ffe3a3;font-size:12px;font-weight:700;color:#8a5b00;">PENDIENTE</span>' +
            '</div>' +
            '<div style="margin-top:6px;color:#333;font-size:12.5px;">' + detalle + '</div>' +
            certLine +
          '</div>';
      }).join('');
      body.innerHTML = html;
    }
    refresh();
    overlay._rpTimer = setInterval(refresh, 12000);
  } catch (e) {}
}

    // ----------- Forgot Password Link en Login -----------
    function injectForgotPasswordLink() {
      if (document.getElementById('rp-forgot-link')) return; // ya inyectado

      // Buscar el botÃ³n "Verificar Identidad"
      const loginBtn = Array.from(document.querySelectorAll('button')).find(b => {
        const t = normText((b.textContent || '').trim());
        return t.includes('verificar') && t.includes('identidad');
      });

      // Estrategia: subir por el DOM hasta encontrar el card container del login
      // (el cuadro blanco con sombra) e insertar el link FUERA del control de React
      let target = null;

      if (loginBtn) {
        // Subir hasta encontrar el contenedor del form (card blanca)
        let el = loginBtn;
        for (let i = 0; i < 10 && el; i++) {
          el = el.parentElement;
          if (!el) break;
          const s = window.getComputedStyle(el);
          // Buscar un div con sombra o border-radius grande (el card de login)
          const hasShadow = s.boxShadow && s.boxShadow !== 'none';
          const hasRadius = parseFloat(s.borderRadius) >= 10;
          if (hasShadow || hasRadius) {
            target = el;
            // Seguir subiendo por si hay un wrapper mÃ¡s externo
          }
        }
        // Fallback: si no encontramos card, usar el padre del botÃ³n
        if (!target) target = loginBtn.parentElement;
      }

      // Fallback alternativo: buscar por heading "Acceso Seguro"
      if (!target) {
        const h = Array.from(document.querySelectorAll('h1,h2,h3')).find(el =>
          normText(el.textContent || '').includes('acceso seguro')
        );
        if (h) {
          let el = h;
          for (let i = 0; i < 8 && el; i++) {
            el = el.parentElement;
            if (!el) break;
            const s = window.getComputedStyle(el);
            if (s.boxShadow && s.boxShadow !== 'none') { target = el; }
          }
        }
      }

      if (!target) return;

      const link = document.createElement('div');
      link.id = 'rp-forgot-link';
      link.style.cssText = 'text-align:center;margin-top:16px;padding:8px 0;';
      link.innerHTML = '<a href="#" style="color:#2563eb;font-size:14px;text-decoration:none;font-weight:600;letter-spacing:0.3px;" id="rp-forgot-trigger">Â¿Olvidaste tu contraseÃ±a?</a>';

      // Insertar despuÃ©s del card o al final del card
      // Probamos dentro del card al final (despuÃ©s del botÃ³n si es posible)
      if (loginBtn && loginBtn.parentElement) {
        // Insertar justo despuÃ©s del botÃ³n
        loginBtn.insertAdjacentElement('afterend', link);
      } else {
        // Fallback: al final del target
        target.appendChild(link);
      }

      // Bind click event
      const trigger = document.getElementById('rp-forgot-trigger');
      if (trigger) {
        trigger.addEventListener('click', function(e) {
          e.preventDefault();
          showForgotPasswordModal();
        });
      }
    }

    function showForgotPasswordModal() {
      // Remover modal anterior si existe
      const prev = document.getElementById('rp-forgot-modal');
      if (prev) prev.remove();

      const overlay = document.createElement('div');
      overlay.id = 'rp-forgot-modal';
      overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.4);z-index:9999999;display:flex;align-items:center;justify-content:center;padding:16px;';
      overlay.innerHTML = `
        <div style="background:#fff;border-radius:16px;padding:28px 24px;max-width:400px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,0.25);">
          <h3 style="margin:0 0 6px;font-size:18px;color:#1e293b;">Recuperar contraseÃ±a</h3>
          <p style="margin:0 0 18px;font-size:13px;color:#64748b;">IngresÃ¡ tu DNI y te enviaremos una contraseÃ±a temporal por email, vÃ¡lida por 1 hora.</p>
          <div id="rp-forgot-form">
            <label style="display:block;font-size:13px;font-weight:600;color:#334155;margin-bottom:6px;">Documento / DNI</label>
            <input type="text" id="rp-forgot-dni" placeholder="Ingresa tu DNI" style="width:100%;box-sizing:border-box;padding:10px 14px;border:1px solid #d1d5db;border-radius:10px;font-size:15px;outline:none;margin-bottom:14px;" />
            <div id="rp-forgot-msg" style="display:none;padding:10px 14px;border-radius:10px;font-size:13px;margin-bottom:14px;"></div>
            <div style="display:flex;gap:10px;">
              <button id="rp-forgot-cancel" style="flex:1;padding:10px;border:1px solid #d1d5db;background:#fff;border-radius:10px;cursor:pointer;font-size:14px;font-weight:600;color:#64748b;">Cancelar</button>
              <button id="rp-forgot-submit" style="flex:1;padding:10px;border:none;background:#2563eb;color:#fff;border-radius:10px;cursor:pointer;font-size:14px;font-weight:700;">Enviar</button>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(overlay);

      // Cerrar con click en overlay
      overlay.addEventListener('click', function(e) {
        if (e.target === overlay) overlay.remove();
      });

      document.getElementById('rp-forgot-cancel').addEventListener('click', function() {
        overlay.remove();
      });

      const dniInput = document.getElementById('rp-forgot-dni');
      const msgDiv   = document.getElementById('rp-forgot-msg');
      const submitBtn = document.getElementById('rp-forgot-submit');

      // Enter key
      dniInput.addEventListener('keydown', function(e) {
        if (e.key === 'Enter') submitBtn.click();
      });

      submitBtn.addEventListener('click', async function() {
        const dni = (dniInput.value || '').trim();
        if (!dni) {
          showForgotMsg('IngresÃ¡ tu DNI.', 'error');
          return;
        }
        submitBtn.disabled = true;
        submitBtn.textContent = 'Enviando...';
        try {
          const res = await fetch(`${API}?action=forgot_password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ dni: dni })
          });
          const data = await res.json();
          if (data.ok) {
            showForgotMsg('Se enviÃ³ una contraseÃ±a temporal a <b>' + (data.masked_email || '****@***.com') + '</b>. Es vÃ¡lida por 1 hora. PodÃ©s ingresar con ella.', 'success');
            submitBtn.style.display = 'none';
            dniInput.style.display = 'none';
            document.querySelector('#rp-forgot-form label').style.display = 'none';
            document.getElementById('rp-forgot-cancel').textContent = 'Cerrar';
          } else {
            showForgotMsg(data.message || 'Error al procesar el pedido.', 'error');
            submitBtn.disabled = false;
            submitBtn.textContent = 'Enviar';
          }
        } catch (err) {
          showForgotMsg('Error de conexiÃ³n.', 'error');
          submitBtn.disabled = false;
          submitBtn.textContent = 'Enviar';
        }
      });

      function showForgotMsg(text, type) {
        msgDiv.style.display = 'block';
        msgDiv.style.background = type === 'success' ? '#f0fdf4' : '#fef2f2';
        msgDiv.style.color = type === 'success' ? '#166534' : '#991b1b';
        msgDiv.style.border = type === 'success' ? '1px solid #bbf7d0' : '1px solid #fecaca';
        msgDiv.innerHTML = text;
      }

      setTimeout(() => dniInput.focus(), 100);
    }

    const tryInject = () => {
      // Ajustes visuales solicitados
      removeDashboardInstitucionalLabel();

      // Si estamos en la pantalla de login, NO debemos inyectar accesos rÃ¡pidos.
      // TambiÃ©n removemos cualquier inyecciÃ³n previa (por ejemplo, si quedÃ³ rp_user en localStorage).
      if (isLoginUI()) {
        removeInjectedBulk();
        removeEmployeeEventsButton();
        // Remover botones de header inyectados (Mi cuenta / Calendario / Carga masiva / Gestionar)
        ['Mi cuenta','Calendario','Carga masiva','Gestionar'].forEach(lbl => {
          Array.from(document.querySelectorAll('button, a')).forEach(el => {
            if (pickText(el) === normText(lbl)) {
              try { el.remove(); } catch { /* ignore */ }
            }
          });
        });
        // Inyectar link "Â¿Olvidaste tu contraseÃ±a?" debajo del botÃ³n de login
        injectForgotPasswordLink();
        return;
      }

      bindVacationsTabToOverlay();
      bindEmployeeVacationsToOverlay();

      // Empleado: menÃº Eventos + badge
      injectEmployeeEventsButton();

      // Fix modal firma (sin scroll al tildar 1ra casilla)
      installFirmaModalNoScrollFix();

      // Siempre limpiamos bulk si no corresponde (evita restos al cambiar de usuario)
      const u = getLSUser();
      const role = roleLower(u) || inferRoleFromUI();
      const allowBulk = canBulk(role) && isDashboardUI() && isLoggedLikely();

      // Independientemente de la posibilidad de carga masiva, siempre queremos
      // inyectar el acceso a adelantos para RRHH y SuperAdmin. Al mismo tiempo
      // seguimos gestionando la entrada de Carga masiva solo para quienes lo permiten.
      if (allowBulk) {
        // Mantenemos el botÃ³n de cabecera para carga masiva y deduplicamos entradas.
        injectHeaderButton('Carga masiva', () => openOverlay(BULK_URL, 'Carga masiva de empleados'));
        dedupeByLabel('Carga masiva');
        // Se omiten tabs y botones flotantes redundantes.
      } else {
        removeInjectedBulk();
      }

      // BotÃ³n de cabecera "Gestionar" (RRHH/Admin/SuperAdmin) â†’ abre el gestor general de empleados
      if (['rrhh','admin','superadmin'].includes(role) && isDashboardUI() && isLoggedLikely()) {
        injectHeaderButton('Gestionar', () => openOverlay('/employee-manage.php', 'Gestionar empleados'));
        dedupeByLabel('Gestionar');
      }

      // Asegurar que el tab Â«ADELANTOSÂ» siempre estÃ© disponible para RRHH y SuperAdmin.
      // La funciÃ³n dedupeByLabel evita duplicados si ya existe.
      if (['rrhh','admin','superadmin'].includes(role) && isLoggedLikely()) {
        injectTab('ADELANTOS', () => openOverlay(ADV_URL, 'Adelanto de sueldo'));
        dedupeByLabel('ADELANTOS');
      }

      // RRHH: botÃ³n "Empleado" (modo empleado)
      if (typeof window.injectRRHHEmpleadoButton === 'function') {
        window.injectRRHHEmpleadoButton();
      }

      // Inyectar el botÃ³n de Adelanto de sueldo para empleados cuando corresponda.
      injectEmployeeAdvanceButton();

      // Inyectar botÃ³n "Mis Recibos" para empleados en su portal.
      injectEmployeeRecibosButton();

      // Accesos rÃ¡pidos (RRHH / Empleado): Calendario y Mi cuenta
      // IMPORTANTE: no deben aparecer en la pantalla de login.
      const isEmployeeUI = Array.from(document.querySelectorAll('h1,h2,h3'))
        .some(el => /\bMis\s+Documentos\b/i.test((el.textContent || '').trim()) || /\bMi\s+RecibosPlus\b/i.test((el.textContent || '').trim()));

      // Accesos: para RRHH/Admin/SuperAdmin en dashboard y para empleados en su portal.
      if ((isDashboardUI() || isEmployeeUI) && isLoggedLikely()) {
        // Calendario: solo inyectar via injectHeaderButton para RRHH/Admin (no empleados,
        // ya que injectEmployeeCalendarButton() maneja el caso empleado mÃ¡s abajo)
        if (!isEmployeeUI) {
          injectHeaderButton('Calendario', () => openOverlay('/vacations.php', 'Calendario'));
        }
        // Mi cuenta: en RRHH/Admin lo insertamos a la izquierda del bloque Empresa/Usuario.
        if (isDashboardUI() && ['rrhh','admin','superadmin'].includes(role)) {
          injectHeaderButtonLeftOfUserBlock('Mi cuenta', () => openOverlay('/account.php', 'Mi cuenta'));
        } else {
          injectHeaderButton('Mi cuenta', () => openOverlay('/account.php', 'Mi cuenta'));
        }
      }

      // BotÃ³n CALENDARIO en el portal del empleado + resumen de adelantos.
      injectEmployeeCalendarButton();
      renderEmployeePendingInBox();
      // Overlay deshabilitado: ahora se renderiza dentro del box "Solicitudes en curso".
      // try { renderEmployeePendingOverlay(); } catch(e) {}

      // Toggle de notificaciones por email en "Mi cuenta"
      injectEmailNotifyToggle();

      // Mantener WhatsApp actualizado aunque el SPA re-renderice
      updateWhatsAppLinks();

      // NÃ³mina: botÃ³n Carga masiva junto a â€œHabilitar empleadoâ€ y botÃ³n â€œGestionarâ€ por empleado
      injectBulkInlineNearEnable();
      injectEmployeeManageButtonsInNomina();

      // Corregir color violeta de enlaces "Subir documentos"
      fixSubirDocumentosColor();

      // Actualizar el contador de pendientes en el menÃº PEDIDOS despuÃ©s de inyectar.
      updatePedidosBadge().catch(() => {});
    };

    /**
     * Actualiza el texto pequeÃ±o bajo el botÃ³n "PEDIDOS" con la cantidad
     * total de solicitudes pendientes (vacaciones/licencias + adelantos).
     * Se ejecuta despuÃ©s de cada inyecciÃ³n y periÃ³dicamente.
     */
    async function updatePedidosBadge() {
      try {
        const u = getLSUser();
        if (!u) return;
        const tenant_id = u.tenant_id;
        // Solo aplicar para RRHH, admin o superadmin en el panel.
        const role = roleLower(u);
        if (!['rrhh','admin','superadmin'].includes(role)) return;

        // Obtener solicitudes de vacaciones/licencias SOLO PENDIENTES
        let pedidosCount = 0;
        try {
          const req = await fetchJson(`${API}?action=get_requests&tenant_id=${encodeURIComponent(tenant_id)}&status=pendiente`);
          pedidosCount = (req.data || []).length;
        } catch {}

        // Obtener adelantos SOLO PENDIENTES
        let adelantosCount = 0;
        try {
          const adv = await fetchJson(`${API}?action=get_advances&tenant_id=${encodeURIComponent(tenant_id)}&status=pendiente`);
          adelantosCount = (adv.data || []).length;
        } catch {}

        // Buscar el botÃ³n/entrada que contiene la palabra "Pedidos" (o "Solicitudes")
        const candidates = Array.from(document.querySelectorAll('a, button, li'));
        const pedidosBtn = candidates.find(el => {
          const txt = pickText(el).trim().toLowerCase();
          return txt === 'pedidos' || txt === 'pedido';
        }) || candidates.find(el => {
          try {
            const txt = pickText(el).trim().toLowerCase();
            return txt.includes('pedido');
          } catch {
            return false;
          }
        });
        if (!pedidosBtn) return;

        // Contenedor padre para insertar los dos badges
        const parent = pedidosBtn.parentElement || pedidosBtn;

        // --- Badge de Pedidos (vacaciones/licencias) ---
        let badgePedidos = document.querySelector('span.rp-pend-badge-pedidos');
        if (!badgePedidos) {
          badgePedidos = document.createElement('span');
          badgePedidos.className = 'rp-pend-badge-pedidos';
          badgePedidos.style.cssText = 'display:block;margin-top:2px;font-size:11px;font-weight:800;color:#DC2626;line-height:1.3';
          parent.insertBefore(badgePedidos, pedidosBtn.nextSibling);
        }
        badgePedidos.textContent = pedidosCount > 0 ? `ðŸ“‹ ${pedidosCount} pedido${pedidosCount > 1 ? 's' : ''} pendiente${pedidosCount > 1 ? 's' : ''}` : '';

        // --- Badge de Adelantos ---
        let badgeAdelantos = document.querySelector('span.rp-pend-badge-adelantos');
        if (!badgeAdelantos) {
          badgeAdelantos = document.createElement('span');
          badgeAdelantos.className = 'rp-pend-badge-adelantos';
          badgeAdelantos.style.cssText = 'display:block;margin-top:2px;font-size:11px;font-weight:800;color:#B45309;line-height:1.3';
          // Insertar debajo del badge de pedidos
          const afterNode = badgePedidos.nextSibling;
          parent.insertBefore(badgeAdelantos, afterNode);
        }
        badgeAdelantos.textContent = adelantosCount > 0 ? `ðŸ’° ${adelantosCount} adelanto${adelantosCount > 1 ? 's' : ''} pendiente${adelantosCount > 1 ? 's' : ''}` : '';

      } catch (e) {
        // no interrumpir
      }
    }

    // Exponer para que otros mÃ³dulos (vacations.js, advances.js) puedan refrescar el badge
    window.rpUpdatePedidosBadge = () => updatePedidosBadge().catch(() => {});
    // Exponer para refrescar la lista "Solicitudes en curso" desde advances.js o vacations.js
    window.rpRefreshSolicitudesEmpleado = () => renderEmployeePendingInBox().catch(() => {});

    /**
     * Reemplaza todos los enlaces de WhatsApp a un nÃºmero especÃ­fico (1130781802).
     * Esto asegura que la web siempre apunte al contacto correcto.
     */
    function updateWhatsAppLinks() {
      try {
        // Argentina: 54 + 9 + nÃºmero
        const newHref = 'https://wa.me/5491130781802';
        const links = document.querySelectorAll(
          'a[href*="wa.me/"],a[href*="api.whatsapp.com"],a[href*="whatsapp.com"],a[href^="whatsapp://"],a[data-whatsapp]'
        );
        links.forEach(link => {
          link.setAttribute('href', newHref);
          // algunos diseÃ±os usan data-whatsapp
          link.setAttribute('data-whatsapp', '5491130781802');
        });

        // Interceptar clicks de botones/divs que abren WhatsApp por JS (window.open)
        if (!window.__rpWhatsappHooked) {
          window.__rpWhatsappHooked = true;
          document.addEventListener('click', (ev) => {
            const t = ev.target;
            if (!t) return;
            const el = t.closest && t.closest('button, a, div');
            if (!el) return;
            const txt = (el.textContent || '').toLowerCase();
            const aria = (el.getAttribute && (el.getAttribute('aria-label') || '')) || '';
            if (txt.includes('whatsapp') || aria.toLowerCase().includes('whatsapp')) {
              // si ya es un link normal, dejamos que actÃºe
              const href = el.getAttribute && el.getAttribute('href');
              if (href && (href.includes('wa.me') || href.includes('whatsapp'))) return;
              ev.preventDefault();
              ev.stopPropagation();
              window.open(newHref, '_blank');
            }
          }, true);
        }
      } catch {
        // ignore
      }
    }

    async function injectEmailNotifyToggle() {
      try {
        const u = getLSUser();
        if (!u || !u.id) return;

        // Buscar el modal de Mi cuenta
        const allCards = Array.from(document.querySelectorAll('div'));
        const modal = allCards.find(d => {
          const h = d.querySelector('h1, h2');
          return h && /\bMi cuenta\b/i.test(h.textContent || '');
        });
        if (!modal) return;
        if (modal.querySelector('[data-email-notify="1"]')) return;

        const wrap = document.createElement('div');
        wrap.setAttribute('data-email-notify', '1');
        wrap.style.marginTop = '10px';
        wrap.style.padding = '10px 12px';
        wrap.style.border = '1px solid #E5E7EB';
        wrap.style.borderRadius = '12px';
        wrap.style.display = 'flex';
        wrap.style.alignItems = 'center';
        wrap.style.justifyContent = 'space-between';
        wrap.innerHTML = `
          <div>
            <div style="font-weight:600">Notificaciones por email</div>
            <div style="font-size:12px;color:#6B7280">Recibir avisos de solicitudes y cambios de estado.</div>
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:14px;cursor:pointer;user-select:none">
            <input type="checkbox" id="rpEmailNotifyChk" />
            <span>Activadas</span>
          </label>
        `;

        // Insertar arriba del bloque "Cambiar contraseÃ±a" si existe, sino al final
        const passTitle = Array.from(modal.querySelectorAll('h2, h3')).find(x => /cambiar contrase/i.test(x.textContent || ''));
        if (passTitle && passTitle.parentElement) {
          passTitle.parentElement.parentElement.insertBefore(wrap, passTitle.parentElement.parentElement.firstChild);
        } else {
          modal.appendChild(wrap);
        }

        const chk = wrap.querySelector('#rpEmailNotifyChk');
        // Cargar estado actual
        try {
          const j = await fetchJson(`${API}?action=get_email_notify&user_id=${encodeURIComponent(u.id)}`);
          if (j && j.ok) chk.checked = !!j.email_notify;
        } catch {}

        chk.addEventListener('change', async () => {
          // Para desactivar, pedir contraseÃ±a
          let pwd = '';
          if (!chk.checked) {
            pwd = await (window.__rpAskPassword ? window.__rpAskPassword('Para desactivar notificaciones, confirmÃ¡ tu contraseÃ±a:') : Promise.resolve(prompt('Para desactivar notificaciones, confirmÃ¡ tu contraseÃ±a:') || ''));
            if (!pwd) { chk.checked = true; return; }
          }
          try {
            const fd = new FormData();
            fd.append('user_id', String(u.id));
            fd.append('email_notify', chk.checked ? '1' : '0');
            if (pwd) fd.append('password', pwd);
            const j2 = await fetchJson(`${API}?action=set_email_notify`, { method: 'POST', body: fd });
            if (!j2 || !j2.ok) {
              alert(j2 && j2.message ? j2.message : 'No se pudo guardar la preferencia.');
              chk.checked = !chk.checked;
            }
          } catch {
            alert('No se pudo guardar la preferencia.');
            chk.checked = !chk.checked;
          }
        });
      } catch {
        // ignore
      }
    }

    // Marcar rol efectivo RRHH para overlays (Recibos, etc.) que no muestran el header completo
    try {
      if (isRRHHContext()) localStorage.setItem('rp_effective_role', 'rrhh');
      else if (localStorage.getItem('rp_effective_role') === 'rrhh') localStorage.removeItem('rp_effective_role');
    } catch (e) {}

    // esperamos un poco a que el DOM del app estÃ©
    setTimeout(tryInject, 400);
    setTimeout(tryInject, 1200);
    setTimeout(tryInject, 2500);
    setTimeout(tryInject, 4000);
    setTimeout(tryInject, 6000);
    setTimeout(bindVacationsTabToOverlay, 1500);
    setTimeout(bindVacationsTabToOverlay, 3000);

    // Actualizar enlaces de WhatsApp al nÃºmero correcto al iniciar
    updateWhatsAppLinks();
    
    // Cargar solicitudes pendientes del empleado con varios intentos
    setTimeout(() => { renderEmployeePendingInBox().catch(() => {}); /* overlay deshabilitado */ }, 800);
    setTimeout(() => { renderEmployeePendingInBox().catch(() => {}); /* overlay deshabilitado */ }, 2000);
    setTimeout(() => { renderEmployeePendingInBox().catch(() => {}); /* overlay deshabilitado */ }, 4000);
    
    // Actualizar contador de pendientes periÃ³dicamente (cada minuto) para mantenerlo sincronizado
    setInterval(() => {
      updatePedidosBadge().catch(() => {});
      renderEmployeePendingInBox().catch(() => {});
    }, 60000);

    // Observa cambios del SPA: si cambia la vista (home <-> panel), ajusta inyecciÃ³n
    try {
      const debounced = (() => {
        let t = null;
        return () => {
          clearTimeout(t);
          t = setTimeout(tryInject, 200);
        };
      })();
      const obs = new MutationObserver(debounced);
      obs.observe(document.body, { childList: true, subtree: true });
    } catch { /* ignore */ }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();


// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// RP_CAL_LEGIBILITY_FIX_v2
// Objetivo: SOLO corregir textos de eventos en el calendario (Vacaciones/Licencias)
// y en el modal "DÃ­a" sin tocar botones/controles (evitar negro sobre fondo oscuro).
// Regla: fondo claro -> texto negro | fondo oscuro -> texto blanco.
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
(function(){
  function imp(el, prop, val){ try{ el && el.style && el.style.setProperty(prop,val,'important'); }catch(e){} }

  function isTransparent(bg){ return !bg || bg==='transparent' || bg==='rgba(0, 0, 0, 0)'; }

  function parseRGB(str){
    const m = String(str||'').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d\.]+))?\)/i);
    if(!m) return null;
    return {r:+m[1], g:+m[2], b:+m[3], a: m[4]===undefined?1:+m[4]};
  }

  function luminance(rgb){
    if(!rgb) return 1;
    // simple relative luminance
    return (0.2126*rgb.r + 0.7152*rgb.g + 0.0722*rgb.b)/255;
  }

  function effectiveBg(el){
    let cur = el;
    for(let i=0;i<6 && cur; i++){
      const cs = getComputedStyle(cur);
      if(!isTransparent(cs.backgroundColor)) return cs.backgroundColor;
      cur = cur.parentElement;
    }
    return 'rgb(255,255,255)';
  }

  function isUIControl(el){
    if(!el) return true;
    if(el.closest('button, a, input, select, textarea')) return true;
    const cs = getComputedStyle(el);
    if(cs.cursor === 'pointer') return true;
    // heuristic: looks like button/pill control
    const br = parseFloat(cs.borderRadius||'0')||0;
    const pad = (parseFloat(cs.paddingLeft||'0')||0) + (parseFloat(cs.paddingRight||'0')||0);
    if(br >= 8 && pad >= 12 && (el.tagName==='DIV' || el.tagName==='SPAN')){
      const txt = (el.textContent||'').trim();
      if(txt.length <= 20) return true;
    }
    return false;
  }

  function isEventLike(el){
    if(!(el instanceof HTMLElement)) return false;
    const txt = (el.textContent||'').trim();
    if(!txt) return false;
    // eventos suelen ser cortos y con ellipsis o en "chips"
    if(txt.length > 160) return false;
    const cs = getComputedStyle(el);
    const fs = parseFloat(cs.fontSize||'0')||0;
    if(fs > 14.5) return false;
    // dentro del calendario o del modal DÃ­a
    const inCalendar = el.closest('[data-rp-calendar], .rp-calendar, .calendar, .cal') ||
                       (el.closest('div,section,main') && (el.closest('div,section,main').textContent||'').includes('Calendario General'));
    const inDayModal = (el.closest('div,section,main') && (el.closest('div,section,main').textContent||'').includes('DÃ­a') && /\d{4}-\d{2}-\d{2}/.test(el.closest('div,section,main').textContent||''));
    return !!(inCalendar || inDayModal);
  }

  function fixOne(el){
    if(!isEventLike(el)) return;
    if(isUIControl(el)) return;

    const bg = effectiveBg(el);
    const L = luminance(parseRGB(bg));

    // si el fondo es claro => texto negro, si es oscuro => blanco
    const desired = (L >= 0.6) ? '#111827' : '#ffffff';

    // fuerza opacidad para que no quede "lavado"
    imp(el,'opacity','1');
    imp(el,'color', desired);

    // tambiÃ©n arregla hijos tÃ­picos (p.ej. dentro de la card del modal DÃ­a)
    el.querySelectorAll('span,small,strong,em,b,i').forEach(ch=>{
      if(isUIControl(ch)) return;
      imp(ch,'opacity','1');
      imp(ch,'color', desired);
    });
  }

  function run(root){
    const scope = root || document;
    const candidates = Array.from(scope.querySelectorAll('div,span,small,strong,p'));
    for(const el of candidates) fixOne(el);
  }

  if(document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', ()=>run(document), {once:true});
  } else {
    run(document);
  }

  const obs = new MutationObserver(muts=>{
    for(const m of muts){
      for(const n of m.addedNodes){
        if(!(n instanceof HTMLElement)) continue;
        run(n);
      }
    }
  });
  obs.observe(document.documentElement,{subtree:true,childList:true});
})();

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// RP FIX: Legibilidad de eventos en Calendario (hover tooltip + modal "DÃ­a")
// Regla: fondo claro => texto negro; fondo oscuro => texto blanco.
// Aplica SOLO a elementos que parecen eventos dentro del mÃ³dulo de Vacaciones.
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
(function(){
  function rgbToArr(rgb){
    const m = (rgb||'').match(/rgba?\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if(!m) return null;
    return [parseInt(m[1],10),parseInt(m[2],10),parseInt(m[3],10)];
  }
  function luminance(arr){
    if(!arr) return null;
    // relative luminance approximation (0-1)
    const [r,g,b]=arr.map(v=>v/255);
    return 0.2126*r + 0.7152*g + 0.0722*b;
  }
  function looksLikeEventText(t){
    t = (t||'').toLowerCase();
    return (
      t.includes('reuni') ||
      t.includes('capacit') ||
      t.includes('feriad') ||
      t.includes('no labor') ||
      t.includes('curso') ||
      t.includes('nÃºmero de reuni') ||
      t.includes('contraseÃ±a') ||
      t.includes('http')
    );
  }
  function inVacacionesModal(el){
    // Nos limitamos a la pantalla/modal de Vacaciones y Licencias
    const root = el.closest('div');
    const bodyText = (document.body && document.body.innerText || '').toLowerCase();
    // heurÃ­stica: si estÃ¡ abierto el mÃ³dulo
    return bodyText.includes('vacaciones y licencias');
  }

  function forceTextColor(el, color){
    el.style.setProperty('color', color, 'important');
    el.style.setProperty('opacity', '1', 'important');
    el.style.setProperty('filter', 'none', 'important');
    el.style.setProperty('text-shadow', 'none', 'important');
  }

  function fixElement(el){
    if(!el || el.nodeType!==1) return;
    // No tocar botones
    if(el.tagName==='BUTTON') return;

    const text = (el.textContent||'').trim();
    if(text.length < 3) return;
    if(!looksLikeEventText(text)) return;
    if(!inVacacionesModal(el)) return;

    const cs = window.getComputedStyle(el);
    // Evitar tocar campos/inputs
    if(['INPUT','TEXTAREA','SELECT'].includes(el.tagName)) return;

    // Resolver color por luminancia del fondo real
    const bg = cs.backgroundColor;
    const lum = luminance(rgbToArr(bg));

    // Si no hay bg (transparent), mirar el padre inmediato con bg
    let finalLum = lum;
    let p = el;
    let steps = 0;
    while((finalLum==null || bg==='rgba(0, 0, 0, 0)' || bg==='transparent') && p && steps<4){
      p = p.parentElement;
      steps++;
      if(!p) break;
      const pcs = window.getComputedStyle(p);
      const pbg = pcs.backgroundColor;
      const plum = luminance(rgbToArr(pbg));
      if(plum!=null && pbg!=='rgba(0, 0, 0, 0)' && pbg!=='transparent'){
        finalLum = plum;
        break;
      }
    }

    // Si sigue sin fondo, no tocar.
    if(finalLum==null) return;

    // Texto objetivo segÃºn fondo
    const targetColor = finalLum > 0.65 ? '#111827' : '#ffffff';

    // Si ya es legible, no tocar
    // (pero si estÃ¡ opacity baja o color blanco sobre fondo claro, sÃ­)
    const currentColor = cs.color;
    const currentLumBg = finalLum;
    const isBgLight = currentLumBg > 0.65;
    const isColorWhiteish = /rgb\(\s*2\d{2}\s*,\s*2\d{2}\s*,\s*2\d{2}\s*\)/.test(currentColor) || currentColor.includes('255');
    const isOpacityLow = parseFloat(cs.opacity||'1') < 0.9;

    if(isBgLight && (isColorWhiteish || isOpacityLow)){
      forceTextColor(el, '#111827');
    } else if(!isBgLight){
      // fondo oscuro -> blanco
      forceTextColor(el, '#ffffff');
    }

    // Si el contenedor tiene fondo muy claro pero el texto sigue invisible por herencia,
    // forzar tambiÃ©n en hijos.
    Array.from(el.querySelectorAll('*')).slice(0,30).forEach(ch=>{
      if(ch.tagName==='BUTTON') return;
      const ctext = (ch.textContent||'').trim();
      if(ctext && looksLikeEventText(ctext)){
        const ccs = window.getComputedStyle(ch);
        const copLow = parseFloat(ccs.opacity||'1') < 0.9;
        const cWhiteish = ccs.color.includes('255');
        if(isBgLight && (cWhiteish || copLow)) forceTextColor(ch, '#111827');
        if(!isBgLight) forceTextColor(ch, '#ffffff');
      }
    });
  }

  function runFix(){
    // 1) Tooltip "ventanita" (suele ser un div absolute con mucho texto y borde)
    const tooltips = Array.from(document.querySelectorAll('div'))
      .filter(d=>{
        if(!d || d.offsetParent===null) return false;
        const t = (d.textContent||'').trim();
        if(t.length < 10) return false;
        if(!looksLikeEventText(t)) return false;
        const cs = window.getComputedStyle(d);
        const pos = cs.position;
        const hasBorder = (cs.borderTopWidth && cs.borderTopWidth !== '0px');
        return (pos==='absolute' || pos==='fixed') && hasBorder;
      });
    tooltips.forEach(fixElement);

    // 2) Modal "DÃ­a" y chips del calendario (solo textos)
    const candidates = Array.from(document.querySelectorAll('div, span, p, a'))
      .filter(el=>{
        if(!el || el.offsetParent===null) return false;
        const t = (el.textContent||'').trim();
        if(t.length < 3) return false;
        return looksLikeEventText(t);
      });
    candidates.forEach(fixElement);
  }

  // Observa cambios del DOM mientras se navega el calendario
  let raf = null;
  const obs = new MutationObserver(()=>{
    if(raf) return;
    raf = requestAnimationFrame(()=>{
      raf = null;
      try{ runFix(); }catch(e){}
    });
  });
  obs.observe(document.documentElement,{subtree:true,childList:true,attributes:true});

  // primer pase
  try{ runFix(); }catch(e){}
})();

