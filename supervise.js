(() => {
  const API = '/api.php';
  const $ = (s) => document.querySelector(s);

  function getLSUser() {
    try { return JSON.parse(localStorage.getItem('rp_user') || 'null'); } catch { return null; }
  }

  function param(name) {
    return new URLSearchParams(location.search).get(name) || '';
  }

  async function fetchJson(url) {
    const r = await fetch(url);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.message || 'Error de red');
    return j;
  }

  function showMsg(text, kind = 'info') {
    const box = $('#msg');
    if (!box) return;
    box.classList.remove('hidden');
    box.textContent = text;
    box.style.color = kind === 'error' ? '#b91c1c' : (kind === 'ok' ? '#065f46' : '#0f172a');
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  function fmtDate(d) {
    if (!d) return '-';
    const s = String(d).slice(0, 10);
    const [y, m, da] = s.split('-');
    if (!y || !m || !da) return s;
    return `${da}/${m}/${y}`;
  }

  function fmtMoney(n) {
    const v = Number(n || 0);
    return v.toLocaleString('es-AR', { style: 'currency', currency: 'ARS' });
  }

  function statusPill(st) {
    const s = String(st || '').toLowerCase();
    let cls = 'bg-slate-100 text-slate-700';
    if (s === 'pendiente') cls = 'bg-amber-100 text-amber-800';
    if (s === 'aprobado') cls = 'bg-emerald-100 text-emerald-800';
    if (s === 'rechazado') cls = 'bg-rose-100 text-rose-800';
    return `<span class="px-2 py-1 rounded-full text-xs font-extrabold ${cls}">${esc(st || '-')}</span>`;
  }

  async function load({ onlyPending = false } = {}) {
    const me = getLSUser();
    if (!me) {
      showMsg('No hay sesión activa.', 'error');
      return;
    }

    const role = String(me.role || '').toLowerCase();
    if (!['rrhh','admin','superadmin'].includes(role)) {
      showMsg('No autorizado.', 'error');
      return;
    }

    // SuperAdmin puede no tener tenant_id — se permite continuar
    if (role !== 'superadmin' && !me.tenant_id) {
      showMsg('No hay empresa asignada a este usuario.', 'error');
      return;
    }

    const user_id = Number(param('user_id') || 0);
    if (!user_id) {
      showMsg('Falta user_id.', 'error');
      return;
    }

    const status = onlyPending ? 'pendiente' : '';
    const qsStatus = status ? `&status=${encodeURIComponent(status)}` : '';

    const root = document.getElementById('rp-supervise-root');
    if (root && user_id) root.dataset.userId = user_id;

    // Requests
    const reqRes = await fetchJson(`${API}?action=get_requests&tenant_id=${encodeURIComponent(me.tenant_id)}&user_id=${encodeURIComponent(user_id)}${qsStatus}`);
    const req = Array.isArray(reqRes.data) ? reqRes.data : [];

    // Advances
    const advRes = await fetchJson(`${API}?action=get_advances&tenant_id=${encodeURIComponent(me.tenant_id)}&user_id=${encodeURIComponent(user_id)}${qsStatus}`);
    const adv = Array.isArray(advRes.data) ? advRes.data : [];

    // Subtítulo
    const empName = (req[0]?.user_name) || (adv[0]?.user_name) || `ID ${user_id}`;
    const empDni = (req[0]?.cuil_dni) || (adv[0]?.user_dni) || '';
    $('#sub').textContent = `${empName}${empDni ? ` · DNI ${empDni}` : ''}`;

    // Render requests
    $('#reqCount').textContent = `${req.length} registro(s)`;
    $('#reqBody').innerHTML = req.length ? req.map(r => {
      const from = fmtDate(r.date_from || r.start_date || r.from_date);
      const to = fmtDate(r.date_to || r.end_date || r.to_date);
      const type = r.type || r.reason || '—';
      const hasCert = !!(r.file_attachment);
      const certHtml = hasCert
        ? `<button class="rp-sv-cert px-2 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold transition" data-rid="${esc(r.id)}" data-tid="${esc(me.tenant_id)}" data-fp="${esc(r.file_attachment)}" data-name="${esc(r.user_name || empName)}">📎 Ver</button>`
        : `<span class="text-slate-400 text-xs">—</span>`;
      return `
        <tr class="border-t">
          <td class="py-2 font-semibold text-slate-900">${esc(type)}</td>
          <td class="py-2">${esc(from)}</td>
          <td class="py-2">${esc(to)}</td>
          <td class="py-2">${statusPill(r.status)}</td>
          <td class="py-2">${certHtml}</td>
        </tr>`;
    }).join('') : `<tr><td colspan="5" class="py-6 text-center text-slate-500">Sin registros</td></tr>`;

    // Bind cert buttons
    document.querySelectorAll('.rp-sv-cert').forEach(b => {
      b.addEventListener('click', () => {
        const rid = b.dataset.rid;
        const tid = b.dataset.tid;
        const fp = b.dataset.fp || '';
        const nm = b.dataset.name || 'Certificado';
        const viewUrl = `${API}?action=view_request_attachment&request_id=${encodeURIComponent(rid)}&tenant_id=${encodeURIComponent(tid)}`;
        const dlUrl = `${API}?action=download_request_attachment&request_id=${encodeURIComponent(rid)}&tenant_id=${encodeURIComponent(tid)}`;
        const ext = (fp.split('?')[0].split('#')[0].split('.').pop() || '').toLowerCase();
        const type = ['jpg','jpeg','png','gif','webp'].includes(ext) ? 'image' : 'pdf';
        showCertModal(viewUrl, dlUrl, type, nm);
      });
    });

    // Documents (altas/bajas/cert)
    let docs = [];
    try {
      const docRes = await fetchJson(`${API}?action=get_documents&user_id=${encodeURIComponent(user_id)}`);
      docs = Array.isArray(docRes.data) ? docRes.data : [];
    } catch(e) { /* silence */ }

    $('#docCount').textContent = `${docs.length} documento(s)`;

    const docTypeLabel = { alta: 'Alta', baja: 'Baja', certificado: 'Certificado Médico' };
    $('#docBody').innerHTML = docs.length ? docs.map(d => {
      const tipo = docTypeLabel[String(d.type || d.doc_type || '').toLowerCase()] || (d.type || d.doc_type || '—');
      const period = d.period || '—';
      const st = String(d.status || '').toLowerCase();
      const stPill = st === 'firmado'
        ? '<span class="px-2 py-1 rounded-full text-xs font-extrabold bg-emerald-100 text-emerald-800">Firmado ✅</span>'
        : st === 'pendiente'
          ? '<span class="px-2 py-1 rounded-full text-xs font-extrabold bg-amber-100 text-amber-800">Pendiente</span>'
          : `<span class="px-2 py-1 rounded-full text-xs font-extrabold bg-slate-100 text-slate-700">${esc(d.status || '-')}</span>`;
      const signedAt = d.signed_at ? fmtDate(d.signed_at) : '—';
      const origPath = d.file_path || '';
      const signedPath = d.signed_file_path || '';

      let actions = '';
      if (origPath) {
        const origUrl = `/uploads/documents/${origPath}`;
        actions += `<button class="rp-sv-doc-view px-2 py-1 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold border border-slate-200 transition" data-url="${esc(origUrl)}" data-name="${esc(tipo+' '+period)}" data-type="pdf">📄 Original</button> `;
      }
      if (signedPath) {
        const signedUrl = `/uploads/documents/${signedPath}`;
        actions += `<button class="rp-sv-doc-view px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold border border-emerald-200 transition" data-url="${esc(signedUrl)}" data-name="${esc(tipo+' '+period+' (Firmado)')}" data-type="pdf">✅ Firmado</button>`;
      }
      if (!actions) actions = '<span class="text-slate-400 text-xs">—</span>';

      return `
        <tr class="border-t">
          <td class="py-2 font-semibold text-slate-900">${esc(tipo)}</td>
          <td class="py-2">${esc(period)}</td>
          <td class="py-2">${stPill}</td>
          <td class="py-2 text-slate-600">${esc(signedAt)}</td>
          <td class="py-2">${actions}</td>
        </tr>`;
    }).join('') : `<tr><td colspan="5" class="py-6 text-center text-slate-500">Sin documentos</td></tr>`;

    // Bind doc view buttons
    document.querySelectorAll('.rp-sv-doc-view').forEach(b => {
      b.addEventListener('click', () => {
        showCertModal(b.dataset.url, b.dataset.url, 'pdf', b.dataset.name || 'Documento');
      });
    });
    $('#advBody').innerHTML = adv.length ? adv.map(a => {
      const when = fmtDate(a.created_at);
      return `
        <tr class="border-t">
          <td class="py-2">${esc(when)}</td>
          <td class="py-2 font-semibold text-slate-900">${esc(fmtMoney(a.amount))}</td>
          <td class="py-2">${statusPill(a.status)}</td>
        </tr>`;
    }).join('') : `<tr><td colspan="3" class="py-6 text-center text-slate-500">Sin registros</td></tr>`;
  }

  /* ── Modal de previsualización de certificado (misma UX que recibos) ── */
  function showCertModal(viewUrl, downloadUrl, type, name) {
    let m = document.getElementById('rp-cert-m'); if (m) m.remove();
    m = document.createElement('div'); m.id = 'rp-cert-m';
    m.style.cssText = 'position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:24px;';

    if (!document.getElementById('rp-cert-spin-style')) {
      const st = document.createElement('style');
      st.id = 'rp-cert-spin-style';
      st.textContent = '@keyframes rp-cert-spin { to { transform: rotate(360deg); } }';
      document.head.appendChild(st);
    }

    let contentHtml;
    if (type === 'image') {
      contentHtml =
        '<div id="rp-cm-loader" style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;z-index:2;">' +
          '<div style="width:36px;height:36px;border:3px solid #e5e7eb;border-top-color:#2563eb;border-radius:50%;animation:rp-cert-spin .8s linear infinite;"></div>' +
          '<span style="font-size:13px;color:#64748b;font-weight:600;">Cargando certificado…</span></div>' +
        '<img id="rp-cm-content" src="'+viewUrl+'" style="max-width:100%;max-height:70vh;border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.1);position:relative;z-index:1;" />';
    } else {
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
          '<div><div style="font-weight:900;font-size:16px;color:#0f172a;">📋 Certificado Médico</div><div style="font-size:12px;color:#64748b;font-weight:600;">'+esc(name)+'</div></div>' +
          '<div style="display:flex;gap:8px;">' +
            '<a href="'+downloadUrl+'" target="_blank" style="padding:8px 16px;background:#2563eb;color:#fff;text-decoration:none;border-radius:10px;font-weight:800;font-size:11px;text-transform:uppercase;letter-spacing:.05em;display:inline-flex;align-items:center;gap:4px;">⬇ Descargar</a>' +
            '<a href="'+viewUrl+'" target="_blank" style="padding:8px 16px;background:#eff6ff;color:#2563eb;text-decoration:none;border:1.5px solid #2563eb;border-radius:10px;font-weight:800;font-size:11px;text-transform:uppercase;letter-spacing:.05em;display:inline-flex;align-items:center;gap:4px;">↗ Abrir en pestaña</a>' +
            '<button id="rp-cm-close" style="padding:8px 16px;background:#f1f5f9;color:#64748b;border:none;border-radius:10px;font-weight:800;font-size:11px;text-transform:uppercase;cursor:pointer;">Cerrar</button>' +
          '</div>' +
        '</div>' +
        '<div style="position:relative;flex:1;min-height:0;padding:0;display:flex;align-items:center;justify-content:center;background:#f1f5f9;overflow:hidden;">'+contentHtml+'</div>' +
      '</div>';
    document.body.appendChild(m);

    const contentEl = document.getElementById('rp-cm-content');
    const loaderEl = document.getElementById('rp-cm-loader');
    if (contentEl && loaderEl) {
      const hideLoader = () => { loaderEl.style.display = 'none'; };
      if (type === 'image') {
        contentEl.onload = hideLoader;
        contentEl.onerror = () => { loaderEl.innerHTML = '<span style="font-size:14px;color:#94a3b8;font-weight:600;">No se pudo cargar la imagen. Usá el botón Descargar.</span>'; };
      } else {
        contentEl.onload = hideLoader;
        setTimeout(hideLoader, 3000);
      }
      setTimeout(() => { if (loaderEl.style.display !== 'none') loaderEl.style.display = 'none'; }, 8000);
    }

    document.getElementById('rp-cm-bg').onclick = () => m.remove();
    document.getElementById('rp-cm-close').onclick = () => m.remove();
    const escH = (e) => { if (e.key === 'Escape') { m.remove(); document.removeEventListener('keydown', escH); } };
    document.addEventListener('keydown', escH);
  }

  function bind() {
    $('#btnClose').addEventListener('click', () => {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'closeOverlay' }, '*');
      } else {
        window.close();
      }
    });

    $('#btnPend').addEventListener('click', () => load({ onlyPending: true }).catch(e => showMsg(e.message, 'error')));
    $('#btnAll').addEventListener('click', () => load({ onlyPending: false }).catch(e => showMsg(e.message, 'error')));
  }

  document.addEventListener('DOMContentLoaded', () => {
    bind();
    load().catch(e => showMsg(e.message, 'error'));
  });
})();
