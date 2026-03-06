<?php
/**
 * Cache Busting Helper — RecibosPlus
 * Genera URLs con hash del archivo para evitar cache del navegador.
 * El hash cambia automáticamente cuando se modifica el archivo.
 */

/**
 * Retorna la URL del asset con un hash corto basado en la fecha de modificación.
 * Ejemplo: asset('rp-features-patch.js') → 'rp-features-patch.js?v=a3f9c1'
 */
function asset(string $path): string {
    $fullPath = __DIR__ . '/' . ltrim($path, '/');
    $hash = file_exists($fullPath)
        ? substr(md5((string)filemtime($fullPath)), 0, 8)
        : time();
    return $path . '?v=' . $hash;
}
