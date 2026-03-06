(() => {
  'use strict';

  const API = '/api.php';
  const LS_KEY_USER = 'rp_user';

  const $ = (id) => document.getElementById(id);

  function toast(msg) {
    const t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.add('hidden'), 2800);
  }

  function safeParseJSON(s) {
    try { return JSON.parse(s); } catch { return null; }
  }

  function getUser() {
    return safeParseJSON(localStorage.getItem(LS_KEY_USER) || 'null');
  }

  function uid(u) {
    return Number((u && (u.id || u.user_id || u.uid)) || 0) || 0;
  }

  function roleLower(u) {
    return String((u && (u.role || u.rol)) || '').toLowerCase();
  }

  function isSuper(role) {
    return String(role || '').toLowerCase() === 'superadmin';
  }

  function canUse(role) {
    const r = String(role || '').toLowerCase();
    return r === 'rrhh' || r === 'admin' || r === 'superadmin';
  }

  async function fetchJSON(url, opts) {
    const res = await fetch(url, opts);
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.ok === false) {
      throw new Error(j.message || 'Error');
    }
    return j;
  }

  function normalizeHeader(h) {
    return String(h || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function digits(s) {
    return String(s || '').replace(/\D+/g, '');
  }

  function toISODate(v) {
    // Acepta: YYYY-MM-DD o DD/MM/YYYY o Date o serial Excel
    if (!v) return '';

    if (v instanceof Date && !isNaN(v.getTime())) {
      const y = v.getFullYear();
      const m = String(v.getMonth() + 1).padStart(2, '0');
      const d = String(v.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }

    if (typeof v === 'number' && typeof XLSX !== 'undefined' && XLSX.SSF && XLSX.SSF.parse_date_code) {
      const d = XLSX.SSF.parse_date_code(v);
      if (d && d.y && d.m && d.d) {
        const y = d.y;
        const m = String(d.m).padStart(2, '0');
        const dd = String(d.d).padStart(2, '0');
        return `${y}-${m}-${dd}`;
      }
    }

    const s = String(v).trim();
    if (!s) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

    const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) {
      const dd = String(m[1]).padStart(2, '0');
      const mm = String(m[2]).padStart(2, '0');
      const yy = m[3];
      return `${yy}-${mm}-${dd}`;
    }

    return '';
  }

  function buildTemplateAOA() {
    return [
      ['legajo', 'nombre', 'dni', 'cuil', 'mail', 'puesto', 'fecha de ingreso'],
      ['1001', 'Juan Pérez', '30123456', '20123456789', 'juan@example.com', 'Vendedor', '2024-01-15'],
      ['1002', 'Ana Gómez', '28999888', '27289998880', 'ana@example.com', 'Cajera', '2023-11-01']
    ];
  }

  function downloadTemplateXLSX() {
    if (typeof XLSX === 'undefined') throw new Error('No se pudo cargar la librería XLSX');
    const ws = XLSX.utils.aoa_to_sheet(buildTemplateAOA());
    ws['!cols'] = [
      { wch: 10 }, // legajo
      { wch: 22 }, // nombre
      { wch: 10 }, // dni
      { wch: 14 }, // cuil
      { wch: 24 }, // mail
      { wch: 16 }, // puesto
      { wch: 16 }  // fecha
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'empleados');
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'plantilla_empleados.xlsx';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function downloadTemplateCSV() {
    // CSV con ';' (Excel AR lo abre en columnas)
    const aoa = buildTemplateAOA();
    const lines = aoa.map(row => row.map(v => {
      const s = String(v ?? '');
      // comillas si hay delimitador o comillas
      if (s.includes(';') || s.includes('"') || s.includes('\n')) {
        return '"' + s.replace(/"/g, '""') + '"';
      }
      return s;
    }).join(';'));
    const csv = lines.join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'plantilla_empleados.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function downloadTemplate() {
    // Preferimos descargar un .xlsx directo (queda en columnas en Excel).
    // Fallback: generar en el navegador.
    (async () => {
      try {
        const res = await fetch('/plantilla_empleados.xlsx', { method: 'HEAD', cache: 'no-store' });
        if (res.ok) {
          const a = document.createElement('a');
          a.href = '/plantilla_empleados.xlsx';
          a.download = 'plantilla_empleados.xlsx';
          document.body.appendChild(a);
          a.click();
          a.remove();
          return;
        }
      } catch { /* ignore */ }

      try { downloadTemplateXLSX(); }
      catch { downloadTemplateCSV(); }
    })();
  }

  function parseCSV(text) {
    // Parser simple con soporte ',' o ';' y comillas
    const raw = String(text || '').replace(/\r/g, '');
    const lines = raw.split('\n').filter(l => l.trim().length);
    if (!lines.length) return [];

    const head = lines[0];
    const comma = (head.match(/,/g) || []).length;
    const semi = (head.match(/;/g) || []).length;
    const sep = semi > comma ? ';' : ',';

    const parseLine = (line) => {
      const out = [];
      let cur = '';
      let inQ = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (inQ) {
          if (ch === '"') {
            if (line[i + 1] === '"') { cur += '"'; i++; }
            else inQ = false;
          } else {
            cur += ch;
          }
        } else {
          if (ch === '"') inQ = true;
          else if (ch === sep) { out.push(cur); cur = ''; }
          else cur += ch;
        }
      }
      out.push(cur);
      return out;
    };

    const headers = parseLine(lines[0]).map(h => h.trim());
    const out = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = parseLine(lines[i]);
      const obj = {};
      headers.forEach((h, idx) => { obj[h] = (cols[idx] ?? '').trim(); });
      out.push(obj);
    }
    return out;
  }

  function mapRow(obj) {
    const out = {
      legajo: '',
      nombre: '',
      dni: '',
      cuil: '',
      mail: '',
      puesto: '',
      fecha_ingreso: ''
    };

    const keyMap = new Map();
    for (const k of Object.keys(obj || {})) {
      keyMap.set(normalizeHeader(k), k);
    }

    function pick(...names) {
      for (const n of names) {
        const kk = keyMap.get(normalizeHeader(n));
        if (kk != null) return obj[kk];
      }
      return '';
    }

    out.legajo = String(pick('legajo')).trim();
    out.nombre = String(pick('nombre', 'name')).trim();
    out.dni = digits(pick('dni', 'documento'));
    out.cuil = digits(pick('cuil'));
    out.mail = String(pick('mail', 'email', 'correo')).trim();
    out.puesto = String(pick('puesto', 'position', 'cargo')).trim();
    out.fecha_ingreso = toISODate(pick('fecha de ingreso', 'fecha_ingreso', 'entry_date', 'ingreso'));

    return out;
  }

  function validateRow(r) {
    const missing = [];
    if (!r.legajo) missing.push('legajo');
    if (!r.nombre) missing.push('nombre');
    if (!r.dni) missing.push('dni');
    if (!r.cuil) missing.push('cuil');
    if (!r.mail) missing.push('mail');
    return missing;
  }

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function renderPreview(validRows, issues) {
    const preview = $('preview');
    preview.innerHTML = '';

    const wrap = document.createElement('div');
    wrap.className = 'space-y-3';

    if (issues.length) {
      const box = document.createElement('div');
      box.className = 'rounded-xl border bg-amber-50 text-amber-900 border-amber-200 p-3 text-sm';
      box.innerHTML = `<div class="font-semibold">Filas con problemas (no se importan):</div>`;
      const ul = document.createElement('ul');
      ul.className = 'mt-2 list-disc pl-5 space-y-1';
      for (const it of issues.slice(0, 25)) {
        const li = document.createElement('li');
        li.textContent = `Fila ${it.row}: ${it.message}`;
        ul.appendChild(li);
      }
      box.appendChild(ul);
      if (issues.length > 25) {
        const more = document.createElement('div');
        more.className = 'mt-2 text-xs opacity-80';
        more.textContent = `... y ${issues.length - 25} más`;
        box.appendChild(more);
      }
      wrap.appendChild(box);
    }

    const table = document.createElement('table');
    table.className = 'min-w-full text-sm';
    table.innerHTML = `
      <thead>
        <tr class="text-left text-xs text-gray-500 border-b">
          <th class="py-2 pr-3">Legajo</th>
          <th class="py-2 pr-3">Nombre</th>
          <th class="py-2 pr-3">DNI</th>
          <th class="py-2 pr-3">CUIL</th>
          <th class="py-2 pr-3">Mail</th>
          <th class="py-2 pr-3">Puesto</th>
          <th class="py-2 pr-3">Ingreso</th>
        </tr>
      </thead>
      <tbody></tbody>
    `;

    const tbody = table.querySelector('tbody');
    const show = validRows.slice(0, 50);
    for (const r of show) {
      const tr = document.createElement('tr');
      tr.className = 'border-b last:border-b-0';
      tr.innerHTML = `
        <td class="py-2 pr-3 whitespace-nowrap">${escapeHtml(r.legajo)}</td>
        <td class="py-2 pr-3">${escapeHtml(r.nombre)}</td>
        <td class="py-2 pr-3 whitespace-nowrap">${escapeHtml(r.dni)}</td>
        <td class="py-2 pr-3 whitespace-nowrap">${escapeHtml(r.cuil)}</td>
        <td class="py-2 pr-3">${escapeHtml(r.mail)}</td>
        <td class="py-2 pr-3">${escapeHtml(r.puesto || '—')}</td>
        <td class="py-2 pr-3 whitespace-nowrap">${escapeHtml(r.fecha_ingreso || '—')}</td>
      `;
      tbody.appendChild(tr);
    }

    const note = document.createElement('div');
    note.className = 'text-xs text-gray-500';
    note.textContent = validRows.length > 50
      ? `Mostrando 50 de ${validRows.length} filas válidas.`
      : `Mostrando ${validRows.length} filas válidas.`;

    wrap.appendChild(table);
    wrap.appendChild(note);
    preview.appendChild(wrap);
  }

  async function loadTenants() {
    const user = getUser();
    const role = roleLower(user);
    const box = $('tenantBox');
    const sel = $('tenantSelect');
    const fixed = $('tenantFixed');

    box.classList.remove('hidden');

    if (!isSuper(role)) {
      // RRHH/Admin: queda fija la empresa del usuario
      sel.classList.add('hidden');
      if (fixed) {
        fixed.classList.remove('hidden');
        const tn = user && (user.tenant_name || user.tenant || user.empresa) ? (user.tenant_name || user.tenant || user.empresa) : '';
        const tid = Number(user && user.tenant_id) || 0;
        fixed.textContent = tn ? `${tn} (ID: ${tid})` : `Empresa ID: ${tid || '—'}`;
      }
      return;
    }

    // SuperAdmin: puede seleccionar empresa, pero preselecciona la activa si está en rp_user
    if (fixed) fixed.classList.add('hidden');
    sel.classList.remove('hidden');
    sel.innerHTML = '<option value="">Cargando...</option>';

    const j = await fetchJSON(`${API}?action=get_tenants`);
    const data = Array.isArray(j.data) ? j.data : [];

    sel.innerHTML = '<option value="">Seleccionar empresa...</option>';
    for (const t of data) {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = `${t.name} (ID: ${t.id})`;
      sel.appendChild(opt);
    }

    const pref = Number(user && user.tenant_id) || 0;
    if (pref) sel.value = String(pref);
  }

  function showNoPerm() {
    $('summary').textContent = 'Sin permisos. Esta sección es solo para RRHH/Admin y SuperAdmin.';
    $('preview').innerHTML = '';
    $('result').textContent = '—';
    $('busy').classList.add('hidden');
    $('btnImport').disabled = true;
    $('btnParse').disabled = true;
    $('fileInput').disabled = true;
    $('chkSendEmails').disabled = true;
    $('chkResetPass').disabled = true;
    $('tenantBox').classList.add('hidden');
  }

  async function main() {
    const user = getUser();
    const role = roleLower(user);

    if (!user || !canUse(role)) {
      showNoPerm();
      return;
    }

    const badge = $('userBadge');
    if (badge) badge.textContent = `${user.name || 'Usuario'} · ${role.toUpperCase()}`;

    // El cierre del módulo se realiza desde el overlay (botón "Cerrar X" externo).

    $('btnTemplate').addEventListener('click', downloadTemplate);

    await loadTenants();

    let selectedFile = null;
    let validRows = [];
    let issues = [];

    function setBusy(on) {
      $('busy').classList.toggle('hidden', !on);
    }

    function resetPreview() {
      validRows = [];
      issues = [];
      $('preview').innerHTML = '';
      $('result').textContent = '—';
      $('btnImport').disabled = true;
    }

    $('fileInput').addEventListener('change', (e) => {
      selectedFile = e.target.files && e.target.files[0] ? e.target.files[0] : null;
      resetPreview();
      if (!selectedFile) {
        $('fileInfo').textContent = '';
        $('summary').textContent = 'Sin archivo procesado.';
        return;
      }
      const kb = Math.round((selectedFile.size || 0) / 1024);
      $('fileInfo').textContent = `${selectedFile.name} · ${kb} KB`;
      $('summary').textContent = 'Archivo seleccionado. Tocá “Procesar”.';
    });

    async function parseFile(file) {
      setBusy(true);
      resetPreview();
      $('summary').textContent = 'Procesando archivo...';

      try {
        const name = (file.name || '').toLowerCase();
        let rawRows = [];

        if (name.endsWith('.csv')) {
          const text = await file.text();
          rawRows = parseCSV(text);
        } else {
          if (typeof XLSX === 'undefined') throw new Error('No se pudo cargar la librería XLSX');
          const buf = await file.arrayBuffer();
          const wb = XLSX.read(buf, { type: 'array' });
          const sheetName = wb.SheetNames[0];
          const ws = wb.Sheets[sheetName];
          rawRows = XLSX.utils.sheet_to_json(ws, { defval: '' });
        }

        const mapped = rawRows.map(mapRow);

        mapped.forEach((r, idx) => {
          const missing = validateRow(r);
          if (missing.length) {
            issues.push({ row: idx + 2, message: `Faltan: ${missing.join(', ')}` });
          } else {
            validRows.push(r);
          }
        });

        $('summary').textContent = `Filas: ${mapped.length} · Válidas: ${validRows.length} · Con problemas: ${issues.length}`;
        renderPreview(validRows, issues);
        $('btnImport').disabled = validRows.length === 0;

        if (issues.length) toast('Hay filas con problemas (no se importan)');

      } finally {
        setBusy(false);
      }
    }

    $('btnParse').addEventListener('click', async () => {
      try {
        if (!selectedFile) throw new Error('Seleccioná un archivo (.xlsx o .csv).');
        await parseFile(selectedFile);
      } catch (e) {
        toast(e.message || 'Error');
      }
    });

    $('btnImport').addEventListener('click', async () => {
      try {
        if (!validRows.length) throw new Error('No hay filas válidas para importar.');

        const tenant_id = isSuper(role)
          ? Number(($('tenantSelect').value || '').trim() || 0)
          : Number(user.tenant_id || 0);

        if (!tenant_id) throw new Error('Seleccioná una empresa.');

        const actor_id = uid(user);
        if (!actor_id) throw new Error('Sesión inválida.');

        setBusy(true);
        $('result').textContent = 'Importando...';

        // Armado de payload (backend acepta varias variantes de nombres)
        const payload = {
          actor_id,
          tenant_id,
          send_emails: $('chkSendEmails').checked,
          reset_password: $('chkResetPass').checked,
          employees: validRows.map(r => ({
            legajo: r.legajo,
            nombre: r.nombre,
            dni: r.dni,
            cuil: r.cuil,
            mail: r.mail,
            puesto: r.puesto,
            fecha_ingreso: r.fecha_ingreso
          }))
        };

        const j = await fetchJSON(`${API}?action=bulk_import_employees`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        const lines = [];
        lines.push(`✅ Creados: ${j.created || 0}`);
        lines.push(`🔁 Actualizados: ${j.updated || 0}`);
        lines.push(`⏭️ Saltados: ${j.skipped || 0}`);
        lines.push(`⚠️ Errores: ${j.errors || 0}`);
        lines.push(`📧 Emails enviados: ${j.emails_sent || 0}`);

        if (Array.isArray(j.details) && j.details.length) {
          const top = j.details.slice(0, 30)
            .map(d => `• Fila ${d.row}${d.dni ? ` (DNI ${d.dni})` : ''}: ${d.message}`)
            .join('\n');
          lines.push('');
          lines.push('Detalle (parcial):');
          lines.push(top);
          if (j.details.length > 30) lines.push(`... y ${j.details.length - 30} más`);
        }

        $('result').innerHTML = `<pre class="whitespace-pre-wrap text-sm">${escapeHtml(lines.join('\n'))}</pre>`;
        toast('Importación finalizada');

        // Avisar a la pantalla de Nómina que debe refrescarse (sin F5 manual)
        try {
          localStorage.setItem('rp_nomina_refresh', String(Date.now()));
        } catch (_) {}
        try {
          if (window.parent && window.parent !== window) {
            window.parent.postMessage({ type: 'rp_bulk_import_done', ts: Date.now() }, '*');
          }
        } catch (_) {}

      } catch (e) {
        toast(e.message || 'Error');
        $('result').textContent = '—';
      } finally {
        setBusy(false);
      }
    });
  }

  main();
})();
