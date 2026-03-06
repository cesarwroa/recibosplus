<?php require_once __DIR__ . '/cache-helper.php'; ?>
<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Gestionar empleado</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    /* Evita herencias de temas oscuros desde el SPA padre */
    :root { color-scheme: light; }
    body { background: #f9fafb; color: #0f172a; }
    .force-white { color: #ffffff !important; }
  </style>
</head>
<body class="bg-gray-50 min-h-screen">
  <div class="max-w-3xl mx-auto p-4">
    <div class="flex items-center justify-between mb-4">
      <h1 class="text-xl font-extrabold text-slate-900">Gestionar empleado</h1>
      <button id="btnClose" class="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 font-semibold">Cerrar</button>
    </div>

    <div class="bg-white rounded-2xl shadow p-4 space-y-4">
      <div class="grid md:grid-cols-3 gap-3">
        <div class="md:col-span-2">
          <label class="text-xs font-black text-slate-500 uppercase">Buscar (Nombre / Legajo / DNI)</label>
          <input id="q" list="dl" class="w-full mt-1 px-3 py-2 rounded-xl border" placeholder="Ej: Juan, L-001 o 31985215" autocomplete="off" />
          <datalist id="dl"></datalist>
        </div>
        <div>
          <label class="text-xs font-black text-slate-500 uppercase">Empleado</label>
          <select id="sel" class="w-full mt-1 px-3 py-2 rounded-xl border"></select>
        </div>
      </div>

      <div id="msg" class="hidden text-sm font-semibold"></div>

      <div id="employeeCompany" class="hidden p-3 bg-blue-50 border border-blue-200 rounded-xl">
        <div class="text-xs font-black text-slate-500 uppercase">Empresa</div>
        <div id="companyName" class="text-base font-bold text-slate-900 mt-1"></div>
      </div>

      <div class="grid md:grid-cols-2 gap-3">
        <div>
          <label class="text-xs font-black text-slate-500 uppercase">Nombre y Apellido</label>
          <input id="name" class="w-full mt-1 px-3 py-2 rounded-xl border" />
        </div>
        <div>
          <label class="text-xs font-black text-slate-500 uppercase">Email</label>
          <input id="email" type="email" class="w-full mt-1 px-3 py-2 rounded-xl border" />
        </div>
        <div>
          <label class="text-xs font-black text-slate-500 uppercase">Legajo</label>
          <input id="legajo" class="w-full mt-1 px-3 py-2 rounded-xl border" />
        </div>
        <div>
          <label class="text-xs font-black text-slate-500 uppercase">Puesto</label>
          <input id="position" class="w-full mt-1 px-3 py-2 rounded-xl border" />
        </div>
        <div>
          <label class="text-xs font-black text-slate-500 uppercase">Fecha de ingreso</label>
          <input id="entry" type="date" class="w-full mt-1 px-3 py-2 rounded-xl border" />
        </div>
        <div>
          <label class="text-xs font-black text-slate-500 uppercase">DNI</label>
          <input id="dni" class="w-full mt-1 px-3 py-2 rounded-xl border" />
        </div>
        <div>
          <label class="text-xs font-black text-slate-500 uppercase">CUIL</label>
          <input id="cuil" class="w-full mt-1 px-3 py-2 rounded-xl border" />
        </div>
        <div class="flex items-end">
          <label class="inline-flex items-center gap-2 text-sm font-bold">
            <input id="active" type="checkbox" class="w-5 h-5" />
            Activo (si se desmarca: Suspendido/Baja)
          </label>
        </div>
      </div>

      <div class="flex flex-wrap gap-2 pt-2">
        <button id="btnSave" class="px-4 py-2 rounded-xl bg-slate-900 text-white font-bold hover:bg-slate-800">Guardar cambios</button>
        <button id="btnDelete" class="px-4 py-2 rounded-xl bg-red-600 text-white font-bold hover:bg-red-700">Eliminar definitivo</button>
      </div>

      <p class="text-xs text-slate-500">Eliminar definitivo requiere confirmar contraseña del usuario RRHH/SuperAdmin.</p>
    </div>
  </div>

  <!-- Cache-bust para evitar que el navegador use una versión vieja del JS -->
  <script src="<?= asset('employee-manage.js') ?>"></script>
</body>
</html>
