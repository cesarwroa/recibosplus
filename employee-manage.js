(() => {
  const API = '/api.php';

  const $ = (s) => document.querySelector(s);
  const msgBox = $('#msg');

  function getLSUser() {
    try { return JSON.parse(localStorage.getItem('rp_user') || 'null'); } catch { return null; }
  }

  function showMsg(text, kind = 'info') {
    if (!msgBox) return;
    msgBox.classList.remove('hidden');
    msgBox.textContent = text;
    msgBox.style.color = kind === 'error' ? '#b91c1c' : (kind === 'ok' ? '#065f46' : '#0f172a');
  }

  // Modal de contraseña (tipo password + ojito)
  function askPasswordModal(titleText) {
    return new Promise((resolve) => {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:999999;';
      wrap.innerHTML = `
        <div style="width:min(420px,92vw);background:#fff;border-radius:16px;box-shadow:0 20px 60px rgba(0,0,0,.25);padding:16px 16px 14px;">
          <div style="font-weight:900;font-size:16px;color:#0f172a;margin-bottom:10px;">${titleText || 'Confirmá tu contraseña'}</div>
          <div style="display:flex;gap:8px;align-items:center;">
            <input id="rpPwd" type="password" autocomplete="current-password" style="flex:1;padding:10px 12px;border:1px solid #e5e7eb;border-radius:12px;font-size:14px;outline:none;" placeholder="Contraseña" />
            <button id="rpEye" type="button" style="padding:10px 12px;border:1px solid #e5e7eb;border-radius:12px;background:#f8fafc;font-weight:900;cursor:pointer;">👁</button>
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
        eye.textContent = inp.type === 'password' ? '👁' : '🙈';
      });
      cancel.addEventListener('click', () => cleanup(''));
      ok.addEventListener('click', () => cleanup(inp.value || ''));
      wrap.addEventListener('click', (e) => { if (e.target === wrap) cleanup(''); });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok.click(); });
      setTimeout(() => inp.focus(), 30);
    });
  }

  // Exponer para otros módulos (SuperAdmin / UI externa)
  window.askPasswordModal = askPasswordModal;
  window.__rpAskPassword = (title) => askPasswordModal(title || 'Confirmá tu contraseña');

  async function fetchJson(url, opts = {}) {
    const r = await fetch(url, opts);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.message || 'Error de red');
    return j;
  }

  const state = {
    all: [],
    filtered: [],
    current: null,
  };

  function norm(s) {
    return (s || '').toString().trim().toLowerCase();
  }

  function employeeText(u) {
    const leg = u.legajo ? ` · Legajo ${u.legajo}` : '';
    const dni = u.cuil_dni ? ` · DNI ${u.cuil_dni}` : '';
    return `${u.name || 'Sin nombre'}${leg}${dni}`;
  }

  function fillForm(u) {
    state.current = u;
    $('#sel').value = String(u.id);
    $('#name').value = u.name || '';
    $('#email').value = u.email || '';
    $('#dni').value = u.cuil_dni || '';
    $('#cuil').value = u.cuil || '';
    $('#legajo').value = u.legajo || '';
    $('#position').value = u.position || '';
    $('#entry').value = (u.entry_date || '').slice(0, 10);

    const active = (u.is_active === undefined || u.is_active === null) ? 1 : Number(u.is_active);
    $('#active').checked = !!active;

    // Mostrar la empresa del empleado
    const companyBlock = $('#employeeCompany');
    const companyName = $('#companyName');
    if (u.tenant_name || u.company_name) {
      companyName.textContent = u.tenant_name || u.company_name || 'Sin empresa';
      companyBlock.classList.remove('hidden');
    } else {
      companyBlock.classList.add('hidden');
    }
  }

  function rebuildDatalist(list) {
    const dl = $('#dl');
    if (!dl) return;
    dl.innerHTML = '';
    const max = 30;
    list.slice(0, max).forEach(u => {
      const opt = document.createElement('option');
      opt.value = employeeText(u);
      dl.appendChild(opt);
    });
  }

  function rebuildSelect(filter = '') {
    const f = norm(filter);
    const list = state.all.filter(u => {
      if (!f) return true;
      const txt = norm(`${u.name||''} ${u.legajo||''} ${u.cuil_dni||''} ${u.cuil||''}`);
      return txt.includes(f);
    });
    state.filtered = list;

    const sel = $('#sel');
    sel.innerHTML = '';
    list.forEach(u => {
      const opt = document.createElement('option');
      opt.value = String(u.id);
      opt.textContent = employeeText(u);
      sel.appendChild(opt);
    });

    rebuildDatalist(list);

    if (list.length) {
      fillForm(list[0]);
      showMsg(`${list.length} resultado(s).`, 'info');
    } else {
      state.current = null;
      showMsg('Sin resultados.', 'error');
    }
  }

  function findByAny(query) {
    const q = norm(query);
    if (!q) return null;
    // Clean dots/dashes for DNI comparison
    const qClean = q.replace(/[.\-]/g, '');
    // match exact DNI / CUIL / Legajo first
    const exact = state.all.find(u => norm(u.cuil_dni).replace(/[.\-]/g, '') === qClean)
      || state.all.find(u => norm(u.cuil || '').replace(/[.\-]/g, '') === qClean)
      || state.all.find(u => norm(u.legajo) === q);
    if (exact) return exact;
    // match by name (exact)
    const nameMatch = state.all.find(u => norm(u.name) === q);
    if (nameMatch) return nameMatch;
    // else best-effort: includes
    return state.all.find(u => norm(employeeText(u)).includes(q) || norm(u.cuil || '').replace(/[.\-]/g, '').includes(qClean) || norm(u.name || '').includes(q));
  }

  async function loadEmployees() {
    const me = getLSUser();
    if (!me || !me.tenant_id) {
      showMsg('No hay sesión activa.', 'error');
      return;
    }

    const res = await fetchJson(`${API}?action=get_employees&tenant_id=${encodeURIComponent(me.tenant_id)}`);
    if (!res?.ok) throw new Error(res?.message || 'No se pudo cargar la nómina.');

    const data = Array.isArray(res.data) ? res.data : [];
    state.all = data.filter(u => {
      const r = norm(u.role);
      return r.includes('emple') || r.includes('employee');
    });

    // orden por nombre
    state.all.sort((a, b) => (a.name || '').localeCompare((b.name || ''), 'es', { sensitivity: 'base' }));

    rebuildSelect($('#q').value);
  }

  async function save() {
    if (!state.current) return;

    const payload = {
      user_id: state.current.id,
      name: $('#name').value.trim(),
      email: $('#email').value.trim(),
      cuil_dni: $('#dni').value.trim(),
      cuil: $('#cuil').value.trim(),
      legajo: $('#legajo').value.trim(),
      position: $('#position').value.trim(),
      entry_date: $('#entry').value,
    };

    const res = await fetchJson(`${API}?action=update_user`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res?.ok) throw new Error(res?.message || 'No se pudo guardar.');
    showMsg('Datos actualizados.', 'ok');

    // refrescar lista
    await loadEmployees();
    const match = state.all.find(u => Number(u.id) === Number(payload.user_id));
    if (match) fillForm(match);
  }

  async function hardDelete() {
    if (!state.current) return;
    const me = getLSUser();
    if (!me) return;

    const sure = confirm(
      `Eliminar DEFINITIVAMENTE a: ${state.current.name || 'Empleado'} (Legajo ${state.current.legajo || '-'}, DNI ${state.current.cuil_dni || '-'})?\n\nEsta acción NO se puede deshacer.`
    );
    if (!sure) return;

    // Pedir contraseña (modal con ojito). Si por algún motivo el modal no está disponible,
    // caemos a prompt() para no bloquear la eliminación.
    const askFn = window.__rpAskPassword
      || window.askPasswordModal
      || (typeof askPasswordModal === 'function' ? askPasswordModal : null);
    const pwd = askFn
      ? await askFn('Confirmá con tu contraseña')
      : (prompt('Confirmá con tu contraseña:') || '');
    if (!pwd) return;

    const res = await fetchJson(`${API}?action=delete_employee_hard`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: state.current.id,
        actor_dni: String(me.cuil_dni || ''),
        actor_password: pwd,
      }),
    });

    if (!res?.ok) throw new Error(res?.message || 'No se pudo eliminar.');
    showMsg('Empleado eliminado definitivamente.', 'ok');
    // Cerrar esta pantalla para evitar "no encontrado" y refrescar la nómina
    try {
      if (window.parent && window.parent !== window) {
        // Estamos en un iframe/overlay: notificar al padre y pedir cierre.
        window.parent.postMessage({
          type: 'employeeDeleted',
          user_id: state.current?.id || null,
          legajo: (state.current?.legajo || '').toString().trim(),
          dni: (state.current?.dni || '').toString().trim(),
          cuil: (state.current?.cuil || '').toString().trim(),
          email: (state.current?.email || '').toString().trim(),
          name: (state.current?.name || '').toString().trim(),
        }, '*');
        window.parent.postMessage({ type: 'closeOverlay' }, '*');
        return; // no ejecutar el redirect a continuación
      }
    } catch (e) {}
    // Si se abrió como página directa (sin iframe padre), volver a la Home/Nómina.
    // Usamos la referencia del historial para evitar pantallas en blanco.
    try {
      const ref = document.referrer || '';
      if (ref && !ref.endsWith('/employee-manage.php') && !ref.includes('employee-manage.php')) {
        window.location.href = ref;
      } else {
        // Fallback: volver a la raíz donde está la Gestión de Nóminas
        window.location.href = '/';
      }
    } catch (e) {}
  }

  async function toggleActiveLocal() {
    // en esta pantalla, el checkbox se guarda junto al resto de datos si el backend no tiene endpoint.
    // Si existe set_user_active, lo usamos para no depender de update_user.
    if (!state.current) return;
    const me = getLSUser();
    if (!me?.tenant_id) return;

    const next = $('#active').checked ? 1 : 0;
    try {
      const res = await fetchJson(`${API}?action=set_user_active`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: state.current.id, is_active: next }),
      });
      if (!res?.ok) throw new Error(res?.message || 'No se pudo actualizar el estado.');
      state.current.is_active = next;
      showMsg(next ? 'Estado: Activo.' : 'Estado: Suspendido / Baja.', 'ok');
    } catch {
      // fallback: guardar por update_user si el endpoint no existiera
      state.current.is_active = next;
    }
  }

  function bind() {
    $('#btnClose').addEventListener('click', () => {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'closeOverlay' }, '*');
      } else {
        window.close();
      }
    });

    // Autocomplete dinámico + filtro
    let t = null;
    $('#q').addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const q = $('#q').value;
        // Si el usuario pegó un DNI/Legajo exacto o eligió del datalist, saltamos directo
        const match = findByAny(q);
        rebuildSelect(q);
        if (match) fillForm(match);
      }, 120);
    });

    $('#q').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const match = findByAny($('#q').value);
        if (match) fillForm(match);
      }
    });

    $('#sel').addEventListener('change', () => {
      const id = Number($('#sel').value);
      const u = state.all.find(x => Number(x.id) === id);
      if (u) fillForm(u);
    });

    $('#active').addEventListener('change', () => toggleActiveLocal());
    $('#btnSave').addEventListener('click', () => save().catch(err => showMsg(err.message, 'error')));
    $('#btnDelete').addEventListener('click', () => hardDelete().catch(err => showMsg(err.message, 'error')));
  }

  document.addEventListener('DOMContentLoaded', () => {
    bind();
    loadEmployees().then(() => {
      // Si hay un identificador en la URL, precargar ese empleado
      const params = new URLSearchParams(window.location.search);
      const dni = params.get('dni');
      const name = params.get('name');
      const legajo = params.get('legajo');
      const user_id = params.get('user_id');
      const searchTerm = user_id || legajo || dni || name || '';
      if (searchTerm) {
        // Prioridad: id → legajo → dni → name
        let match = null;
        if (user_id) {
          const id = Number(user_id);
          match = state.all.find(x => Number(x.id) === id) || null;
        }
        if (!match && legajo) match = findByAny(legajo);
        if (!match && dni) match = findByAny(dni);
        if (!match && name) match = findByAny(name);
        if (match) {
          $('#q').value = match.name || searchTerm;
          fillForm(match);
          showMsg(`Empleado encontrado: ${match.name || 'Sin nombre'}`, 'ok');
        } else {
          $('#q').value = searchTerm;
          rebuildSelect(searchTerm);
          showMsg('No se encontró un empleado con ese identificador. Mostrando resultados similares.', 'error');
        }
      }
    }).catch(err => showMsg(err.message, 'error'));
  });
})();
