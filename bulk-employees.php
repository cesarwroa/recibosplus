<?php require_once __DIR__ . '/cache-helper.php'; ?>
<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Carga Masiva de Empleados - RecibosPlus</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet">
  <style>
    body { font-family: Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
  </style>

  <!-- Estilos personalizados: colores pastel e íconos actualizados -->
  <link rel="stylesheet" href="<?= asset('custom-overrides.css') ?>">
</head>
<body class="bg-gray-50">
  <header class="bg-white border-b">
    <div class="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between gap-4">
      <div class="flex items-center gap-3">
        <div class="w-9 h-9 rounded-lg bg-emerald-600 flex items-center justify-center text-white font-bold">R</div>
        <div>
          <div class="font-semibold leading-tight">RecibosPlus</div>
          <div class="text-xs text-gray-500 -mt-0.5">Carga masiva de empleados</div>
        </div>
      </div>

      <div class="flex items-center gap-3">
        <div id="userBadge" class="hidden sm:block text-sm text-gray-700"></div>
        <!-- El cierre del módulo lo gestiona el overlay (botón Cerrar X arriba a la derecha). -->
      </div>
    </div>
  </header>

  <main class="max-w-6xl mx-auto px-4 py-6">
    <div class="flex items-start justify-between gap-4 flex-wrap">
      <div>
        <h1 class="text-3xl font-bold">Carga masiva de empleados</h1>
        <p class="text-gray-600 mt-1">Subí un Excel (.xlsx) o CSV para crear/actualizar empleados en bloque.</p>
      </div>
      <div class="flex items-center gap-2">
        <button id="btnTemplate" class="px-4 py-2 rounded-xl border bg-white text-sm font-semibold hover:bg-gray-50">Descargar plantilla Excel</button>
      </div>
    </div>

    <section class="mt-6 bg-white rounded-2xl shadow-sm border p-4">
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div class="lg:col-span-2">
          <div class="text-sm font-semibold text-gray-800">Archivo</div>
          <div class="mt-2 flex flex-col sm:flex-row gap-3 items-start sm:items-center">
            <input id="fileInput" type="file" accept=".xlsx,.csv" class="w-full sm:w-auto" />
            <button id="btnParse" class="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold shadow hover:opacity-95">Procesar</button>
            <div id="fileInfo" class="text-sm text-gray-600"></div>
          </div>

          <div class="mt-4 rounded-xl border bg-gray-50 p-3 text-sm text-gray-700">
            <div class="font-semibold">Columnas requeridas</div>
            <div class="mt-1">1) legajo · 2) nombre · 3) dni · 4) cuil · 5) mail</div>
            <div class="font-semibold mt-3">Opcionales</div>
            <div class="mt-1">6) puesto · 7) fecha de ingreso (formato: AAAA-MM-DD)</div>
            <div class="mt-3 text-xs text-gray-600">Reglas: si el DNI existe en la misma empresa, se actualiza. Si el DNI existe en otra empresa, se salta y se informa.</div>
          </div>
        </div>

        <div>
          <div id="tenantBox" class="hidden">
            <div class="text-sm font-semibold text-gray-800">Empresa</div>
            <div id="tenantFixed" class="mt-2 w-full px-3 py-2 rounded-xl border bg-gray-50 text-sm text-gray-800 hidden"></div>
            <select id="tenantSelect" class="mt-2 w-full px-3 py-2 rounded-xl border bg-white text-sm"></select>
          </div>

          <div class="mt-4">
            <div class="text-sm font-semibold text-gray-800">Opciones</div>
            <label class="mt-2 flex items-center gap-2 text-sm">
              <input id="chkSendEmails" type="checkbox" class="rounded" checked />
              Enviar emails con contraseña
            </label>
            <label class="mt-2 flex items-center gap-2 text-sm">
              <input id="chkResetPass" type="checkbox" class="rounded" />
              Resetear contraseña si ya existía
            </label>
            <button id="btnImport" class="mt-4 w-full px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold shadow hover:opacity-95 disabled:opacity-50" disabled>
              Importar
            </button>
          </div>
        </div>
      </div>
    </section>

    <section class="mt-6 bg-white rounded-2xl shadow-sm border p-4">
      <div class="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <div class="text-lg font-semibold">Vista previa</div>
          <div id="summary" class="text-sm text-gray-600">Sin archivo procesado.</div>
        </div>
        <div id="busy" class="hidden text-sm text-gray-600">Procesando...</div>
      </div>

      <div id="preview" class="mt-4 overflow-auto"></div>
    </section>

    <section class="mt-6 bg-white rounded-2xl shadow-sm border p-4">
      <div class="text-lg font-semibold">Resultado</div>
      <div id="result" class="mt-2 text-sm text-gray-700">—</div>
    </section>

  </main>

  <div id="toast" class="fixed bottom-5 left-1/2 -translate-x-1/2 hidden px-4 py-2 rounded-xl bg-gray-900 text-white text-sm shadow-lg z-50"></div>

  <script src="https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js"></script>
  <script src="<?= asset('bulk-employees.js') ?>"></script>
</body>
</html>
