#!/usr/bin/env php
<?php
/**
 * RecibosPlus – Recordatorio Automático de Firmas
 * ─────────────────────────────────────────────────
 * Feature 5: Envía recordatorios a empleados que no firmaron sus recibos
 * después de 5 días de enviado. Se repite cada 5 días hasta que firmen.
 *
 * Uso: Configurar como cron job que corra 1 vez al día
 *   0 9 * * * /usr/bin/php /ruta/reminder-cron.php >> /var/log/recibosplus-reminders.log 2>&1
 *
 * También se puede ejecutar manualmente:
 *   php reminder-cron.php
 */

require_once __DIR__ . '/db-config.php';
require_once __DIR__ . '/mail-config.php';

echo "[" . date('Y-m-d H:i:s') . "] Iniciando proceso de recordatorios...\n";

try {
    // Asegurar que existen las columnas de tracking
    try {
        $pdo->exec("ALTER TABLE documents ADD COLUMN last_reminder_sent TIMESTAMP NULL DEFAULT NULL");
    } catch (Exception $e) { /* ya existe */ }
    try {
        $pdo->exec("ALTER TABLE documents ADD COLUMN reminder_count INT DEFAULT 0");
    } catch (Exception $e) { /* ya existe */ }

    // Buscar documentos pendientes de firma con más de 5 días desde envío
    // y sin recordatorio enviado en los últimos 5 días
    $sql = "SELECT d.id, d.user_id, d.period, d.type, d.created_at, 
                   d.last_reminder_sent, d.reminder_count,
                   u.name as user_name, u.email as user_email,
                   t.name as tenant_name
            FROM documents d
            JOIN users u ON d.user_id = u.id
            JOIN tenants t ON d.tenant_id = t.id
            WHERE d.status = 'pendiente'
              AND d.created_at <= DATE_SUB(NOW(), INTERVAL 5 DAY)
              AND (d.last_reminder_sent IS NULL 
                   OR d.last_reminder_sent <= DATE_SUB(NOW(), INTERVAL 5 DAY))
              AND u.is_active = 1
              AND u.email IS NOT NULL AND u.email != ''
            ORDER BY d.created_at ASC";

    $stmt = $pdo->query($sql);
    $pending = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $total = count($pending);
    echo "  → Encontrados {$total} documentos pendientes de recordatorio.\n";

    if ($total === 0) {
        echo "  → No hay recordatorios para enviar. Fin.\n";
        exit(0);
    }

    $sent = 0;
    $errors = 0;
    $loginUrl = 'https://app.recibosplus.com/';

    foreach ($pending as $doc) {
        $email = $doc['user_email'];
        $name = $doc['user_name'];
        $period = $doc['period'] ?? 'N/A';
        $type = ucfirst($doc['type']);
        $tenant = $doc['tenant_name'];
        $reminderNum = ($doc['reminder_count'] ?? 0) + 1;
        $createdAt = $doc['created_at'];

        $subject = "⏰ Recordatorio: Firmá tu {$type} - {$period} | RecibosPlus";

        $bodyText = "Hola {$name},\n\n"
            . "Te recordamos que tenés un documento pendiente de firma en RecibosPlus.\n\n"
            . "Tipo: {$type}\n"
            . "Período: {$period}\n"
            . "Empresa: {$tenant}\n"
            . "Enviado el: {$createdAt}\n"
            . "Recordatorio Nº: {$reminderNum}\n\n"
            . "Ingresá a la plataforma para firmarlo: {$loginUrl}\n\n"
            . "Si ya firmaste este documento, ignorá este mensaje.\n\n"
            . "Saludos,\nRecibosPlus - Gestión de RRHH\n";

        $bodyHtml = "
            <div style='font-family:Inter,Arial,sans-serif; max-width:600px; margin:0 auto; padding:32px;'>
                <div style='background:linear-gradient(135deg,#2563eb,#1d4ed8); padding:24px 32px; border-radius:20px 20px 0 0; text-align:center;'>
                    <h1 style='color:#fff; margin:0; font-size:20px; font-weight:800;'>⏰ Recordatorio de Firma</h1>
                </div>
                <div style='background:#fff; padding:32px; border:1px solid #e2e8f0; border-top:none; border-radius:0 0 20px 20px;'>
                    <p style='color:#334155; font-size:16px;'>Hola <b>" . htmlspecialchars($name) . "</b>,</p>
                    <p style='color:#64748b; font-size:14px; line-height:1.6;'>
                        Te recordamos que tenés un documento pendiente de firma en <b>RecibosPlus</b>.
                    </p>
                    <div style='background:#f8fafc; border:1px solid #e2e8f0; border-radius:16px; padding:20px; margin:20px 0;'>
                        <table style='width:100%; font-size:14px; color:#334155;'>
                            <tr><td style='padding:6px 0; font-weight:700; color:#64748b;'>Tipo:</td><td style='padding:6px 0;'>" . htmlspecialchars($type) . "</td></tr>
                            <tr><td style='padding:6px 0; font-weight:700; color:#64748b;'>Período:</td><td style='padding:6px 0;'>" . htmlspecialchars($period) . "</td></tr>
                            <tr><td style='padding:6px 0; font-weight:700; color:#64748b;'>Empresa:</td><td style='padding:6px 0;'>" . htmlspecialchars($tenant) . "</td></tr>
                            <tr><td style='padding:6px 0; font-weight:700; color:#64748b;'>Enviado:</td><td style='padding:6px 0;'>" . htmlspecialchars($createdAt) . "</td></tr>
                            <tr><td style='padding:6px 0; font-weight:700; color:#64748b;'>Recordatorio Nº:</td><td style='padding:6px 0;'>{$reminderNum}</td></tr>
                        </table>
                    </div>
                    <div style='text-align:center; margin:24px 0;'>
                        <a href='{$loginUrl}' style='display:inline-block; padding:14px 40px; background:#2563eb; color:#fff; text-decoration:none; border-radius:12px; font-weight:800; font-size:14px;'>
                            Firmar Ahora →
                        </a>
                    </div>
                    <p style='color:#94a3b8; font-size:12px; text-align:center;'>
                        Si ya firmaste este documento, ignorá este mensaje.
                    </p>
                </div>
                <p style='text-align:center; color:#cbd5e1; font-size:11px; margin-top:16px;'>
                    RecibosPlus · Gestión Digital de RRHH
                </p>
            </div>";

        try {
            if (function_exists('send_mail_safe')) {
                send_mail_safe($email, $subject, $bodyText, $bodyHtml);
            } else {
                // Fallback: usar mail() nativo de PHP
                $headers = "MIME-Version: 1.0\r\n";
                $headers .= "Content-type: text/html; charset=UTF-8\r\n";
                $headers .= "From: RecibosPlus <noreply@recibosplus.com>\r\n";
                mail($email, $subject, $bodyHtml, $headers);
            }

            // Marcar recordatorio enviado
            $stmt2 = $pdo->prepare("UPDATE documents SET last_reminder_sent = NOW(), reminder_count = reminder_count + 1 WHERE id = ?");
            $stmt2->execute([$doc['id']]);

            $sent++;
            echo "  ✓ Recordatorio #{$reminderNum} enviado a {$email} (doc #{$doc['id']}, {$type} {$period})\n";
        } catch (Exception $e) {
            $errors++;
            echo "  ✗ Error al enviar a {$email}: " . $e->getMessage() . "\n";
        }
    }

    echo "\n[" . date('Y-m-d H:i:s') . "] Proceso finalizado: {$sent} enviados, {$errors} errores de {$total} pendientes.\n";

} catch (Exception $e) {
    echo "[ERROR] " . $e->getMessage() . "\n";
    exit(1);
}
