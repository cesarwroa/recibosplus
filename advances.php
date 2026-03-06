<?php require_once __DIR__ . '/cache-helper.php'; ?>
<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Adelantos - RecibosPlus</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet">
  <style>
    body { font-family: Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
  </style>

  <!-- Estilos personalizados: colores pastel e íconos actualizados -->
  <link rel="stylesheet" href="<?= asset('custom-overrides.css') ?>">

  <!-- Paleta: sobrescribe los estilos violetas/rosas de Tailwind con azul Tailwind (blue-600 #2563eb).
       Usamos selectores de atributo para que cualquier clase que contenga "purple" o "pink" se
       reemplace por azul. Esto asegura que botones, bordes, sombras y anillos no
       muestren tonos violetas o rosas en ninguna vista. -->
  <style>
    /* Fondos: convertir cualquier fondo púrpura o rosa a azul */
    [class*="bg-purple-"], [class*="bg-pink-"] {
      background-color: #2563eb !important;
    }
    /* Bordes: convertir bordes púrpuras o rosas a azul */
    [class*="border-purple-"], [class*="border-pink-"] {
      border-color: #2563eb !important;
    }
    /* Anillos: transformar halos púrpuras o rosas a azul */
    [class*="ring-purple-"], [class*="ring-pink-"] {
      --tw-ring-color: #2563eb !important;
    }
    /* Gradientes: forzar que cualquier gradiente púrpura o rosa sea azul */
    [class*="from-purple-"], [class*="from-pink-"],
    [class*="via-purple-"], [class*="via-pink-"],
    [class*="to-purple-"], [class*="to-pink-"] {
      --tw-gradient-from: #2563eb !important;
      --tw-gradient-to: #2563eb !important;
      --tw-gradient-stops: #2563eb, #2563eb !important;
    }
  </style>
</head>
<body class="bg-gray-50">
  <header class="bg-white border-b">
    <div class="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-4">
      <div class="flex items-center gap-3">
        <div class="w-9 h-9 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold">R</div>
        <div class="font-semibold">RecibosPlus</div>
      </div>
      <div class="flex items-center gap-3">
        <div id="userBadge" class="text-sm text-gray-700"></div>
        <button id="btnCloseOverlay" class="px-3 py-2 rounded-lg border text-sm hover:bg-gray-50">Cerrar</button>
      </div>
    </div>
  </header>

  <main class="max-w-5xl mx-auto px-4 py-6">
    <div class="flex items-start justify-between gap-4 flex-wrap">
      <div>
        <h1 class="text-3xl font-bold">Adelantos de sueldo</h1>
        <p class="text-gray-600 mt-1" id="subTitle">Solicitudes y aprobaciones</p>
      </div>
      <div class="flex items-center gap-2">
        <label class="text-sm text-gray-600">Mes</label>
        <input id="monthFilter" type="month" class="px-3 py-2 rounded-xl border bg-white text-sm" />
      </div>
    </div>

    <div class="mt-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
      <section id="leftPanel" class="lg:col-span-1 bg-white rounded-2xl shadow-sm border p-4">
        <!-- dynamic -->
      </section>

      <section class="lg:col-span-2 bg-white rounded-2xl shadow-sm border p-4">
        <div class="flex items-center justify-between">
          <div>
            <div id="listTitle" class="text-lg font-semibold">Solicitudes</div>
            <div id="listSub" class="text-sm text-gray-600">Listado</div>
          </div>
        </div>
        <div id="list" class="mt-4 space-y-3"></div>
      </section>
    </div>
  </main>

  <div id="toast" class="fixed bottom-5 left-1/2 -translate-x-1/2 hidden px-4 py-2 rounded-xl bg-gray-900 text-white text-sm shadow-lg z-50"></div>

  <!-- Actualizamos query de versión para forzar refresco de cache -->
  <script src="<?= asset('advances.js') ?>"></script>
</body>
</html>
