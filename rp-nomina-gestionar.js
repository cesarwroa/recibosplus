(() => {
  'use strict';

  console.log('✅ rp-nomina-gestionar.js cargado - v1.1');

  // Cache-bust para evitar que el navegador use versiones viejas (este JS se actualiza seguido)
  const MANAGE_URL = '/employee-manage.php?v=438';
  const BULK_URL   = '/bulk-employees.php';
  const RECIBOS_URL = '/recibos.php';

  function getLSUser() {
    try {
      const u = JSON.parse(localStorage.getItem('rp_user') || 'null');
      if (u && String(u.role || u.rol || '').toLowerCase() === 'admin' && (u.tenant_id || u.tenantId)) {
        u.role = 'rrhh';
      }
      return u;
    } catch { return null; }
  }

  function roleLower(u) {
    return String((u && (u.role || u.rol)) || '').toLowerCase();
  }

// Detecta si estamos en la pantalla de Nómina (para evitar tocar otros módulos)
function isNominaScreen() {
  try {
    const txt = (document.body && document.body.innerText) ? document.body.innerText : '';
    return /N[oó]mina de Empleados/i.test(txt) || /N[oó]mina\b/i.test(document.title || '');
  } catch (e) { return false; }
}

function findNominaTable() {
  const tables = Array.from(document.querySelectorAll('table')).filter(t => t.offsetParent !== null);
  for (const t of tables) {
    const th = Array.from(t.querySelectorAll('th')).map(x => (x.textContent || '').trim().toLowerCase());
    const ok = th.includes('empleado') && (th.includes('cuil / dni') || th.includes('cuil/dni') || th.includes('cuil'));
    if (ok) return t;
  }
  return tables[0] || null;
}

function setNominaCounter(count) {
  try {
    const el = Array.from(document.querySelectorAll('p,div,span'))
      .find(x => /Gesti\w+\s+administrativa\s+de\s+\d+\s+legajos/i.test((x.textContent||'')));
    if (el) el.textContent = `Gestión administrativa de ${count} legajos habilitados.`;
  } catch (e) {}
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function buildNominaRow(emp) {
  const tr = document.createElement('tr');
  tr.setAttribute('data-employee-id', emp.id);

  const tdEmp = document.createElement('td');
  tdEmp.innerHTML = `<div style="font-weight:600">${escapeHtml(emp.name || '')}</div>`
    + `<div style="font-size:12px;opacity:.7">${escapeHtml(emp.puesto || '')}</div>`;

  const tdCuil = document.createElement('td');
  tdCuil.textContent = (emp.cuil || emp.dni || '').toString();

  const tdLeg = document.createElement('td');
  tdLeg.textContent = emp.legajo ? `#${emp.legajo}` : '';

  const tdEstado = document.createElement('td');
  const active = Number((emp.is_active !== undefined ? emp.is_active : (emp.active !== undefined ? emp.active : (emp.isActive !== undefined ? emp.isActive : 0)))) === 1;
  tdEstado.textContent = active ? 'ACTIVO' : 'PENDIENTE ACTIVACIÓN';

  const tdAcc = document.createElement('td');
  tdAcc.style.whiteSpace = 'nowrap';
  // Importante: el texto "Subir documentos" es el disparador que usa extra-ui para inyectar el botón Gestionar.
  const a = document.createElement('a');
  a.href = `employee-upload.php?employee_id=${encodeURIComponent(emp.id)}&dni=${encodeURIComponent(emp.dni||'')}`;
  a.textContent = 'SUBIR DOCUMENTOS →';
  a.style.fontSize = '12px';
  a.style.fontWeight = '600';
  a.style.textTransform = 'uppercase';
  a.style.textDecoration = 'none';
  tdAcc.appendChild(a);

  tr.appendChild(tdEmp);
  tr.appendChild(tdCuil);
  tr.appendChild(tdLeg);
  tr.appendChild(tdEstado);
  tr.appendChild(tdAcc);
  return tr;
}

async function renderNominaFromAPI(opts = {}) {
  const u = getLSUser();
  if (!u || !u.tenant_id) return;
  if (!isNominaScreen()) return;

  const table = findNominaTable();
  if (!table) return;

  const tbody = table.querySelector('tbody') || table.appendChild(document.createElement('tbody'));

  // ⚠️ Importante: evitamos cache del navegador/CDN porque después de una carga masiva
  // puede devolver una respuesta vieja (y recién se ve al re-loguear).
  const ts = Date.now();
  const url = `api.php?action=get_employees&tenant_id=${encodeURIComponent(u.tenant_id)}&ts=${ts}`;
  const res = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Cache-Control': 'no-cache' }
  });
  const json = await res.json().catch(() => null);
  if (!json || json.ok === false) return;

  const employees = json.employees || json.data || [];

  const hasRealRows = Array.from(tbody.querySelectorAll('tr'))
    .some(r => (r.textContent || '').toLowerCase().includes('subir documentos'));
  if (opts.skipIfHasRows !== false) {
    if (hasRealRows && employees.length) return employees.length;
  }

  tbody.innerHTML = '';
  employees.forEach(emp => tbody.appendChild(buildNominaRow(emp)));
  setNominaCounter(employees.length);
  try { window.dispatchEvent(new Event('rp_nomina_after_dom_refresh')); } catch (e) {}

  return employees.length;
}

  function openOverlay(url, title) {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'openOverlay', url, title }, '*');
    } else {
      // Crear overlay propio si no hay padre
      let overlay = document.getElementById('rp-overlay-custom');
      if (overlay) overlay.remove();

      overlay = document.createElement('div');
      overlay.id = 'rp-overlay-custom';
      overlay.style.cssText = `
        position:fixed; top:0; left:0; width:100%; height:100%; 
        background:rgba(0,0,0,0.5); z-index:99999; 
        display:flex; flex-direction:column;
      `;

      const header = document.createElement('div');
      header.style.cssText = `
        background:#fff; padding:12px 20px; 
        display:flex; align-items:center; justify-content:space-between;
        border-bottom:1px solid #e5e7eb; flex-shrink:0;
      `;
      header.innerHTML = `
        <span style="font-weight:800; font-size:16px;">${title}</span>
        <button id="rp-overlay-close" style="
          padding:6px 14px; border-radius:8px; border:none; 
          background:#f1f5f9; font-weight:700; cursor:pointer; font-size:14px;
        ">Cerrar ✕</button>
      `;

      const iframe = document.createElement('iframe');
      iframe.src = url;
      iframe.style.cssText = 'flex:1; border:none; background:#fff;';

      overlay.appendChild(header);
      overlay.appendChild(iframe);
      document.body.appendChild(overlay);

      // Si la acción dentro del iframe modifica datos (carga masiva / borrado),
      // marcamos para refrescar la nómina cuando el usuario cierre el overlay.
      let needsNominaReload = false;

      // Refresco suave (evita F5 que en algunos hostings devuelve a la landing)
      async function softRefreshNomina() {
      // Objetivo: volver a Nómina y forzar re-fetch SIN recargar toda la página
      // (porque un reload/F5 puede llevar al home si la sesión es por JS).
      try { console.log('[RP] softRefreshNomina(): intentando refrescar nómina sin reload'); } catch(_) {}

      // Preferido: refrescar DOM desde API (sin recargar la página)
      // Con reintentos porque el import puede terminar de persistir unos ms después.
      const maxTries = 12; // ~6s
      let tries = 0;
      const doTry = async () => {
        tries++;
        try {
          const n = await renderNominaFromAPI({ skipIfHasRows: false });
          if (Number(n || 0) > 0) return true;
        } catch(_) {}
        if (tries < maxTries) {
          return new Promise(res => setTimeout(() => res(doTry()), 500));
        }
        return false;
      };
      try { await doTry(); } catch(_) {}

      // 1) Si existe un hook global (por si más adelante lo agregamos), usarlo.
      try {
        if (typeof window.refreshNomina === 'function') {
          window.refreshNomina();
          return;
        }
      } catch (_) {}

      // 2) Navegación “hop”: ir a otra pestaña y volver a Nómina para que se remonte y re-traiga datos.
      const clickTabByText = (txt) => {
        const buttons = Array.from(document.querySelectorAll('a,button')).filter(el => {
          const t = (el.textContent || '').trim().toLowerCase();
          return t === txt.toLowerCase();
        });
        if (buttons[0]) { buttons[0].click(); return true; }
        return false;
      };

      // Elegimos un tab alternativo que exista
      const alternates = ['pedidos', 'adelantos', 'recibos', 'subida', 'vacaciones y licencias'];
      let hopped = false;
      for (const t of alternates) {
        if (clickTabByText(t)) { hopped = true; break; }
      }

      // Volver a Nómina después de un tick
      setTimeout(() => {
        const okNom = clickTabByText('nómina') || clickTabByText('nomina');
        if (!okNom) {
          // último recurso: intentar hash sin reload
          try { window.location.hash = '#nomina'; } catch(_) {}
        }
      }, hopped ? 120 : 0);
    }

      document.getElementById('rp-overlay-close').addEventListener('click', () => {
        overlay.remove();
        // Refrescar recién al cerrar, para no “sacar” al usuario antes de ver el resumen.
        if (needsNominaReload) {
          try { localStorage.removeItem('rp_nomina_refresh'); } catch (_) {}
          setTimeout(() => softRefreshNomina(), 120);
        }
      });

      // Escuchar mensajes desde el iframe
      window.addEventListener('message', function onMsg(e) {
        if (e.data && e.data.type === 'employeeDeleted') {
          // Cerrar overlay y recargar la página completa para que React
          // re-fetch la nómina actualizada desde el servidor.
          overlay.remove();
          window.removeEventListener('message', onMsg);
          softRefreshNomina();
          return;
        }
        // Carga masiva finalizada: NO cerrar automáticamente.
        // Dejamos que el usuario vea el resumen y al cerrar el overlay refrescamos la nómina.
        if (e.data && (e.data.type === 'rp_bulk_import_done' || e.data.type === 'bulkImportDone')) {
          needsNominaReload = true;
          return;
        }
        if (e.data && e.data.type === 'closeOverlay') {
          overlay.remove();
          window.removeEventListener('message', onMsg);
        }
      });
    }
  }

  // ─── Inyectar botón "Carga Masiva" en el header junto a "+ Habilitar Empleado" ───
  function injectCargaMasivaButton() {
    if (document.getElementById('rp-carga-masiva-btn')) return;

    // Buscar el botón "+ HABILITAR EMPLEADO"
    const allBtns = Array.from(document.querySelectorAll('button, a'));
    const habilitarBtn = allBtns.find(el => {
      const t = (el.textContent || '').trim().toLowerCase();
      return t.includes('habilitar') && t.includes('empleado');
    });

    if (!habilitarBtn) return;

    // Botón Recibos de Sueldo
    const btnRecibos = document.createElement('button');
    btnRecibos.id = 'rp-recibos-btn';
    btnRecibos.type = 'button';
    btnRecibos.textContent = '📄 Recibos de Sueldo';
    btnRecibos.style.cssText = `
      margin-right: 10px;
      padding: 10px 18px;
      border-radius: 12px;
      border: 2px solid #2563eb;
      background: #2563eb;
      color: #ffffff;
      font-weight: 800;
      font-size: 13px;
      cursor: pointer;
      letter-spacing: 0.03em;
    `;
    btnRecibos.addEventListener('click', () => openOverlay(RECIBOS_URL, 'Recibos de Sueldo'));

    const btn = document.createElement('button');
    btn.id = 'rp-carga-masiva-btn';
    btn.type = 'button';
    btn.textContent = '↑ Carga masiva';
    btn.style.cssText = `
      margin-right: 10px;
      padding: 10px 18px;
      border-radius: 12px;
      border: 2px solid #217346;
      background: #ffffff;
      color: #217346;
      font-weight: 800;
      font-size: 13px;
      cursor: pointer;
      letter-spacing: 0.03em;
    `;
    btn.addEventListener('click', () => openOverlay(BULK_URL, 'Carga masiva de empleados'));

    // Botón Actualizar (sin recargar página)
    const btnActualizar = document.createElement('button');
    btnActualizar.id = 'rp-actualizar-nomina-btn';
    btnActualizar.type = 'button';
    btnActualizar.textContent = '↻ Actualizar';
    btnActualizar.style.cssText = `
      margin-right: 10px;
      padding: 10px 18px;
      border-radius: 12px;
      border: 2px solid #0f172a;
      background: #ffffff;
      color: #0f172a;
      font-weight: 800;
      font-size: 13px;
      cursor: pointer;
      letter-spacing: 0.03em;
    `;
    btnActualizar.addEventListener('click', async () => {
      try { await renderNominaFromAPI({ skipIfHasRows: false }); } catch(e) {}
    });


    habilitarBtn.parentElement.insertBefore(btn, habilitarBtn);
    habilitarBtn.parentElement.insertBefore(btnActualizar, btn);
    habilitarBtn.parentElement.insertBefore(btnRecibos, btnActualizar);
    console.log('✅ Botones "Recibos" y "Carga masiva" inyectados');
  }

  // ─── Inyectar botón "Gestionar" en cada fila de empleado ───
  function injectGestionarButtons() {
    // Buscar todos los links/botones "SUBIR DOCUMENTOS →"
    const allBtns = Array.from(document.querySelectorAll('button, a'));
    
    const subirBtns = allBtns.filter(el => {
      const t = (el.textContent || '').trim().toLowerCase();
      return t.includes('subir') || (t.includes('document') && t.length < 80);
    });

    console.log(`🔍 Filas con "Subir documentos" encontradas: ${subirBtns.length}`);

    function findRowContainer(el) {
      // En esta vista la nómina se renderiza como tabla. Si existe un <tr> es el contenedor correcto
      // y evita capturar identificadores de otra fila.
      const tr0 = el && el.closest ? el.closest('tr') : null;
      if (tr0) return tr0;

      let n = el;
      for (let i = 0; i < 12 && n; i++) {
        if (n.matches && n.matches('tr')) return n;
        const txt = (n.textContent || '').toLowerCase();
        const hasActions = txt.includes('dar de baja') || txt.includes('eliminar') || txt.includes('subir');
        if (hasActions && n.querySelectorAll) {
          // Evitar agarrar el contenedor general que incluye VARIAS filas.
          // Un "row" real suele tener 1 solo botón/link de "subir documentos".
          const subs = Array.from(n.querySelectorAll('button, a')).filter(x => {
            const t = (x.textContent || '').trim().toLowerCase();
            return t.includes('subir') || t.includes('document');
          });
          if (subs.length === 1 && n.querySelectorAll('button, a').length >= 2) return n;
        }
        n = n.parentElement;
      }
      return el.closest && (el.closest('tr') || el.closest('div') || el.closest('section')) || el.parentElement;
    }

    subirBtns.forEach(subirBtn => {
      // Buscar el contenedor real de la fila (evita tomar otra fila o el contenedor general)
      const row = findRowContainer(subirBtn);
      if (!row) return;
      if (row.querySelector('.rp-gestionar-btn')) return; // Ya inyectado

      // Extraer identificadores de forma segura
      const rowText = row.textContent || '';
      const cleanText = rowText.replace(/[.\-]/g, '');
      const cuilMatch = cleanText.match(/\b(\d{11})\b/);
      const dniMatch  = cleanText.match(/\b(\d{7,8})\b/);
      const legajoMatch = rowText.match(/#\s*([0-9]{1,6}|S\s*\/\s*L)/i);
      const cuil = cuilMatch ? cuilMatch[1] : '';
      const dni  = dniMatch  ? dniMatch[1]  : '';
      const legajo = legajoMatch ? legajoMatch[1].replace(/\s+/g,'').toUpperCase() : '';

      // Si el link "Subir documentos" tiene un id en el href, es el más confiable
      const href = (subirBtn.getAttribute && subirBtn.getAttribute('href')) || '';
      const uidMatch = href.match(/(?:user_id|employee_id|emp_id|id)=([0-9]{1,12})/i);
      const user_id = uidMatch ? uidMatch[1] : '';

      const identifier = user_id || legajo || cuil || dni;

      // Also extract employee name (first strong/bold text or first text segment)
      const nameEl = row.querySelector('strong, b, [class*="font-bold"], [class*="font-semibold"]');
      const empName = nameEl ? nameEl.textContent.trim() : '';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rp-gestionar-btn';
      btn.textContent = 'Gestionar';
      btn.style.cssText = `
        margin-left: 10px;
        padding: 6px 14px;
        border-radius: 8px;
        border: none;
        background: #0f172a;
        color: #ffffff;
        font-weight: 700;
        font-size: 12px;
        cursor: pointer;
        vertical-align: middle;
        white-space: nowrap;
      `;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const params = new URLSearchParams();
        if (user_id) params.set('user_id', user_id);
        else if (legajo) params.set('legajo', legajo);
        else if (identifier) params.set('dni', identifier);
        if (empName) params.set('name', empName);
        const qs = params.toString();
        openOverlay(`${MANAGE_URL}${qs ? '?' + qs : ''}`, 'Gestionar empleado');
      });

      // Insertar justo después del botón "Subir documentos"
      subirBtn.insertAdjacentElement('afterend', btn);
      console.log(`✅ Botón "Gestionar" inyectado (identificador: ${identifier || 'sin datos'})`);
    });
  }

  // ─── Función principal que ejecuta todo ───
  function run() {
    const u = getLSUser();
    if (!u) {
      console.log('⚠️ Sin usuario en sesión');
      return;
    }

    const role = roleLower(u);
    console.log(`👤 Usuario: ${u.name || u.email || 'N/A'} | Rol: ${role}`);

    if (!['rrhh', 'admin', 'superadmin'].includes(role)) {
      console.log('⚠️ Rol sin permisos para gestionar');
      return;
    }

    injectCargaMasivaButton();
    injectGestionarButtons();
  }

  // Si venimos de una carga masiva, refrescar la vista al volver a enfocarse
  function maybeRefreshAfterBulk() {
    try {
      const ts = Number(localStorage.getItem('rp_nomina_refresh') || '0');
      if (!ts) return;
      // Evitar loop: consumimos la marca antes de recargar.
      localStorage.removeItem('rp_nomina_refresh');
      // Evitar F5 (en algunos hostings devuelve a la landing). Hacemos refresh suave.
      try {
        if (typeof window.refreshNomina === 'function') { window.refreshNomina(); return; }
      } catch (_) {}
      try {
        const items = Array.from(document.querySelectorAll('a,button'));
        const nom = items.find(el => {
          const t = (el.textContent || '').trim().toLowerCase();
          return t === 'nómina' || t === 'nomina' || t.includes('nómina') || t.includes('nomina');
        });
        if (nom) nom.click();
      } catch (_) {}
    } catch (_) {}
  }

  window.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'rp_bulk_import_done') {
      // No recargamos acá: el resumen se ve en el overlay.
      // La recarga se hace cuando el usuario cierra el overlay.
      try { localStorage.setItem('rp_nomina_refresh', String(Date.now())); } catch (_) {}
    }
  });
  window.addEventListener('focus', maybeRefreshAfterBulk);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) maybeRefreshAfterBulk();
  });

  // Evento disparado por el overlay al cerrar luego de una Carga Masiva.
  try {
    window.addEventListener('rp_nomina_refresh', () => {
      // Fallback: navegar a otra pestaña y volver a Nómina para forzar re-fetch del SPA.
      const els = Array.from(document.querySelectorAll('a,button'));
      const norm = (s) => (s || '').toString().trim().toLowerCase();
      const findContains = (t) => els.find(el => norm(el.textContent).includes(t));
      const tabNomina = findContains('nómina') || findContains('nomina');
      const tabOther = findContains('pedidos') || findContains('adelantos') || findContains('recibos');
      if (tabNomina && tabOther && tabOther !== tabNomina) {
        tabOther.click();
        setTimeout(() => { try { tabNomina.click(); } catch (e) {} }, 160);
      } else if (tabNomina) {
        try { tabNomina.click(); } catch (e) {}
      }
    });
  } catch (e) {}

  // Ejecutar con varios intentos para esperar que cargue el SPA
  setTimeout(run, 500);
  setTimeout(run, 1500);
  setTimeout(run, 3000);
  setTimeout(run, 5000);

  // Observar cambios del DOM (React/Vue actualizan el DOM dinámicamente)
  let debounceTimer = null;
  const observer = new MutationObserver(() => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(run, 300);
  });
  observer.observe(document.body, { childList: true, subtree: true });

  console.log('👀 Observer activo - esperando cambios del DOM...');
})();
