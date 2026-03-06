<?php require_once __DIR__ . '/cache-helper.php'; ?>
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Modo Empleado (RRHH)</title>
  <link rel="stylesheet" href="<?= asset('custom-overrides.css') ?>">
  <style>
    body{font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;background:#f6f7fb;margin:0;padding:16px;}
    .card{background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:16px;box-shadow:0 8px 24px rgba(0,0,0,.06);}
    h1{margin:0 0 8px 0;font-size:20px;}
    .muted{color:#6b7280;font-size:13px;margin:0 0 16px 0}
    .tabs{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px 0}
    .tab{border:1px solid #e5e7eb;background:#fff;border-radius:999px;padding:8px 12px;font-weight:800;font-size:12px;cursor:pointer}
    .tab.active{background:#111827;color:#fff;border-color:#111827}
    .grid{display:grid;grid-template-columns:1fr;gap:12px}
    label{display:block;font-size:12px;font-weight:800;color:#111827;margin:10px 0 6px}
    input,select,textarea{width:100%;box-sizing:border-box;border:1px solid #e5e7eb;border-radius:12px;padding:10px 12px;font-size:14px}
    textarea{min-height:84px;resize:vertical}
    .row{display:grid;grid-template-columns:1fr 1fr;gap:10px}
    .actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:12px}
    .btn{border:0;border-radius:12px;padding:10px 14px;font-weight:900;cursor:pointer}
    .btn.primary{background:#2563eb;color:#fff}
    .btn.ghost{background:#fff;border:1px solid #e5e7eb}
    .list{margin-top:12px;border-top:1px solid #eef2f7;padding-top:12px}
    .item{border:1px solid #eef2f7;border-radius:12px;padding:10px 12px;margin-bottom:8px;background:#fff}
    .badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:900;background:#eef2ff;color:#1d4ed8}
    .err{background:#fee2e2;color:#991b1b;border:1px solid #fecaca;padding:10px 12px;border-radius:12px;margin:10px 0}
    .ok{background:#dcfce7;color:#166534;border:1px solid #bbf7d0;padding:10px 12px;border-radius:12px;margin:10px 0}
    @media (max-width:720px){.row{grid-template-columns:1fr}}
  </style>
</head>
<body>
  <div class="card">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
      <div>
        <h1 style="margin:0 0 6px 0">Modo Empleado</h1>
        <p class="muted" style="margin:0">Usalo para pedir <b>vacaciones/licencias</b> o <b>adelantos</b> como si fueras un empleado (con tu CUIL asignado).</p>
      </div>
      <div style="display:flex;gap:8px;align-items:center">
      </div>
    </div>


    <div class="tabs">
      <button class="tab active" data-tab="vac">Vacaciones / Licencias</button>
      <button class="tab" data-tab="adv">Adelanto de sueldo</button>
      <button class="tab" data-tab="hist">Historial</button>
    </div>

    <div id="msg"></div>

    <div id="tab-vac" class="grid">
      <div class="row">
        <div>
          <label>Tipo</label>
          <select id="reqType">
            <option value="Vacaciones">Vacaciones</option>
            <option value="Licencia Médica">Licencia Médica</option>
            <option value="Licencia por Casamiento">Licencia por Casamiento</option>
            <option value="Licencia por Estudio">Licencia por Estudio</option>
            <option value="Licencia por Paternidad">Licencia por Paternidad</option>
            <option value="Licencia por Maternidad">Licencia por Maternidad</option>
            <option value="Licencia por Cuidado de Familiar">Licencia por Cuidado de Familiar</option>
            <option value="Licencia por Fallecimiento de Familiar">Licencia por Fallecimiento de Familiar</option>
            <option value="Licencia por Carga Pública">Licencia por Carga Pública</option>
          </select>
        </div>
        <div>
          <label>Adjunto (solo licencias)</label>
          <input id="reqFile" type="file" />
        </div>
      </div>

      <div class="row">
        <div>
          <label>Desde</label>
          <input id="reqStart" type="date" />
        </div>
        <div>
          <label>Hasta</label>
          <input id="reqEnd" type="date" />
        </div>
      </div>

      <label>Comentario</label>
      <textarea id="reqComments" placeholder="Opcional"></textarea>

      <div class="actions">
        <button class="btn primary" id="btnSendReq">Enviar solicitud</button>
        <button class="btn ghost" id="btnReload1">Recargar</button>
      </div>
    </div>

    <div id="tab-adv" class="grid" style="display:none">
      <div class="row">
        <div>
          <label>Monto</label>
          <input id="advAmount" type="number" min="0" step="0.01" placeholder="Ej: 50000" />
        </div>
        <div>
          <label>Adjunto (opcional)</label>
          <input id="advFile" type="file" />
        </div>
      </div>

      <label>Comentario</label>
      <textarea id="advComments" placeholder="Opcional"></textarea>

      <div class="actions">
        <button class="btn primary" id="btnSendAdv">Solicitar adelanto</button>
        <button class="btn ghost" id="btnReload2">Recargar</button>
      </div>
    </div>

    <div id="tab-hist" class="grid" style="display:none">
      <div class="list">
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
          <span class="badge">Solicitudes</span>
          <button class="btn ghost" id="btnReload3">Actualizar</button>
        </div>
        <div id="reqList"></div>
      </div>

      <div class="list">
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
          <span class="badge">Adelantos</span>
        </div>
        <div id="advList"></div>
      </div>
    </div>

  </div>

  <script defer src="<?= asset('employee-mode.js') ?>"></script>
</body>
</html>
