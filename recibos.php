<?php require_once __DIR__ . '/cache-helper.php'; ?>
<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Recibos de Sueldo - RecibosPlus</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js"></script>
  <style>
    :root { color-scheme: light; }
    body { background: #f9fafb; color: #0f172a; font-family: 'Inter', system-ui, sans-serif; }
    
    /* Signature pad */
    .sig-canvas { 
      border: 2px dashed #cbd5e1; 
      border-radius: 12px; 
      cursor: crosshair; 
      touch-action: none;
      background: #fff;
    }
    .sig-canvas.signing { border-color: #2563eb; border-style: solid; }
    
    /* Tabs */
    .tab-btn { transition: all 0.2s; }
    .tab-btn.active { background: #0f172a; color: #fff; }
    .tab-btn:not(.active) { background: #f1f5f9; color: #64748b; }
    .tab-btn:not(.active):hover { background: #e2e8f0; color: #334155; }
    
    /* Drop zone */
    .drop-zone { transition: all 0.3s; }
    .drop-zone.dragover { border-color: #2563eb; background: #eff6ff; }
    
    /* Status badges */
    .badge-pending { background: #fef3c7; color: #92400e; }
    .badge-signed { background: #d1fae5; color: #065f46; }
    
    /* Modal backdrop */
    .modal-backdrop { background: rgba(0,0,0,0.6); backdrop-filter: blur(4px); }
    
    /* PDF viewer */
    #pdfCanvas { max-width: 100%; height: auto; }
    
    /* Animations */
    @keyframes slideUp { from { transform: translateY(20px); opacity:0; } to { transform: translateY(0); opacity:1; } }
    .animate-slideUp { animation: slideUp 0.3s ease-out; }
    
    @keyframes pulse { 0%,100% { opacity:1; } 50% { opacity:0.5; } }
    .animate-pulse { animation: pulse 2s infinite; }

    /* Responsive table */
    @media (max-width: 768px) {
      .responsive-table { display: block; overflow-x: auto; }
    }
  </style>
</head>
<body class="min-h-screen">

  <!-- Header -->
  <div class="bg-white border-b sticky top-0 z-30">
    <div class="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between">
      <div class="flex items-center gap-3">
        <div class="w-9 h-9 rounded-xl bg-slate-900 flex items-center justify-center">
          <svg class="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/>
          </svg>
        </div>
        <div>
          <h1 class="text-lg font-extrabold text-slate-900">Recibos de Sueldo</h1>
          <p id="headerSubtitle" class="text-xs text-slate-500"></p>
        </div>
      </div>
      <button id="btnClose" class="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-sm transition">
        ✕ Cerrar
      </button>
    </div>
  </div>

  <!-- Tabs -->
  <div class="max-w-6xl mx-auto px-4 pt-4">
    <div id="tabsContainer" class="flex gap-2 flex-wrap">
      <!-- Tabs are injected by JS based on role -->
    </div>
  </div>

  <!-- Main content -->
  <div class="max-w-6xl mx-auto px-4 py-4">

    <!-- ==================== TAB: UPLOAD (admin/rrhh) ==================== -->
    <div id="tabUpload" class="tab-panel hidden">
      <div class="bg-white rounded-2xl shadow-sm border p-6 space-y-5">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-xl bg-blue-100 flex items-center justify-center">
            <svg class="w-5 h-5 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"/>
            </svg>
          </div>
          <div>
            <h2 class="text-base font-extrabold">Subir Recibos</h2>
            <p class="text-xs text-slate-500">PDF multipágina o ZIP con PDFs individuales</p>
          </div>
        </div>

        <div class="grid md:grid-cols-2 gap-4">
          <div>
            <label class="text-xs font-black text-slate-500 uppercase">Período</label>
            <input id="uploadPeriod" type="month" class="w-full mt-1 px-3 py-2 rounded-xl border text-sm" />
          </div>
          <div>
            <label class="text-xs font-black text-slate-500 uppercase">Tipo de documento</label>
            <select id="uploadDocType" class="w-full mt-1 px-3 py-2 rounded-xl border text-sm">
              <option value="recibo">Recibo de haberes</option>
              <option value="alta">Alta</option>
              <option value="baja">Baja</option>
              <option value="certificado">Certificado</option>
            </select>
          </div>
        </div>

        <!-- Drop zone -->
        <div id="dropZone" class="drop-zone border-2 border-dashed border-slate-300 rounded-2xl p-8 text-center cursor-pointer hover:border-slate-400 transition">
          <input type="file" id="fileInput" class="hidden" accept=".pdf,.zip" />
          <svg class="w-12 h-12 text-slate-300 mx-auto mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"/>
          </svg>
          <p class="font-bold text-slate-600">Arrastrá tu archivo aquí o hacé click</p>
          <p class="text-xs text-slate-400 mt-1">PDF con varias páginas (una por empleado) o ZIP con PDFs nombrados por CUIL</p>
          <p id="selectedFile" class="text-sm font-bold text-blue-600 mt-2 hidden"></p>
        </div>

        <div id="uploadProgress" class="hidden">
          <div class="flex items-center gap-3 p-4 bg-blue-50 rounded-xl">
            <svg class="w-5 h-5 text-blue-600 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
              <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
            </svg>
            <span class="text-sm font-bold text-blue-800">Procesando archivo...</span>
          </div>
        </div>

        <div id="uploadResult" class="hidden"></div>

        <button id="btnUpload" class="w-full py-3 rounded-xl bg-slate-900 text-white font-extrabold text-sm hover:bg-slate-800 transition disabled:opacity-40 disabled:cursor-not-allowed" disabled>
          📤 Subir y asignar recibos
        </button>
      </div>
    </div>

    <!-- ==================== TAB: STATUS (admin/rrhh) ==================== -->
    <div id="tabStatus" class="tab-panel hidden">
      <div class="bg-white rounded-2xl shadow-sm border p-6 space-y-4">
        <div class="flex items-center justify-between flex-wrap gap-3">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-emerald-100 flex items-center justify-center">
              <svg class="w-5 h-5 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"/>
              </svg>
            </div>
            <div>
              <h2 class="text-base font-extrabold">Estado de Recibos</h2>
              <p class="text-xs text-slate-500">Control de firmas de empleados</p>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <input id="filterPeriod" type="month" class="px-3 py-2 rounded-xl border text-sm" />
            <button id="btnRefreshStatus" class="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-sm transition">
              🔄 Actualizar
            </button>
          </div>
        </div>

        <!-- Summary cards -->
        <div id="summaryCards" class="grid grid-cols-3 gap-3">
          <div class="p-3 rounded-xl bg-slate-50 text-center">
            <div id="totalCount" class="text-2xl font-black text-slate-900">0</div>
            <div class="text-xs font-bold text-slate-500">Total</div>
          </div>
          <div class="p-3 rounded-xl bg-amber-50 text-center">
            <div id="pendingCount" class="text-2xl font-black text-amber-600">0</div>
            <div class="text-xs font-bold text-amber-700">Pendientes</div>
          </div>
          <div class="p-3 rounded-xl bg-emerald-50 text-center">
            <div id="signedCount" class="text-2xl font-black text-emerald-600">0</div>
            <div class="text-xs font-bold text-emerald-700">Firmados</div>
          </div>
        </div>

        <!-- Table -->
        <div class="responsive-table">
          <table class="w-full text-sm">
            <thead>
              <tr class="border-b text-left">
                <th class="py-2 px-2 font-black text-xs text-slate-500 uppercase">Empleado</th>
                <th class="py-2 px-2 font-black text-xs text-slate-500 uppercase">CUIL</th>
                <th class="py-2 px-2 font-black text-xs text-slate-500 uppercase">Período</th>
                <th class="py-2 px-2 font-black text-xs text-slate-500 uppercase">Estado</th>
                <th class="py-2 px-2 font-black text-xs text-slate-500 uppercase">Firmado</th>
                <th class="py-2 px-2 font-black text-xs text-slate-500 uppercase">Acciones</th>
              </tr>
            </thead>
            <tbody id="statusTableBody">
              <tr><td colspan="6" class="py-8 text-center text-slate-400">Seleccioná un período para ver los recibos</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- ==================== TAB: MY RECEIPTS (employee) ==================== -->
    <div id="tabMyReceipts" class="tab-panel hidden">
      <div class="space-y-4">
        <div id="noReceipts" class="bg-white rounded-2xl shadow-sm border p-8 text-center hidden">
          <svg class="w-16 h-16 text-slate-200 mx-auto mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/>
          </svg>
          <p class="font-bold text-slate-500">No tenés recibos pendientes</p>
          <p class="text-xs text-slate-400 mt-1">Cuando tu empresa suba nuevos recibos, aparecerán aquí</p>
        </div>
        <div id="myReceiptsList" class="space-y-3">
          <!-- Receipt cards injected here -->
        </div>
      </div>
    </div>

    <!-- ==================== TAB: MY DOCUMENTS (employee) ==================== -->
    <div id="tabMyDocuments" class="tab-panel hidden">
      <div class="space-y-4">
        <div id="noDocuments" class="bg-white rounded-2xl shadow-sm border p-8 text-center hidden">
          <svg class="w-16 h-16 text-slate-200 mx-auto mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/>
          </svg>
          <p class="font-bold text-slate-500">No tenés documentos</p>
          <p class="text-xs text-slate-400 mt-1">Altas, bajas y certificados aparecerán acá cuando tu empresa los suba</p>
        </div>
        <div id="myDocumentsList" class="space-y-3">
          <!-- Document cards injected here -->
        </div>
      </div>
    </div>

    <!-- ==================== TAB: DOCS (admin/rrhh) ==================== -->
    <div id="tabDocsAdmin" class="tab-panel hidden">
      <div class="bg-white rounded-2xl shadow-sm border p-6 space-y-4">
        <div class="flex items-center justify-between flex-wrap gap-3">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center">
              <svg class="w-5 h-5 text-slate-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 7h5l2 2h11v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"/>
              </svg>
            </div>
            <div>
              <h2 class="text-base font-extrabold">Documentos</h2>
              <p class="text-xs text-slate-500">Altas / Bajas ARCA y Certificados</p>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <select id="filterDocType" class="px-3 py-2 rounded-xl border text-sm">
              <option value="">Todos</option>
              <option value="alta">Altas</option>
              <option value="baja">Bajas</option>
              <option value="certificado">Certificados</option>
            </select>
            <button id="btnRefreshDocs" class="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-sm transition">
              🔄 Actualizar
            </button>
          </div>
        </div>

        <!-- Summary cards -->
        <div class="grid grid-cols-4 gap-3">
          <div class="p-3 rounded-xl bg-slate-50 text-center">
            <div id="docTotalCount" class="text-2xl font-black text-slate-900">0</div>
            <div class="text-xs font-bold text-slate-500">Total</div>
          </div>
          <div class="p-3 rounded-xl bg-blue-50 text-center">
            <div id="docAltaCount" class="text-2xl font-black text-blue-700">0</div>
            <div class="text-xs font-bold text-blue-700">Altas</div>
          </div>
          <div class="p-3 rounded-xl bg-red-50 text-center">
            <div id="docBajaCount" class="text-2xl font-black text-red-700">0</div>
            <div class="text-xs font-bold text-red-700">Bajas</div>
          </div>
          <div class="p-3 rounded-xl bg-emerald-50 text-center">
            <div id="docSignedCount" class="text-2xl font-black text-emerald-700">0</div>
            <div class="text-xs font-bold text-emerald-700">Firmados</div>
          </div>
        </div>

        <div class="responsive-table">
          <table class="w-full text-sm">
            <thead>
              <tr class="border-b text-left">
                <th class="py-2 px-2 font-black text-xs text-slate-500 uppercase">Empleado</th>
                <th class="py-2 px-2 font-black text-xs text-slate-500 uppercase">Tipo</th>
                <th class="py-2 px-2 font-black text-xs text-slate-500 uppercase">Período</th>
                <th class="py-2 px-2 font-black text-xs text-slate-500 uppercase">Estado</th>
                <th class="py-2 px-2 font-black text-xs text-slate-500 uppercase">Firmado</th>
                <th class="py-2 px-2 font-black text-xs text-slate-500 uppercase">Acciones</th>
              </tr>
            </thead>
            <tbody id="docsTableBody">
              <tr><td colspan="6" class="py-8 text-center text-slate-400">Cargando...</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </div>

  <!-- ==================== MODAL: View & Sign Receipt ==================== -->
  <div id="signModal" class="fixed inset-0 z-50 hidden">
    <div class="modal-backdrop absolute inset-0" id="modalBackdrop"></div>
    <div class="relative z-10 flex items-start justify-center min-h-screen p-4 pt-8">
      <div class="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] overflow-y-auto animate-slideUp">
        
        <!-- Modal header -->
        <div class="sticky top-0 bg-white border-b px-6 py-4 rounded-t-2xl z-10 flex items-center justify-between">
          <div>
            <h3 class="font-extrabold text-lg">Recibo de Haberes</h3>
            <p id="modalSubtitle" class="text-xs text-slate-500"></p>
          </div>
          <button id="btnCloseModal" class="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center font-bold transition">✕</button>
        </div>

        <!-- PDF Viewer -->
        <div class="p-4">
          <div id="pdfViewerContainer" class="bg-slate-50 rounded-xl p-3 flex justify-center overflow-auto" style="max-height: 50vh;">
            <canvas id="pdfCanvas"></canvas>
          </div>
        </div>

        <!-- Signature section (only for employee + pendiente) -->
        <div id="signSection" class="px-6 pb-6 space-y-4 hidden">
          <div class="border-t pt-4">
            <div class="flex items-center gap-2 mb-3">
              <svg class="w-5 h-5 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"/>
              </svg>
              <h4 class="font-extrabold">Firmar recibo</h4>
            </div>

            <!-- ═══ STEP 1: Consentimiento para Firma Digital ═══ -->
            <div id="signConsentStep" class="hidden space-y-4"></div>

            <!-- ═══ STEP 2: Firma + Contraseña + Confirmación ═══ -->
            <div id="signFormStep" class="hidden space-y-4">

              <!-- Consentimiento (siempre primero) -->
              <div class="rounded-2xl border border-blue-200 bg-blue-50 p-4">
                <div class="flex items-start gap-3">
                  <div class="mt-0.5 rounded-xl bg-blue-100 p-2">
                    <span class="text-blue-700">📄</span>
                  </div>
                  <div class="flex-1">
                    <div class="font-semibold text-blue-900">Consentimiento para Firma Electrónica</div>
                    <div class="mt-2 text-sm text-blue-800">
                      <div class="font-medium">Al firmar este documento, usted declara y acepta que:</div>
                      <ul class="mt-2 list-disc pl-5 space-y-1">
                        <li>La firma electrónica tiene la misma validez legal que una firma manuscrita según la Ley 25.506 de Firma Digital de Argentina.</li>
                        <li>Ha revisado completamente el contenido del documento antes de firmarlo.</li>
                        <li>Comprende que esta acción es <b>irreversible</b> y tiene efectos legales vinculantes.</li>
                        <li>La firma será registrada con fecha y hora precisa, junto con datos de seguridad para su verificación.</li>
                        <li>Su identidad será verificada mediante autenticación con contraseña antes de procesar la firma.</li>
                        <li>Se registrará un log de auditoría completo con información de seguridad (IP, dispositivo, sesión, etc.).</li>
                        <li>El documento firmado tendrá un hash único para verificar su integridad y prevenir alteraciones.</li>
                      </ul>
                    </div>
                    <label class="mt-3 flex items-center gap-2 text-sm text-blue-900">
                      <input id="consentCheckbox" type="checkbox" class="h-4 w-4">
                      Acepto y consiento la firma electrónica de este documento <b>bajo</b> los términos descritos anteriormente.
                    </label>
                  </div>
                </div>
              </div>

              <!-- ─── Saved Signature Section (shown when user has a saved sig) ─── -->
              <!-- Security summary -->
              <div class="p-4 bg-amber-50 rounded-xl border border-amber-200 space-y-2">
                <div class="flex items-center gap-2">
                  <span class="text-base">🔒</span>
                  <span class="font-bold text-amber-800 text-sm">Seguridad y Verificación</span>
                </div>
                <ul class="text-xs text-amber-700 space-y-1 ml-1 list-disc list-inside">
                  <li>El sistema verificará que el PDF no ha sido modificado antes de firmar</li>
                  <li>Tu firma se guardará con fecha y hora precisa</li>
                  <li>Se registrará un log de auditoría completo de esta acción</li>
                  <li>El documento firmado tendrá un hash único para verificar su integridad</li>
                </ul>
              </div>

              <!-- Signature summary -->

              <!-- Important warning -->
              <div class="p-4 bg-amber-50 rounded-xl border border-amber-300">
                <div class="flex items-center gap-2 mb-1">
                  <span class="text-base">⚠️</span>
                  <span class="font-bold text-amber-800 text-sm">Importante</span>
                </div>
                <p class="text-xs text-amber-700 leading-relaxed">Al confirmar, estarás firmando digitalmente este documento. Esta acción es irreversible y tiene validez legal. Asegurate de haber revisado completamente el contenido antes de confirmar.</p>
              </div>

<div id="savedSigSection" class="hidden">
                <div class="p-4 bg-blue-50 rounded-xl border border-blue-200 space-y-3">
                  <div class="flex items-center gap-2">
                    <svg class="w-5 h-5 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/>
                    </svg>
                    <span class="font-bold text-blue-800 text-sm">Tenés una firma guardada</span>
                  </div>
                  <div id="savedSigPreview" class="flex justify-center">
                    <!-- Preview of saved signature injected here -->
                  </div>
                  <div class="flex gap-2">
                    <button id="btnUseSavedSig" class="flex-1 py-2 rounded-xl bg-blue-600 text-white font-bold text-sm hover:bg-blue-700 transition">
                      ✍️ Usar esta firma
                    </button>
                    <button id="btnDrawNewSig" class="flex-1 py-2 rounded-xl bg-white border border-blue-300 text-blue-700 font-bold text-sm hover:bg-blue-50 transition">
                      🖊️ Dibujar otra firma
                    </button>
                  </div>
                </div>
              </div>

              <!-- ─── Manual Signature Section (canvas) ─── -->
              <div id="manualSigSection">
                <p class="text-xs text-slate-500 mb-3">Dibujá tu firma en el recuadro con el dedo o lápiz óptico. Luego confirmá con tu contraseña.</p>
                <div class="relative">
                  <canvas id="sigCanvas" class="sig-canvas w-full" width="600" height="160"></canvas>
                  <button id="btnClearSig" class="absolute top-2 right-2 px-3 py-1 rounded-lg bg-white/80 hover:bg-white text-xs font-bold text-slate-600 shadow-sm">
                    Borrar
                  </button>
                </div>
              </div>

<div id="signSummaryBox" class="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
                <div class="flex items-center gap-2">
                  <span class="text-base">📋</span>
                  <span class="font-bold text-slate-800 text-sm">Resumen de la Firma</span>
                </div>
                <p class="text-xs text-slate-600"><b>Estado:</b> <span id="signSummaryState">✓ Conforme</span></p>
                <p class="text-xs text-slate-600"><b>Posiciones de firma:</b> 1 posición(es)</p>
                <p class="text-xs text-slate-600"><b>Páginas:</b> 1 página(s)</p>
              </div>


              <!-- Password confirmation - BELOW canvas so user sees it when scrolling to button -->
              <div class="mt-2">
                <label class="text-xs font-black text-slate-500 uppercase">Contraseña de Confirmación *</label>
                <div class="relative mt-1">
                  <input id="signPassword" type="password" class="w-full px-4 py-3 pr-12 rounded-xl border-2 border-amber-300 bg-amber-50/50 text-sm font-semibold focus:border-blue-500 focus:ring-2 focus:ring-blue-200 outline-none transition" placeholder="••••••" autocomplete="current-password" />
                  <button type="button" id="signPwdEye" class="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-blue-600 transition p-1" title="Mostrar/ocultar contraseña">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                  </button>
                </div>
                <p class="text-xs text-slate-400 mt-1">Por seguridad, debés ingresar tu contraseña para confirmar la firma electrónica.</p>
              </div>

              <div id="signError" class="hidden text-sm font-bold text-red-600 p-3 bg-red-50 rounded-xl"></div>
              <div id="signSuccess" class="hidden text-sm font-bold text-emerald-700 p-3 bg-emerald-50 rounded-xl"></div>

              <div class="flex gap-3">
                <button id="btnBackToConsent" class="flex-1 py-3 rounded-xl bg-slate-100 text-slate-600 font-bold text-sm hover:bg-slate-200 transition">
                  Cancelar
                </button>
                <button id="btnSign" class="flex-1 py-3 rounded-xl bg-blue-600 text-white font-extrabold text-sm hover:bg-blue-700 transition disabled:opacity-40" disabled>
                  Confirmar y Firmar
                </button>
              </div>
            </div>

          </div>

          <!-- ─── Save Signature Prompt (shown after first manual sign) ─── -->
          <div id="saveSignaturePrompt" class="hidden">
            <div class="p-4 bg-amber-50 rounded-xl border border-amber-200 space-y-3">
              <div class="flex items-center gap-2">
                <svg class="w-5 h-5 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4"/>
                </svg>
                <span class="font-bold text-amber-800 text-sm">¿Guardar esta firma para futuros recibos?</span>
              </div>
              <p class="text-xs text-amber-700">La próxima vez podrás firmar sin dibujar de nuevo.</p>
              <div id="savePromptPreview" class="flex justify-center"></div>
              <div class="flex gap-2">
                <button id="btnSaveSignatureYes" class="flex-1 py-2 rounded-xl bg-amber-500 text-white font-bold text-sm hover:bg-amber-600 transition">
                  💾 Sí, guardar
                </button>
                <button id="btnSaveSignatureNo" class="flex-1 py-2 rounded-xl bg-white border border-amber-300 text-amber-700 font-bold text-sm hover:bg-amber-50 transition">
                  No, gracias
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Signed info (for admin viewing signed receipts) -->
        <div id="signedInfo" class="px-6 pb-6 hidden">
          <div class="p-4 bg-emerald-50 rounded-xl border border-emerald-200">
            <div class="flex items-center gap-2 mb-2">
              <svg class="w-5 h-5 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/>
              </svg>
              <span class="font-extrabold text-emerald-800">Documento firmado</span>
            </div>
            <p id="signedDate" class="text-xs text-emerald-700"></p>
            <div id="signaturePreview" class="mt-3 p-2 bg-white rounded-lg inline-block"></div>
          </div>
          <!-- Toggle visor PDF: Original / Firmado -->
          <div id="pdfToggleBar" class="flex gap-2 mt-3 hidden">
            <button id="btnViewOriginalPdf" class="flex-1 py-2 rounded-xl bg-slate-100 font-bold text-sm hover:bg-slate-200 transition">
              📄 Ver Original
            </button>
            <button id="btnViewSignedPdf" class="flex-1 py-2 rounded-xl bg-slate-900 text-white font-bold text-sm hover:bg-slate-800 transition">
              ✅ Ver Firmado
            </button>
          </div>
          <div class="flex gap-2 mt-3">
            <button id="btnDownloadSigned" class="px-4 py-2 rounded-xl bg-slate-900 text-white font-bold text-sm hover:bg-slate-800 transition">
              📥 Descargar firmado
            </button>
            <button id="btnDownloadOriginal" class="px-4 py-2 rounded-xl bg-slate-100 font-bold text-sm hover:bg-slate-200 transition">
              📄 Descargar original
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <script src="<?= asset('recibos.js') ?>"></script>
</body>
</html>
