<?php
/**
 * ARCHIVO: log-visit.php
 * Registra visitas en la carpeta storage local.
 */

error_reporting(0);

// CORRECCIÓN: Carpeta storage dentro de public_html
$storage_path = __DIR__ . '/storage';
$log_file = $storage_path . '/visits.log';

if (!is_dir($storage_path)) {
    @mkdir($storage_path, 0755, true);
}

$ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
$date = date('Y-m-d H:i:s');
$referer = $_SERVER['HTTP_REFERER'] ?? 'direct';

$log_entry = "[$date] IP: $ip | REF: $referer\n";
@file_put_contents($log_file, $log_entry, FILE_APPEND);

header('Content-Type: image/gif');
echo base64_decode('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7');
exit;
