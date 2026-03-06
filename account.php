<?php require_once __DIR__ . '/cache-helper.php'; ?>
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Mi Cuenta - RecibosPlus</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    body { font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, "Apple Color Emoji", "Segoe UI Emoji"; }
  </style>
</head>
<body class="bg-slate-50 min-h-screen">
  <div class="max-w-3xl mx-auto p-4 sm:p-6">
    <div class="flex items-center justify-between mb-4">
      <div>
        <h1 class="text-2xl font-extrabold text-slate-900">Mi Cuenta</h1>
        <p class="text-sm text-slate-500">Actualizá tu email, contraseña y preferencias.</p>
      </div>
      <button id="btnClose" class="px-3 py-2 rounded-xl border bg-white text-sm font-bold hover:bg-slate-50">Cerrar</button>
    </div>

    <div id="toast" class="hidden mb-4 p-3 rounded-2xl border bg-white text-sm font-semibold"></div>

    <div id="rrhhBox" class="hidden p-4 rounded-3xl border bg-white shadow-sm mb-4">
      <div class="flex items-center justify-between gap-3">
        <div>
          <div class="text-sm font-extrabold text-slate-900">Editar empleado (RRHH)</div>
          <div class="text-xs text-slate-500">Seleccioná un empleado y actualizá sus datos.</div>
        </div>
        <span class="text-[11px] px-2 py-1 rounded-full bg-blue-50 text-blue-700 font-extrabold">RRHH</span>
      </div>

      <div class="mt-3 grid sm:grid-cols-2 gap-3">
        <div>
          <label class="text-[11px] font-extrabold text-slate-600 uppercase tracking-widest">Empleado</label>
          <select id="selEmp" class="mt-1 w-full px-3 py-2 rounded-xl border bg-white text-sm"></select>
        </div>
        <div>
          <label class="text-[11px] font-extrabold text-slate-600 uppercase tracking-widest">Legajo</label>
          <input id="empLegajo" class="mt-1 w-full px-3 py-2 rounded-xl border bg-white text-sm" placeholder="Legajo" />
        </div>
        <div>
          <label class="text-[11px] font-extrabold text-slate-600 uppercase tracking-widest">Nombre y Apellido</label>
          <input id="empName" class="mt-1 w-full px-3 py-2 rounded-xl border bg-white text-sm" placeholder="Nombre" />
        </div>
        <div>
          <label class="text-[11px] font-extrabold text-slate-600 uppercase tracking-widest">Email</label>
          <input id="empEmail" type="email" class="mt-1 w-full px-3 py-2 rounded-xl border bg-white text-sm" placeholder="email@..." />
        </div>
        <div>
          <label class="text-[11px] font-extrabold text-slate-600 uppercase tracking-widest">DNI (login)</label>
          <input id="empDni" class="mt-1 w-full px-3 py-2 rounded-xl border bg-white text-sm" placeholder="DNI" />
        </div>
        <div>
          <label class="text-[11px] font-extrabold text-slate-600 uppercase tracking-widest">CUIL</label>
          <input id="empCuil" class="mt-1 w-full px-3 py-2 rounded-xl border bg-white text-sm" placeholder="CUIL" />
        </div>
        <div>
          <label class="text-[11px] font-extrabold text-slate-600 uppercase tracking-widest">Puesto</label>
          <input id="empPos" class="mt-1 w-full px-3 py-2 rounded-xl border bg-white text-sm" placeholder="Puesto" />
        </div>
        <div>
          <label class="text-[11px] font-extrabold text-slate-600 uppercase tracking-widest">Fecha de ingreso</label>
          <input id="empEntry" type="date" class="mt-1 w-full px-3 py-2 rounded-xl border bg-white text-sm" />
        </div>
      </div>

      <div class="mt-3 flex justify-end">
        <button id="btnSaveEmp" class="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-extrabold hover:opacity-95">Guardar cambios</button>
      </div>
    </div>

    <div class="p-4 rounded-3xl border bg-white shadow-sm">
      <div class="grid sm:grid-cols-2 gap-4">
        <div>
          <label class="text-[11px] font-extrabold text-slate-600 uppercase tracking-widest">Nombre</label>
          <input id="myName" class="mt-1 w-full px-3 py-2 rounded-xl border bg-slate-50 text-sm" disabled />
          <p class="text-xs text-slate-500 mt-1">El empleado no puede cambiar el nombre.</p>
        </div>
        <div>
          <label class="text-[11px] font-extrabold text-slate-600 uppercase tracking-widest">DNI (login)</label>
          <input id="myDni" class="mt-1 w-full px-3 py-2 rounded-xl border bg-slate-50 text-sm" disabled />
        </div>
        <div>
          <label class="text-[11px] font-extrabold text-slate-600 uppercase tracking-widest">Email</label>
          <input id="myEmail" type="email" class="mt-1 w-full px-3 py-2 rounded-xl border bg-white text-sm" />
          <button id="btnSaveEmail" class="mt-2 px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-extrabold hover:bg-slate-800">Guardar email</button>
        </div>
        <div>
          <label class="text-[11px] font-extrabold text-slate-600 uppercase tracking-widest">Notificaciones por email</label>
          <div class="mt-2 flex items-center gap-3">
            <input id="chkNotify" type="checkbox" class="w-5 h-5" />
            <span class="text-sm font-bold text-slate-700">No recibir notificaciones</span>
          </div>
          <p class="text-xs text-slate-500 mt-1">Por defecto están activadas. Para desactivarlas se requiere contraseña.</p>
        </div>
      </div>

      <div class="mt-6 border-t pt-4">
        <div class="text-sm font-extrabold text-slate-900 mb-2">Cambiar contraseña</div>
        <div class="grid sm:grid-cols-2 gap-3">
          <div>
            <label class="text-[11px] font-extrabold text-slate-600 uppercase tracking-widest">Contraseña actual</label>
            <input id="curPw" type="password" class="mt-1 w-full px-3 py-2 rounded-xl border bg-white text-sm" />
          </div>
          <div></div>
          <div>
            <label class="text-[11px] font-extrabold text-slate-600 uppercase tracking-widest">Nueva contraseña</label>
            <input id="newPw" type="password" class="mt-1 w-full px-3 py-2 rounded-xl border bg-white text-sm" />
          </div>
          <div>
            <label class="text-[11px] font-extrabold text-slate-600 uppercase tracking-widest">Confirmar nueva</label>
            <input id="newPw2" type="password" class="mt-1 w-full px-3 py-2 rounded-xl border bg-white text-sm" />
          </div>
        </div>
        <div class="mt-3 flex justify-end">
          <button id="btnSavePw" class="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-extrabold hover:opacity-95">Actualizar contraseña</button>
        </div>
      </div>
    </div>

    <div class="mt-4 text-xs text-slate-500">
      Si esta pantalla se abrió en un modal, podés cerrarla con “Cerrar” o tecla ESC.
    </div>
  </div>

  <script src="<?= asset('account.js') ?>"></script>
</body>
</html>
