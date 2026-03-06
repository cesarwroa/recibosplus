(() => {
  'use strict';

  // ─── Config ───
  const API = '/api.php';
  const UPLOADS_PATH = '/uploads/documents/';

  // PDF.js worker
  if (typeof pdfjsLib !== 'undefined') {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }

  // ─── State ───
  let currentUser = null;
  let currentRole = '';
  let selectedFile = null;
  let currentDocId = null;
  let currentDocData = null;
  let isDrawing = false;
  let hasSigned = false;
  let savedSignatureData = null;
  let usingSavedSignature = false;

  // ─── Init ───
  function init() {
    currentUser = getLSUser();
    if (!currentUser) {
      document.body.innerHTML = '<div class="flex items-center justify-center min-h-screen"><p class="font-bold text-slate-500">Sesión no encontrada. Por favor iniciá sesión.</p></div>';
      return;
    }
    currentRole = roleLower(currentUser);
    // Si venimos de un login RRHH, el rol real suele venir como "admin".
    // Guardamos un override en localStorage para pantallas embebidas (sin header).
    // IMPORTANTE: NO aplicar el override si el rol real del usuario es 'empleado',
    // para evitar que sesiones previas de RRHH contaminen el rol del empleado.
    try {
      const eff = (localStorage.getItem('rp_effective_role') || '').toLowerCase();
      if (eff && currentRole !== 'empleado') currentRole = eff;
      // Limpiar el override si el usuario actual es empleado (evita contaminación entre sesiones)
      if (currentRole === 'empleado') localStorage.removeItem('rp_effective_role');
    } catch (e) {}

    // En este sistema RRHH suele venir como role=admin. Para el módulo Recibos,
    // si NO estamos en SuperAdmin, tratamos admin como rrhh para habilitar "Mi Recibo".
    if (currentRole === 'admin' && !isSuperAdminUI()) currentRole = 'rrhh';

    const sub = document.getElementById('headerSubtitle');
    if (sub) sub.textContent = (currentUser.name || currentUser.email || '') + (currentRole === 'rrhh' ? ' - RRHH' : '');

    const now = new Date();
    const currentPeriod = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const uploadPeriod = document.getElementById('uploadPeriod');
    const filterPeriod = document.getElementById('filterPeriod');
    if (uploadPeriod) uploadPeriod.value = currentPeriod;
    if (filterPeriod) filterPeriod.value = currentPeriod;

    setupTabs();
    setupUpload();
    setupSignModal();
    setupCloseButton();

    if (['admin', 'rrhh', 'superadmin'].includes(currentRole)) {
      loadRecibosStatus();
      loadDocsAdmin();
    }
    if (['empleado','rrhh'].includes(currentRole)) {
      loadMyReceipts();
      loadMyDocuments();
    }
  }

  // ─── Firma: selector de lado (para Recibos module) ───
  function getSigSideKey() {
    const tid = (currentUser && currentUser.tenant_id) ? String(currentUser.tenant_id) : '0';
    return `rp_sig_side_${tid}`;
  }
  function getSelectedSigSide() {
    const el = document.querySelector('input[name="rpSigSideRecibos"]:checked');
    return el ? el.value : '';
  }
  function ensureSigSideSelectorUI() {
    return; // Auto-detección en servidor — selector oculto
    if (!['admin', 'rrhh', 'superadmin'].includes(currentRole)) return;
    const host = document.getElementById('selectedFile')?.parentElement || document.getElementById('dropZone')?.parentElement;
    if (!host) return;
    if (document.getElementById('rpSigSideBoxRecibos')) return;

    const box = document.createElement('div');
    box.id = 'rpSigSideBoxRecibos';
    box.className = 'mt-3 p-3 rounded-xl border border-slate-200 bg-white';

    const pref = (() => { try { return localStorage.getItem(getSigSideKey()) || ''; } catch { return ''; } })();
    box.innerHTML = `
      <div class="font-bold text-sm text-slate-800">Lado de firma del trabajador</div>
      <div class="text-xs text-slate-500">Seleccioná dónde aparece el recuadro “Firma del Empleado/Trabajador”.</div>
      <div class="mt-2 flex items-center gap-6">
        <label class="inline-flex items-center gap-2 text-sm font-bold text-slate-700">
          <input type="radio" name="rpSigSideRecibos" value="left" ${pref === 'left' ? 'checked' : ''}>
          Izquierda
        </label>
        <label class="inline-flex items-center gap-2 text-sm font-bold text-slate-700">
          <input type="radio" name="rpSigSideRecibos" value="right" ${pref === 'right' ? 'checked' : ''}>
          Derecha
        </label>
      </div>
      <div id="rpSigSideErrRecibos" class="mt-2 hidden text-xs font-bold text-rose-700"></div>
    `;

    // Insert just above the upload button
    const btn = document.getElementById('btnUpload');
    if (btn && btn.parentElement) {
      btn.parentElement.insertBefore(box, btn);
    } else {
      host.appendChild(box);
    }

    box.addEventListener('change', () => {
      const side = getSelectedSigSide();
      const err = document.getElementById('rpSigSideErrRecibos');
      if (err) err.classList.add('hidden');
      if (side) {
        try { localStorage.setItem(getSigSideKey(), side); } catch {}
      }
    });
  }

  // ─── Helpers ───
  function getLSUser() {
    try { return JSON.parse(localStorage.getItem('rp_user') || 'null'); } catch { return null; }
  }
  function roleLower(u) {
    const raw = (u && (u.role || u.rol || u.tenant_role || u.tenantRole || u.role_tenant || u.roleTenant)) || '';
    const r = String(raw).toLowerCase();
    if (!r) return r;
    if (r.includes('rrhh')) return 'rrhh';
    if (r.includes('super')) return 'superadmin';
    if (r.includes('emple')) return 'empleado';
    return r;
  }

  function isRRHHByUI() {
    try { return (document.body?.innerText || '').toLowerCase().includes('rrhh'); } catch { return false; }
  }

  function isSuperAdminUI() {
    try {
      const t = (document.title || '').toLowerCase();
      if (t.includes('consola central') || t.includes('super administr')) return true;
      const b = (document.body?.innerText || '').toLowerCase();
      return b.includes('consola central') && b.includes('super');
    } catch { return false; }
  }
  function formatDate(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function formatPeriod(p) {
    if (!p) return '—';
    const parts = p.split('-');
    if (parts.length >= 2) {
      const months = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
      return `${months[parseInt(parts[1]) - 1] || parts[1]} ${parts[0]}`;
    }
    return p;
  }
  function formatCuil(cuil) {
    if (!cuil || cuil.length !== 11) return cuil || '—';
    return `${cuil.substr(0,2)}-${cuil.substr(2,8)}-${cuil.substr(10,1)}`;
  }
  function esc(str) {
    const el = document.createElement('span');
    el.textContent = str || '';
    return el.innerHTML;
  }

  // ─── Tabs ───
  function setupTabs() {
    const container = document.getElementById('tabsContainer');
    const tabs = [];
    if (['admin', 'rrhh', 'superadmin'].includes(currentRole)) {
      tabs.push({ id: 'tabUpload',    label: '📤 Subir' });
      tabs.push({ id: 'tabStatus',    label: '📋 Recibos' });
      tabs.push({ id: 'tabDocsAdmin', label: '🗂 Documentos' });
    }
    if (currentRole === 'empleado') {
      tabs.push({ id: 'tabMyReceipts',   label: '📄 Mis Recibos' });
      tabs.push({ id: 'tabMyDocuments',  label: '🗂 Mis Documentos' });
    }
    if (currentRole === 'rrhh') {
      tabs.push({ id: 'tabMyReceipts',   label: '👁 Vista empleado' });
      tabs.push({ id: 'tabMyDocuments',  label: '🗂 Docs empleado' });
    }
    // SuperAdmin: solo tiene las tabs administrativas (Subir, Recibos, Documentos)
    // No tiene vista de empleado - eso es exclusivo de RRHH
    tabs.forEach((tab, i) => {
      const btn = document.createElement('button');
      btn.className = `tab-btn px-4 py-2 rounded-xl font-bold text-sm ${i === 0 ? 'active' : ''}`;
      btn.textContent = tab.label;
      btn.addEventListener('click', () => switchTab(tab.id, btn));
      container.appendChild(btn);
    });
    if (tabs.length > 0) {
      document.getElementById(tabs[0].id).classList.remove('hidden');
    }
  }
  function switchTab(tabId, btn) {
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.getElementById(tabId).classList.remove('hidden');
    btn.classList.add('active');
    if (tabId === 'tabStatus')       loadRecibosStatus();
    if (tabId === 'tabMyReceipts')   loadMyReceipts();
    if (tabId === 'tabMyDocuments')  loadMyDocuments();
    if (tabId === 'tabDocsAdmin')    loadDocsAdmin();
  }

  // ─── Close ───
  function setupCloseButton() {
    document.getElementById('btnClose').addEventListener('click', () => {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'closeOverlay' }, '*');
      } else {
        window.history.back();
      }
    });
  }

  // ─── Upload ───
  function setupUpload() {
    const dropZone = document.getElementById('dropZone');
    const fileInput = document.getElementById('fileInput');
    const btnUpload = document.getElementById('btnUpload');
    if (!dropZone) return;

    dropZone.addEventListener('click', () => fileInput.click());
    ['dragenter', 'dragover'].forEach(evt => {
      dropZone.addEventListener(evt, (e) => { e.preventDefault(); dropZone.classList.add('dragover'); });
    });
    ['dragleave', 'drop'].forEach(evt => {
      dropZone.addEventListener(evt, (e) => { e.preventDefault(); dropZone.classList.remove('dragover'); });
    });
    dropZone.addEventListener('drop', (e) => {
      if (e.dataTransfer.files.length > 0) selectFile(e.dataTransfer.files[0]);
    });
    fileInput.addEventListener('change', () => {
      if (fileInput.files.length > 0) selectFile(fileInput.files[0]);
    });
    btnUpload.addEventListener('click', uploadRecibos);

    // UI selector de lado de firma dentro del módulo Recibos
    ensureSigSideSelectorUI();

    const filterPeriod = document.getElementById('filterPeriod');
    if (filterPeriod) filterPeriod.addEventListener('change', loadRecibosStatus);
    const btnRefresh = document.getElementById('btnRefreshStatus');
    if (btnRefresh) btnRefresh.addEventListener('click', loadRecibosStatus);
    const btnRefreshDocs = document.getElementById('btnRefreshDocs');
    if (btnRefreshDocs) btnRefreshDocs.addEventListener('click', loadDocsAdmin);
    const filterDocType = document.getElementById('filterDocType');
    if (filterDocType) filterDocType.addEventListener('change', loadDocsAdmin);
  }

  function selectFile(file) {
    const ext = file.name.split('.').pop().toLowerCase();
    if (!['pdf', 'zip'].includes(ext)) { alert('Solo se aceptan archivos PDF o ZIP'); return; }
    selectedFile = file;
    const el = document.getElementById('selectedFile');
    el.innerHTML = `<span class="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-50 border border-emerald-200">
      <svg class="w-5 h-5 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
      <span class="font-bold text-emerald-700">Archivo <b>${file.name}</b> cargado</span>
      <span class="text-emerald-500 text-xs">(${(file.size / 1024).toFixed(0)} KB)</span>
    </span>`;
    el.classList.remove('hidden');
    document.getElementById('btnUpload').disabled = false;

    // Briefly highlight the drop zone to confirm
    const dz = document.getElementById('dropZone');
    if (dz) {
      dz.style.borderColor = '#10b981';
      dz.style.background = '#ecfdf5';
      setTimeout(() => { dz.style.borderColor = ''; dz.style.background = ''; }, 1500);
    }
  }

  // ─── Extracción de texto de PDF en el navegador (PDF.js) ────────────────────
  // Lee el contenido del PDF sin depender de herramientas del servidor.
  // Funciona con cualquier PDF que tenga texto embebido (no escaneados).
  async function extractPdfText(file) {
    if (typeof pdfjsLib === 'undefined') return '';
    try {
      const arrayBuffer = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      let fullText = '';
      for (let i = 1; i <= Math.min(pdf.numPages, 2); i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        const pageText = content.items.map(item => item.str).join(' ');
        fullText += pageText + '\n';
      }
      return fullText;
    } catch (e) {
      console.warn('[RP] PDF.js text extraction failed:', e);
      return '';
    }
  }

  // Parsea datos de una Constancia del Trabajador ARCA desde el texto extraído
  function parseConstanciaData(text) {
    const result = { cuil: '', cuil_raw: '', dni: '', name: '', employer_cuit: '', employer_cuit_raw: '', doc_type: '' };
    if (!text) return result;

    // Tipo de documento: buscar "Alta" o "Baja" como palabra sola en las primeras líneas
    const firstLines = text.split('\n').slice(0, 10).join(' ');
    if (/\bAlta\b/i.test(firstLines) && !/\bBaja\b/i.test(firstLines)) result.doc_type = 'alta';
    else if (/\bBaja\b/i.test(firstLines)) result.doc_type = 'baja';

    // CUIL del empleado: "CUIL: 20-39561856-4"
    const cuilMatch = text.match(/CUIL\s*[:\-]?\s*(\d{2})-(\d{7,8})-(\d)/i);
    if (cuilMatch) {
      const raw = cuilMatch[1] + cuilMatch[2] + cuilMatch[3];
      if (raw.length === 11 && ['20','23','24','27'].includes(cuilMatch[1])) {
        result.cuil_raw = raw;
        result.cuil     = `${cuilMatch[1]}-${cuilMatch[2]}-${cuilMatch[3]}`;
        result.dni      = cuilMatch[2]; // 8 dígitos del medio
      }
    }

    // Nombre: "Apellido y nombre: TORRES AXEL MIGUEL"
    const nameMatch = text.match(/Apellido\s+y\s+nombre\s*[:\-]?\s*([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑa-záéíóúñ\s,\.]{3,60}?)(?:\s{2,}|CUIL|$)/im);
    if (nameMatch) result.name = nameMatch[1].trim();

    // CUIT del empleador: "CUIT: 23-43084582-9"
    const cuitMatch = text.match(/CUIT\s*[:\-]?\s*(\d{2})-(\d{7,8})-(\d)/i);
    if (cuitMatch) {
      const raw = cuitMatch[1] + cuitMatch[2] + cuitMatch[3];
      if (raw.length === 11) {
        result.employer_cuit_raw = raw;
        result.employer_cuit     = `${cuitMatch[1]}-${cuitMatch[2]}-${cuitMatch[3]}`;
      }
    }

    return result;
  }

  async function uploadRecibos() {
    if (!selectedFile) return;

    // Lado de firma: ya no se requiere selección manual — el servidor auto-detecta desde el PDF
    const side = getSelectedSigSide(); // puede ser vacío, el backend lo resuelve
    const period = document.getElementById('uploadPeriod').value;
    const docType = document.getElementById('uploadDocType').value;
    const tenantId = currentUser.tenant_id;
    if (!period) { alert('Seleccioná un período'); return; }
    if (!tenantId) { alert('No se encontró empresa asignada'); return; }

    const progress = document.getElementById('uploadProgress');
    const result = document.getElementById('uploadResult');
    const btn = document.getElementById('btnUpload');
    progress.classList.remove('hidden');
    result.classList.add('hidden');
    btn.disabled = true;

    try {
      if (docType === 'alta' || docType === 'baja') {
        // ── Constancias ARCA: extraer datos en el navegador con PDF.js ─────
        // Esto evita depender de pdftotext/python en el servidor (no disponibles en Hostinger)
        const pdfText = await extractPdfText(selectedFile);
        const constanciaData = parseConstanciaData(pdfText);
        await doUpload('upload_constancia', selectedFile, tenantId, period, docType, side, constanciaData);
      } else {
        await doUpload('upload_zip', selectedFile, tenantId, period, docType, side, null);
      }
    } catch (err) {
      showUploadResult(false, `Error: ${err.message}`);
    } finally {
      progress.classList.add('hidden');
      btn.disabled = false;
    }
  }

  async function doUpload(action, file, tenantId, period, docType, signatureSide, constanciaData = null) {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('tenant_id', tenantId);
    fd.append('period', period);
    fd.append('doc_type', docType);
    if (signatureSide) fd.append('signature_side', signatureSide);

    // Si vienen datos pre-extraídos del PDF (constancias ARCA), enviarlos al servidor
    // El backend los usa directamente sin necesidad de pdftotext ni python
    if (constanciaData) {
      if (constanciaData.cuil_raw)         fd.append('pdf_cuil',          constanciaData.cuil_raw);
      if (constanciaData.name)             fd.append('pdf_name',          constanciaData.name);
      if (constanciaData.dni)              fd.append('pdf_dni',           constanciaData.dni);
      if (constanciaData.employer_cuit_raw) fd.append('pdf_employer_cuit', constanciaData.employer_cuit_raw);
      if (constanciaData.doc_type)         fd.append('pdf_detected_type', constanciaData.doc_type);
    }

    const res = await fetch(`${API}?action=${action}`, { method: 'POST', body: fd });
    const text = await res.text();

    let data;
    try { data = JSON.parse(text); }
    catch (e) {
      showUploadResult(false, 'Error del servidor: ' + text.substring(0, 300));
      return;
    }

    // ── Empleado no registrado: mostrar diálogo de confirmación ──────────────
    if (data.ok === 'pending_registration') {
      const cuil = data.cuil || '';
      const name = data.name || '(nombre no detectado)';
      const dni  = data.dni  || '';
      const confirmed = await showPendingRegistrationDialog(cuil, name, dni);
      if (!confirmed) {
        showUploadResult(false, '⚠️ Archivo no procesado. El empleado no fue registrado.');
        return;
      }
      // Reenviar con confirm_create=1 y datos del empleado
      const newFd = new FormData();
      newFd.append('file', file);
      newFd.append('tenant_id', tenantId);
      newFd.append('period', period);
      newFd.append('doc_type', docType);
      if (signatureSide) newFd.append('signature_side', signatureSide);
      if (constanciaData) {
        if (constanciaData.cuil_raw)          newFd.append('pdf_cuil',          constanciaData.cuil_raw);
        if (constanciaData.name)              newFd.append('pdf_name',          constanciaData.name);
        if (constanciaData.dni)               newFd.append('pdf_dni',           constanciaData.dni);
        if (constanciaData.employer_cuit_raw) newFd.append('pdf_employer_cuit', constanciaData.employer_cuit_raw);
        if (constanciaData.doc_type)          newFd.append('pdf_detected_type', constanciaData.doc_type);
      }
      newFd.set('confirm_create', '1');
      newFd.set('emp_name',  confirmed.name  || name);
      newFd.set('emp_email', confirmed.email || '');
      newFd.set('emp_cuil',  data.cuil || '');
      newFd.set('emp_dni',   data.dni  || '');
      if (data.tmp_file) newFd.set('tmp_file', data.tmp_file);
      const confirmRes  = await fetch(`${API}?action=${action}`, { method: 'POST', body: newFd });
      const confirmText = await confirmRes.text();
      let confirmData;
      try { confirmData = JSON.parse(confirmText); } catch(e) { confirmData = { ok: false, message: confirmText.substring(0, 200) }; }
      // Mostrar resultado del segundo intento
      if (confirmData.ok && confirmData.ok !== 'pending_registration') {
        let msg2 = `✅ Se procesaron ${confirmData.processed || 0} recibos.`;
        if (confirmData.new_users) msg2 += ` Se creó 1 empleado nuevo.`;
        showUploadResult(true, msg2);
        loadRecibosStatus();
      } else {
        showUploadResult(false, confirmData.message || 'Error al procesar luego del registro.');
      }
      return;
    }
    // ── Fin manejo pending_registration ──────────────────────────────────────

    if (data.ok) {
      let msg = `✅ Se procesaron ${data.processed || 0} recibos.`;
      if (data.new_users) msg += ` Se crearon ${data.new_users} empleados nuevos.`;
      if (data.skipped) msg += ` ${data.skipped} páginas omitidas (CUIL no encontrado).`;
      if (data.details && data.details.length > 0) {
        msg += '<div class="mt-2 text-xs space-y-1">';
        data.details.forEach(d => {
          const icon = d.cuil ? '✅' : '⚠️';
          msg += `<div>${icon} Pág. ${d.page}: ${d.cuil ? formatCuil(d.cuil) : 'Sin CUIL'} ${d.name ? '- ' + d.name : ''} ${d.error || ''}</div>`;
        });
        msg += '</div>';
      }
      showUploadResult(true, msg);
      loadRecibosStatus();
    } else {
      showUploadResult(false, data.message || 'Error al procesar el archivo');
    }
  }

  // ── Diálogo para empleado no registrado (funciona dentro del iframe) ─────────
  function showPendingRegistrationDialog(cuil, name, dni) {
    return new Promise((resolve) => {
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
                <td><input id="__rp_empNameInput" type="text" value="${name}" placeholder="Apellido y Nombre"
                  style="width:100%;border:1px solid #cbd5e1;border-radius:6px;padding:5px 8px;font-size:14px;font-weight:600;color:#0f172a;box-sizing:border-box;margin-bottom:6px"></td>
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
          <div style="font-size:14px;color:#374151;margin-bottom:20px">¿Deseás registrar este empleado y procesar el documento?</div>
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

  function showUploadResult(success, html) {
    const el = document.getElementById('uploadResult');
    el.innerHTML = `<div class="p-4 rounded-xl text-sm font-semibold ${success ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'}">${html}</div>`;
    el.classList.remove('hidden');
  }

  // ══════════════════════════════════════════════════
  // ─── Status panel (admin/rrhh) ───
  // ══════════════════════════════════════════════════
  async function loadRecibosStatus() {
    const period = document.getElementById('filterPeriod')?.value || '';
    const tenantId = currentUser.tenant_id;

    const tbody = document.getElementById('statusTableBody');
    if (!tbody) return;

    if (!tenantId) {
      tbody.innerHTML = '<tr><td colspan="6" class="py-8 text-center text-slate-400">⚠️ No hay empresa asignada a este usuario. Contactá al administrador del sistema.</td></tr>';
      return;
    }
    tbody.innerHTML = '<tr><td colspan="6" class="py-6 text-center text-slate-400 animate-pulse">Cargando...</td></tr>';

    try {
      const url = `${API}?action=get_recibos_panel&tenant_id=${tenantId}${period ? '&period=' + period : ''}`;
      const res = await fetch(url);
      const data = await res.json();

      if (!data.ok || !data.data || data.data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="py-8 text-center text-slate-400">No hay recibos para este período</td></tr>';
        updateSummary(0, 0, 0);
        return;
      }

      const docs = data.data;
      let signed = 0, pending = 0;
      tbody.innerHTML = '';

      docs.forEach(doc => {
        const isSigned = doc.status === 'firmado';
        if (isSigned) signed++; else pending++;

        const tr = document.createElement('tr');
        tr.className = 'border-b hover:bg-slate-50 transition';
        tr.innerHTML = `
          <td class="py-3 px-2">
            <div class="font-bold text-sm">${esc(doc.employee_name || 'Sin nombre')}</div>
            <div class="text-xs text-slate-400">Leg: ${esc(doc.legajo || '—')}</div>
          </td>
          <td class="py-3 px-2 text-xs font-mono">${formatCuil(doc.cuil || doc.cuil_dni)}</td>
          <td class="py-3 px-2 text-xs">${formatPeriod(doc.period)}</td>
          <td class="py-3 px-2">
            <span class="px-2 py-0.5 rounded-full text-xs font-bold ${isSigned ? 'badge-signed' : 'badge-pending'}">
              ${isSigned ? '✅ Firmado' : '⏳ Pendiente'}
            </span>
          </td>
          <td class="py-3 px-2 text-xs text-slate-500">${isSigned ? formatDate(doc.signed_at) : '—'}</td>
          <td class="py-3 px-2">
            <div class="flex flex-wrap gap-1">
              <button class="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold transition btn-view-original" data-doc-id="${doc.id}">
                📄 Ver
              </button>
              ${isSigned ? `
                <button class="px-3 py-1.5 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-xs font-bold text-emerald-800 transition btn-view-signed" data-doc-id="${doc.id}">
                  ✅ Firmado
                </button>
              ` : ''}
            </div>
          </td>
        `;
        tbody.appendChild(tr);
      });

      updateSummary(docs.length, pending, signed);

      // Events
      tbody.querySelectorAll('.btn-view-original').forEach(btn => {
        btn.addEventListener('click', () => openDocAdmin(parseInt(btn.dataset.docId), docs, 'original'));
      });
      tbody.querySelectorAll('.btn-view-signed').forEach(btn => {
        btn.addEventListener('click', () => openDocAdmin(parseInt(btn.dataset.docId), docs, 'signed'));
      });


    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="6" class="py-8 text-center text-red-500">${err.message}</td></tr>`;
    }
  }

  function updateSummary(total, pending, signed) {
    const el = (id) => document.getElementById(id);
    if (el('totalCount')) el('totalCount').textContent = total;
    if (el('pendingCount')) el('pendingCount').textContent = pending;
    if (el('signedCount')) el('signedCount').textContent = signed;
  }

  // ─── Admin: Open document (original or signed) ───
  function openDocAdmin(docId, docs, viewType) {
    const doc = docs?.find(d => d.id == docId);
    if (!doc) return;

    currentDocId   = docId;
    currentDocData = doc;
    const isSigned = doc.status === 'firmado';

    const docLabel = {recibo:'Recibo',alta:'Constancia de Alta ARCA',baja:'Constancia de Baja ARCA',certificado:'Certificado',adelanto:'Adelanto'}[doc.type] || doc.type;
    document.getElementById('modalSubtitle').textContent =
      `${doc.employee_name || ''} — ${formatPeriod(doc.period)} — ${docLabel}` +
      (viewType === 'signed' ? ' — 🔏 Con firma' : ' — 📄 Original');

    // Admin never uses the sign section
    document.getElementById('signSection').classList.add('hidden');
    document.getElementById('saveSignaturePrompt')?.classList.add('hidden');

    if (isSigned) {
      document.getElementById('signedInfo').classList.remove('hidden');
      document.getElementById('signedDate').textContent = `Firmado el ${formatDate(doc.signed_at)}`;
      const preview = document.getElementById('signaturePreview');
      preview.innerHTML = doc.signature_data
        ? `<img src="data:image/png;base64,${doc.signature_data}" class="h-12" alt="Firma" />`
        : '<span class="text-xs text-emerald-600">Firma digital registrada</span>';
      document.getElementById('btnDownloadOriginal').onclick = () => window.open(UPLOADS_PATH + doc.file_path, '_blank');

      // Helper: activa toggle con el PDF firmado
      const activateAdminSignedToggle = (signedPath) => {
        doc.signed_file_path = signedPath;
        document.getElementById('btnDownloadSigned').onclick = () => window.open(UPLOADS_PATH + signedPath, '_blank');
        document.getElementById('btnDownloadSigned').classList.remove('hidden');
        const toggleBar = document.getElementById('pdfToggleBar');
        const btnViewOrig = document.getElementById('btnViewOriginalPdf');
        const btnViewSigned = document.getElementById('btnViewSignedPdf');
        if (toggleBar && btnViewOrig && btnViewSigned) {
          toggleBar.classList.remove('hidden');
          const activeClass = 'flex-1 py-2 rounded-xl bg-slate-900 text-white font-bold text-sm hover:bg-slate-800 transition';
          const inactiveClass = 'flex-1 py-2 rounded-xl bg-slate-100 font-bold text-sm hover:bg-slate-200 transition';
          if (viewType === 'signed') {
            btnViewSigned.className = activeClass; btnViewOrig.className = inactiveClass;
          } else {
            btnViewOrig.className = activeClass; btnViewSigned.className = inactiveClass;
          }
          btnViewOrig.onclick = () => {
            loadPdfInViewer(doc.file_path, 1);
            btnViewOrig.className = activeClass; btnViewSigned.className = inactiveClass;
          };
          btnViewSigned.onclick = () => {
            loadPdfInViewer(signedPath, 1);
            btnViewSigned.className = activeClass; btnViewOrig.className = inactiveClass;
          };
          if (viewType === 'signed') requestAnimationFrame(() => loadPdfInViewer(signedPath, 1));
        }
      };

      if (doc.signed_file_path) {
        activateAdminSignedToggle(doc.signed_file_path);
      } else if (doc.signature_data) {
        // No hay PDF firmado pero sí firma en DB → reconstruir con Imagick
        document.getElementById('btnDownloadSigned').classList.add('hidden');
        const toggleBar = document.getElementById('pdfToggleBar');
        if (toggleBar) toggleBar.classList.add('hidden');
        const fdR = new FormData();
        fdR.append('doc_id', doc.id);
        // user_id=0 → SuperAdmin bypass en rebuild_signed_pdf
        fdR.append('user_id', '0');
        fetch(`${API}?action=rebuild_signed_pdf`, { method: 'POST', body: fdR })
          .then(r => r.json())
          .then(d => { if (d.ok && d.signed_file_path) activateAdminSignedToggle(d.signed_file_path); })
          .catch(() => {});
      } else {
        document.getElementById('btnDownloadSigned').classList.add('hidden');
        const toggleBar = document.getElementById('pdfToggleBar');
        if (toggleBar) toggleBar.classList.add('hidden');
      }
    } else {
      document.getElementById('signedInfo').classList.add('hidden');
      const toggleBar = document.getElementById('pdfToggleBar');
      if (toggleBar) toggleBar.classList.add('hidden');
    }

    // Show modal first so clientWidth is correct when PDF renders
    document.getElementById('signModal').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    // activateAdminSignedToggle already handles signed PDF loading; only load original when needed
    const pdfToShow = (viewType === 'signed' && isSigned && doc.signed_file_path)
      ? doc.signed_file_path
      : doc.file_path;
    if (!(viewType === 'signed' && isSigned && doc.signed_file_path)) {
      requestAnimationFrame(() => loadPdfInViewer(pdfToShow, 1));
    }
  }


  // ══════════════════════════════════════════════════
  // ─── My Documents (employee: alta/baja/cert) ───
  // ══════════════════════════════════════════════════
  async function loadMyDocuments() {
    const container = document.getElementById('myDocumentsList');
    const noEl      = document.getElementById('noDocuments');
    if (!container) return;

    container.innerHTML = '<div class="text-center py-8 text-slate-400 animate-pulse">Cargando documentos...</div>';
    noEl?.classList.add('hidden');

    try {
      const res  = await fetch(`${API}?action=get_documents&user_id=${currentUser.id}`, { cache: 'no-store' });
      const data = await res.json();

      // Normalizar type/doc_type para evitar problemas si en DB vienen en mayúsculas
      const docs = (data.data || [])
        .map(d => ({ ...d, type: String(d.type || '').toLowerCase(), doc_type: String(d.doc_type || '').toLowerCase() }))
        .filter(d => ['alta','baja','certificado'].includes(d.type));

      if (docs.length === 0) {
        container.innerHTML = '';
        noEl?.classList.remove('hidden');
        return;
      }

      container.innerHTML = '';
      docs.forEach(doc => {
        const isSigned = doc.status === 'firmado';
        const docMeta = {
          alta:        { label:'Constancia de Alta ARCA',   icon:'⬆️', color:'blue' },
          baja:        { label:'Constancia de Baja ARCA',   icon:'⬇️', color:'red' },
          certificado: { label:'Certificado',                icon:'🏅', color:'violet' },
        }[doc.type] || { label:doc.type, icon:'📄', color:'slate' };

        const borderColor = isSigned ? 'border-l-emerald-400' : `border-l-${docMeta.color}-400`;
        const card = document.createElement('div');
        card.className = `bg-white rounded-2xl shadow-sm border p-4 flex items-center justify-between gap-4 border-l-4 ${borderColor}`;
        // ── Botones de acción: distintos según firmado o no ──────────────────
        // Si está firmado mostramos "Ver Firmado" + "Ver Original" directamente
        // (no dependemos del timing del patch.js para inyectarlos)
        const actionButtons = isSigned
          ? `<button class="px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-sm transition btn-open-doc" data-doc-id="${doc.id}" data-view="signed">
               ✅ Ver Firmado
             </button>
             <button class="px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-bold text-sm transition btn-open-original" data-doc-id="${doc.id}">
               📄 Ver Original
             </button>`
          : `<button class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm transition btn-open-doc" data-doc-id="${doc.id}" data-view="sign">
               ✍️ Firmar
             </button>`;

        card.innerHTML = `
          <div class="flex items-center gap-3 flex-1 min-w-0">
            <div class="w-10 h-10 rounded-xl bg-${docMeta.color}-50 flex items-center justify-center text-xl flex-shrink-0">
              ${docMeta.icon}
            </div>
            <div class="min-w-0">
              <div class="font-bold text-sm truncate">${docMeta.label}</div>
              <div class="text-xs text-slate-400">${formatPeriod(doc.period)} · ${formatDate(doc.created_at)}</div>
            </div>
          </div>
          <div class="flex items-center gap-2 flex-shrink-0flex-wrap">
            <span class="px-2 py-1 rounded-full text-xs font-bold ${isSigned ? 'badge-signed' : 'badge-pending'}">
              ${isSigned ? '✅ Firmado' : '⏳ Pendiente'}
            </span>
            ${actionButtons}
          </div>
        `;
        container.appendChild(card);
      });

      // "Ver Firmado" / "Firmar" → abre el modal de firma/vista
      container.querySelectorAll('.btn-open-doc').forEach(btn => {
        btn.addEventListener('click', () => {
          const doc = docs.find(d => d.id == btn.dataset.docId);
          if (doc) openDocEmployee(doc);
        });
      });

      // "Ver Original" → abre el PDF original sin firma en pestaña nueva
      container.querySelectorAll('.btn-open-original').forEach(btn => {
        btn.addEventListener('click', () => {
          const doc = docs.find(d => d.id == btn.dataset.docId);
          if (doc) window.open(UPLOADS_PATH + doc.file_path, '_blank');
        });
      });

    } catch (err) {
      container.innerHTML = `<div class="text-center py-8 text-red-500">${err.message}</div>`;
    }
  }

  // ══════════════════════════════════════════════════
  // ─── Docs Admin panel (RRHH: alta/baja/cert per employee) ───
  // ══════════════════════════════════════════════════
  async function loadDocsAdmin() {
    const tbody = document.getElementById('docsTableBody');
    if (!tbody) return;

    const tenantId  = currentUser.tenant_id;
    if (!tenantId) {
      tbody.innerHTML = '<tr><td colspan="6" class="py-8 text-center text-slate-400">⚠️ No hay empresa asignada a este usuario. Contactá al administrador del sistema.</td></tr>';
      return;
    }

    const docType = document.getElementById('filterDocType')?.value || '';

    tbody.innerHTML = '<tr><td colspan="6" class="py-6 text-center text-slate-400 animate-pulse">Cargando...</td></tr>';

    try {
      let url = `${API}?action=get_docs_panel&tenant_id=${tenantId}`;
      if (docType) url += `&doc_type=${encodeURIComponent(docType)}`;

      const res  = await fetch(url);
      const data = await res.json();

      if (!data.ok || !data.data || data.data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="py-8 text-center text-slate-400">No hay documentos para mostrar</td></tr>';
        updateDocSummary([], 0);
        return;
      }

      const docs = data.data;
      tbody.innerHTML = '';

      let signedCount = 0, altaCount = 0, bajaCount = 0;
      docs.forEach(doc => {
        const isSigned = doc.status === 'firmado';
        if (isSigned) signedCount++;
        if (doc.type === 'alta') altaCount++;
        if (doc.type === 'baja') bajaCount++;

        const docMeta = {
          alta:        { label:'Alta ARCA',   badge:'bg-blue-100 text-blue-800',   icon:'⬆️' },
          baja:        { label:'Baja ARCA',   badge:'bg-red-100 text-red-800',     icon:'⬇️' },
          certificado: { label:'Certificado', badge:'bg-violet-100 text-violet-800', icon:'🏅' },
          adelanto:    { label:'Adelanto',    badge:'bg-amber-100 text-amber-800', icon:'💰' },
        }[doc.type] || { label:doc.type, badge:'bg-slate-100 text-slate-700', icon:'📄' };

        const tr = document.createElement('tr');
        tr.className = 'border-b hover:bg-slate-50 transition';
        tr.innerHTML = `
          <td class="py-3 px-2">
            <div class="font-bold text-sm">${esc(doc.employee_name || 'Sin nombre')}</div>
            <div class="text-xs text-slate-400 font-mono">${formatCuil(doc.cuil || doc.cuil_dni)}</div>
          </td>
          <td class="py-3 px-2">
            <span class="px-2 py-0.5 rounded-full text-xs font-bold ${docMeta.badge}">${docMeta.icon} ${docMeta.label}</span>
          </td>
          <td class="py-3 px-2 text-xs text-slate-600">${formatPeriod(doc.period)}</td>
          <td class="py-3 px-2">
            <span class="px-2 py-0.5 rounded-full text-xs font-bold ${isSigned ? 'badge-signed' : 'badge-pending'}">
              ${isSigned ? '✅ Firmado' : '⏳ Pendiente'}
            </span>
          </td>
          <td class="py-3 px-2 text-xs text-slate-500">${isSigned ? formatDate(doc.signed_at) : '—'}</td>
          <td class="py-3 px-2">
            <div class="flex flex-wrap gap-1">
              <button class="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold transition btn-doc-original" data-doc-id="${doc.id}">
                📄 Ver
              </button>
              ${isSigned ? `
                <button class="px-3 py-1.5 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-xs font-bold text-emerald-800 transition btn-doc-signed" data-doc-id="${doc.id}">
                  ✅ ${doc.signed_file_path ? 'Firmado' : 'Ver firmado'}
                </button>
              ` : ''}
            </div>
          </td>
        `;
        tbody.appendChild(tr);
      });

      // Summary counters
      const el = id => document.getElementById(id);
      if (el('docTotalCount'))  el('docTotalCount').textContent  = docs.length;
      if (el('docAltaCount'))   el('docAltaCount').textContent   = altaCount;
      if (el('docBajaCount'))   el('docBajaCount').textContent   = bajaCount;
      if (el('docSignedCount')) el('docSignedCount').textContent = signedCount;

      // Events
      tbody.querySelectorAll('.btn-doc-original').forEach(btn => {
        btn.addEventListener('click', () => openDocAdmin(parseInt(btn.dataset.docId), docs, 'original'));
      });
      tbody.querySelectorAll('.btn-doc-signed').forEach(btn => {
        btn.addEventListener('click', () => openDocAdmin(parseInt(btn.dataset.docId), docs, 'signed'));
      });

    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="6" class="py-8 text-center text-red-500">${err.message}</td></tr>`;
    }
  }

  // ══════════════════════════════════════════════════
  // ─── My Receipts (employee) ───
  // ══════════════════════════════════════════════════
  async function loadMyReceipts() {
    const container = document.getElementById('myReceiptsList');
    const noReceipts = document.getElementById('noReceipts');
    if (!container) return;

    container.innerHTML = '<div class="text-center py-8 text-slate-400 animate-pulse">Cargando recibos...</div>';
    noReceipts?.classList.add('hidden');

    try {
      const res = await fetch(`${API}?action=get_documents&user_id=${currentUser.id}`, { cache: 'no-store' });
      const data = await res.json();

      if (!data.ok || !data.data || data.data.length === 0) {
        container.innerHTML = '';
        noReceipts?.classList.remove('hidden');
        return;
      }

      const recibos = (data.data || [])
        .map(d => ({ ...d, type: String(d.type || '').toLowerCase(), doc_type: String(d.doc_type || '').toLowerCase() }))
        .filter(d => d.type === 'recibo' || d.type === 'adelanto');
      if (recibos.length === 0) {
        container.innerHTML = '';
        noReceipts?.classList.remove('hidden');
        return;
      }

      container.innerHTML = '';
      recibos.forEach(doc => {
        const isSigned         = doc.status === 'firmado';
        const borderColor = isSigned ? 'border-l-emerald-400' : 'border-l-amber-400';
        const iconBg = isSigned ? 'bg-emerald-100' : 'bg-amber-100';
        const iconSvg = isSigned
          ? '<svg class="w-5 h-5 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>'
          : '<svg class="w-5 h-5 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>';

        const card = document.createElement('div');
        card.className = `bg-white rounded-2xl shadow-sm border p-4 flex items-center justify-between gap-4 border-l-4 ${borderColor}`;
        card.innerHTML = `
          <div class="flex items-center gap-3 flex-1 min-w-0">
            <div class="w-10 h-10 rounded-xl ${iconBg} flex items-center justify-center flex-shrink-0">${iconSvg}</div>
            <div class="min-w-0">
              <div class="font-bold text-sm truncate">Recibo de haberes — ${formatPeriod(doc.period)}</div>
              <div class="text-xs text-slate-400">${formatDate(doc.created_at)}</div>
            </div>
          </div>
          <div class="flex items-center gap-2 flex-shrink-0">
            <span class="px-2 py-1 rounded-full text-xs font-bold ${isSigned ? 'badge-signed' : 'badge-pending'}">
              ${isSigned ? '✅ Firmado' : '⏳ Pendiente'}
            </span>
            <button class="px-4 py-2 rounded-xl ${isSigned ? 'bg-slate-100 hover:bg-slate-200' : 'bg-blue-600 hover:bg-blue-700 text-white'} font-bold text-sm transition btn-open-receipt" data-doc-id="${doc.id}">
              ${isSigned ? '👁 Ver' : '✍️ Firmar'}
            </button>
          </div>
        `;
        container.appendChild(card);
      });

      container.querySelectorAll('.btn-open-receipt').forEach(btn => {
        btn.addEventListener('click', () => {
          const docId = parseInt(btn.dataset.docId);
          const doc = recibos.find(d => d.id == docId);
          if (doc) openDocEmployee(doc);
        });
      });

    } catch (err) {
      container.innerHTML = `<div class="text-center py-8 text-red-500">${err.message}</div>`;
    }
  }

  // ─── Employee: Open document ───
  async function openDocEmployee(doc) {
    currentDocId = doc.id;
    currentDocData = doc;
    usingSavedSignature = false;

    document.getElementById('modalSubtitle').textContent =
      `${formatPeriod(doc.period)} — ${doc.type === 'recibo' ? 'Recibo de haberes' : doc.type}`;

    document.getElementById('saveSignaturePrompt')?.classList.add('hidden');

    if (doc.status !== 'firmado') {
      // Not yet signed — show sign flow
      document.getElementById('signSection').classList.remove('hidden');
      document.getElementById('signedInfo').classList.add('hidden');
      // Mostrar directamente el formulario de firma (el consentimiento está visible en el propio form)
      document.getElementById('signConsentStep')?.classList.add('hidden');
      document.getElementById('signFormStep')?.classList.remove('hidden');
      // Auto-aceptar consentimiento (el texto está visible en la sección de Seguridad y Verificación)
      const cb = document.getElementById('consentCheckbox');
      if (cb) { cb.checked = true; }
      const btnAccept = document.getElementById('btnAcceptConsent');
      if (btnAccept) { btnAccept.disabled = true; }
      clearSignature();
      document.getElementById('signPassword').value = '';
      document.getElementById('signError').classList.add('hidden');
      document.getElementById('signSuccess').classList.add('hidden');
      document.getElementById('btnSign').disabled = true;
      document.getElementById('btnSign').textContent = 'Confirmar y Firmar';
      delete document.getElementById('btnSign').dataset.employerMode;
      await checkSavedSignature();
    } else {
      // Signed — show info
      document.getElementById('signSection').classList.add('hidden');
      document.getElementById('signedInfo').classList.remove('hidden');
      document.getElementById('signedDate').textContent = `Firmado el ${formatDate(doc.signed_at)}`;
      const preview = document.getElementById('signaturePreview');
      preview.innerHTML = doc.signature_data
        ? `<img src="data:image/png;base64,${doc.signature_data}" class="h-12" alt="Firma" />`
        : '<span class="text-xs text-emerald-600">Firma digital registrada</span>';
      document.getElementById('btnDownloadOriginal').onclick = () => window.open(UPLOADS_PATH + doc.file_path, '_blank');

      // Helper: activa toggle Original / Firmado con el path del PDF firmado
      const activateSignedToggle = (signedPath) => {
        doc.signed_file_path = signedPath;
        document.getElementById('btnDownloadSigned').onclick = () => window.open(UPLOADS_PATH + signedPath, '_blank');
        document.getElementById('btnDownloadSigned').classList.remove('hidden');
        const toggleBar = document.getElementById('pdfToggleBar');
        const btnViewOrig = document.getElementById('btnViewOriginalPdf');
        const btnViewSigned = document.getElementById('btnViewSignedPdf');
        if (toggleBar && btnViewOrig && btnViewSigned) {
          toggleBar.classList.remove('hidden');
          const activeClass = 'flex-1 py-2 rounded-xl bg-slate-900 text-white font-bold text-sm hover:bg-slate-800 transition';
          const inactiveClass = 'flex-1 py-2 rounded-xl bg-slate-100 font-bold text-sm hover:bg-slate-200 transition';
          btnViewSigned.className = activeClass;
          btnViewOrig.className = inactiveClass;
          btnViewOrig.onclick = () => {
            loadPdfInViewer(doc.file_path, 1);
            btnViewOrig.className = activeClass;
            btnViewSigned.className = inactiveClass;
          };
          btnViewSigned.onclick = () => {
            loadPdfInViewer(signedPath, 1);
            btnViewSigned.className = activeClass;
            btnViewOrig.className = inactiveClass;
          };
          requestAnimationFrame(() => loadPdfInViewer(signedPath, 1));
        }
      };

      if (doc.signed_file_path) {
        // Caso normal: hay PDF firmado
        activateSignedToggle(doc.signed_file_path);
      } else if (doc.signature_data) {
        // signed_file_path vacío pero hay firma en DB → intentar reconstruir con Imagick
        document.getElementById('btnDownloadSigned').classList.add('hidden');
        const toggleBar = document.getElementById('pdfToggleBar');
        if (toggleBar) toggleBar.classList.add('hidden');
        const fdR = new FormData();
        fdR.append('doc_id', doc.id);
        fdR.append('user_id', currentUser.id);
        fetch(`${API}?action=rebuild_signed_pdf`, { method: 'POST', body: fdR })
          .then(r => r.json())
          .then(d => { if (d.ok && d.signed_file_path) activateSignedToggle(d.signed_file_path); })
          .catch(() => {});
      } else {
        document.getElementById('btnDownloadSigned').classList.add('hidden');
        const toggleBar = document.getElementById('pdfToggleBar');
        if (toggleBar) toggleBar.classList.add('hidden');
      }
    }

    // Show PDF: primero mostrar el modal para que clientWidth sea correcto, luego cargar PDF
    document.getElementById('signModal').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    // Defer PDF load until modal is painted (clientWidth > 0)
    if (!(doc.status === 'firmado' && doc.signed_file_path)) {
      requestAnimationFrame(() => loadPdfInViewer(doc.file_path, 1));
    }
  }

  // ══════════════════════════════════════════════════
  // ─── Saved Signature Flow ───
  // ══════════════════════════════════════════════════
  async function checkSavedSignature() {
    const savedSection = document.getElementById('savedSigSection');
    const manualSection = document.getElementById('manualSigSection');
    const savedPreview = document.getElementById('savedSigPreview');

    if (!savedSection || !manualSection) return;

    // Default: manual
    savedSection.classList.add('hidden');
    manualSection.classList.remove('hidden');

    try {
      const res = await fetch(`${API}?action=get_saved_signature&user_id=${currentUser.id}`);
      const data = await res.json();

      if (data.ok && data.has_signature && data.data?.signature_data) {
        savedSignatureData = data.data.signature_data;
        savedSection.classList.remove('hidden');
        manualSection.classList.add('hidden');
        if (savedPreview) {
          savedPreview.innerHTML = `<img src="data:image/png;base64,${savedSignatureData}" class="h-16 rounded-lg border-2 border-emerald-200 p-2 bg-white" alt="Mi firma guardada" />`;
        }
        // Auto-activar firma guardada: el usuario solo necesita ingresar la contraseña
        usingSavedSignature = true;
        hasSigned = false;
        updateSignButton();
        // Dar foco a la contraseña para que el usuario sepa qué falta
        setTimeout(() => document.getElementById('signPassword')?.focus(), 100);
      } else {
        savedSignatureData = null;
        usingSavedSignature = false;
      }
    } catch (err) {
      console.warn('Error checking saved signature:', err);
      savedSignatureData = null;
    }
  }

  // ══════════════════════════════════════════════════
  // ─── Modal setup ───
  // ══════════════════════════════════════════════════
  function setupSignModal() {
    document.getElementById('modalBackdrop')?.addEventListener('click', closeModal);
    document.getElementById('btnCloseModal')?.addEventListener('click', closeModal);
    document.getElementById('btnClearSig')?.addEventListener('click', clearSignature);
    document.getElementById('btnSign')?.addEventListener('click', signReceipt);

    // ─── Consent flow ───
    const consentCheckbox = document.getElementById('consentCheckbox');
    const btnAcceptConsent = document.getElementById('btnAcceptConsent');
    const btnCancelConsent = document.getElementById('btnCancelConsent');
    const btnBackToConsent = document.getElementById('btnBackToConsent');

    if (consentCheckbox) {
      consentCheckbox.addEventListener('change', () => {
        if (btnAcceptConsent) btnAcceptConsent.disabled = !consentCheckbox.checked;
      });
    }
    if (btnAcceptConsent) {
      btnAcceptConsent.addEventListener('click', () => {
        document.getElementById('signConsentStep')?.classList.add('hidden');
        document.getElementById('signFormStep')?.classList.remove('hidden');
      });
    }
    if (btnCancelConsent) {
      btnCancelConsent.addEventListener('click', closeModal);
    }
    if (btnBackToConsent) {
      btnBackToConsent.addEventListener('click', () => {
        document.getElementById('signFormStep')?.classList.add('hidden');
        document.getElementById('signConsentStep')?.classList.remove('hidden');
      });
    }

    // ─── Password eye toggle ───
    const signPwdEye = document.getElementById('signPwdEye');
    const signPwdInput = document.getElementById('signPassword');
    if (signPwdEye && signPwdInput) {
      signPwdEye.addEventListener('click', () => {
        if (signPwdInput.type === 'password') {
          signPwdInput.type = 'text';
          signPwdEye.style.color = '#2563eb';
          signPwdEye.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
        } else {
          signPwdInput.type = 'password';
          signPwdEye.style.color = '';
          signPwdEye.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
        }
        signPwdInput.focus();
      });
    }

    // Saved signature: use
    document.getElementById('btnUseSavedSig')?.addEventListener('click', () => {
      usingSavedSignature = true;
      hasSigned = false;
      updateSignButton();
    });

    // Saved signature: draw new instead
    document.getElementById('btnDrawNewSig')?.addEventListener('click', () => {
      usingSavedSignature = false;
      document.getElementById('savedSigSection')?.classList.add('hidden');
      document.getElementById('manualSigSection')?.classList.remove('hidden');
      clearSignature();
    });

    initSignaturePad();
  }

  function closeModal() {
    const m = document.getElementById('signModal');
    if (m) m.classList.add('hidden');
    document.body.style.overflow = '';
    currentDocId = null;
    currentDocData = null;
    usingSavedSignature = false;
  }

  // ─── Global: permite a rp-features-patch.js refrescar las listas tras firmar ───
  // Se expone como window.__rp_postSignRefresh para no depender de window.location.replace
  window.__rp_postSignRefresh = function() {
    closeModal();
    if (window._docCacheMap && currentUser?.id) delete window._docCacheMap[currentUser.id];
    if (currentRole === 'empleado') {
      loadMyReceipts();
      loadMyDocuments();
    } else {
      if (typeof loadRecibosStatus === 'function') loadRecibosStatus();
      if (typeof loadDocsAdmin === 'function') loadDocsAdmin();
    }
  };
  // También escuchar el evento personalizado (fallback)
  document.addEventListener('rp:doc-signed', (e) => {
    if (window._docCacheMap && e.detail?.userId) delete window._docCacheMap[e.detail.userId];
    closeModal();
    if (currentRole === 'empleado') {
      loadMyReceipts();
      loadMyDocuments();
    } else {
      if (typeof loadRecibosStatus === 'function') loadRecibosStatus();
      if (typeof loadDocsAdmin === 'function') loadDocsAdmin();
    }
  });


  async function loadPdfInViewer(filePath, pageNum = 1) {
    const canvas = document.getElementById('pdfCanvas');
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    try {
      const url = UPLOADS_PATH + filePath;
      const pdf = await pdfjsLib.getDocument(url).promise;
      const targetPage = Math.min(pageNum, pdf.numPages);
      const page = await pdf.getPage(targetPage);
      const container = document.getElementById('pdfViewerContainer');
      const containerWidth = container.clientWidth - 24;
      const viewport = page.getViewport({ scale: 1 });
      const dpr = window.devicePixelRatio || 1;
      // Escalar para el ancho disponible, luego multiplicar por DPR para alta resolución
      const scale = (containerWidth / viewport.width) * Math.min(dpr, 2);
      const scaledViewport = page.getViewport({ scale });

      // Tamaño físico del canvas = resolución alta
      canvas.width  = scaledViewport.width;
      canvas.height = scaledViewport.height;
      // Tamaño visual (CSS) = tamaño de display normal
      canvas.style.width  = (scaledViewport.width  / Math.min(dpr, 2)) + 'px';
      canvas.style.height = (scaledViewport.height / Math.min(dpr, 2)) + 'px';

      await page.render({ canvasContext: ctx, viewport: scaledViewport }).promise;
    } catch (err) {
      console.error('Error loading PDF:', err);
      ctx.font = '14px sans-serif';
      ctx.fillStyle = '#94a3b8';
      canvas.width = 400;
      canvas.height = 100;
      ctx.fillText('No se pudo cargar el PDF', 20, 50);
      ctx.fillText('(' + filePath + ')', 20, 70);
    }
  }

  // ─── Signature Pad ───
  function initSignaturePad() {
    const canvas = document.getElementById('sigCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let lastX = 0, lastY = 0;

    function resizeCanvas() {
      const rect = canvas.parentElement.getBoundingClientRect();
      const displayWidth = rect.width;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = displayWidth * dpr;
      canvas.height = 160 * dpr;
      canvas.style.width = displayWidth + 'px';
      canvas.style.height = '160px';
      ctx.scale(dpr, dpr);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
    }
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    function getPos(e) {
      const rect = canvas.getBoundingClientRect();
      const touch = e.touches ? e.touches[0] : e;
      return { x: touch.clientX - rect.left, y: touch.clientY - rect.top };
    }
    function startDraw(e) {
      e.preventDefault(); isDrawing = true;
      const pos = getPos(e); lastX = pos.x; lastY = pos.y;
      canvas.classList.add('signing');
    }
    function draw(e) {
      if (!isDrawing) return; e.preventDefault();
      const pos = getPos(e);
      ctx.beginPath(); ctx.moveTo(lastX, lastY); ctx.lineTo(pos.x, pos.y); ctx.stroke();
      lastX = pos.x; lastY = pos.y;
      hasSigned = true;
      updateSignButton();
    }
    function stopDraw(e) { if (e) e.preventDefault(); isDrawing = false; }

    canvas.addEventListener('mousedown', startDraw);
    canvas.addEventListener('mousemove', draw);
    canvas.addEventListener('mouseup', stopDraw);
    canvas.addEventListener('mouseleave', stopDraw);
    canvas.addEventListener('touchstart', startDraw, { passive: false });
    canvas.addEventListener('touchmove', draw, { passive: false });
    canvas.addEventListener('touchend', stopDraw, { passive: false });
    document.getElementById('signPassword')?.addEventListener('input', updateSignButton);
  }

  function clearSignature() {
    const canvas = document.getElementById('sigCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
    canvas.classList.remove('signing');
    hasSigned = false;
    usingSavedSignature = false;
    updateSignButton();
  }

  function updateSignButton() {
    const pwd = document.getElementById('signPassword')?.value || '';
    const consentOk = document.getElementById('consentCheckbox')?.checked !== false;
    const btn = document.getElementById('btnSign');
    if (btn) btn.disabled = !consentOk || !(hasSigned || usingSavedSignature) || pwd.length < 1;
  }

  function getSignatureDataURL() {
    const canvas = document.getElementById('sigCanvas');
    return canvas ? canvas.toDataURL('image/png') : null;
  }

  function getSignatureBlob() {
    return new Promise((resolve) => {
      const canvas = document.getElementById('sigCanvas');
      if (!canvas) { resolve(null); return; }
      canvas.toBlob(resolve, 'image/png');
    });
  }

  // ══════════════════════════════════════════════════
  // ─── SIGN RECEIPT ───
  // ══════════════════════════════════════════════════
  async function signReceipt() {
    if (!currentDocId || !currentDocData) return;
    const consentOk = document.getElementById('consentCheckbox')?.checked;
    if (!consentOk) { showSignError('Aceptá el consentimiento para continuar'); return; }
    const password = document.getElementById('signPassword').value;
    if (!password) { showSignError('Ingresá tu contraseña'); return; }
    if (!hasSigned && !usingSavedSignature) { showSignError('Dibujá tu firma o usá tu firma guardada'); return; }

    const btn = document.getElementById('btnSign');
    const errEl = document.getElementById('signError');
    const sucEl = document.getElementById('signSuccess');
    btn.disabled = true;
    btn.textContent = '⏳ Firmando...';
    errEl.classList.add('hidden');
    sucEl.classList.add('hidden');

    try {
      let result;
      result = usingSavedSignature
        ? await signWithSaved(password)
        : await signManual(password);

      if (result.ok) {
        // Si firmó manualmente y no tenía firma guardada, actualizar en memoria
        if (!usingSavedSignature && !savedSignatureData) {
          try { savedSignatureData = getSignatureDataURL()?.split(',')[1] || null; } catch(_) {}
        }
        const okMsg = `✅ Se insertó la firma${usingSavedSignature ? ' (firma guardada)' : ''}.`;
        try { rpToast(okMsg, 'success'); } catch (_) {}
        sucEl.textContent = okMsg;
        sucEl.classList.remove('hidden');
        document.getElementById('signFormStep')?.classList.add('hidden');
        document.getElementById('saveSignaturePrompt')?.classList.add('hidden');
        delayedCloseAndRefresh(650);
      } else {
        showSignError(result.message || 'Error al firmar');
        btn.disabled = false;
      }
    } catch (err) {
      showSignError(err.message);
      btn.disabled = false;
    } finally {
      btn.textContent = 'Confirmar y Firmar';
    }
  }

  async function signWithSaved(password) {
    // Hostinger bloquea shell_exec, por lo que la firma "server-side" con Python falla.
    // Solución simple: generar el PDF firmado en el navegador (pdf-lib) usando la firma guardada
    // y subirlo con el endpoint estándar sign_recibo.

    if (!savedSignatureData) {
      // Intentar re-cargarla por si no estaba en memoria
      const resSig = await fetch(`${API}?action=get_saved_signature&user_id=${currentUser.id}`);
      const dataSig = await resSig.json();
      if (dataSig?.ok && dataSig?.has_signature && dataSig?.data?.signature_data) {
        savedSignatureData = dataSig.data.signature_data;
      }
    }
    if (!savedSignatureData) {
      return { ok: false, message: 'No hay firma guardada' };
    }

    const signatureDataUrl = `data:image/png;base64,${savedSignatureData}`;

    // Generar PDF firmado en el cliente
    let signedPdfBlob = await embedSignatureInPdf(currentDocData.file_path, signatureDataUrl, 0, null, currentDocData.type || '');

    // Convertir firma a Blob PNG para guardar signature_data en DB
    const sigResp = await fetch(signatureDataUrl);
    const sigBlob = await sigResp.blob();

    const fd = new FormData();
    fd.append('receipt_id', currentDocId);
    fd.append('user_id', currentUser.id);
    fd.append('password', password);
    fd.append('signature', sigBlob, 'signature.png');
    if (signedPdfBlob) fd.append('signed_pdf', signedPdfBlob, 'signed.pdf');

    const res = await fetch(`${API}?action=sign_recibo`, { method: 'POST', body: fd });
    return await res.json();
  }

  async function signManual(password) {
    const sigBlob = await getSignatureBlob();
    if (!sigBlob) throw new Error('No se pudo obtener la firma');

    let signedPdfBlob = await embedSignatureInPdf(currentDocData.file_path, getSignatureDataURL(), 0, null, currentDocData.type || '');

    const fd = new FormData();
    fd.append('receipt_id', currentDocId);
    fd.append('user_id', currentUser.id);
    fd.append('password', password);
    fd.append('signature', sigBlob, 'signature.png');
    if (signedPdfBlob) fd.append('signed_pdf', signedPdfBlob, 'signed.pdf');
    // Guardar firma automáticamente si el usuario no tiene una guardada
    if (!savedSignatureData) fd.append('save_signature', '1');

    const res = await fetch(`${API}?action=sign_recibo`, { method: 'POST', body: fd });
    return await res.json();
  }

  function delayedCloseAndRefresh(delayMs = 650) {
    setTimeout(() => {
      try { closeModal(); } catch (_) {}

      // Invalidar cache del patch.js para que “Ver Firmado” use datos frescos
      try { if (window._docCacheMap && currentUser?.id) delete window._docCacheMap[currentUser.id]; } catch (_) {}

      // Refresh “soft”: recargar listas sin reload (evita volver al Home sin login)
      try { if (typeof loadMyReceipts === 'function') loadMyReceipts(); } catch (_) {}
      try { if (typeof loadMyDocuments === 'function') loadMyDocuments(); } catch (_) {}
      try { if (typeof loadRecibosStatus === 'function') loadRecibosStatus(); } catch (_) {}
      try { if (typeof loadDocsAdmin === 'function') loadDocsAdmin(); } catch (_) {}

      // Evento global (fallback para otros módulos)
      try {
        document.dispatchEvent(new CustomEvent('rp:doc-signed', { detail: { userId: currentUser?.id || null } }));
      } catch (_) {}
    }, Math.max(50, delayMs));
  }

  // ─── Save Signature Prompt ───
  function showSaveSignaturePrompt(signatureDataUrl) {
    const prompt = document.getElementById('saveSignaturePrompt');
    if (!prompt) { delayedCloseAndRefresh(); return; }

    const previewEl = document.getElementById('savePromptPreview');
    if (previewEl) {
      previewEl.innerHTML = `<img src="${signatureDataUrl}" class="h-14 rounded-lg border p-1 bg-white" alt="Tu firma" />`;
    }
    prompt.classList.remove('hidden');

    const closeAndRefresh = () => {
      prompt.classList.add('hidden');
      setTimeout(() => {
        closeModal();
        if (currentRole === 'empleado') {
          loadMyReceipts();
          loadMyDocuments();
        }
        else loadRecibosStatus();
      }, 500);
    };

    const btnSave = document.getElementById('btnSaveSignatureYes');
    const btnSkip = document.getElementById('btnSaveSignatureNo');

    if (btnSave) {
      btnSave.onclick = async () => {
        btnSave.disabled = true;
        btnSave.textContent = '⏳ Guardando...';
        try {
          const base64 = signatureDataUrl.split(',')[1];
          const res = await fetch(`${API}?action=save_signature`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ user_id: currentUser.id, signature_data: base64 })
          });
          const data = await res.json();
          if (data.ok) {
            savedSignatureData = base64;
            btnSave.textContent = '✅ Guardada';
          }
        } catch (err) { console.error('Error saving signature:', err); }
        setTimeout(closeAndRefresh, 800);
      };
    }
    if (btnSkip) { btnSkip.onclick = closeAndRefresh; }
  }

  function showSignError(msg) {
    const el = document.getElementById('signError');
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  // ─── Toast simple (no bloquea la UI) ───
  function rpToast(msg, kind = 'success') {
    if (!msg) return;
    let host = document.getElementById('rpToastHost');
    if (!host) {
      host = document.createElement('div');
      host.id = 'rpToastHost';
      host.style.cssText = 'position:fixed;top:16px;right:16px;z-index:999999;display:flex;flex-direction:column;gap:8px;pointer-events:none;';
      document.body.appendChild(host);
    }
    const t = document.createElement('div');
    const bg = kind === 'error' ? '#b91c1c' : (kind === 'info' ? '#0f172a' : '#065f46');
    t.style.cssText = `pointer-events:auto;max-width:360px;background:${bg};color:#fff;padding:10px 14px;border-radius:14px;font-weight:800;font-size:13px;box-shadow:0 16px 30px rgba(0,0,0,.18);line-height:1.25;`;
    t.textContent = msg;
    host.appendChild(t);
    setTimeout(() => { t.style.transition = 'opacity .25s'; t.style.opacity = '0'; }, 2300);
    setTimeout(() => {
      try { t.remove(); } catch (_) {}
      try { if (!host.childElementCount) host.remove(); } catch (_) {}
    }, 2600);
  }

  // ─── PDF-lib: Embed signature client-side ───
  /**
   * Incrusta una firma en el PDF generado en el navegador.
   * @param {string}  filePath       - ruta relativa al PDF (desde UPLOADS_PATH)
   * @param {string}  signatureDataUrl - data:image/png;base64,...
   * @param {number}  pageIndex      - 0 = primera página (empleado), 1 = segunda (empleador)
   * @param {string}  [label]        - texto bajo la firma (ej: "Firma del empleador")
   */
  async function embedSignatureInPdf(filePath, signatureDataUrl, pageIndex = 0, label = null, docType = '') {
    const { PDFDocument, rgb } = PDFLib;
    const pdfUrl = UPLOADS_PATH + filePath;

    const pdfResp = await fetch(pdfUrl, { cache: 'no-store' });
    if (!pdfResp.ok) throw new Error(`No se pudo leer el PDF (${pdfResp.status})`);
    const existingPdfBytes = await pdfResp.arrayBuffer();

    const pdfDoc = await PDFDocument.load(existingPdfBytes);
    const sigImageBytes = await fetch(signatureDataUrl).then(r => r.arrayBuffer());
    const sigImage = await pdfDoc.embedPng(sigImageBytes);

    const pages = pdfDoc.getPages();
    const targetPageIdx = Math.min(pageIndex, pages.length - 1);
    const page = pages[targetPageIdx];
    const { width, height } = page.getSize();

    const isLandscape = width > height;
    const sigWidth  = isLandscape ? 170 : 150;
    const sigHeight = isLandscape ? 45  : 40;

    let sigX, sigY;
    const isConstancia = ['alta', 'baja', 'constancia_alta', 'constancia_baja', 'constancia'].includes((docType || '').toLowerCase());

    if (isConstancia) {
      // ── Constancia ARCA (Alta / Baja) ─────────────────────────────────────
      // Campo "Firma empleado y fecha de notificacion":
      //   • Está en la columna derecha de la última fila de la tabla
      // ✅ Ajuste solicitado (sobre el ajuste anterior):
      // - 2cm más arriba
      // - 1cm más a la derecha
      // A4: ancho 21cm, alto 29.7cm
      // (quedando neto: 3cm a la izquierda, top a 16.8cm desde arriba)
      const xOffsetRatio = (3 / 21);
      // Ajuste solicitado: 1.5cm más arriba
      // Ajuste fino solicitado: subir 0,10cm (16,8cm → 16,70cm desde arriba)
      const yTopRatio    = (16.65 / 29.7);

      const cellSigW = Math.min(160, width * 0.22) * 0.70;
      // Achicar el área de firma ~30% (15% arriba + 15% abajo) → reducir alto
      const cellSigH = Math.min(38,  height * 0.045) * 0.70;

      // X: centro de columna derecha (~76%) menos offset
      sigX = (width * 0.76) - (width * xOffsetRatio);
      // Y: pdf-lib y=0 abajo; y es la base de la imagen.
      // Top=16.8cm desde arriba → yTop = height*(1-yTopRatio)
      // yBottom = yTop - altoFirma
      sigY = (height * (1 - yTopRatio)) - cellSigH;

      // Clamp
      sigX = Math.max(5, Math.min(sigX, width - cellSigW - 5));
      sigY = Math.max(5, Math.min(sigY, height - cellSigH - 5));
      page.drawImage(sigImage, { x: sigX, y: sigY, width: cellSigW, height: cellSigH });
      const now2 = new Date();
      const dateStr2 = label
        ? `${label} — ${now2.toLocaleDateString('es-AR')} ${now2.toLocaleTimeString('es-AR', {hour:'2-digit',minute:'2-digit'})}`
        : `Firmado: ${now2.toLocaleDateString('es-AR')} ${now2.toLocaleTimeString('es-AR', {hour:'2-digit',minute:'2-digit'})}`;
      // Aumentar levemente tamaño de texto "Firmado:" para mejor legibilidad
      page.drawText(dateStr2, { x: sigX, y: Math.max(5, sigY - 8), size: 7.5, color: rgb(0.35, 0.35, 0.35) });
      // Guardar SOLO con las páginas ya en pdfDoc — NO re-agregar páginas
      const signedPdfBytes2 = await pdfDoc.save();
      return new Blob([signedPdfBytes2], { type: 'application/pdf' });
    } else if (pageIndex >= 1) {
      // Pág 2 de constancias (empleador): cuadro inferior derecho
      sigX = width * 0.62;
      sigY = height * 0.12;
    } else {
      // Recibo de haberes: posición según lado elegido
      const side = (typeof window.__rp_get_sig_side === 'function' ? window.__rp_get_sig_side() : null)
        || (localStorage.getItem('rp_signature_side') || 'right');
      const baseX = isLandscape
        ? (String(side).toLowerCase() === 'left' ? (width * 0.19) : (width * 0.69))
        : (String(side).toLowerCase() === 'left' ? (width * 0.33) : (width * 0.63));
      sigX = baseX + (width * 0.05);
      sigY = (height * 0.075) + (height * 0.02);
    }

    page.drawImage(sigImage, { x: sigX, y: sigY, width: sigWidth, height: sigHeight });

    // Texto de fecha/hora debajo de la firma
    const now = new Date();
    const dateStr = label
      ? `${label} — ${now.toLocaleDateString('es-AR')} ${now.toLocaleTimeString('es-AR', {hour:'2-digit',minute:'2-digit'})}`
      : `Firmado: ${now.toLocaleDateString('es-AR')} ${now.toLocaleTimeString('es-AR', {hour:'2-digit',minute:'2-digit'})}`;
    page.drawText(dateStr, { x: sigX, y: Math.max(5, sigY - 10), size: 6, color: rgb(0.35, 0.35, 0.35) });

    const signedPdfBytes = await pdfDoc.save();
    return new Blob([signedPdfBytes], { type: 'application/pdf' });
  }

  // ─── Boot ───
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
