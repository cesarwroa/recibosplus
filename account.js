(() => {
  const API = '/api.php';
  const $ = (id) => document.getElementById(id);


  function askPasswordModal(titleText) {
    // Reutilizar helper global si existe
    if (window.__rpAskPassword) return window.__rpAskPassword(titleText);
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
      const cleanup = (val) => { wrap.remove(); resolve(val || ''); };
      eye.addEventListener('click', () => { inp.type = inp.type === 'password' ? 'text' : 'password'; eye.textContent = inp.type === 'password' ? '👁' : '🙈'; });
      cancel.addEventListener('click', () => cleanup(''));
      ok.addEventListener('click', () => cleanup(inp.value || ''));
      wrap.addEventListener('click', (e) => { if (e.target === wrap) cleanup(''); });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok.click(); });
      setTimeout(() => inp.focus(), 30);
    });
  }

  function toast(msg) {
    const t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.add('hidden'), 2600);
  }

  function getUser() {
    try { return JSON.parse(localStorage.getItem('rp_user') || 'null'); } catch { return null; }
  }

  function uid(u) { return u && (u.user_id || u.id || u.uid); }
  function roleLower(u) { return String((u && u.role) || '').toLowerCase(); }
  function isRRHH(role) { return role === 'rrhh' || role === 'admin' || role === 'superadmin'; }

  async function fetchJSON(url, init) {
    const res = await fetch(url, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) throw new Error(data.message || 'Error');
    return data;
  }

  async function loadEmployees(tenant_id) {
    const data = await fetchJSON(`${API}?action=get_employees&tenant_id=${encodeURIComponent(String(tenant_id))}`);
    return data.data || [];
  }

  async function getEmailNotify(user_id) {
    const data = await fetchJSON(`${API}?action=get_email_notify&user_id=${encodeURIComponent(String(user_id))}`);
    return (data.email_notify ?? 1) ? 1 : 0;
  }

  async function setEmailNotify(user_id, value, password) {
    return await fetchJSON(`${API}?action=set_email_notify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id, email_notify: value ? 1 : 0, password: password || '' })
    });
  }

  async function updateUser(payload) {
    return await fetchJSON(`${API}?action=update_user`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  }

  async function changePassword(user_id, current_password, new_password) {
    return await fetchJSON(`${API}?action=change_password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id, current_password, new_password })
    });
  }

  function setReadOnly(el, ro) {
    if (!el) return;
    el.readOnly = !!ro;
    if (ro) {
      el.classList.add('bg-slate-100');
      el.classList.add('text-slate-500');
    } else {
      el.classList.remove('bg-slate-100');
      el.classList.remove('text-slate-500');
    }
  }

  async function main() {
    const user = getUser();
    if (!user) { window.location.href = '/'; return; }

    const role = roleLower(user);
    const tenant_id = user.tenant_id || user.tenantId || user.tenant;
    const meId = uid(user);

    $('meName').textContent = user.name || 'Usuario';
    $('meRole').textContent = role.toUpperCase();

    // Prefill current values
    $('inName').value = user.name || '';
    $('inDni').value = user.cuil_dni || user.dni || '';
    $('inCuil').value = user.cuil || '';
    $('inLegajo').value = user.legajo || '';
    $('inEntry').value = user.entry_date || '';
    $('inEmail').value = user.email || '';

    // Regla: el empleado NO puede cambiar su nombre
    if (!isRRHH(role)) {
      setReadOnly($('inName'), true);
      setReadOnly($('inDni'), true);
      setReadOnly($('inCuil'), true);
      setReadOnly($('inLegajo'), true);
      setReadOnly($('inEntry'), true);
    }

    // Toggle email notify (OPT-OUT)
    // UI:
    // - Desmarcado = recibe emails (default)
    // - Marcado = NO recibe emails (requiere contraseña para desactivar)
    try {
      const v = await getEmailNotify(meId); // 1 = recibe, 0 = no recibe
      $('toggleNotify').checked = v === 0;  // checked = opt-out
    } catch {
      $('toggleNotify').checked = false; // default: recibe
    }

    $('toggleNotify').addEventListener('change', async (e) => {
      const optOut = !!e.target.checked;

      // Si desmarca (volver a recibir): activamos sin contraseña
      if (!optOut) {
        try {
          await setEmailNotify(meId, 1, '');
          toast('Notificaciones activadas');
        } catch (err) {
          e.target.checked = true;
          toast(err.message || 'Error');
        }
        return;
      }

      // Si marca (dejar de recibir): doble confirmación con contraseña
      const p1 = await askPasswordModal('Para NO recibir notificaciones, ingresá tu contraseña actual:');
      if (!p1) { e.target.checked = false; return; }
      const p2 = await askPasswordModal('Confirmá tu contraseña para NO recibir notificaciones:');
      if (!p2) { e.target.checked = false; return; }
      if (p1 !== p2) {
        e.target.checked = false;
        toast('Las contraseñas no coinciden');
        return;
      }
      try {
        await setEmailNotify(meId, 0, p1);
        toast('Notificaciones desactivadas');
      } catch (err) {
        e.target.checked = false;
        toast(err.message || 'Error');
      }
    });

    // Guardar mis datos (solo email)
    $('btnSaveMe').addEventListener('click', async () => {
      const email = $('inEmail').value.trim();
      if (!email) { toast('Email requerido'); return; }
      try {
        await updateUser({ user_id: meId, email });
        const updated = { ...user, email };
        localStorage.setItem('rp_user', JSON.stringify(updated));
        toast('Email actualizado');
      } catch (err) {
        toast(err.message || 'Error');
      }
    });

    // Cambiar contraseña
    $('btnChangePass').addEventListener('click', async () => {
      const cur = $('pwCurrent').value;
      const np = $('pwNew').value;
      const cf = $('pwConfirm').value;
      if (!np || !cf) { toast('Ingresá nueva contraseña y confirmación'); return; }
      if (np !== cf) { toast('La confirmación no coincide'); return; }
      if (!cur) { toast('Ingresá tu contraseña actual'); return; }
      try {
        await changePassword(meId, cur, np);
        $('pwCurrent').value = '';
        $('pwNew').value = '';
        $('pwConfirm').value = '';
        toast('Contraseña actualizada');
      } catch (err) {
        toast(err.message || 'Error');
      }
    });

    // RRHH: editar empleados
    if (isRRHH(role) && tenant_id) {
      $('rrhhBlock').classList.remove('hidden');
      let employees = [];
      try {
        employees = await loadEmployees(tenant_id);
      } catch (err) {
        toast('No se pudieron cargar empleados');
      }

      const sel = $('selEmployee');
      sel.innerHTML = '';
      employees.forEach(emp => {
        const opt = document.createElement('option');
        opt.value = emp.id;
        opt.textContent = `${emp.name || 'Empleado'}${emp.cuil_dni ? ' — ' + emp.cuil_dni : ''}`;
        sel.appendChild(opt);
      });

      const fill = (emp) => {
        $('eName').value = emp.name || '';
        $('eEmail').value = emp.email || '';
        $('eDni').value = emp.cuil_dni || '';
        $('eCuil').value = emp.cuil || '';
        $('eLegajo').value = emp.legajo || '';
        $('eEntry').value = emp.entry_date || '';
      };

      if (employees.length) fill(employees[0]);

      sel.addEventListener('change', () => {
        const id = parseInt(sel.value, 10);
        const emp = employees.find(x => (x.id || x.user_id) == id);
        if (emp) fill(emp);
      });

      $('btnSaveEmp').addEventListener('click', async () => {
        const id = parseInt(sel.value, 10);
        if (!id) { toast('Empleado inválido'); return; }
        const payload = {
          user_id: id,
          name: $('eName').value.trim(),
          email: $('eEmail').value.trim(),
          cuil_dni: $('eDni').value.trim(),
          cuil: $('eCuil').value.trim(),
          legajo: $('eLegajo').value.trim(),
          entry_date: $('eEntry').value.trim()
        };
        if (!payload.name || !payload.cuil_dni || !payload.cuil) {
          toast('Nombre, DNI y CUIL requeridos');
          return;
        }
        try {
          await updateUser(payload);
          toast('Empleado actualizado');
          // actualizar cache local
          const idx = employees.findIndex(x => (x.id || x.user_id) == id);
          if (idx >= 0) employees[idx] = { ...employees[idx], ...payload };
          // refrescar texto del option
          const opt = Array.from(sel.options).find(o => parseInt(o.value,10) === id);
          if (opt) opt.textContent = `${payload.name}${payload.cuil_dni ? ' — ' + payload.cuil_dni : ''}`;
        } catch (err) {
          toast(err.message || 'Error');
        }
      });
    }

    // Volver
    $('btnBack').addEventListener('click', () => {
      try { window.parent.postMessage('rp_overlay_close', '*'); } catch {}
      // fallback
      window.location.href = '/';
    });
  }

  document.addEventListener('DOMContentLoaded', main);
})();
