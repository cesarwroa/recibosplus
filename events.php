<?php require_once __DIR__ . '/cache-helper.php'; ?>
<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Eventos - RecibosPlus</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet">
  <style>
    body { font-family: Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }

    /* Filtros: evitar hover/focus con fondo blanco + texto blanco por overrides globales */
    button.rp-filter:hover,
    button.rp-filter:focus {
      background-color: #f3f4f6 !important; /* gray-100 */
      color: #111827 !important;            /* gray-900 */
    }

    /* Botón activo (events.js aplica clases Tailwind bg-blue-600/text-white/border-blue-600) */
    button.rp-filter.bg-blue-600 {
      background-color: #2563eb !important; /* blue-600 */
      border-color: #2563eb !important;
      color: #ffffff !important;
    }

    button.rp-filter.bg-blue-600:hover,
    button.rp-filter.bg-blue-600:focus {
      background-color: #2563eb !important;
      border-color: #2563eb !important;
      color: #ffffff !important;
    }
  </style>

  <link rel="stylesheet" href="<?= asset('custom-overrides.css') ?>">

  <style>
    [class*="bg-purple-"], [class*="bg-pink-"] { background-color: #2563eb !important; }
    [class*="border-purple-"], [class*="border-pink-"] { border-color: #2563eb !important; }
    [class*="ring-purple-"], [class*="ring-pink-"] { --tw-ring-color: #2563eb !important; }
    [class*="from-purple-"], [class*="from-pink-"],
    [class*="via-purple-"], [class*="via-pink-"],
    [class*="to-purple-"], [class*="to-pink-"] {
      --tw-gradient-from: #2563eb !important;
      --tw-gradient-to: #2563eb !important;
      --tw-gradient-stops: #2563eb, #2563eb !important;
    }
  </style>

<style>
  .rp-chip{display:inline-flex !important;align-items:center !important;padding:2px 8px !important;border-radius:9999px !important;font-size:12px !important;font-weight:700 !important;line-height:1 !important;}
  /* Nuevo: fondo gris claro + letra negra (pedido) */
  .rp-chip-new{background:#e5e7eb !important;color:#111827 !important;border:1px solid #d1d5db !important;}
  .rp-chip-new, .rp-chip-new *{color:#111827 !important; opacity:1 !important;}
  .rp-chip-seen{background:#f3f4f6 !important;color:#111827 !important;border:1px solid #e5e7eb !important;}
  .rp-chip-seen, .rp-chip-seen *{color:#111827 !important; opacity:1 !important;}
</style>

</head>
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
        <h1 class="text-3xl font-bold">Eventos</h1>
        <p class="text-gray-600 mt-1">Eventos asignados por tu empresa</p>
      </div>

      <div class="flex items-center gap-2">
        <button data-filter="all" class="rp-filter px-4 py-2 rounded-xl border bg-white text-sm font-semibold">Todos</button>
        <button data-filter="new" class="rp-filter px-4 py-2 rounded-xl border bg-white text-sm font-semibold">Nuevos</button>
        <button data-filter="seen" class="rp-filter px-4 py-2 rounded-xl border bg-white text-sm font-semibold">Vistos</button>
      </div>
    </div>

    <section class="mt-6 bg-white rounded-2xl shadow-sm border p-4">
      <div id="eventsEmpty" class="hidden text-gray-600">No tenés eventos.</div>
      <div id="eventsList" class="grid grid-cols-1 gap-3"></div>
    </section>
  </main>

  <!-- Modal detalle -->
  <div id="modal" class="fixed inset-0 hidden items-center justify-center z-50">
    <div class="absolute inset-0 bg-black/40"></div>
    <div class="relative w-full max-w-lg bg-white rounded-2xl shadow-lg border p-4">
      <div class="flex items-center justify-between">
        <div>
          <div id="modalTitle" class="text-lg font-semibold"></div>
          <div id="modalSub" class="text-sm text-gray-600"></div>
        </div>
        <button id="modalClose" class="p-2 rounded-lg hover:bg-gray-100" aria-label="Cerrar">✕</button>
      </div>
      <div id="modalBody" class="mt-4"></div>
    </div>
  </div>

  <div id="toast" class="fixed bottom-5 left-1/2 -translate-x-1/2 hidden px-4 py-2 rounded-xl bg-gray-900 text-white text-sm shadow-lg z-50"></div>

  <script>
    document.addEventListener('DOMContentLoaded', () => {
      const b = document.getElementById('btnCloseOverlay');
      if (b) {
        b.addEventListener('click', () => {
          try { window.parent && window.parent.postMessage('rp_overlay_close', '*'); } catch(e) {}
        });
      }
    });
  </script>

  <script src="<?= asset('events.js') ?>"></script>
</body>
</html>
