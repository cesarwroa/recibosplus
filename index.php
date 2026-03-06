<?php require_once __DIR__ . '/cache-helper.php'; ?>

<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>RecibosPlus (v4.3-empleados)</title>
    <meta name="description" content="Plataforma integral para gestión de recibos de sueldo y liquidación de haberes para empleados de comercio.">
    
    <!-- Google tag (gtag.js) -->
    <script async src="https://www.googletagmanager.com/gtag/js?id=G-N7EC096LEQ"></script>
    <script>
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      gtag('js', new Date());

      gtag('config', 'G-N7EC096LEQ');
    </script>

    <script src="https://cdn.tailwindcss.com"></script>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800;900&display=swap" rel="stylesheet">
    <!-- Estilos personalizados: colores pastel e íconos actualizados -->
    <link rel="stylesheet" href="<?= asset('custom-overrides.css') ?>">
    <style>
        body {
            font-family: 'Inter', sans-serif;
            scroll-behavior: smooth;
        }
        @keyframes fade-in { from { opacity: 0; } to { opacity: 1; } }
        .animate-fade-in { animation: fade-in 0.6s ease-out; }
        
        .bg-grid-slate-100 {
            background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32' width='32' height='32' fill='none' stroke='rgb(241 245 249 / 0.5)'%3E%3Cpath d='M0 .5H31.5V32'/%3E%3C/svg%3E");
        }

        ::selection {
            /* Resalte de selección acorde a la nueva paleta azul */
            background-color: #dbeafe; /* blue-100 */
            color: #1e40af; /* blue-800 */
        }
    </style>

    <!-- Paleta landing: convertimos cualquier clase púrpura/rosa a azul (#2563eb) sin modificar
         los colores de texto. Esto mantiene el diseño de la home pero reemplaza los acentos
         violetas por azul. -->
    <style>
        /* Fondos púrpura/rosa → azul */
        [class*="bg-purple-"], [class*="bg-pink-"] {
            background-color: #2563eb !important;
        }
        /* Bordes púrpura/rosa → azul */
        [class*="border-purple-"], [class*="border-pink-"] {
            border-color: #2563eb !important;
        }
        /* Anillos púrpura/rosa → azul */
        [class*="ring-purple-"], [class*="ring-pink-"] {
            --tw-ring-color: #2563eb !important;
        }
        /* Gradientes púrpura/rosa → azul */
        [class*="from-purple-"], [class*="from-pink-"],
        [class*="via-purple-"], [class*="via-pink-"],
        [class*="to-purple-"], [class*="to-pink-"] {
            --tw-gradient-from: #2563eb !important;
            --tw-gradient-to: #2563eb !important;
            --tw-gradient-stops: #2563eb, #2563eb !important;
        }
    </style>
    <script>
        window.CALCULADORA_URL = "https://app.recibosplus.com/";
    </script>
<!-- Nota: producción usa bundle de Vite (no requiere importmap ni index.css externo) -->
  <!-- Parche de funcionalidades: debe cargar ANTES del bundle (el bundle puede capturar fetch temprano) -->
  <script defer src="<?= asset('rp-features-patch.js') ?>"></script>
  <!-- cache-bust: update querystring when deploying changes -->
  <script type="module" crossorigin src="<?= asset('assets/index-v4.3.1-empleados.js') ?>"></script>
</head>
<body class="bg-white text-slate-900">
    <div id="root"></div>
    <!-- Extras UI (recupero + cambio de contraseña) -->
    <!-- cache-busted helpers (navigation injection, etc.) -->
    <script defer src="<?= asset('extra-ui-v4.6.3.js') ?>"></script>
    <!-- Gestionar + Carga Masiva en Nómina RRHH -->
    <script defer src="<?= asset('rp-nomina-gestionar.js') ?>"></script>
    <!-- Parche de funcionalidades ya incluido en <head> (evitamos doble ejecución) -->
<!-- Vite reemplaza este entry por el bundle en /assets/... al compilar -->
</body>
</html>
