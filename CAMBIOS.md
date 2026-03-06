# RecibosPlus — Correcciones aplicadas (v4.3.5)

## Archivos modificados (v4.3.5)
Los archivos a reemplazar en Hostinger (`public_html/`):

- **api.php** — Forgot password con contraseña temporal + emails con identidad empresa/empleado
- **extra-ui-v4.6.3.js** — Link "¿Olvidaste tu contraseña?" inyectado en pantalla de login

---

## Cambios v4.3.5

### 1. Recuperar contraseña con contraseña temporal (`api.php` + `extra-ui`)

**Antes:** El endpoint `forgot_password` enviaba un link con token para restablecer contraseña vía `reset.php`. Complejo y requería una página separada.

**Ahora:**
- En la pantalla de login aparece el link **"¿Olvidaste tu contraseña?"**
- Al hacer click se abre un modal donde el usuario ingresa su DNI
- El sistema genera una **contraseña temporal** (como en el primer login) y la envía por email
- El email muestra la contraseña en grande + indica que **es válida por 1 hora**
- Se muestra el mail enmascarado: `****xx@gmail.com`
- Al ingresar con la contraseña temporal, el sistema **fuerza cambio de contraseña** (`first_login = 1`)
- **La contraseña normal sigue funcionando** — si el usuario no pidió recuperación, puede ingresar normalmente
- Rate-limit: no se puede pedir más de 1 vez por minuto

**Flujo técnico:**
1. `forgot_password` → genera temp password, la hashea, la guarda en `password_resets.temp_password_hash` con `expires_at = NOW() + 1h`
2. `login` → si la contraseña normal no matchea, busca en `password_resets` una temp password válida (no expirada, no usada)
3. Si matchea → login OK, marca la temp como usada, setea `first_login = 1`

### 2. Emails con identidad empresa/empleado (`api.php`)

**Antes:** Muchos emails decían cosas genéricas como "Se cargó un documento", "Nueva solicitud de empleado", sin identificar QUIÉN lo originó.

**Ahora todos los emails identifican claramente al emisor:**

| Email | Antes | Ahora |
|-------|-------|-------|
| Crear usuario RRHH | "Se creó tu usuario de RRHH" | "La empresa **X** te creó un usuario de RRHH" |
| Crear empleado | "Tu empresa te creó un usuario" | "La empresa **X** te generó una cuenta" |
| Carga masiva | "Tu empresa te creó/actualizó" | "La empresa **X** te creó/actualizó" |
| Upload ZIP docs | "Nuevo documento disponible" | "Nuevo documento de **X** disponible" |
| Upload recibo PDF | "Nuevo recibo disponible" | "Nuevo recibo de **X** disponible" |
| Evento calendario | "Se creó un nuevo evento" | "La empresa **X** creó un nuevo evento" |
| Solicitud vacaciones/licencia | "Nueva solicitud de empleado" | "El empleado **Y** envió una solicitud de vacaciones" |
| Certificado adjuntado | "Un empleado adjuntó un certificado" | "El empleado **Y** adjuntó un certificado" |
| Adelanto de sueldo | "Nueva solicitud de adelanto" | "El empleado **Y** solicitó un adelanto de sueldo" |

---

## Archivos modificados (v4.3.4)
Los 3 archivos a reemplazar en Hostinger (`public_html/`):

- **api.php** — Backend con corrección de bugs de subida, firma y vista empleado
- **recibos.html** — UI con secciones de firma guardada, preview PDF y prompt de guardado
- **recibos.js** — Frontend con flujo completo de firma guardada y vista admin mejorada

---

## Bugs corregidos (v4.3.4)

### 1. get_documents no devolvía datos de firma (`api.php`)
**Problema:** El endpoint `get_documents` solo devolvía `id, period, type, status, file_path, created_at`. Le faltaban `signature_data`, `signed_at` y `signed_file_path`, lo que causaba que la vista de empleado no mostrara correctamente los recibos firmados (sin fecha de firma, sin preview de firma, sin descarga del PDF firmado).

**Fix:** Se actualizó la query para incluir todos los campos necesarios y se agregó `ensure_signed_file_path_column()` para garantizar compatibilidad.

### 2. sign_recibo no registraba log de firma (`api.php`)
**Problema:** El endpoint `sign_recibo` (firma manual desde recibos.html) no registraba en la tabla `signature_log`, mientras que `sign_with_saved` sí lo hacía. Esto creaba inconsistencia en la auditoría.

**Fix:** Se agregó el registro en `signature_log` con método `manual` después de firmar exitosamente.

---

## Bugs corregidos (v4.3.3)

### 3. Error en subida ZIP (`api.php` línea ~1319)
**Problema:** Variables `$nombre` y `$roleValue` no estaban definidas en el scope de `upload_zip`.

**Fix:** Se reemplazó por valores literales directos.

### 4. Error en subida PDF individual (`api.php`)
**Problema:** Dependencia de `python3` + `pdfplumber` + `pypdf` o `pdftotext`.

**Nota:** Verificar disponibilidad en el servidor.

### 5. Firma con firma guardada no generaba PDF firmado (`api.php`)
**Problema:** La acción `sign_with_saved` solo actualizaba la DB pero NO generaba el PDF firmado.

**Fix:** Se reescribió para generar PDF firmado server-side.

### 6. Respuesta JSON malformada en uploads (`recibos.js`)
**Fix:** Se usa `res.text()` + `JSON.parse()` con catch informativo.

---

## Funcionalidades incluidas

### Flujo completo de firma digital (recibos.html + recibos.js)
1. **Preview PDF antes de firmar** — El empleado ve el recibo renderizado en el modal antes de firmar
2. **Firma manual con canvas** — Dibujo de firma con dedo/mouse, confirmación con contraseña
3. **Guardar firma para futuro** — Prompt después de la primera firma manual para guardarla
4. **Reutilizar firma guardada** — Si tiene firma guardada, se muestra con opción de usarla o dibujar nueva
5. **PDF firmado con firma embebida** — La firma se inserta en el PDF (client-side con pdf-lib + fallback server-side)
6. **Vista admin: Original vs Firmado** — Botones separados para ver PDF original y firmado
7. **Log de auditoría** — Todas las firmas (manual y guardada) se registran con IP y user agent

---

## Instrucciones de deploy

1. **Backup:** Hacer copia de los 3 archivos actuales en Hostinger
2. **Subir:** Reemplazar los 3 archivos en `public_html/`:
   - `api.php`
   - `recibos.html`
   - `recibos.js`
3. **Verificar Python:** Conectar por SSH y verificar:
   ```bash
   python3 --version
   pip3 list | grep -E "pdfplumber|pypdf"
   which pdftotext
   ```
   Si falta `pdfplumber` o `pypdf`:
   ```bash
   pip3 install pdfplumber pypdf --user
   ```
4. **Probar:**
   - Subir ZIP desde RRHH → debería procesar recibos
   - Loguearse como empleado → ver recibo (preview PDF) → firmar → verificar prompt de guardar firma
   - Firmar segundo recibo → debería mostrar "Tenés una firma guardada"
   - Loguearse como RRHH → verificar tabla con botones Original/Firmado
