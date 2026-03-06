<?php require_once __DIR__ . '/cache-helper.php'; ?>
<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Vacaciones y Licencias - RecibosPlus</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet">
  <style>
    body { font-family: Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
  </style>

  <!-- Estilos personalizados: colores pastel e Ã­conos actualizados -->
  <link rel="stylesheet" href="<?= asset('custom-overrides.css') ?>">

  <!-- Paleta: sobrescribe los estilos violetas/rosas de Tailwind con azul Tailwind (blue-600 #2563eb).
       Usamos selectores de atributo para que cualquier clase que contenga "purple" o "pink" se
       reemplace por azul. Esto asegura que botones, bordes, sombras y gradientes no
       muestren tonos violetas o rosas en ninguna vista. -->
  <style>
    /* Fondos: convertir cualquier fondo pÃºrpura o rosa a azul */
    [class*="bg-purple-"], [class*="bg-pink-"] {
      background-color: #2563eb !important;
    }
    /* Bordes: convertir bordes pÃºrpuras o rosas a azul */
    [class*="border-purple-"], [class*="border-pink-"] {
      border-color: #2563eb !important;
    }
    /* Anillos: transformar halos pÃºrpuras o rosas a azul */
    [class*="ring-purple-"], [class*="ring-pink-"] {
      --tw-ring-color: #2563eb !important;
    }
    /* Gradientes: forzar que cualquier gradiente pÃºrpura o rosa sea azul */
    [class*="from-purple-"], [class*="from-pink-"],
    [class*="via-purple-"], [class*="via-pink-"],
    [class*="to-purple-"], [class*="to-pink-"] {
      --tw-gradient-from: #2563eb !important;
      --tw-gradient-to: #2563eb !important;
      --tw-gradient-stops: #2563eb, #2563eb !important;
    }
  </style>
  <style>
    /* Chips del calendario (solo eventos marcados como rp-event) */
    .fc .rp-event,
    .fc .rp-event .fc-event-title,
    .fc .rp-event .fc-event-time {
      background: #e5e7eb !important;
      color: #111827 !important;
      opacity: 1 !important;
    }

    /* Tooltip / popover */
    .fc .rp-event.fc-event:hover,
    .fc .rp-event.fc-event:focus {
      color: #111827 !important;
    }

    /* Estado seleccionado / activo */
    .fc .rp-event.fc-event-selected,
    .fc .rp-event:active {
      background: #111827 !important;
      color: #ffffff !important;
    }
  </style></head>
<body class="bg-gray-50">
  <header class="bg-white border-b">
    <div class="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between gap-4">
      <div class="flex items-center gap-4">
        <div class="flex items-center gap-3">
          <div class="w-9 h-9 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold">R</div>
          <div class="font-semibold">RecibosPlus</div>
        </div>
      </div>

      <div class="flex items-center gap-3">
        <div id="userBadge" class="text-sm text-gray-700"></div>
        <button id="btnCloseOverlay" class="px-3 py-2 rounded-lg border text-sm hover:bg-gray-50">Cerrar</button>
      </div>
    </div>
  </header>

  <main class="max-w-6xl mx-auto px-4 py-6" data-rp-no-sign-inject="1">
    <div class="flex items-start justify-between gap-4 flex-wrap">
      <div>
        <h1 class="text-3xl font-bold">Vacaciones y Licencias</h1>
        <p class="text-gray-600 mt-1" id="subTitle">Calendario de novedades y ausencias</p>
      </div>
      <div class="flex items-center gap-2">
        <button id="btnNewRequest" class="hidden px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold shadow hover:opacity-95">+ Nueva Solicitud</button>
        <button id="btnNewEvent" class="hidden px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold shadow hover:opacity-95">+ Crear Evento</button>
      </div>
    </div>

    <div class="mt-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
      <section class="lg:col-span-2 bg-white rounded-2xl shadow-sm border p-4">
        <div class="flex items-center justify-between gap-4">
          <div>
            <div class="text-sm text-gray-500">Calendario General</div>
            <div id="monthLabel" class="text-xl font-semibold"></div>
          </div>
          <div class="flex items-center gap-2">
            <button id="btnToday" class="px-3 py-1.5 rounded-lg border text-sm hover:bg-gray-50">Hoy</button>
            <button id="btnPrev" class="px-3 py-1.5 rounded-lg border text-sm hover:bg-gray-50">&lt;</button>
            <button id="btnNext" class="px-3 py-1.5 rounded-lg border text-sm hover:bg-gray-50">&gt;</button>
          </div>
        </div>

        <div id="calendar" class="mt-4"></div>
      </section>

      <aside class="bg-white rounded-2xl shadow-sm border p-4">
        <div class="flex items-center justify-between">
          <div>
            <div id="sideTitle" class="text-lg font-semibold">Solicitudes</div>
            <div id="sideSub" class="text-sm text-gray-600">GestiÃ³n de solicitudes de vacaciones y licencias</div>
          </div>
        </div>

        <div id="sideContent" class="mt-4 space-y-3"></div>
      </aside>
    </div>
  </main>

  <!-- Modal -->
  <div id="modal" class="fixed inset-0 hidden items-center justify-center p-4 z-50">
    <div class="absolute inset-0 bg-black/40"></div>
    <div class="relative w-full max-w-lg bg-white rounded-2xl shadow-lg border p-4">
      <div class="flex items-center justify-between">
        <div>
          <div id="modalTitle" class="text-lg font-semibold"></div>
          <div id="modalSub" class="text-sm text-gray-600"></div>
        </div>
        <button id="modalClose" class="p-2 rounded-lg hover:bg-gray-100" aria-label="Cerrar">X</button>
      </div>
      <div id="modalBody" class="mt-4"></div>
    </div>
  </div>

  <div id="toast" class="fixed bottom-5 left-1/2 -translate-x-1/2 hidden px-4 py-2 rounded-xl bg-gray-900 text-white text-sm shadow-lg z-50"></div>

  <script>
    // Si se abriÃ³ dentro del overlay, pedimos cerrar al padre.
    document.addEventListener('DOMContentLoaded', () => {
      const b = document.getElementById('btnCloseOverlay');
      if (b) {
        b.addEventListener('click', () => {
          try { window.parent && window.parent.postMessage('rp_overlay_close', '*'); } catch(e) {}
        });
      }
    });
  </script>
  <!-- Actualizamos query de versiÃ³n para forzar refresco de cache -->
  <script src="<?= asset('vacations.js') ?>"></script>
</body>
</html>

