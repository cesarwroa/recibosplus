RECIBOSPLUS - Deploy en Hostinger (public_html)

Este paquete ya viene COMPILADO (no hace falta npm).

IMPORTANTE (para no romper lo que ya funciona):
- Si ya tenías el sistema andando, ANTES de sobrescribir guardá una copia de:
  * db-config.php (credenciales de MySQL)
  * mail-config.php (SMTP y remitente)

PASO A PASO (Hostinger):
1) File Manager > public_html
2) Subí este ZIP y elegí “Extract” (Extraer)
3) Si te pregunta, confirmá sobrescritura SOLO si querés actualizar el frontend y el backend.
4) Editá /public_html/db-config.php y pegá tus credenciales reales de MySQL.
5) Editá /public_html/mail-config.php y completá SMTP_USER / SMTP_PASS.

CONFIG SMTP (Hostinger):
- SMTP_HOST: smtp.hostinger.com
- SMTP_PORT: 465
- SMTP_SECURE: ssl
- SMTP_USER: (tu casilla real) ej. soporte@calculadoradecomercio.com.ar
- SMTP_PASS: (la contraseña de esa casilla)

REMITENTE (alias no-reply):
- MAIL_FROM_EMAIL: no-reply@calculadoradecomercio.com.ar
- MAIL_FROM_NAME: Comercio Online
- MAIL_REPLY_TO: soporte@calculadoradecomercio.com.ar

Si Hostinger no permite enviar con alias (From distinto a SMTP_USER):
- Poné MAIL_FROM_EMAIL igual a soporte@calculadoradecomercio.com.ar
  (y dejá el Reply-To como no-reply o soporte, como prefieras)

PRUEBAS RÁPIDAS:
- Probar API: https://TU-DOMINIO/api.php?action=ping  -> debe responder { ok: true, ... }
- Crear usuario RRHH desde SuperAdmin: debe llegar email con contraseña temporal.
- Crear empleado desde RRHH: debe llegar email con acceso/contraseña temporal.

NOTA DE SEGURIDAD:
- mail-config.php contiene credenciales SMTP. No lo publiques en repositorios.
- /storage y /uploads ya traen .htaccess para bloquear listado/lectura directa.
