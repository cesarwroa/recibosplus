<?php require_once __DIR__ . '/cache-helper.php'; ?>
<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Supervisar empleado</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    :root { color-scheme: light; }
    body { background: #f9fafb; color: #0f172a; }
    .force-white { color: #ffffff !important; }
  </style>
</head>
<body class="min-h-screen">
  <div class="max-w-5xl mx-auto p-4" id="rp-supervise-root">
    <div class="flex items-center justify-between mb-4 gap-3">
      <div>
        <h1 class="text-xl font-extrabold text-slate-900">Supervisión</h1>
        <p id="sub" class="text-sm text-slate-600">...</p>
      </div>
      <button id="btnClose" class="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 font-semibold">Cerrar</button>
    </div>

    <div id="msg" class="hidden text-sm font-semibold mb-3"></div>

    <div class="grid lg:grid-cols-2 gap-4">
      <section class="bg-white rounded-2xl shadow p-4">
        <div class="flex items-center justify-between">
          <h2 class="text-base font-black text-slate-900">Vacaciones y Licencias</h2>
          <span id="reqCount" class="text-xs font-extrabold text-slate-500"></span>
        </div>
        <div class="mt-3 overflow-auto">
          <table class="w-full text-sm">
            <thead>
              <tr class="text-left text-slate-500">
                <th class="py-2">Tipo</th>
                <th class="py-2">Desde</th>
                <th class="py-2">Hasta</th>
                <th class="py-2">Estado</th>
                <th class="py-2">Certificado</th>
              </tr>
            </thead>
            <tbody id="reqBody"></tbody>
          </table>
        </div>
      </section>

      <section class="bg-white rounded-2xl shadow p-4">
        <div class="flex items-center justify-between">
          <h2 class="text-base font-black text-slate-900">Adelantos de sueldo</h2>
          <span id="advCount" class="text-xs font-extrabold text-slate-500"></span>
        </div>
        <div class="mt-3 overflow-auto">
          <table class="w-full text-sm">
            <thead>
              <tr class="text-left text-slate-500">
                <th class="py-2">Fecha</th>
                <th class="py-2">Importe</th>
                <th class="py-2">Estado</th>
              </tr>
            </thead>
            <tbody id="advBody"></tbody>
          </table>
        </div>
      </section>
    </div>

    <!-- Documentos firmados del empleado -->
    <div class="mt-4 bg-white rounded-2xl shadow p-4">
      <div class="flex items-center justify-between mb-3">
        <h2 class="text-base font-black text-slate-900">📄 Documentos Firmados</h2>
        <span id="docCount" class="text-xs font-extrabold text-slate-500"></span>
      </div>
      <div class="overflow-auto">
        <table class="w-full text-sm">
          <thead>
            <tr class="text-left text-slate-500">
              <th class="py-2">Tipo</th>
              <th class="py-2">Período</th>
              <th class="py-2">Estado</th>
              <th class="py-2">Fecha firma</th>
              <th class="py-2">Acciones</th>
            </tr>
          </thead>
          <tbody id="docBody"></tbody>
        </table>
      </div>
    </div>

    <div class="mt-4 flex flex-wrap gap-2">
      <button id="btnPend" class="px-4 py-2 rounded-xl bg-blue-600 text-white font-extrabold hover:bg-blue-700"><span class="force-white">Ver solo pendientes</span></button>
      <button id="btnAll" class="px-4 py-2 rounded-xl bg-slate-900 text-white font-bold hover:bg-slate-800">Ver todo</button>
    </div>
  </div>

  <script src="<?= asset('supervise.js') ?>"></script>
</body>
</html>
