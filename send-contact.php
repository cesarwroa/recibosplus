<?php
/**
 * ARCHIVO: send-contact.php
 * Versión SMTP — ya NO usa mail()/sendmail().
 * Usa las credenciales de mail-config.php para enviar por SMTP autenticado.
 */

error_reporting(0);
ini_set('display_errors', 0);
ob_start();

header('Content-Type: application/json; charset=utf-8');

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    ob_end_clean();
    http_response_code(405);
    echo json_encode(['ok' => false, 'message' => 'Método no permitido.']);
    exit;
}

// --- Cargar configuración SMTP ---
require_once __DIR__ . '/mail-config.php';

// --- CONFIGURACIÓN DE DESTINATARIOS ---
$destinatarios = [
    'cesarwroa@gmail.com',
    'flavia.mingrone@gmail.com',
    'soporte@recibosplus.com',
    'contacto@recibosplus.com'
];

function clean($s) {
    return htmlspecialchars(trim(preg_replace('/[\r\n]/', ' ', (string)$s)));
}

$nombre  = clean($_POST['nombre'] ?? '');
$email   = clean($_POST['email'] ?? '');
$motivo  = clean($_POST['motivo'] ?? '');
$mensaje = nl2br(htmlspecialchars(trim((string)($_POST['mensaje'] ?? ''))));
$user_ip = $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';

if (!empty($_POST['website'])) { exit; }

if (empty($nombre) || !filter_var($email, FILTER_VALIDATE_EMAIL) || empty($mensaje)) {
    ob_end_clean();
    http_response_code(400);
    echo json_encode(['ok' => false, 'message' => 'Datos incompletos.']);
    exit;
}

// --- IDENTIFICADORES ---
$ref_id = strtoupper(substr(md5(time() . $email), 0, 8));
$asunto_texto = "Consulta RecibosPlus (#$ref_id): $nombre";

// --- HTML DEL CORREO ---
$html_content = "
<html>
<head>
    <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; color: #1e293b; line-height: 1.6; }
        .container { max-width: 600px; margin: 20px auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; }
        .header { background-color: #2563eb; color: white; padding: 24px; text-align: center; }
        .content { padding: 32px; background-color: #ffffff; }
        .field { margin-bottom: 20px; }
        .label { font-weight: 800; color: #64748b; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; display: block; margin-bottom: 4px; }
        .value { font-size: 15px; color: #0f172a; }
        .message-box { background: #f8fafc; padding: 20px; border-radius: 8px; border-left: 4px solid #2563eb; margin-top: 10px; font-style: italic; }
        .footer { background: #f1f5f9; padding: 16px; text-align: center; font-size: 11px; color: #94a3b8; }
    </style>
</head>
<body>
    <div class='container'>
        <div class='header'>
            <h2 style='margin: 0; font-size: 20px;'>Nueva Consulta Institucional - RecibosPlus</h2>
        </div>
        <div class='content'>
            <div class='field'>
                <span class='label'>Remitente</span>
                <span class='value'>$nombre (<a href='mailto:$email' style='color: #2563eb; text-decoration: none;'>$email</a>)</span>
            </div>
            <div class='field'>
                <span class='label'>Motivo</span>
                <span class='value'>$motivo</span>
            </div>
            <div class='field'>
                <span class='label'>Mensaje Detallado</span>
                <div class='message-box'>$mensaje</div>
            </div>
        </div>
        <div class='footer'>
            ID de Seguimiento: <strong>#$ref_id</strong><br>
            Enviado desde recibosplus.com | IP: $user_ip
        </div>
    </div>
</body>
</html>";

$text_content = "Consulta RecibosPlus (#$ref_id)\n\nNombre: $nombre\nEmail: $email\nMotivo: $motivo\nMensaje: " . strip_tags($mensaje) . "\n\nIP: $user_ip";

// --- SMTP helper functions (socket-based, NO mail()) ---

function _smtp_read($fp) {
    $buf = '';
    while ($line = @fgets($fp, 512)) {
        $buf .= $line;
        if (isset($line[3]) && $line[3] === ' ') break;
    }
    return $buf;
}

function _smtp_expect($fp, array $codes, string $label) {
    $resp = _smtp_read($fp);
    $code = (int)substr($resp, 0, 3);
    if (!in_array($code, $codes, true)) {
        throw new Exception("SMTP $label failed: $resp");
    }
    return $resp;
}

function _smtp_cmd($fp, string $cmd, array $codes, string $label) {
    fwrite($fp, "$cmd\r\n");
    return _smtp_expect($fp, $codes, $label);
}

function _smtp_dot_stuff(string $msg): string {
    return preg_replace('/^\./m', '..', $msg);
}

function contact_smtp_send(string $to, string $subject, string $bodyText, string $bodyHtml, string $replyTo = ''): bool {
    if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) return false;

    $host = SMTP_HOST;
    $port = (int)SMTP_PORT;
    $enc  = SMTP_ENCRYPTION ?: 'ssl';

    $server = ($enc === 'ssl') ? ("ssl://{$host}:{$port}") : ("{$host}:{$port}");
    $fp = @stream_socket_client($server, $errno, $errstr, 20, STREAM_CLIENT_CONNECT);
    if (!$fp) return false;

    stream_set_timeout($fp, 20);

    try {
        _smtp_expect($fp, [220], 'connect');

        $helo = $_SERVER['SERVER_NAME'] ?? 'recibosplus.com';
        _smtp_cmd($fp, "EHLO {$helo}", [250], 'ehlo');

        if ($enc === 'tls') {
            _smtp_cmd($fp, "STARTTLS", [220], 'starttls');
            if (!stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) {
                throw new Exception('STARTTLS crypto failed');
            }
            _smtp_cmd($fp, "EHLO {$helo}", [250], 'ehlo2');
        }

        _smtp_cmd($fp, "AUTH LOGIN", [334], 'auth');
        _smtp_cmd($fp, base64_encode(SMTP_USER), [334], 'auth-user');
        _smtp_cmd($fp, base64_encode(SMTP_PASS), [235], 'auth-pass');

        $envelopeFrom = MAIL_ENVELOPE_FROM ?: SMTP_USER;
        $fromHeader   = MAIL_FROM ?: $envelopeFrom;

        _smtp_cmd($fp, "MAIL FROM:<{$envelopeFrom}>", [250], 'mailfrom');
        _smtp_cmd($fp, "RCPT TO:<{$to}>", [250, 251], 'rcptto');
        _smtp_cmd($fp, "DATA", [354], 'data');

        $boundary = 'b_' . bin2hex(random_bytes(8));
        $headers = [];
        $headers[] = 'From: ' . (MAIL_FROM_NAME ? (MAIL_FROM_NAME . " <{$fromHeader}>") : $fromHeader);
        if ($replyTo) $headers[] = 'Reply-To: ' . $replyTo;
        $headers[] = 'To: <' . $to . '>';
        $headers[] = 'Subject: =?UTF-8?B?' . base64_encode($subject) . '?=';
        $headers[] = 'MIME-Version: 1.0';
        $headers[] = 'Content-Type: multipart/alternative; boundary="' . $boundary . '"';

        $msg  = "--{$boundary}\r\n";
        $msg .= "Content-Type: text/plain; charset=UTF-8\r\n";
        $msg .= "Content-Transfer-Encoding: 8bit\r\n\r\n";
        $msg .= $bodyText . "\r\n\r\n";
        $msg .= "--{$boundary}\r\n";
        $msg .= "Content-Type: text/html; charset=UTF-8\r\n";
        $msg .= "Content-Transfer-Encoding: 8bit\r\n\r\n";
        $msg .= $bodyHtml . "\r\n\r\n";
        $msg .= "--{$boundary}--\r\n";

        $data = implode("\r\n", $headers) . "\r\n\r\n" . _smtp_dot_stuff($msg) . "\r\n.\r\n";
        fwrite($fp, $data);
        _smtp_expect($fp, [250], 'data-end');

        _smtp_cmd($fp, "QUIT", [221], 'quit');
        fclose($fp);
        return true;
    } catch (Exception $e) {
        @fwrite($fp, "QUIT\r\n");
        @fclose($fp);
        return false;
    }
}

// --- Enviar a todos los destinatarios via SMTP ---
$log_status = "";
$anySuccess = false;
$replyToHeader = "$nombre <$email>";

foreach ($destinatarios as $to) {
    $ok = contact_smtp_send($to, $asunto_texto, $text_content, $html_content, $replyToHeader);
    $log_status .= "$to:" . ($ok ? "OK" : "FAIL") . " ";
    if ($ok) $anySuccess = true;
    usleep(500000); // 0.5s entre envíos para no saturar
}

// Registro en log local
$storage_dir = __DIR__ . '/storage';
if (!is_dir($storage_dir)) { @mkdir($storage_dir, 0755, true); }
@file_put_contents($storage_dir . '/mail_log.txt', "[" . date('Y-m-d H:i:s') . "] SMTP | $log_status | IP: $user_ip\n", FILE_APPEND);

ob_end_clean();

if ($anySuccess) {
    echo json_encode(['ok' => true, 'message' => '¡Mensaje enviado con éxito!']);
} else {
    http_response_code(500);
    echo json_encode(['ok' => false, 'message' => 'No se pudo enviar el mensaje. Intente más tarde.']);
}
