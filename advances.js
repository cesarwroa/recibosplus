(() => {
  const API = '/api.php';

  // Si se abre embebido en un modal, el contenedor externo ya aporta su botón de cierre.
  // Ocultamos el botón interno para no mostrar dos "Cerrar".
  try {
    if (window.self !== window.top) {
      const btn = document.getElementById('btnCloseOverlay');
      if (btn) btn.style.display = 'none';
    }
  } catch { /* ignore */ }

  const $ = (id) => document.getElementById(id);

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

  function roleLower(u) {
    return String((u && u.role) || '').toLowerCase();
  }

  function isEmployee(role) {
    return role === 'empleado' || role === 'employee';
  }

  function isRRHH(role) {
    return role === 'rrhh' || role === 'admin' || role === 'superadmin';
  }

  function uid(u) { return u && (u.user_id || u.id || u.uid); }

  async function fetchJSON(url, init) {
    const res = await fetch(url, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      throw new Error(data.message || 'Error');
    }
    return data;
  }

  function monthToYYYYMM(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  }

  function money(v) {
    const n = Number(v || 0);
    return n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function statusBadge(st) {
    const s = String(st || 'PENDIENTE').toUpperCase();
    const span = document.createElement('span');
    span.className = 'inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold';
    if (s === 'APROBADO') span.className += ' bg-green-100 text-green-700';
    else if (s === 'RECHAZADO') span.className += ' bg-red-100 text-red-700';
    else span.className += ' bg-amber-100 text-amber-700';
    span.textContent = s;
    return span;
  }

  function card() {
    const c = document.createElement('div');
    c.className = 'p-3 rounded-2xl border bg-white shadow-sm';
    return c;
  }

  function btn(text, cls) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.className = cls;
    return b;
  }

  function input(type, placeholder='') {
    const i = document.createElement('input');
    i.type = type;
    i.placeholder = placeholder;
    i.className = 'w-full px-3 py-2 rounded-xl border bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-200';
    return i;
  }

  function textarea(placeholder='') {
    const t = document.createElement('textarea');
    t.placeholder = placeholder;
    t.rows = 3;
    t.className = 'w-full px-3 py-2 rounded-xl border bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-200';
    return t;
  }

  function labelRow(label, el) {
    const w = document.createElement('div');
    const l = document.createElement('div');
    l.className = 'text-sm font-semibold text-gray-700 mb-1';
    l.textContent = label;
    w.appendChild(l);
    w.appendChild(el);
    return w;
  }

  async function loadAdvances(ctx) {
    const params = new URLSearchParams();
    params.set('tenant_id', String(ctx.tenant_id));
    // Para RRHH no filtramos por mes para evitar que se “pierdan” pendientes.
    if (isEmployee(ctx.role)) {
      params.set('month', ctx.month);
      params.set('user_id', String(uid(ctx.user)));
    }
    const data = await fetchJSON(`${API}?action=get_advances&${params.toString()}`);
    return data.data || [];
  }

  async function addAdvance(ctx, amount, comment, file) {
    const fd = new FormData();
    fd.append('user_id', String(uid(ctx.user)));
    fd.append('tenant_id', String(ctx.tenant_id));
    fd.append('amount', String(amount));
    // El backend espera "comments"
    fd.append('comments', comment || '');
    if (file && file.files && file.files[0]) fd.append('file_attachment', file.files[0]);
    return await fetchJSON(`${API}?action=add_advance`, { method: 'POST', body: fd });
  }

  async function decideAdvance(ctx, id, status, decision_comment='') {
    const body = JSON.stringify({
      tenant_id: ctx.tenant_id,
      decided_by: uid(ctx.user),
      advance_id: id,
      status,
      decision_comment
    });
    return await fetchJSON(`${API}?action=update_advance_status`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  }

  function renderEmployeeLeft(ctx) {
    $('subTitle').textContent = 'Solicitá un adelanto (requiere aprobación de RRHH)';
    const lp = $('leftPanel');
    lp.innerHTML = '';

    const title = document.createElement('div');
    title.className = 'text-lg font-semibold';
    title.textContent = 'Nueva solicitud';

    const amt = input('number', 'Monto');
    amt.step = '0.01';
    amt.min = '0';

    const comm = textarea('Comentario (opcional)');

    const file = document.createElement('input');
    file.type = 'file';
    file.className = 'w-full text-sm';

    const send = btn('Enviar solicitud', 'w-full mt-2 px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:opacity-95');

    send.onclick = async () => {
      const v = Number(amt.value || 0);
      if (!v || v <= 0) { toast('Ingresá un monto válido'); return; }
      send.disabled = true;
      try {
        await addAdvance(ctx, v, comm.value, file);
        toast('Solicitud enviada');
        amt.value = '';
        comm.value = '';
        file.value = '';
        // Forzar mes actual para que el adelanto reci�n creado siempre aparezca
        const mesActual = monthToYYYYMM(new Date());
        ctx.month = mesActual;
        const mfEl = document.getElementById('monthFilter');
        if (mfEl) mfEl.value = mesActual;
        await refresh(ctx);
        // Refrescar la lista "Solicitudes en curso" en el panel empleado
        const listEl = document.getElementById('rp-emp-solicitudes-list');
        if (listEl) listEl.dataset.rpLoading = '0';
        try { if (window.parent && typeof window.parent.rpRefreshSolicitudesEmpleado === "function") window.parent.rpRefreshSolicitudesEmpleado(); } catch{}
        try { if (window.parent && typeof window.parent.rpUpdatePedidosBadge === "function") window.parent.rpUpdatePedidosBadge(); } catch{}
      } catch (e) {
        toast(e.message || 'Error');
      } finally {
        send.disabled = false;
      }
    };

    lp.appendChild(title);
    lp.appendChild(document.createElement('div')).className = 'h-3';
    lp.appendChild(labelRow('Monto *', amt));
    lp.appendChild(labelRow('Comentario', comm));
    lp.appendChild(labelRow('Adjunto (opcional)', file));
    lp.appendChild(send);

    const note = document.createElement('div');
    note.className = 'mt-3 text-xs text-gray-500';
    note.textContent = 'El estado quedará registrado y visible para vos y RRHH.';
    lp.appendChild(note);
  }

  function renderRRHHLeft(ctx) {
    $('subTitle').textContent = 'Aprobación y seguimiento de adelantos';
    const lp = $('leftPanel');
    lp.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'space-y-2';

    const p = document.createElement('div');
    p.className = 'text-sm text-gray-700';
    p.innerHTML = '<span class="font-semibold">Estados:</span> Pendiente / Aprobado / Rechazado.';

    const hint = document.createElement('div');
    hint.className = 'text-xs text-gray-500';
    hint.textContent = 'Al aprobar o rechazar, el empleado lo verá en su historial del mes.';

    box.appendChild(p);
    box.appendChild(hint);
    lp.appendChild(box);
  }

  function renderList(ctx, advances) {
    const list = $('list');
    list.innerHTML = '';

    if (!advances.length) {
      const empty = document.createElement('div');
      empty.className = 'text-sm text-gray-500';
      empty.textContent = 'Sin solicitudes para este mes.';
      list.appendChild(empty);
      return;
    }

    advances.forEach(a => {
      const c = card();

      const top = document.createElement('div');
      top.className = 'flex items-start justify-between gap-3';

      const info = document.createElement('div');
      info.className = 'space-y-1';

      const t = document.createElement('div');
      t.className = 'font-semibold text-sm text-gray-900';
      t.textContent = `Adelanto: $ ${money(a.amount)}`;

      const meta = document.createElement('div');
      meta.className = 'text-xs text-gray-600';
      const empName = a.user_name || a.employee_name || '';
      const empLegajo = a.user_legajo || a.legajo || '';
      const empDni = a.user_dni || a.dni || '';
      const who = empName ? `${empName}${empLegajo ? ` · Legajo ${empLegajo}` : ''}${empDni ? ` · DNI ${empDni}` : ''}` : '';
      const date = a.created_at ? String(a.created_at).slice(0, 10) : '';
      meta.textContent = [who, date].filter(Boolean).join(' · ');

      info.appendChild(t);
      info.appendChild(meta);

      if (a.comment) {
        const comm = document.createElement('div');
        comm.className = 'text-sm text-gray-700';
        comm.textContent = a.comment;
        info.appendChild(comm);
      }

      if (a.attachment_path) {
        const ln = document.createElement('a');
        ln.href = `/${a.attachment_path}`;
        ln.target = '_blank';
        ln.className = 'text-sm text-blue-700 font-semibold underline';
        ln.textContent = 'Ver adjunto';
        info.appendChild(ln);
      }

      top.appendChild(info);
      top.appendChild(statusBadge(a.status));
      c.appendChild(top);

      // Empleado: permitir editar/cancelar si está pendiente
      if (isEmployee(ctx.role) && ((String(a.status||'').toUpperCase().trim() || 'PENDIENTE') === 'PENDIENTE')) {
        const actions = document.createElement('div');
        actions.className = 'mt-3 flex items-center justify-end gap-2';

        const bEdit = btn('Editar', 'px-3 py-2 rounded-xl bg-white border text-gray-900 text-sm font-semibold hover:bg-gray-50');
        const bCancel = btn('Cancelar', 'px-3 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold hover:opacity-95');

        bEdit.onclick = async () => {
          const newAmount = Number(prompt('Nuevo monto:', String(a.amount || '')) || 0);
          if (!newAmount || newAmount <= 0) { toast('Monto inválido'); return; }
          const newComments = prompt('Comentario (opcional):', String(a.comments || a.comment || '') ) || '';
          bEdit.disabled = true; bCancel.disabled = true;
          try {
            const body = JSON.stringify({ advance_id: a.id, user_id: uid(ctx.user), tenant_id: ctx.tenant_id, amount: newAmount, comments: newComments });
            await fetchJSON(`${API}?action=update_my_advance`, { method:'POST', headers:{'Content-Type':'application/json'}, body });
            toast('Actualizado');
            await refresh(ctx);
          } catch (e) {
            toast(e.message || 'Error');
          } finally {
            bEdit.disabled = false; bCancel.disabled = false;
          }
        };

        bCancel.onclick = async () => {
          if (!confirm('¿Cancelar este adelanto?')) return;
          bEdit.disabled = true; bCancel.disabled = true;
          try {
            const body = JSON.stringify({ advance_id: a.id, user_id: uid(ctx.user), tenant_id: ctx.tenant_id });
            await fetchJSON(`${API}?action=cancel_my_advance`, { method:'POST', headers:{'Content-Type':'application/json'}, body });
            toast('Cancelado');
            await refresh(ctx);
          } catch (e) {
            toast(e.message || 'Error');
          } finally {
            bEdit.disabled = false; bCancel.disabled = false;
          }
        };

        actions.appendChild(bEdit);
        actions.appendChild(bCancel);
        c.appendChild(actions);
      }

      if (isRRHH(ctx.role) && ((String(a.status||'').toUpperCase().trim() || 'PENDIENTE') === 'PENDIENTE')) {
        const actions = document.createElement('div');
        actions.className = 'mt-3 flex items-center justify-end gap-2';
        const bOk = btn('Aprobar', 'px-3 py-2 rounded-xl bg-green-600 text-white text-sm font-semibold hover:opacity-95');
        const bNo = btn('Rechazar', 'px-3 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold hover:opacity-95');

        bOk.onclick = async () => {
          bOk.disabled = true; bNo.disabled = true;
          try {
            await decideAdvance(ctx, a.id, 'APROBADO');
            toast('Aprobado');
            await refresh(ctx);
            try { if (window.parent && typeof window.parent.rpUpdatePedidosBadge === "function") window.parent.rpUpdatePedidosBadge(); } catch{}
          } catch (e) { toast(e.message || 'Error'); }
          finally { bOk.disabled = false; bNo.disabled = false; }
        };

        bNo.onclick = async () => {
          const reason = prompt('Motivo (opcional):', '') || '';
          bOk.disabled = true; bNo.disabled = true;
          try {
            await decideAdvance(ctx, a.id, 'RECHAZADO', reason);
            toast('Rechazado');
            await refresh(ctx);
            try { if (window.parent && typeof window.parent.rpUpdatePedidosBadge === "function") window.parent.rpUpdatePedidosBadge(); } catch{}
          } catch (e) { toast(e.message || 'Error'); }
          finally { bOk.disabled = false; bNo.disabled = false; }
        };

        actions.appendChild(bOk);
        actions.appendChild(bNo);
        c.appendChild(actions);
      }

      // Si se decidió, mostramos nota
      if (a.decision_comment) {
        const dc = document.createElement('div');
        dc.className = 'mt-2 text-xs text-gray-600';
        dc.textContent = `Comentario RRHH: ${a.decision_comment}`;
        c.appendChild(dc);
      }

      list.appendChild(c);
    });
  }

  async function refresh(ctx) {
    const advances = await loadAdvances(ctx);
    $('listTitle').textContent = isEmployee(ctx.role) ? 'Mis solicitudes' : 'Solicitudes de la empresa';
    $('listSub').textContent = isEmployee(ctx.role) ? 'Estado visible en tu historial' : 'Aprobá o rechazá las pendientes';
    renderList(ctx, advances);
  }

  async function main() {
    const user = getUser();
    if (!user) { window.location.href = '/'; return; }

    const role = roleLower(user);
    const tenant_id = Number(user.tenant_id || 0);
    if (!tenant_id && role !== 'superadmin') {
      toast('No hay empresa seleccionada');
      return;
    }

    $('userBadge').textContent = `${user.name || 'Usuario'} (${String(user.role || '').toUpperCase()})`;

    const btnClose = $('btnCloseOverlay');
    if (btnClose) {
      btnClose.onclick = () => {
        try { window.parent && window.parent.postMessage('rp_overlay_close', '*'); } catch { /* ignore */ }
        if (window.top === window) window.location.href = '/';
      };
    }

    const ctx = {
      user,
      role,
      tenant_id,
      month: monthToYYYYMM(new Date())
    };

    // month filter
    $('monthFilter').value = ctx.month;
    $('monthFilter').addEventListener('change', async () => {
      ctx.month = $('monthFilter').value || monthToYYYYMM(new Date());
      try { await refresh(ctx); } catch (e) { toast(e.message || 'Error'); }
    });

    if (isEmployee(role)) renderEmployeeLeft(ctx);
    else renderRRHHLeft(ctx);

    try {
      await refresh(ctx);
    } catch (e) {
      toast(e.message || 'Error');
    }
  }

  main();
})();
