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

  const REQUEST_TYPES = [
    'Vacaciones',
    'Licencia Médica',
    'Licencia por Estudio',
    'Licencia por Mudanza',
    'Licencia por Casamiento',
    'Licencia por Fallecimiento de Familiar',
    'Licencia por Cuidado de Familiar',
    'Licencia por Maternidad',
    'Licencia por Paternidad',
    'Licencia por Carga Pública',
  ];

  // Tipos de eventos admitidos. Se incluye "No laborable" para puentes turísticos
  // o días con motivo religioso que no se consideran feriado nacional.
  const EVENT_TYPES = ['Feriado', 'No laborable', 'Reunión', 'Evento', 'Capacitación', 'Otro'];
const EVENT_STYLES = {
  // Feriados nacionales se muestran en rojo
  'Feriado':       { pill: 'bg-red-50 text-red-700 border-red-100',       dot: 'bg-red-500' },
  // Días no laborables (puentes turísticos, festividades religiosas) se muestran en gris
  'No laborable':  { pill: 'bg-slate-50 text-slate-700 border-slate-200', dot: 'bg-slate-400' },
  'Reunión':       { pill: 'bg-blue-50 text-blue-700 border-blue-100',     dot: 'bg-blue-500' },
  'Capacitación':  { pill: 'bg-emerald-50 text-emerald-700 border-emerald-100', dot: 'bg-emerald-500' },
  // Los eventos genéricos se muestran en verde para alinearse con la paleta solicitada.
  'Evento':        { pill: 'bg-green-50 text-green-800 border-green-100', dot: 'bg-green-500' },
  'Otro':          { pill: 'bg-gray-50 text-gray-800 border-gray-100',    dot: 'bg-gray-500' },
};

const REQUEST_STYLES = {
  'Vacaciones': { pill: 'bg-amber-50 text-amber-800 border-amber-100', dot: 'bg-amber-500' },
};
// Lista de feriados y días no laborables para 2026.
// Estos se utilizan para marcar automáticamente en el calendario.
// Fuente: https://www.argentina.gob.ar/jefatura/feriados-nacionales-2026
// Lista de feriados y días no laborables para 2026.
// Incluye feriados nacionales (tipo "Feriado") y puentes turísticos o festividades religiosas (tipo "No laborable").
// Fuente: https://www.argentina.gob.ar/jefatura/feriados-nacionales-2026
const HOLIDAYS_2026 = [
  { date: '2026-01-01', title: 'Año Nuevo', type: 'Feriado' },
  { date: '2026-02-16', title: 'Carnaval', type: 'Feriado' },
  { date: '2026-02-17', title: 'Carnaval', type: 'Feriado' },
  // Día puente previo al Día de la Memoria (fin de semana largo)
  { date: '2026-03-23', title: 'Feriado con fines turísticos', type: 'No laborable' },
  { date: '2026-03-24', title: 'Día Nacional de la Memoria por la Verdad y la Justicia', type: 'Feriado' },
  // Fecha religiosa (Id al-Fitr) considerada día no laborable
  { date: '2026-03-20', title: 'Aid al-Fitr (Fiesta del Fin del Ayuno)', type: 'No laborable' },
  { date: '2026-04-02', title: 'Día del Veterano y de los Caídos en la Guerra de Malvinas', type: 'Feriado' },
  { date: '2026-04-03', title: 'Viernes Santo', type: 'Feriado' },
  { date: '2026-05-01', title: 'Día del Trabajador', type: 'Feriado' },
  { date: '2026-05-25', title: 'Día de la Revolución de Mayo', type: 'Feriado' },
  // Feriado con fines turísticos previo a Güemes (fin de semana largo)
  { date: '2026-06-15', title: 'Feriado con fines turísticos', type: 'No laborable' },
  { date: '2026-06-17', title: 'Paso a la Inmortalidad del General Don Martín Miguel de Güemes', type: 'Feriado' },
  { date: '2026-06-20', title: 'Paso a la Inmortalidad del General Manuel Belgrano', type: 'Feriado' },
  { date: '2026-07-09', title: 'Día de la Independencia', type: 'Feriado' },
  // Feriado con fines turísticos posterior a Independencia
  { date: '2026-07-10', title: 'Feriado con fines turísticos', type: 'No laborable' },
  { date: '2026-08-17', title: 'Paso a la Inmortalidad del General José de San Martín', type: 'Feriado' },
  { date: '2026-10-12', title: 'Día del Respeto a la Diversidad Cultural', type: 'Feriado' },
  { date: '2026-11-20', title: 'Día de la Soberanía Nacional', type: 'Feriado' },
  // Puente turístico posterior al Día de la Soberanía Nacional
  { date: '2026-11-23', title: 'Feriado con fines turísticos', type: 'No laborable' },
  { date: '2026-12-07', title: 'Feriado con fines turísticos', type: 'No laborable' },
  { date: '2026-12-08', title: 'Inmaculada Concepción de María', type: 'Feriado' },
  { date: '2026-12-25', title: 'Navidad', type: 'Feriado' },
];

function styleForItem(it) {
  if (!it) return { pill: 'bg-gray-50 text-gray-800 border-gray-100', dot: 'bg-gray-500' };
  if (it.kind === 'event') {
    const t = (it.event_type || 'Evento');
    return EVENT_STYLES[t] || EVENT_STYLES['Evento'];
  }
  if (it.kind === 'request') {
    const t = (it.request_type || it.type || it.title || '');
    if ((t || '').toLowerCase().includes('vac')) return REQUEST_STYLES['Vacaciones'];
    return { pill: 'bg-gray-50 text-gray-800 border-gray-100', dot: 'bg-gray-400' };
  }
  return { pill: 'bg-gray-50 text-gray-800 border-gray-100', dot: 'bg-gray-500' };
}

// Hover card para calendario
let _hoverEl = null;
let _hoverHideT = null;

function ensureHoverEl() {
  if (_hoverEl) return _hoverEl;
  const el = document.createElement('div');
  el.id = 'dayHoverCard';
  el.className = 'hidden fixed z-50 w-[360px] max-w-[92vw] rounded-2xl border bg-white shadow-xl p-3';
  el.style.pointerEvents = 'auto';
  el.addEventListener('mouseenter', () => { if (_hoverHideT) { clearTimeout(_hoverHideT); _hoverHideT = null; } });
  el.addEventListener('mouseleave', () => scheduleHideHover());
  document.body.appendChild(el);
  _hoverEl = el;
  return el;
}

function scheduleHideHover() {
  const el = ensureHoverEl();
  if (_hoverHideT) clearTimeout(_hoverHideT);
  _hoverHideT = setTimeout(() => {
    el.classList.add('hidden');
  }, 650); // más tolerancia para mover el mouse al tooltip
}

function positionHoverNear(anchorEl) {
  const el = ensureHoverEl();
  const r = anchorEl.getBoundingClientRect();
  const pad = 10;

  // prefer right, else left
  let x = r.right + pad;
  let y = r.top;

  const vw = window.innerWidth;
  const vh = window.innerHeight;

  // measure
  el.classList.remove('hidden');
  el.style.left = '0px';
  el.style.top = '0px';
  const er = el.getBoundingClientRect();

  if (x + er.width > vw - 8) x = Math.max(8, r.left - er.width - pad);
  if (y + er.height > vh - 8) y = Math.max(8, vh - er.height - 8);

  el.style.left = `${Math.round(x)}px`;
  el.style.top = `${Math.round(y)}px`;
}

function renderDayHover(ctx, dateKey, items, anchorEl) {
  const el = ensureHoverEl();
  // Al mostrar el popover de un día, cancelamos cualquier temporizador previo
  // para ocultar el tooltip. Esto permite pasar el mouse de un día a otro
  // sin que se cierre brevemente.
  if (_hoverHideT) {
    clearTimeout(_hoverHideT);
    _hoverHideT = null;
  }

  const date = parseYMD(dateKey);
  const title = date ? `${date.getDate()}/${String(date.getMonth()+1).padStart(2,'0')}/${date.getFullYear()}` : dateKey;

  const wrap = document.createElement('div');
  wrap.className = 'space-y-2';

  const top = document.createElement('div');
  top.className = 'flex items-center justify-between gap-2';
  const h = document.createElement('div');
  h.className = 'font-semibold text-sm text-gray-900';
  h.textContent = title;

  const bClose = document.createElement('button');
  bClose.className = 'text-xs px-2 py-1 rounded-lg border hover:bg-gray-50';
  bClose.textContent = 'Cerrar';
  bClose.onclick = () => { el.classList.add('hidden'); };

  top.appendChild(h);
  top.appendChild(bClose);
  wrap.appendChild(top);

  const list = document.createElement('div');
  list.className = 'space-y-1';

  const safeItems = (items || []).slice(0, 6);
  if (!safeItems.length) {
    const empty = document.createElement('div');
    empty.className = 'text-xs text-gray-500';
    empty.textContent = 'Sin eventos ni ausencias.';
    list.appendChild(empty);
  } else {
    safeItems.forEach(it => {
      const st = styleForItem(it);
      const row = document.createElement('div');
      row.className = `text-xs px-2 py-1 rounded-xl border ${st.pill} truncate`;
      row.title = it.full || it.title || '';
      row.textContent = it.title || '';
      list.appendChild(row);
    });
    if ((items || []).length > 6) {
      const more = document.createElement('div');
      more.className = 'text-xs text-gray-500';
      more.textContent = `+${(items || []).length - 6} más`;
      list.appendChild(more);
    }
  }

  wrap.appendChild(list);

  const actions = document.createElement('div');
  actions.className = 'pt-1 flex items-center justify-end gap-2';

  const bView = document.createElement('button');
  bView.className = 'text-xs px-3 py-2 rounded-xl border hover:bg-gray-50';
  bView.textContent = 'Ver';
  bView.onclick = () => {
    el.classList.add('hidden');
    openModal('Día', dateKey, buildDayDetailModal(ctx, dateKey, items || []));
  };
  actions.appendChild(bView);

  if (isRRHH(ctx.role)) {
    const bNew = document.createElement('button');
    // Usamos azul en lugar de violeta para alinear con la nueva paleta
    bNew.className = 'text-xs px-3 py-2 rounded-xl bg-blue-600 text-white font-semibold hover:opacity-95';
    bNew.textContent = '+ Evento';
    bNew.onclick = () => {
      el.classList.add('hidden');
      openModal('Crear Evento', 'Crea un evento para todos los empleados o uno específico', buildEventModal(ctx, ctx.employees || [], { start_date: dateKey, end_date: '' }));
    };
    actions.appendChild(bNew);
  }

  if (isEmployee(ctx.role)) {
    const bReq = btn('+ Nueva solicitud', 'px-3 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:opacity-95');
    bReq.onclick = () => {
      closeModal();
      openModal('Nueva solicitud', 'Pedí vacaciones o licencia (podés adjuntar certificado ahora o más tarde)', buildRequestModal(ctx, { start_date: dateKey, end_date: '' }));
    };
    actions.appendChild(bReq);
  }

  // Eliminamos el segundo botón duplicado de solicitud para empleados.

  wrap.appendChild(actions);

  el.innerHTML = '';
  el.appendChild(wrap);

  positionHoverNear(anchorEl);
  el.classList.remove('hidden');
}

function buildDayDetailModal(ctx, dateKey, items) {
  const wrap = document.createElement('div');
  wrap.className = 'space-y-3';

  const list = document.createElement('div');
  list.className = 'space-y-2';

  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'text-sm text-gray-500';
    empty.textContent = 'No hay eventos ni ausencias en este día.';
    list.appendChild(empty);
  } else {
    items.forEach(it => {
      const st = styleForItem(it);
      // Contenedor de la tarjeta de evento/solicitud
      const card = document.createElement('div');
      card.className = `rounded-2xl border p-3 ${st.pill}`;

      // Forzar contraste incluso si hay overrides globales con !important
      card.style.setProperty('color', '#111827', 'important');

      // Encabezado: título y acciones (para RRHH en eventos)
      const head = document.createElement('div');
      head.className = 'flex items-start justify-between gap-2';
      const titleEl = document.createElement('div');
      titleEl.className = 'font-semibold text-sm';
      titleEl.style.setProperty('color', '#111827', 'important');
      titleEl.textContent = it.title || '';
      head.appendChild(titleEl);

      // Acciones solo para eventos y roles RRHH/superadmin
      if (it.kind === 'event' && isRRHH(ctx.role)) {
        const act = document.createElement('div');
        act.className = 'flex items-center gap-1';
        // Botón editar
        const bEdit = document.createElement('button');
        bEdit.type = 'button';
        bEdit.className = 'text-xs px-2 py-1 rounded-lg border bg-blue-600 text-white hover:opacity-90';
        bEdit.textContent = 'Editar';
        bEdit.onclick = () => {
          // Cerrar modal actual y abrir formulario de edición
          closeModal();
          const def = {
            event_id: it.id,
            start_date: it.start_date,
            end_date: it.end_date,
            event_type: it.event_type,
            // Para prellenar utilizamos raw si existe, sino las propiedades básicas
            title: (it.raw && it.raw.title) || it.title || '',
            description: (it.raw && it.raw.description) || '',
            scope_all: it.scope_all,
            user_ids: Array.isArray(it.user_ids) ? it.user_ids.slice() : [],
            raw: it.raw
          };
          openModal('Editar Evento', 'Modificá los datos del evento', buildEventModal(ctx, ctx.employees || [], def));
        };
        // Botón eliminar
        const bDel = document.createElement('button');
        bDel.type = 'button';
        bDel.className = 'text-xs px-2 py-1 rounded-lg border bg-red-600 text-white hover:opacity-90';
        bDel.textContent = 'Eliminar';
        bDel.onclick = async () => {
          if (!confirm('¿Estás seguro de que querés eliminar este evento?')) return;
          bDel.disabled = true;
          try {
            await fetchJSON(`${API}?action=delete_event&event_id=${encodeURIComponent(it.id)}&tenant_id=${encodeURIComponent(ctx.tenant_id)}`, { method: 'POST' });
            toast('Evento eliminado');
            closeModal();
            await refresh(ctx);
          } catch (e) {
            toast(e.message || 'Error');
          } finally {
            bDel.disabled = false;
          }
        };
        act.appendChild(bEdit);
        act.appendChild(bDel);
        head.appendChild(act);
      }

      card.appendChild(head);
      // Descripción si existe
      const dEl = document.createElement('div');
      dEl.className = 'text-xs mt-1 break-words';
      dEl.style.color = '#1f2937'; // gray-800
      // Resumir URLs largas
      const full = (it.full || '').trim();
      const summarized = full
        ? full.replace(/https?:\/\/\S+/g, (m) => m.slice(0, 50) + (m.length > 50 ? '…' : ''))
        : '';
      dEl.textContent = summarized;
      if (it.full) card.appendChild(dEl);
      list.appendChild(card);
    });
  }

  wrap.appendChild(list);

  const actions = document.createElement('div');
  actions.className = 'pt-2 flex items-center justify-end gap-2';
  const bClose = btn('Cerrar', 'px-3 py-2 rounded-xl border text-sm hover:bg-gray-50');
  bClose.onclick = closeModal;
  actions.appendChild(bClose);

  if (isRRHH(ctx.role)) {
    const bNew = btn('+ Crear Evento', 'px-3 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:opacity-95');
    bNew.onclick = () => {
      closeModal();
      openModal('Crear Evento', 'Crea un evento para todos los empleados o uno específico', buildEventModal(ctx, ctx.employees || [], { start_date: dateKey, end_date: '' }));
    };
    actions.appendChild(bNew);
  }

  if (isEmployee(ctx.role)) {
    const bReq = btn('+ Nueva Solicitud', 'px-3 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:opacity-95');
    bReq.onclick = () => {
      closeModal();
      openModal('Nueva solicitud', 'Pedí vacaciones o licencia (podés adjuntar certificado ahora o más tarde)', buildRequestModal(ctx, { start_date: dateKey, end_date: '' }));
    };
    actions.appendChild(bReq);
  }

  wrap.appendChild(actions);
  return wrap;
}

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

  // roles compatibles (algunos entornos guardan 'empleado')
  function isEmployee(role) {
    const r = (role || '').toLowerCase();
    return r === 'employee' || r === 'empleado';
  }
  function isRRHH(role) {
    const r = (role || '').toLowerCase();
    return r === 'rrhh' || r === 'admin' || r === 'superadmin';
  }
  function isSuper(role) { return (role || '').toLowerCase() === 'superadmin'; }

  function uid(u){ return (u && (u.id || u.user_id || u.uid)) ? (u.id || u.user_id || u.uid) : 0; }

  async function fetchJSON(url, opts) {
    const res = await fetch(url, opts);
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.ok === false) {
      throw new Error(j.message || 'Error');
    }
    return j;
  }

  function fmtMonthYear(d) {
    const meses = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
    return `${meses[d.getMonth()]} ${d.getFullYear()}`;
  }

  function ymd(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function parseYMD(s) {
    const [y, m, d] = (s || '').split('-').map(n => parseInt(n, 10));
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d);
  }

  function addDays(date, n) {
    const d = new Date(date);
    d.setDate(d.getDate() + n);
    return d;
  }

  function clampRangeDays(start, end, limit=120) {
    const out = [];
    const s = new Date(start), e = new Date(end);
    let cur = new Date(s);
    let i = 0;
    while (cur <= e && i < limit) {
      out.push(new Date(cur));
      cur.setDate(cur.getDate() + 1);
      i++;
    }
    return out;
  }

  function openModal(title, sub, bodyEl) {
    $('modalTitle').textContent = title || '';
    $('modalSub').textContent = sub || '';
    const mb = $('modalBody');
    mb.innerHTML = '';
    mb.appendChild(bodyEl);
    $('modal').classList.remove('hidden');
    $('modal').classList.add('flex');
  }

  function closeModal() {
    $('modal').classList.add('hidden');
    $('modal').classList.remove('flex');
  }

  function btn(text, classes='') {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.className = classes || 'px-3 py-2 rounded-lg border text-sm hover:bg-gray-50';
    return b;
  }

  function inputLabel(label, inputEl) {
    const wrap = document.createElement('div');
    wrap.className = 'space-y-1';
    const l = document.createElement('div');
    l.className = 'text-xs font-semibold text-gray-700';
    l.textContent = label;
    wrap.appendChild(l);
    wrap.appendChild(inputEl);
    return wrap;
  }

  function mkInput(type='text', placeholder='') {
    const i = document.createElement('input');
    i.type = type;
    i.placeholder = placeholder;
    i.className = 'w-full px-3 py-2 rounded-xl border bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-200';
    return i;
  }

  function mkSelect(options) {
    const s = document.createElement('select');
    s.className = 'w-full px-3 py-2 rounded-xl border bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-200';
    for (const o of options) {
      const opt = document.createElement('option');
      opt.value = o;
      opt.textContent = o;
      s.appendChild(opt);
    }
    return s;
  }

  function card() {
    const d = document.createElement('div');
    d.className = 'rounded-2xl border p-3 bg-white';
    return d;
  }

  function statusBadge(status) {
    const s = (status || '').toLowerCase();
    const span = document.createElement('span');
    span.className = 'inline-flex items-center px-2 py-1 rounded-lg text-xs border';
    if (s === 'aprobado') { span.className += ' bg-green-50 text-green-700 border-green-200'; span.textContent = 'Aprobada'; }
    else if (s === 'rechazado') { span.className += ' bg-red-50 text-red-700 border-red-200'; span.textContent = 'Rechazada'; }
    else if (s === 'cancelado' || s === 'cancelada') { span.className += ' bg-slate-50 text-slate-700 border-slate-200'; span.textContent = 'Cancelada'; }
    else { span.className += ' bg-yellow-50 text-yellow-700 border-yellow-200'; span.textContent = 'Pendiente'; }
    return span;
  }

  function isVacationType(t) {
    const s = (t || '').toLowerCase();
    return s.includes('vac');
  }

  function certBadge(status) {
    const s = (status || '').toLowerCase();
    let style = 'background:#e5e7eb;color:#374151';
    let label = status || '—';
    if (s === 'aprobado') { style = 'background:#dcfce7;color:#15803d'; label = 'Certificado: aprobado'; }
    else if (s === 'rechazado') { style = 'background:#fee2e2;color:#b91c1c'; label = 'Certificado: rechazado'; }
    // FIX: en "pendiente" el texto blanco no se lee bien sobre fondo gris en algunos layouts
    else if (s === 'pendiente') { style = 'background:#fff7ed;color:#9a3412;border:1px solid #fb923c;font-weight:800'; label = '⏳ Certificado pendiente'; }
    else if (s === 'pendiente_adjuntar' || s === 'missing') { style = 'background:#fef3c7;color:#92400e'; label = 'Certificado: pendiente adjuntar'; }
    else if (s) { label = `Certificado: ${status}`; }
    const el = document.createElement('span');
    el.style.cssText = `display:inline-flex;align-items:center;padding:2px 8px;border-radius:9999px;font-size:12px;font-weight:700;${style}`;
    el.textContent = label;
    // Proteger el badge para que patchCertificateStatusLabels no lo sobreescriba
    el.dataset.rpNoCert = '1';
    el.dataset.rpCertLabel = '1';
    return el;
  }

  /* ── Previsualización de certificado médico (usa showCertModal de rp-features-patch) ── */
  function openCertPreview(requestId, tenantId, title, filePath) {
    const viewUrl = `${API}?action=view_request_attachment&request_id=${encodeURIComponent(requestId)}&tenant_id=${encodeURIComponent(tenantId)}`;
    const dlUrl   = `${API}?action=download_request_attachment&request_id=${encodeURIComponent(requestId)}&tenant_id=${encodeURIComponent(tenantId)}`;
    // Determinar tipo por extensión del adjunto
    const ext = (filePath || '').split('?')[0].split('#')[0].split('.').pop().toLowerCase();
    const type = ['jpg','jpeg','png','gif','webp'].includes(ext) ? 'image' : 'pdf';
    // Intentar showCertModal: primero en parent (iframe), luego en window actual
    const showFn = (typeof window.parent?.showCertModal === 'function')
      ? window.parent.showCertModal
      : (typeof window.showCertModal === 'function' ? window.showCertModal : null);
    if (showFn) {
      showFn(viewUrl, dlUrl, type, title || 'Certificado Médico');
    } else {
      // Fallback: abrir en pestaña nueva
      window.open(viewUrl, '_blank');
    }
  }

  function buildCalendar(container, monthDate, itemsByDay, ctx) {
    container.innerHTML = '';

    const weekdays = ['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'];
    const head = document.createElement('div');
    head.className = 'grid grid-cols-7 gap-2 text-xs text-gray-500';
    weekdays.forEach(w => {
      const c = document.createElement('div');
      c.className = 'px-2';
      c.textContent = w;
      head.appendChild(c);
    });
    container.appendChild(head);

    const first = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1);
    const last = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0);

    // Convert JS Sunday=0..Saturday=6 to Monday=0..Sunday=6
    const firstDow = (first.getDay() + 6) % 7;
    const gridStart = addDays(first, -firstDow);

    const grid = document.createElement('div');
    grid.className = 'mt-2 grid grid-cols-7 gap-2';

    const today = new Date();
    const todayKey = ymd(today);

    for (let i = 0; i < 42; i++) {
      const d = addDays(gridStart, i);
      const key = ymd(d);

      const cell = document.createElement('div');
      cell.className = 'min-h-[92px] rounded-2xl border bg-white px-2 py-2 overflow-hidden';
      // Resalta el día actual con un aro verde en lugar de violeta
      if (key === todayKey) cell.className += ' ring-2 ring-green-200';
      // Si el día pertenece a otro mes, aplicar opacidad
      if (d.getMonth() !== monthDate.getMonth()) cell.className += ' opacity-60';

      const top = document.createElement('div');
      top.className = 'flex items-center justify-between';
      const num = document.createElement('div');
      num.className = 'text-sm font-semibold text-gray-800';
      num.textContent = String(d.getDate());
      top.appendChild(num);

      // Dots de estado (eventos / ausencias) para visualizar rápido
      const dots = document.createElement('div');
      dots.className = 'flex items-center gap-1';
      const dayItems = itemsByDay.get(key) || [];
      const seen = new Set();
      dayItems.forEach(it => {
        const keyT = (it.kind === 'event')
          ? ('e:' + (it.event_type || 'Evento'))
          : ('r:' + (it.request_type || it.type || 'Solicitud'));
        if (seen.has(keyT)) return;
        if (seen.size >= 3) return; // máximo 3 dots para no saturar
        seen.add(keyT);
        const st = styleForItem(it);
        const dot = document.createElement('span');
        dot.className = `inline-block w-2 h-2 rounded-full ${st.dot}`;
        dots.appendChild(dot);
      });
      top.appendChild(dots);

      cell.appendChild(top);

      const list = document.createElement('div');
      list.className = 'mt-2 space-y-1';
      const items = itemsByDay.get(key) || [];

      // Marcado visual por eventos/ausencias
      // Si hay al menos un feriado en el día, usar borde rojo
      if (items.some(it => it.kind === 'event' && (it.event_type || '').toLowerCase() === 'feriado')) {
        cell.className += ' border-red-200';
      } else {
        // Si hay cualquier otro evento, usar borde verde
        if (items.some(it => it.kind === 'event')) cell.className += ' border-green-200';
      }
      // Las solicitudes se marcan con ámbar
      if (items.some(it => it.kind === 'request')) cell.className += ' border-amber-200';

      const show = items.slice(0, 2);
      show.forEach(it => {
        const pill = document.createElement('div');
        pill.className = 'text-[11px] px-2 py-1 rounded-xl border truncate';
        const st = styleForItem(it);
        pill.className += ` ${st.pill}`;
        // Forzar legibilidad y evitar textos interminables en el chip
        // Forzar contraste incluso si hay overrides globales con !important
        pill.style.setProperty('color', '#111827', 'important');
        pill.title = it.full || it.title || '';
        pill.textContent = shortTitle(it.title || '', 18);
        list.appendChild(pill);
      });
      if (items.length > 2) {
        const more = document.createElement('div');
        more.className = 'text-[11px] text-gray-500 px-2';
        more.textContent = `+${items.length - 2} más`;
        list.appendChild(more);
      }

      cell.appendChild(list);

      // Hover: ver items del día + acceso rápido a crear evento (RRHH)
      cell.addEventListener('mouseenter', () => {
        const safeCtx = ctx || { role: '', employees: [], tenant_id: 0, user: null };
        renderDayHover(safeCtx, key, items, cell);
      });
      cell.addEventListener('mouseleave', () => scheduleHideHover());

      // Click: detalle completo del día
      cell.addEventListener('click', (e) => {
        // Evitar que el click dispare cuando se selecciona texto del tooltip
        const safeCtx = ctx || { role: '', employees: [], tenant_id: 0, user: null };
        openModal('Día', key, buildDayDetailModal(safeCtx, key, items));
      });

      grid.appendChild(cell);
    }

    container.appendChild(grid);
  }

  function expandItemsForCalendar(items) {
    const map = new Map(); // yyyy-mm-dd -> array
    for (const it of items) {
      const s = parseYMD(it.start_date);
      if (!s) continue;
      const e = parseYMD(it.end_date || it.start_date) || s;
      const days = clampRangeDays(s, e, 180);
      for (const d of days) {
        const key = ymd(d);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(it);
      }
    }
    // sort per day: events first maybe
    for (const [k, arr] of map.entries()) {
      arr.sort((a, b) => {
        // Primero eventos sobre solicitudes
        if (a.kind !== b.kind) {
          return (a.kind === 'event') ? -1 : 1;
        }
        // Dentro de eventos: priorizar feriados
        if (a.kind === 'event' && b.kind === 'event') {
          const aF = (a.event_type || '').toLowerCase() === 'feriado';
          const bF = (b.event_type || '').toLowerCase() === 'feriado';
          if (aF && !bF) return -1;
          if (!aF && bF) return 1;
        }
        return 0;
      });
    }
    return map;
  }

  // Texto corto para chips del calendario
  function shortTitle(t, max = 18) {
    const s = String(t || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    if (s.length <= max) return s;
    return s.slice(0, max - 1) + '…';
  }

  async function loadData(ctx) {
    const { user, tenant_id, role } = ctx;

    const items = [];

    // Eventos
    try {
      const ev = await fetchJSON(`${API}?action=get_events&tenant_id=${encodeURIComponent(tenant_id)}${isEmployee(role) ? `&user_id=${encodeURIComponent(uid(user))}` : ''}`);
      const evRows = ev.data || [];
      for (const e of evRows) {
        // Parse assigned user IDs. El campo `user_ids` viene como cadena separada por comas
        // agregada desde el backend. Si no existe, queda como array vacío.
        const userIds = String(e.user_ids || '')
          .split(',')
          .map(x => parseInt(x, 10))
          .filter(v => !isNaN(v) && v > 0);
        items.push({
          kind: 'event',
          id: e.id,
          start_date: e.start_date,
          end_date: e.end_date || e.start_date,
          event_type: e.event_type,
          title: `${e.event_type}: ${e.title}`,
          full: e.description ? `${e.title} — ${e.description}` : e.title,
          raw: e,
          user_ids: userIds,
          scope_all: String(e.scope_all || '0') === '1'
        });
      }
    } catch (e) {
      // ignore
    }

    // Solicitudes aprobadas (para calendario)
    try {
      const base = `${API}?action=get_requests&tenant_id=${encodeURIComponent(tenant_id)}&status=aprobado` + (isEmployee(role) ? `&user_id=${encodeURIComponent(uid(user))}` : '');
      const rq = await fetchJSON(base);
      const rqRows = rq.data || [];
      for (const r of rqRows) {
        const who = isEmployee(role) ? '' : (r.user_name ? `${r.user_name}: ` : '');
        items.push({
          kind: 'request',
          start_date: r.start_date,
          end_date: r.end_date || r.start_date,
          request_type: r.type,
          title: `${who}${r.type}`,
          full: `${who}${r.type}`,
        });
      }
    } catch (e) {
      // ignore
    }

    // Inyectar feriados y días no laborables de 2026 para todos los roles.
    // Cada entrada de HOLIDAYS_2026 tiene un tipo (Feriado o No laborable) para
    // determinar su estilo y prefijo.
    try {
      (HOLIDAYS_2026 || []).forEach(h => {
        const type = h.type || 'Feriado';
        items.push({
          kind: 'event',
          start_date: h.date,
          end_date: h.date,
          event_type: type,
          title: `${type}: ${h.title}`,
          full: h.title,
        });
      });
    } catch (e) {
      // no interrumpir si HOLIDAYS_2026 no está definido
    }

    // Listas laterales
    let pending = [];
    let mine = [];
    try {
      if (isRRHH(role)) {
        const pr = await fetchJSON(`${API}?action=get_requests&tenant_id=${encodeURIComponent(tenant_id)}&status=pendiente`);
        pending = pr.data || [];
        // Historial completo para ver/descargar certificados de solicitudes ya procesadas
        try {
          const hr = await fetchJSON(`${API}?action=get_requests&tenant_id=${encodeURIComponent(tenant_id)}`);
          ctx.allRequests = (hr.data || []).filter(r => r.file_attachment);
        } catch(e) { ctx.allRequests = []; }
      } else if (isEmployee(role)) {
        const mr = await fetchJSON(`${API}?action=get_requests&tenant_id=${encodeURIComponent(tenant_id)}&user_id=${encodeURIComponent(uid(user))}`);
        mine = mr.data || [];
      }
    } catch (e) {
      // ignore
    }

    // Filtrar eventos erróneos: eliminar feriados/no laborables del 11 de febrero de 2026
    const filteredItems = items.filter(it => {
      if (it.kind === 'event' && (it.event_type === 'Feriado' || it.event_type === 'No laborable') && it.start_date === '2026-02-11') {
        return false;
      }
      return true;
    });
    return { calendarItems: filteredItems, pendingRequests: pending, myRequests: mine };
  }

  async function loadEmployees(tenant_id) {
    try {
      const r = await fetchJSON(`${API}?action=get_employees&tenant_id=${encodeURIComponent(tenant_id)}`);
      return r.data || [];
    } catch {
      return [];
    }
  }

  function renderSideRRHH(ctx, pending) {
    $('sideTitle').textContent = 'Solicitudes';
    $('sideSub').textContent = 'Gestiona las solicitudes de vacaciones y licencias de tus empleados';
    const cont = $('sideContent');
    cont.innerHTML = '';
    // Marcar el contenedor para que rp-features-patch NO inyecte botones de documentos firmados aquí
    cont.setAttribute('data-rp-no-sign-inject', '1');

    if (!pending.length) {
      const empty = document.createElement('div');
      empty.className = 'text-sm text-gray-500';
      empty.textContent = 'No hay solicitudes pendientes.';
      cont.appendChild(empty);
      return;
    }

    pending.slice(0, 20).forEach(r => {
      const c = card();
      const top = document.createElement('div');
      top.className = 'flex items-start justify-between gap-3';

      const info = document.createElement('div');
      info.className = 'space-y-1';
      const t = document.createElement('div');
      t.className = 'font-semibold text-sm text-gray-900';
      // Aseguramos mostrar el tipo incluso si r.type está vacío; por ejemplo, algunas licencias médicas no envían el tipo.
      const typeLabel = r.type && String(r.type).trim() !== '' ? r.type : 'Licencia Médica';
      t.textContent = `${r.user_name || 'Empleado'} — ${typeLabel}`;
      const d = document.createElement('div');
      d.className = 'text-xs text-gray-600';
      d.textContent = `${r.start_date}${r.end_date ? ' a ' + r.end_date : ''}`;
      info.appendChild(t);
      info.appendChild(d);

      top.appendChild(info);
      top.appendChild(statusBadge(r.status));

      c.appendChild(top);

      // Certificado (para licencias)
      const certRequired = !!(r.cert_required && String(r.cert_required) !== '0') || !isVacationType(r.type);
      const hasCert = !!(r.file_attachment);
      if (certRequired) {
        const line = document.createElement('div');
        line.className = 'mt-2 flex items-center justify-between gap-2';
        line.appendChild(certBadge(r.cert_status || (hasCert ? 'pendiente' : 'pendiente_adjuntar')));
        if (hasCert) {
          const bView = btn('Ver certificado', 'text-xs font-semibold text-blue-700 hover:underline cursor-pointer');
          bView.onclick = () => openCertPreview(r.id, ctx.tenant_id, r.user_name || 'Certificado Médico', r.file_attachment);
          line.appendChild(bView);
        }
        c.appendChild(line);
      }

      const actions = document.createElement('div');
      actions.className = 'mt-3 flex flex-wrap gap-2';
      const bOk = btn('Aprobar', 'px-3 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:opacity-95');
      const bNo = btn('Rechazar', 'px-3 py-2 rounded-xl border text-sm hover:bg-gray-50');

      // Acciones de certificado (si corresponde)
      if (((r.cert_required && String(r.cert_required) !== '0') || !isVacationType(r.type)) && r.file_attachment) {
        const bCok = btn('Aprobar certificado', 'px-3 py-2 rounded-xl bg-green-600 text-white text-sm font-semibold hover:opacity-95');
        const bCno = btn('Rechazar certificado', 'px-3 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold hover:opacity-95');

        bCok.onclick = async () => {
          bCok.disabled = true;
          try {
            await fetchJSON(`${API}?action=update_request_cert_status`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ request_id: r.id, cert_status: 'aprobado' })
            });
            toast('Certificado aprobado');
            await refresh(ctx);
          } catch (e) {
            toast(e.message || 'Error');
          } finally { bCok.disabled = false; }
        };

        bCno.onclick = async () => {
          bCno.disabled = true;
          try {
            await fetchJSON(`${API}?action=update_request_cert_status`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ request_id: r.id, cert_status: 'rechazado' })
            });
            toast('Certificado rechazado');
            await refresh(ctx);
          } catch (e) {
            toast(e.message || 'Error');
          } finally { bCno.disabled = false; }
        };

        actions.appendChild(bCok);
        actions.appendChild(bCno);
      }

      bOk.onclick = async () => {
        bOk.disabled = true;
        try {
          await fetchJSON(`${API}?action=update_request_status`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ request_id: r.id, status: 'aprobado' })
          });
          toast('Solicitud aprobada');
          await refresh(ctx);
          try { if (window.parent && typeof window.parent.rpUpdatePedidosBadge === "function") window.parent.rpUpdatePedidosBadge(); } catch{}
        } catch (e) {
          toast(e.message || 'Error');
        } finally { bOk.disabled = false; }
      };

      bNo.onclick = async () => {
        bNo.disabled = true;
        try {
          await fetchJSON(`${API}?action=update_request_status`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ request_id: r.id, status: 'rechazado' })
          });
          toast('Solicitud rechazada');
          await refresh(ctx);
          try { if (window.parent && typeof window.parent.rpUpdatePedidosBadge === "function") window.parent.rpUpdatePedidosBadge(); } catch{}
        } catch (e) {
          toast(e.message || 'Error');
        } finally { bNo.disabled = false; }
      };

      actions.appendChild(bOk);
      actions.appendChild(bNo);
      c.appendChild(actions);

      // Empleado: permitir editar/cancelar si está pendiente
      if (isEmployee(ctx.role) && ((String(r.status||'').toLowerCase().trim() || 'pendiente') === 'pendiente')) {
        const actions = document.createElement('div');
        actions.className = 'mt-3 flex items-center justify-end gap-2';

        const bEdit = btn('Editar', 'px-3 py-2 rounded-xl bg-white border text-gray-900 text-sm font-semibold hover:bg-gray-50');
        const bCancel = btn('Cancelar', 'px-3 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold hover:opacity-95');

        bEdit.onclick = () => {
          openModal('Editar solicitud', 'Podés modificar fechas y comentario (mientras esté pendiente)', buildEditRequestModal(ctx, r));
        };

        bCancel.onclick = async () => {
          if (!confirm('¿Cancelar esta solicitud?')) return;
          bEdit.disabled = true; bCancel.disabled = true;
          try {
            const body = JSON.stringify({ request_id: r.id, user_id: uid(ctx.user), tenant_id: ctx.tenant_id });
            await fetchJSON(`${API}?action=cancel_my_request`, { method:'POST', headers:{'Content-Type':'application/json'}, body });
            toast('Solicitud cancelada');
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


      cont.appendChild(c);
    });

    // ── Historial de Certificados (solicitudes ya procesadas con adjunto) ──
    const allWithCert = (ctx.allRequests || []).filter(r => {
      const s = (r.status || '').toLowerCase();
      return s !== 'pendiente' && r.file_attachment;
    });
    if (allWithCert.length > 0) {
      const sep = document.createElement('div');
      sep.style.cssText = 'margin-top:20px;padding-top:16px;border-top:1px solid #e5e7eb;';
      const sepTitle = document.createElement('div');
      sepTitle.style.cssText = 'font-size:13px;font-weight:700;color:#374151;margin-bottom:10px;';
      sepTitle.textContent = '📎 Historial de Certificados';
      sep.appendChild(sepTitle);

      allWithCert.slice(0, 30).forEach(r => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;background:#f9fafb;border-radius:10px;margin-bottom:6px;';

        const info = document.createElement('div');
        const typeLabel = r.type && String(r.type).trim() !== '' ? r.type : 'Licencia Médica';
        info.style.cssText = 'font-size:12px;color:#374151;flex:1;min-width:0;';
        info.innerHTML = '<span style="font-weight:600">' + (r.user_name || 'Empleado') + '</span> — ' + typeLabel
          + '<br><span style="color:#6b7280;">' + (r.start_date || '') + (r.end_date ? ' a ' + r.end_date : '') + '</span>';

        const btns = document.createElement('div');
        btns.style.cssText = 'display:flex;gap:6px;flex-shrink:0;';

        const bView = document.createElement('button');
        bView.textContent = 'Ver';
        bView.style.cssText = 'font-size:11px;font-weight:600;color:#2563eb;background:none;border:none;cursor:pointer;padding:2px 4px;text-decoration:underline;';
        bView.onclick = () => openCertPreview(r.id, ctx.tenant_id, r.user_name + ' — ' + typeLabel, r.file_attachment);

        const dlUrl = API + '?action=download_request_attachment&request_id=' + encodeURIComponent(r.id) + '&tenant_id=' + encodeURIComponent(ctx.tenant_id);
        const bDl = document.createElement('a');
        bDl.textContent = '⬇';
        bDl.title = 'Descargar certificado';
        bDl.href = dlUrl;
        bDl.target = '_blank';
        bDl.style.cssText = 'font-size:13px;color:#059669;cursor:pointer;padding:2px 4px;text-decoration:none;';

        btns.appendChild(bView);
        btns.appendChild(bDl);
        row.appendChild(info);
        row.appendChild(btns);
        sep.appendChild(row);
      });

      cont.appendChild(sep);
    }
  }

  function renderSideEmployee(ctx, myRequests) {
    $('sideTitle').textContent = 'Mis solicitudes';
    $('sideSub').textContent = 'Tus vacaciones y licencias (el calendario solo muestra las aprobadas)';
    const cont = $('sideContent');
    cont.innerHTML = '';

    if (!myRequests.length) {
      const empty = document.createElement('div');
      empty.className = 'text-sm text-gray-500';
      empty.textContent = 'Todavía no tenés solicitudes.';
      cont.appendChild(empty);
      return;
    }

    myRequests.slice(0, 25).forEach(r => {
      const c = card();
      const top = document.createElement('div');
      top.className = 'flex items-start justify-between gap-3';
      const info = document.createElement('div');
      info.className = 'space-y-1';
      const t = document.createElement('div');
      t.className = 'font-semibold text-sm text-gray-900';
      t.textContent = r.type;
      const d = document.createElement('div');
      d.className = 'text-xs text-gray-600';
      d.textContent = `${r.start_date}${r.end_date ? ' a ' + r.end_date : ''}`;
      info.appendChild(t);
      info.appendChild(d);
      top.appendChild(info);
      top.appendChild(statusBadge(r.status));
      c.appendChild(top);

      // Empleado: permitir editar/cancelar si la solicitud está pendiente
      if (isEmployee(ctx.role) && ((String(r.status||'').toLowerCase().trim() || 'pendiente') === 'pendiente')) {
        const actions = document.createElement('div');
        actions.className = 'mt-3 flex items-center justify-end gap-2';

        const bEdit = btn('Editar', 'px-3 py-2 rounded-xl bg-white border text-gray-900 text-sm font-semibold hover:bg-gray-50');
        const bCancel = btn('Cancelar', 'px-3 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold hover:opacity-95');

        bEdit.onclick = () => {
          openModal('Editar solicitud', 'Podés modificar fechas y comentario (mientras esté pendiente)', buildEditRequestModal(ctx, r));
        };

        bCancel.onclick = async () => {
          if (!confirm('¿Cancelar esta solicitud?')) return;
          bEdit.disabled = true; bCancel.disabled = true;
          try {
            const body = JSON.stringify({ request_id: r.id, user_id: uid(ctx.user), tenant_id: ctx.tenant_id });
            await fetchJSON(`${API}?action=cancel_my_request`, { method:'POST', headers:{'Content-Type':'application/json'}, body });
            toast('Solicitud cancelada');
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

      // Certificado (para licencias)
      const certRequired = !!(r.cert_required && String(r.cert_required) !== '0');
      const hasCert = !!(r.file_attachment);
      if (!isVacationType(r.type) || certRequired) {
        const line = document.createElement('div');
        line.className = 'mt-2 flex items-center justify-between gap-2';
        line.appendChild(certBadge(r.cert_status || (hasCert ? 'pendiente' : 'pendiente_adjuntar')));

        if (!hasCert && (certRequired || !isVacationType(r.type))) {
          const bUp = btn('Adjuntar certificado', 'px-3 py-1.5 rounded-xl border text-xs hover:bg-gray-50');
          bUp.onclick = () => openModal('Adjuntar certificado', 'Subí el certificado para que RRHH lo pueda aprobar', buildCertUploadModal(ctx, r));
          line.appendChild(bUp);
        }
        if (hasCert) {
          const bView = btn('Ver certificado', 'text-xs font-semibold text-blue-700 hover:underline cursor-pointer');
          bView.onclick = () => openCertPreview(r.id, ctx.tenant_id, 'Mi Certificado', r.file_attachment);
          line.appendChild(bView);
        }
        c.appendChild(line);
      }

      cont.appendChild(c);
    });
  }

  function buildCertUploadModal(ctx, request) {
    const wrap = document.createElement('div');
    wrap.className = 'space-y-4';
    const file = document.createElement('input');
    file.type = 'file';
    file.className = 'w-full text-sm';

    wrap.appendChild(inputLabel('Certificado (archivo)', file));

    const actions = document.createElement('div');
    actions.className = 'pt-2 flex items-center justify-end gap-2';
    const bCancel = btn('Cancelar', 'px-3 py-2 rounded-xl border text-sm hover:bg-gray-50');
    const bSend = btn('Subir', 'px-3 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:opacity-95');
    bCancel.onclick = closeModal;
    bSend.onclick = async () => {
      if (!file.files || !file.files[0]) { toast('Seleccioná un archivo'); return; }
      bSend.disabled = true;
      try {
        const fd = new FormData();
        fd.append('request_id', String(request.id));
        fd.append('user_id', String(uid(ctx.user)));
        fd.append('tenant_id', String(ctx.tenant_id));
        fd.append('file_attachment', file.files[0]);
        const res = await fetch(`${API}?action=upload_request_certificate`, { method: 'POST', body: fd });
        const j = await res.json().catch(() => ({}));
        if (!res.ok || j.ok === false) throw new Error(j.message || 'Error');
        toast('Certificado subido (pendiente de aprobación)');
        closeModal();
        await refresh(ctx);
      } catch (e) {
        toast(e.message || 'Error');
      } finally { bSend.disabled = false; }
    };
    actions.appendChild(bCancel);
    actions.appendChild(bSend);
    wrap.appendChild(actions);
    return wrap;
  }

  
  function buildEditRequestModal(ctx, request) {
    const wrap = document.createElement('div');
    wrap.className = 'space-y-4';

    const inStart = mkInput('date');
    const inEnd = mkInput('date');
    inStart.value = request.start_date || '';
    inEnd.value = request.end_date || '';

    const txt = document.createElement('textarea');
    txt.className = 'w-full px-3 py-2 rounded-xl border bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-200';
    txt.placeholder = 'Comentarios (opcional)';
    txt.rows = 3;
    txt.value = request.comments || '';

    wrap.appendChild(inputLabel('Desde', inStart));
    wrap.appendChild(inputLabel('Hasta', inEnd));
    wrap.appendChild(inputLabel('Comentario', txt));

    const actions = document.createElement('div');
    actions.className = 'pt-2 flex items-center justify-end gap-2';
    const bCancel = btn('Cerrar', 'px-3 py-2 rounded-xl border text-sm hover:bg-gray-50');
    const bSave = btn('Guardar', 'px-3 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:opacity-95');
    bCancel.onclick = closeModal;
    bSave.onclick = async () => {
      if (!inStart.value) { toast('Indicá la fecha desde'); return; }
      if (inEnd.value && inEnd.value < inStart.value) { toast('La fecha hasta no puede ser menor'); return; }
      bSave.disabled = true;
      try {
        const body = JSON.stringify({
          request_id: request.id,
          user_id: uid(ctx.user),
          tenant_id: ctx.tenant_id,
          start_date: inStart.value,
          end_date: inEnd.value,
          comments: txt.value || ''
        });
        await fetchJSON(`${API}?action=update_my_request`, { method:'POST', headers:{'Content-Type':'application/json'}, body });
        toast('Solicitud actualizada');
        closeModal();
        await refresh(ctx);
      } catch (e) {
        toast(e.message || 'Error');
      } finally { bSave.disabled = false; }
    };
    actions.appendChild(bCancel);
    actions.appendChild(bSave);
    wrap.appendChild(actions);
    return wrap;
  }

function buildRequestModal(ctx, defaults = null) {
    const wrap = document.createElement('div');
    wrap.className = 'space-y-4';

    const selType = mkSelect(REQUEST_TYPES);
    const inStart = mkInput('date');
    const inEnd = mkInput('date');

    if (defaults && defaults.start_date) inStart.value = defaults.start_date;
    if (defaults && defaults.end_date) inEnd.value = defaults.end_date;
    const txt = document.createElement('textarea');
    txt.className = 'w-full px-3 py-2 rounded-xl border bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-200';
    txt.placeholder = 'Comentarios (opcional)';
    txt.rows = 3;

    const file = document.createElement('input');
    file.type = 'file';
    file.className = 'w-full text-sm';

    const fileHelp = document.createElement('div');
    fileHelp.className = 'text-xs text-gray-600 -mt-2';

    function updateFileHelp() {
      const t = selType.value;
      if (isVacationType(t)) {
        fileHelp.textContent = 'Adjunto opcional.';
      } else {
        fileHelp.textContent = 'Si no adjuntás certificado ahora, la solicitud quedará "pendiente de adjuntar certificado" (lo podés subir después).';
      }
    }
    selType.addEventListener('change', updateFileHelp);
    updateFileHelp();

    wrap.appendChild(inputLabel('Tipo de solicitud *', selType));
    wrap.appendChild(inputLabel('Fecha de inicio *', inStart));
    wrap.appendChild(inputLabel('Fecha de fin (opcional)', inEnd));
    wrap.appendChild(inputLabel('Comentarios', txt));
    wrap.appendChild(inputLabel('Adjunto / Certificado', file));
    wrap.appendChild(fileHelp);

    const actions = document.createElement('div');
    actions.className = 'pt-2 flex items-center justify-end gap-2';
    const bCancel = btn('Cancelar', 'px-3 py-2 rounded-xl border text-sm hover:bg-gray-50');
    const bSend = btn('Enviar solicitud', 'px-3 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:opacity-95');

    bCancel.onclick = closeModal;

    bSend.onclick = async () => {
      const type = selType.value;
      const start = inStart.value;
      const end = inEnd.value;
      if (!type || !start) { toast('Completá tipo y fecha de inicio'); return; }
      const needsCert = !isVacationType(type);

      bSend.disabled = true;
      try {
        const fd = new FormData();
        fd.append('user_id', String(uid(ctx.user)));
        fd.append('tenant_id', String(ctx.tenant_id));
        fd.append('type', type);
        fd.append('start_date', start);
        fd.append('end_date', end || '');
        fd.append('comments', txt.value || '');
        if (file.files && file.files[0]) fd.append('file_attachment', file.files[0]);

        const res = await fetch(`${API}?action=add_request`, { method: 'POST', body: fd });
        const j = await res.json().catch(() => ({}));
        if (!res.ok || j.ok === false) throw new Error(j.message || 'Error');
        toast(needsCert && !(file.files && file.files[0]) ? 'Solicitud enviada (pendiente de adjuntar certificado)' : 'Solicitud enviada');
        closeModal();
        await refresh(ctx);
        // Refrescar la lista "Solicitudes en curso" en el panel empleado
        const listEl = document.getElementById('rp-emp-solicitudes-list');
        if (listEl) listEl.dataset.rpLoading = '0';
        try { if (window.parent && typeof window.parent.rpRefreshSolicitudesEmpleado === "function") window.parent.rpRefreshSolicitudesEmpleado(); } catch{}
      } catch (e) {
        toast(e.message || 'Error');
      } finally {
        bSend.disabled = false;
      }
    };

    actions.appendChild(bCancel);
    actions.appendChild(bSend);
    wrap.appendChild(actions);

    return wrap;
  }

  function buildEventModal(ctx, employees, defaults = null) {
    const wrap = document.createElement('div');
    wrap.className = 'space-y-4';

    const inTitle = mkInput('text', 'Ej: Día de la Independencia');
    const inDesc = mkInput('text', 'Describe el evento (opcional)');
    const selType = mkSelect(EVENT_TYPES);
    const inStart = mkInput('date');
    const inEnd = mkInput('date');

    // Selector para asignación: todos o algunos empleados.
    const selAssign = mkSelect(['Todos los empleados', 'Algunos empleados']);
    const list = document.createElement('div');
    list.className = 'mt-2 max-h-44 overflow-auto rounded-xl border p-2 space-y-1 hidden';

    const checks = [];
    employees.forEach(emp => {
      const row = document.createElement('label');
      row.className = 'flex items-center gap-2 text-sm px-2 py-1 rounded-lg hover:bg-gray-50 cursor-pointer';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = emp.id;
      const name = document.createElement('span');
      name.textContent = `${emp.name || 'Empleado'}${emp.cuil_dni ? ' — ' + emp.cuil_dni : ''}`;
      row.appendChild(cb);
      row.appendChild(name);
      list.appendChild(row);
      checks.push(cb);
    });

    selAssign.onchange = () => {
      list.classList.toggle('hidden', selAssign.value !== 'Algunos empleados');
    };

    // Si se pasan valores por defecto (por ejemplo para editar un evento) pre-poblar los campos.
    const editing = defaults && defaults.event_id;
    if (defaults) {
      const raw = defaults.raw || {};
      // Título sin prefijo tipo: usar raw.title si existe; sino defaults.title
      inTitle.value = raw.title || defaults.title || '';
      inDesc.value = raw.description || defaults.description || '';
      if (defaults.event_type) selType.value = defaults.event_type;
      if (defaults.start_date) inStart.value = defaults.start_date;
      if (defaults.end_date) inEnd.value = defaults.end_date;
      // Asignación
      if (defaults.scope_all === false) {
        selAssign.value = 'Algunos empleados';
        list.classList.remove('hidden');
        if (Array.isArray(defaults.user_ids)) {
          checks.forEach(cb => {
            const id = parseInt(cb.value, 10);
            cb.checked = defaults.user_ids.includes(id);
          });
        }
      } else {
        selAssign.value = 'Todos los empleados';
        list.classList.add('hidden');
      }
    }

    wrap.appendChild(inputLabel('Título *', inTitle));
    wrap.appendChild(inputLabel('Descripción (opcional)', inDesc));
    wrap.appendChild(inputLabel('Tipo de evento *', selType));
    wrap.appendChild(inputLabel('Fecha de inicio *', inStart));
    wrap.appendChild(inputLabel('Fecha de fin (opcional)', inEnd));
    wrap.appendChild(inputLabel('Asignar a', selAssign));
    wrap.appendChild(list);

    const actions = document.createElement('div');
    actions.className = 'pt-2 flex items-center justify-end gap-2';
    const bCancel = btn('Cancelar', 'px-3 py-2 rounded-xl border text-sm hover:bg-gray-50');
    // Cambiar texto del botón según modo
    const bCreate = btn(editing ? 'Actualizar Evento' : 'Crear Evento', 'px-3 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:opacity-95');

    bCancel.onclick = closeModal;

    bCreate.onclick = async () => {
      const title = inTitle.value.trim();
      const start = inStart.value;
      if (!title || !start) { toast('Completá título y fecha de inicio'); return; }

      const scope_all = (selAssign.value === 'Todos los empleados');
      const user_ids = scope_all ? [] : checks.filter(c => c.checked).map(c => parseInt(c.value, 10)).filter(Boolean);
      if (!scope_all && user_ids.length === 0) { toast('Seleccioná al menos un empleado'); return; }

      bCreate.disabled = true;
      try {
        if (editing) {
          // Actualización del evento existente
          await fetchJSON(`${API}?action=update_event`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              event_id: defaults.event_id,
              tenant_id: ctx.tenant_id,
              title,
              description: inDesc.value.trim(),
              event_type: selType.value,
              start_date: start,
              end_date: inEnd.value || '',
              scope_all,
              user_ids
            })
          });
          toast('Evento actualizado');
        } else {
          // Creación de un nuevo evento
          await fetchJSON(`${API}?action=add_event`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              tenant_id: ctx.tenant_id,
              created_by: uid(ctx.user),
              title,
              description: inDesc.value.trim(),
              event_type: selType.value,
              start_date: start,
              end_date: inEnd.value || '',
              scope_all,
              user_ids
            })
          });
          toast('Evento creado');
        }
        closeModal();
        await refresh(ctx);
      } catch (e) {
        toast(e.message || 'Error');
      } finally { bCreate.disabled = false; }
    };

    actions.appendChild(bCancel);
    actions.appendChild(bCreate);
    wrap.appendChild(actions);

    return wrap;
  }

  /**
   * Construye el contenido del modal para actualizar el perfil del usuario.
   * Permite a cualquier usuario actualizar su email y contraseña.  Para roles
   * RRHH o SuperAdmin también muestra un selector para elegir otro empleado y
   * modificar su nombre y email.  No implementa cambio de contraseña para
   * terceros ya que el backend requiere contraseña actual para usuarios que no
   * están en first_login.
   */
  function buildAccountModal(ctx) {
    const wrap = document.createElement('div');
    wrap.className = 'space-y-4';

    // Determine if the current user can edit others
    const canEditOthers = isRRHH(ctx.role);

    let targetUserId = uid(ctx.user);
    let currentUser = ctx.user;

    // Select to choose employee if allowed
    let selUser = null;
    if (canEditOthers && ctx.employees && ctx.employees.length) {
      selUser = document.createElement('select');
      selUser.className = 'w-full px-3 py-2 rounded-xl border bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-200';
      ctx.employees.forEach(emp => {
        const opt = document.createElement('option');
        opt.value = emp.id;
        opt.textContent = `${emp.name || 'Empleado'}${emp.cuil_dni ? ' — ' + emp.cuil_dni : ''}`;
        selUser.appendChild(opt);
      });
      selUser.value = String(targetUserId);
      selUser.onchange = () => {
        const id = parseInt(selUser.value, 10);
        targetUserId = id;
        const emp = ctx.employees.find(e => (e.id || e.user_id) == id);
        if (emp) {
          // update fields for selected user
          inName.value = emp.name || '';
          inEmail.value = emp.email || '';
        }
      };
      wrap.appendChild(inputLabel('Seleccionar usuario', selUser));
    }

    // Fields for name and email
    const inName = mkInput('text', 'Nombre');
    const inEmail = mkInput('email', 'Correo');
    // Prefill with current user data (for editing self) or selected employee
    inName.value = currentUser.name || '';
    inEmail.value = currentUser.email || '';

    wrap.appendChild(inputLabel('Nombre', inName));
    wrap.appendChild(inputLabel('Email', inEmail));

    // Password fields only for editing own account
    const pwFields = document.createElement('div');
    if (!canEditOthers) {
      pwFields.className = 'space-y-2';
      const inCurrentPw = mkInput('password', 'Contraseña actual');
      const inNewPw = mkInput('password', 'Nueva contraseña');
      const inConfirmPw = mkInput('password', 'Confirmar nueva contraseña');
      pwFields.appendChild(inputLabel('Contraseña actual', inCurrentPw));
      pwFields.appendChild(inputLabel('Nueva contraseña', inNewPw));
      pwFields.appendChild(inputLabel('Confirmar contraseña', inConfirmPw));
      wrap.appendChild(pwFields);
    }

    // Actions
    const actions = document.createElement('div');
    actions.className = 'pt-2 flex items-center justify-end gap-2';
    const bCancel = btn('Cancelar', 'px-3 py-2 rounded-xl border text-sm hover:bg-gray-50');
    const bSave = btn('Guardar', 'px-3 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:opacity-95');
    bCancel.onclick = closeModal;
    bSave.onclick = async () => {
      bSave.disabled = true;
      try {
        // Construir payload para update_user.  Siempre enviamos nombre y email
        // ya que el backend solo actualiza los campos presentes.  Esto
        // permite modificar tanto campos propios como de otros usuarios.
        const upd = {
          user_id: targetUserId,
          name: inName.value.trim(),
          email: inEmail.value.trim()
        };
        try {
          await fetchJSON(`${API}?action=update_user`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(upd)
          });
          // Si se edita la propia cuenta, actualizamos localStorage y contexto
          if (targetUserId === uid(ctx.user)) {
            const u = { ...ctx.user, name: upd.name, email: upd.email };
            localStorage.setItem('rp_user', JSON.stringify(u));
            ctx.user = u;
          }
        } catch (e) {
          // fetchJSON ya lanza el error con mensaje
          throw e;
        }
        // Change password only when editing self and fields are present
        if (!canEditOthers) {
          const cur = pwFields.children[0].querySelector('input').value || '';
          const newPw = pwFields.children[1].querySelector('input').value || '';
          const conf = pwFields.children[2].querySelector('input').value || '';
          if (newPw || conf || cur) {
            if (!cur) { toast('Ingresá tu contraseña actual'); throw new Error(); }
            if (!newPw) { toast('Ingresá la nueva contraseña'); throw new Error(); }
            if (newPw !== conf) { toast('La confirmación no coincide'); throw new Error(); }
            await fetchJSON(`${API}?action=change_password`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ user_id: uid(ctx.user), current_password: cur, new_password: newPw })
            });
            toast('Contraseña actualizada');
          }
        }
        toast('Datos actualizados');
        closeModal();
      } catch (e) {
        if (e && e.message) { /* message se muestra en toast via fetchJSON */ }
      } finally { bSave.disabled = false; }
    };
    actions.appendChild(bCancel);
    actions.appendChild(bSave);
    wrap.appendChild(actions);
    return wrap;
  }

  async function refresh(ctx) {
    const data = await loadData(ctx);

    const itemsByDay = expandItemsForCalendar(data.calendarItems);
    $('monthLabel').textContent = fmtMonthYear(ctx.month);
    buildCalendar($('calendar'), ctx.month, itemsByDay, ctx);

    if (isRRHH(ctx.role)) renderSideRRHH(ctx, data.pendingRequests);
    else if (isEmployee(ctx.role)) renderSideEmployee(ctx, data.myRequests);

    return data;
  }

  async function main() {
    const user = getUser();
    if (!user) { window.location.href = '/'; return; }

    const role = (user.role || '').toLowerCase();
    const tenant_id = user.tenant_id || 0;

    // Si superadmin sin empresa seleccionada
    if (!tenant_id && isSuper(role)) {
      $('subTitle').textContent = 'Seleccioná una empresa desde el panel SuperAdmin.';
      $('calendar').innerHTML = '<div class="text-sm text-gray-600">No hay empresa seleccionada.</div>';
      $('sideContent').innerHTML = '<div class="text-sm text-gray-600">Volvé al panel y usá “Supervisar”.</div>';
      return;
    }

    // En Vacaciones y Licencias NO se debe editar "Mi cuenta".
    // Solo mostramos el badge informativo.
    $('userBadge').textContent = `${user.name || 'Usuario'} (${(user.role || '').toUpperCase()})`;

    const btnClose = $('btnCloseOverlay');
    if (btnClose) {
      btnClose.onclick = () => {
        try { window.parent && window.parent.postMessage('rp_overlay_close', '*'); } catch { /* ignore */ }
        // Si no está embebido, volvemos al inicio
        if (window.top === window) window.location.href = '/';
      };
    }

    $('modalClose').onclick = closeModal;
    $('modal').addEventListener('click', (e) => {
      if (e.target === $('modal')) closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });

    const ctx = {
      user,
      role,
      tenant_id,
      month: new Date(),
      employees: []
    };

    // Botones según rol
    if (isEmployee(role)) {
      $('btnNewRequest').classList.remove('hidden');
      $('btnNewRequest').onclick = () => openModal('Nueva solicitud', 'Vacaciones y licencias', buildRequestModal(ctx));
    }
    if (isRRHH(role)) {
      $('btnNewEvent').classList.remove('hidden');
      ctx.employees = await loadEmployees(tenant_id);
      $('btnNewEvent').onclick = () => openModal('Crear Evento', 'Crea un evento para todos los empleados o uno específico', buildEventModal(ctx, ctx.employees));
    }

    // Navegación mes
    $('btnToday').onclick = async () => { ctx.month = new Date(); await refresh(ctx); };
    $('btnPrev').onclick = async () => { ctx.month = new Date(ctx.month.getFullYear(), ctx.month.getMonth() - 1, 1); await refresh(ctx); };
    $('btnNext').onclick = async () => { ctx.month = new Date(ctx.month.getFullYear(), ctx.month.getMonth() + 1, 1); await refresh(ctx); };

    // Primera carga
    try {
      await refresh(ctx);
    } catch (e) {
      toast(e.message || 'Error');
    }
  }

  main();
})();
