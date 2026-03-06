<?php
/**
 * API Principal de RecibosPlus - v2.0 (Procesamiento de archivos)
 */
ob_start(); // Buffer output to prevent stray whitespace corrupting JSON
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');
header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { exit; }

ini_set('display_errors', '0');
error_reporting(E_ALL);

// Ensure API always returns JSON even on fatal errors
register_shutdown_function(function () {
    $err = error_get_last();
    if (!$err) return;
    $fatal = [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR];
    if (!in_array($err['type'], $fatal, true)) return;
    if (!headers_sent()) {
        header('Content-Type: application/json; charset=utf-8');
        http_response_code(500);
    }
    $msg = 'Error interno del servidor al procesar la solicitud.';
    if (!empty($err['message'])) {
        $msg .= ' Detalle: ' . $err['message'];
    }
    echo json_encode(['ok' => false, 'message' => $msg]);
});

try {
    if (!file_exists('db-config.php')) {
        throw new Exception("El archivo db-config.php no existe.");
    }
    require_once 'db-config.php';
    // Config de email (SMTP) - opcional (en producciÃ³n, completar mail-config.php)
    if (file_exists('mail-config.php')) { require_once 'mail-config.php'; }
} catch (Exception $e) {
    echo json_encode(['ok' => false, 'message' => $e->getMessage()]);
    exit;
}

$action = $_GET['action'] ?? '';

// Clean any stray output from includes (PHP notices, BOM, whitespace)
if (ob_get_level()) ob_end_clean();

// Helpers
function json_ok($payload = []) {
    if (ob_get_level()) ob_end_clean();
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(array_merge(['ok' => true], $payload));
    exit;
}
function json_err($message, $extra = []) {
    if (ob_get_level()) ob_end_clean();
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(array_merge(['ok' => false, 'message' => $message], $extra));
    exit;
}

// Timestamp en Buenos Aires (para registrar firma con hora local)
function rp_now_ba(): string {
    try {
        $tz = new DateTimeZone('America/Argentina/Buenos_Aires');
        $dt = new DateTime('now', $tz);
        return $dt->format('Y-m-d H:i:s');
    } catch (Exception $e) {
        return date('Y-m-d H:i:s');
    }
}

// Incrustar firma en PDF sin shell_exec (fallback usando Imagick)
/**
 * Embebe una firma PNG en un PDF usando Imagick.
 *
 * $side      : 'left' | 'right'  â€” columna donde va la firma (recibos de haberes)
 * $targetPage: null = todas las pÃ¡ginas, 0 = solo pÃ¡gina 1, 1 = solo pÃ¡gina 2, etc.
 * $yRatio    : posiciÃ³n vertical como fracciÃ³n de la altura (default 0.87)
 */
function rp_embed_signature_pdf_imagick(
    string $inputPdf,
    string $signaturePng,
    string $outputPdf,
    string $side = 'right',
    ?int   $targetPage = null,
    float  $yRatio = 0.87
): bool {
    if (!class_exists('Imagick')) return false;
    if (!is_file($inputPdf) || !is_file($signaturePng)) return false;

    try {
        // Cargar todas las pÃ¡ginas como imÃ¡genes individuales
        $pages = [];
        $pdf = new Imagick();
        $pdf->setResolution(200, 200);
        $pdf->readImage($inputPdf);

        $sig = new Imagick();
        $sig->readImage($signaturePng);
        $sig->setImageFormat('png');
        $sig->trimImage(0);
        $sig->setImagePage(0, 0, 0, 0);

        $pageCount = $pdf->getNumberImages();

        for ($i = 0; $i < $pageCount; $i++) {
            $pdf->setIteratorIndex($i);
            // Clonar la pÃ¡gina para trabajar con ella independientemente
            $page = $pdf->getImage();
            $page->setImageFormat('png');

            $shouldSign = ($targetPage === null || $targetPage === $i);

            if ($shouldSign) {
                $w = $page->getImageWidth();
                $h = $page->getImageHeight();

                $sigW = (int) max(140, $w * 0.18);
                $sigH = (int) max(45,  $h * 0.06);

                $sigClone = clone $sig;
                $sigClone->resizeImage($sigW, $sigH, Imagick::FILTER_LANCZOS, 1, true);

                $s = strtolower(trim((string)$side));

                // PosiciÃ³n X: columna derecha (firma empleado) o izquierda.
                // Para Constancias ARCA (side contiene 'arca'): mover 4cm a la izquierda.
                $isLeft = (strpos($s, 'left') !== false);
                $isArca = (strpos($s, 'arca') !== false);
                $xRatio = ($isLeft ? 0.30 : 0.65) - ($isArca ? 0.142857 : 0.0);
                $x = (int) ($w * $xRatio);
// PosiciÃ³n Y (Imagick: Y=0 arriba)
                $y = (int) ($h * $yRatio);

                $x = max(0, min($x, $w - $sigClone->getImageWidth()));
                $y = max(0, min($y, $h - $sigClone->getImageHeight()));

                $page->compositeImage($sigClone, Imagick::COMPOSITE_OVER, $x, $y);
                $sigClone->clear();
                $sigClone->destroy();
            }

            $pages[] = $page;
        }

        $sig->clear();
        $sig->destroy();
        $pdf->clear();
        $pdf->destroy();

        // Reconstruir PDF con las pÃ¡ginas procesadas
        $output = new Imagick();
        foreach ($pages as $p) {
            $output->addImage($p);
            $p->clear();
            $p->destroy();
        }

        $output->setImageFormat('pdf');
        $ok = $output->writeImages($outputPdf, true);

        $output->clear();
        $output->destroy();

        return $ok && is_file($outputPdf) && filesize($outputPdf) > 0;

    } catch (Exception $e) {
        return false;
    }
}

/**
 * â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
 * DETECCIÃ“N DE POSICIÃ“N DE FIRMA â€” MÃ‰TODO PRIMARIO
 * Pure PHP usando zlib_decode() (extensiÃ³n INTEGRADA en Hostinger).
 * No requiere pdftotext, Imagick ni ninguna herramienta externa.
 *
 * CÃ³mo funciona:
 *  1. Lee el PDF binario y extrae todos sus streams comprimidos (FlateDecode).
 *  2. Descomprime cada stream con zlib_decode().
 *  3. Parsea los operadores de texto del PDF (BT/ET, Tm, Td, Tj, TJ)
 *     para construir una lista de tokens de texto con su posiciÃ³n (x, y) en
 *     puntos PDF (sistema PDF: Y=0 en la esquina inferior-izquierda).
 *  4. Busca "Firma empleado" en esa lista.
 *  5. Convierte la posiciÃ³n PDF â†’ pÃ­xeles Imagick (Y=0 arriba).
 * â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
 */
function find_arca_firma_position_zlib(string $pdfPath, int $dpi = 200): ?array {
    if (!function_exists('zlib_decode') || !is_file($pdfPath)) return null;

    $raw = @file_get_contents($pdfPath);
    if (!$raw || strlen($raw) < 200) return null;

    // â”€â”€ 1. Dimensiones de pÃ¡gina desde /MediaBox â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    // Formato: /MediaBox [0 0 W H]  â€” puede estar en varios lugares
    $pageW = 595.28; // A4 ancho en puntos
    $pageH = 841.89; // A4 alto  en puntos
    if (preg_match('/\/MediaBox\s*\[\s*[\d.]+\s+[\d.]+\s+([\d.]+)\s+([\d.]+)\s*\]/s', $raw, $mbm)) {
        $pageW = (float)$mbm[1];
        $pageH = (float)$mbm[2];
    }

    // â”€â”€ 2. Extraer y descomprimir todos los streams del PDF â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    $streams = [];
    $offset  = 0;
    $rawLen  = strlen($raw);

    while ($offset < $rawLen) {
        // Buscar "stream" seguido de CRLF o LF
        $sPos = strpos($raw, 'stream', $offset);
        if ($sPos === false) break;

        // Saltar la secuencia de fin de lÃ­nea despuÃ©s de "stream"
        $dataStart = $sPos + 6;
        if ($dataStart < $rawLen && $raw[$dataStart] === "\r") $dataStart++;
        if ($dataStart < $rawLen && $raw[$dataStart] === "\n") $dataStart++;

        // Buscar "endstream"
        $ePos = strpos($raw, 'endstream', $dataStart);
        if ($ePos === false) { $offset = $sPos + 1; continue; }

        $blob = substr($raw, $dataStart, $ePos - $dataStart);

        // Quitar posible \r\n final antes de endstream
        $blob = rtrim($blob, "\r\n");

        // Intentar descomprimir (FlateDecode / zlib)
        if (strlen($blob) > 4) {
            $dec = @zlib_decode($blob);
            if ($dec !== false && strlen($dec) > 10) {
                $streams[] = $dec;
            }
        }

        $offset = $ePos + 9;
    }

    if (empty($streams)) return null;

    // â”€â”€ 3. Parsear streams buscando "Firma empleado" con coordenadas â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    $sigW = 100;
    $sigH = 50;

    foreach ($streams as $stream) {
        // VerificaciÃ³n rÃ¡pida: Â¿contiene "Firma" y "empleado"?
        if (stripos($stream, 'Firma') === false) continue;
        if (stripos($stream, 'empleado') === false) continue;

        // â”€â”€ Tokenizar el stream para extraer texto + posiciÃ³n â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        // Estado del texto PDF
        $inBT    = false;
        $curX    = 0.0;  // posiciÃ³n actual X en puntos (dentro de bloque BT)
        $curY    = 0.0;  // posiciÃ³n actual Y en puntos
        $lineH   = 12.0; // altura de lÃ­nea estimada (se actualiza con TL)
        $tokens  = [];   // ['x', 'y', 'text']

        // Tokenizar el stream en operandos y operadores PDF
        // PatrÃ³n: cadenas (strings), nÃºmeros, nombres, palabras clave
        $tokenRe = '/(\((?:[^()\\\\]|\\\\.)*\))       # (string literal)
                    |(\[(?:[^\[\]]|\\\\.)*\])           # [array TJ]
                    |(<[0-9A-Fa-f\s]*>)                 # <hex string>
                    |(-?[\d]+\.[\d]*)                    # nÃºmero decimal
                    |(-?\.[\d]+)                         # nÃºmero .decimal
                    |(-?[\d]+)                           # nÃºmero entero
                    |([A-Za-z\'\"*]+)                    # operador PDF
                    /x';

        preg_match_all($tokenRe, $stream, $allTok, PREG_SET_ORDER);

        $nums = []; // pila de operandos numÃ©ricos
        $strs = []; // pila de operandos de cadena

        foreach ($allTok as $tok) {
            $raw_tok = $tok[0];

            // â”€â”€ String literal (texto) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
            if (!empty($tok[1])) {
                $strs[] = pdf_decode_string($tok[1]);
                continue;
            }
            // â”€â”€ Array TJ â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
            if (!empty($tok[2])) {
                // Extraer strings dentro del array [...]
                if (preg_match_all('/\((?:[^()\\\\]|\\\\.)*\)/', $tok[2], $arrM)) {
                    foreach ($arrM[0] as $as) $strs[] = pdf_decode_string($as);
                }
                continue;
            }
            // â”€â”€ Hex string â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
            if (!empty($tok[3])) {
                $hex = preg_replace('/\s+/', '', trim($tok[3], '<>'));
                $strs[] = @hex2bin($hex) ?: '';
                continue;
            }
            // â”€â”€ NÃºmero â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
            if ($tok[4] !== '' || $tok[5] !== '' || $tok[6] !== '') {
                $nums[] = (float)$raw_tok;
                continue;
            }
            // â”€â”€ Operador PDF â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
            if (!empty($tok[7])) {
                $op = trim($raw_tok);

                if ($op === 'BT') {
                    $inBT = true;
                    $curX = 0.0; $curY = 0.0;
                    $nums = []; $strs = [];
                    continue;
                }
                if ($op === 'ET') {
                    $inBT = false;
                    $nums = []; $strs = [];
                    continue;
                }

                if (!$inBT) { $nums = []; $strs = []; continue; }

                switch ($op) {
                    // Tm: a b c d tx ty â†’ posiciÃ³n absoluta
                    case 'Tm':
                        if (count($nums) >= 6) {
                            $curX = $nums[count($nums)-2];
                            $curY = $nums[count($nums)-1];
                        }
                        break;

                    // Td / TD: tx ty â†’ desplazamiento relativo
                    case 'Td':
                    case 'TD':
                        if (count($nums) >= 2) {
                            $curX += $nums[count($nums)-2];
                            $curY += $nums[count($nums)-1];
                            if ($op === 'TD') $lineH = -$nums[count($nums)-1];
                        }
                        break;

                    // T*: mover a siguiente lÃ­nea
                    case 'T*':
                        $curY -= $lineH;
                        break;

                    // TL: establece leading (altura de lÃ­nea)
                    case 'TL':
                        if (count($nums) >= 1) $lineH = end($nums);
                        break;

                    // Tj / ' / '' : mostrar texto
                    case 'Tj':
                    case "'":
                    case '"':
                        if ($op !== 'Tj') $curY -= $lineH;
                        if (!empty($strs)) {
                            $txt = implode('', $strs);
                            $tokens[] = ['x' => $curX, 'y' => $curY, 'text' => $txt];
                        }
                        break;

                    // TJ: mostrar array de texto
                    case 'TJ':
                        if (!empty($strs)) {
                            $txt = implode('', $strs);
                            $tokens[] = ['x' => $curX, 'y' => $curY, 'text' => $txt];
                        }
                        break;
                }

                $nums = []; $strs = [];
                continue;
            }

            // Token desconocido â†’ vaciar pilas
            $nums = []; $strs = [];
        }

        if (empty($tokens)) continue;

        // â”€â”€ 4. Buscar "Firma empleado" en los tokens â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        // Los tokens pueden estar fragmentados (una palabra por token).
        // Estrategia: construir lÃ­neas agrupando tokens con Y similar (Â±3pt)
        // y buscar la lÃ­nea que contiene "Firma empleado".

        // Ordenar por Y descendente (PDF Y=0 abajo â†’ Y mÃ¡s alto = mÃ¡s arriba en la pÃ¡gina)
        usort($tokens, fn($a, $b) => $b['y'] <=> $a['y']);

        // Agrupar en lÃ­neas
        $lines = [];
        foreach ($tokens as $t) {
            $placed = false;
            foreach ($lines as &$line) {
                if (abs($line['y'] - $t['y']) <= 4) {
                    $line['tokens'][] = $t;
                    $placed = true;
                    break;
                }
            }
            unset($line);
            if (!$placed) {
                $lines[] = ['y' => $t['y'], 'tokens' => [$t]];
            }
        }

        // Buscar la lÃ­nea con "Firma" + "empleado"
        $firmaX   = null;
        $firmaY   = null;  // Y en puntos PDF (desde abajo)

        foreach ($lines as $line) {
            // Ordenar tokens de la lÃ­nea por X (izquierda a derecha)
            $lt = $line['tokens'];
            usort($lt, fn($a, $b) => $a['x'] <=> $b['x']);
            $lineText = mb_strtolower(implode(' ', array_column($lt, 'text')));

            if (mb_strpos($lineText, 'firma') !== false && mb_strpos($lineText, 'empleado') !== false) {
                // Encontrado â†’ tomar X del primer token "Firma"
                foreach ($lt as $t) {
                    if (mb_stripos($t['text'], 'Firma') !== false || mb_stripos($t['text'], 'firma') !== false) {
                        $firmaX = $t['x'];
                        $firmaY = $line['y'];
                        break;
                    }
                }
                if ($firmaX !== null) break;
            }
        }

        // Fallback dentro del stream: buscar solo "empleado"
        if ($firmaX === null) {
            foreach ($lines as $line) {
                $lt = $line['tokens'];
                usort($lt, fn($a, $b) => $a['x'] <=> $b['x']);
                $lineText = mb_strtolower(implode(' ', array_column($lt, 'text')));
                if (mb_strpos($lineText, 'empleado') !== false) {
                    $firmaX = $lt[0]['x'];
                    $firmaY = $line['y'];
                    break;
                }
            }
        }

        if ($firmaX === null || $firmaY === null) continue;

        // â”€â”€ 5. Convertir puntos PDF â†’ pÃ­xeles Imagick â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        // PDF: Y=0 en la PARTE INFERIOR | Imagick: Y=0 en la PARTE SUPERIOR
        //
        // "Firma empleado y fecha de notificacion" estÃ¡ al ~49% desde arriba.
        // Queremos colocar la firma JUSTO ARRIBA de ese label, al ~44%.
        // FÃ³rmula: posiciÃ³n Imagick = (pageH - firmaY_pdf) * scale
        //          luego restamos sigH para que la firma quede SOBRE el texto.
        //
        // Nota: NO usar sigH*3 (demasiado) ni valores grandes. Solo sigH.
        $scale   = $dpi / 72.0;
        $xPx     = (int)($firmaX * $scale);
        $yPx     = (int)(($pageH - $firmaY) * $scale) - $sigH;

        $pagePxW = (int)($pageW * $scale);
        $pagePxH = (int)($pageH * $scale);

        // PosiciÃ³n Y fija para Constancias ARCA (A4): 16.7cm desde arriba.
        // A4 alto: 29.7cm â‡’ ratio â‰ˆ 0.5623 (Imagick Y=0 arriba).
        $yFixed = (int) round($pagePxH * 0.5623);

        $xOffset = (int) round($pagePxW * 0.142857);
        $xPx = $xPx - $xOffset;

        $xPx = max(0, min($xPx, $pagePxW - $sigW));
        $yPx = max(0, min($yFixed, $pagePxH - $sigH));

        return [
            'page_index' => 0,  // Constancias ARCA: el talÃ³n empleador es siempre la pÃ¡g 1 (idx 0)
            'x_px'       => $xPx,
            'y_px'       => $yPx,
            'sig_w'      => $sigW,
            'sig_h'      => $sigH,
            'page_px_w'  => $pagePxW,
            'page_px_h'  => $pagePxH,
            'method'     => 'zlib',
        ];
    }

    return null;
}

/**
 * Decodifica una cadena literal PDF (ej: "(Firma empleado)") a texto plano.
 * Maneja secuencias de escape \n \r \t \( \) \\ y octal \nnn.
 */
function pdf_decode_string(string $pdfStr): string {
    // Quitar parÃ©ntesis externos
    if (strlen($pdfStr) >= 2 && $pdfStr[0] === '(' && $pdfStr[-1] === ')') {
        $pdfStr = substr($pdfStr, 1, -1);
    }
    // Reemplazar secuencias de escape
    $result = '';
    $len = strlen($pdfStr);
    for ($i = 0; $i < $len; $i++) {
        if ($pdfStr[$i] !== '\\') { $result .= $pdfStr[$i]; continue; }
        $i++;
        if ($i >= $len) break;
        switch ($pdfStr[$i]) {
            case 'n':  $result .= "\n"; break;
            case 'r':  $result .= "\r"; break;
            case 't':  $result .= "\t"; break;
            case 'b':  $result .= "\x08"; break;
            case 'f':  $result .= "\x0C"; break;
            case '(':  $result .= '('; break;
            case ')':  $result .= ')'; break;
            case '\\': $result .= '\\'; break;
            default:
                // Octal: \nnn
                if (ctype_digit($pdfStr[$i])) {
                    $oct = $pdfStr[$i];
                    if ($i+1 < $len && ctype_digit($pdfStr[$i+1])) { $oct .= $pdfStr[++$i]; }
                    if ($i+1 < $len && ctype_digit($pdfStr[$i+1])) { $oct .= $pdfStr[++$i]; }
                    $result .= chr(octdec($oct));
                } else {
                    $result .= $pdfStr[$i];
                }
        }
    }
    return $result;
}

/**
 * DetecciÃ³n legacy con pdftotext -bbox (requiere poppler-utils en el servidor).
 * Mantenida como segundo fallback, pero NO disponible en Hostinger.
 */
function find_arca_firma_position_px(string $pdfPath, int $dpi = 200): ?array {
    if (!file_exists($pdfPath) || !function_exists('shell_exec')) return null;

    $bboxHtml = @shell_exec('pdftotext -bbox ' . escapeshellarg($pdfPath) . ' - 2>/dev/null');
    if (!$bboxHtml || strlen($bboxHtml) < 100) return null;

    if (!preg_match_all('/<page[^>]*width="([^"]+)"[^>]*height="([^"]+)"[^>]*>(.*?)<\/page>/si',
            $bboxHtml, $pageMatches, PREG_SET_ORDER)) {
        return null;
    }

    $sigW = 100;
    $sigH = 50;

    foreach ($pageMatches as $pi => $pm) {
        $pw = (float)$pm[1];
        $ph = (float)$pm[2];
        $pageContent = $pm[3];

        preg_match_all(
            '/<word[^>]*xMin="([^"]+)"[^>]*yMin="([^"]+)"[^>]*xMax="([^"]+)"[^>]*yMax="([^"]+)"[^>]*>([^<]*)<\/word>/i',
            $pageContent, $wm, PREG_SET_ORDER
        );

        $words = [];
        foreach ($wm as $w) {
            $txt = trim(html_entity_decode(strip_tags($w[5]), ENT_QUOTES | ENT_XML1, 'UTF-8'));
            if ($txt === '') continue;
            $words[] = ['xMin'=>(float)$w[1],'yMin'=>(float)$w[2],'xMax'=>(float)$w[3],'yMax'=>(float)$w[4],'text'=>$txt];
        }

        $pageText = mb_strtolower(implode(' ', array_column($words, 'text')));
        if (mb_strpos($pageText, 'tal') === false || mb_strpos($pageText, 'empleador') === false) continue;

        $firmaYmin = null; $firmaXmin = null;
        for ($i = 0, $n = count($words); $i < $n; $i++) {
            if (mb_stripos($words[$i]['text'], 'Firma') === false) continue;
            $lineBaseY = $words[$i]['yMin'];
            $lineWords = [$words[$i]['text']];
            for ($j = $i+1; $j < $n && $j <= $i+8; $j++) {
                if (abs($words[$j]['yMin'] - $lineBaseY) > 8) break;
                $lineWords[] = $words[$j]['text'];
            }
            if (mb_strpos(mb_strtolower(implode(' ', $lineWords)), 'empleado') !== false) {
                $firmaYmin = $words[$i]['yMin']; $firmaXmin = $words[$i]['xMin']; break;
            }
        }
        if ($firmaYmin === null) {
            foreach ($words as $w) {
                if (mb_stripos($w['text'], 'empleado') !== false) { $firmaYmin = $w['yMin']; $firmaXmin = $w['xMin']; break; }
            }
        }
        if ($firmaYmin === null) continue;

        $scale = $dpi / 72.0;
        $xPx = (int)($firmaXmin * $scale);
        $pagePxW = (int)($pw * $scale); $pagePxH = (int)($ph * $scale);
        // PosiciÃ³n Y fija para Constancias ARCA (A4): 16.7cm desde arriba.
        $yFixed = (int) round($pagePxH * 0.5623);
        $xOffset = (int) round($pagePxW * 0.142857);
        $xPx = $xPx - $xOffset;

        $xPx = max(0, min($xPx, $pagePxW - $sigW));
        $yPx = max(0, min($yFixed, $pagePxH - $sigH));

        return ['page_index'=>$pi,'x_px'=>$xPx,'y_px'=>$yPx,'sig_w'=>$sigW,'sig_h'=>$sigH,'page_px_w'=>$pagePxW,'page_px_h'=>$pagePxH,'method'=>'pdftotext'];
    }

    return null;
}

/**
 * Embebe la firma del empleado en una constancia ARCA en coordenadas absolutas (pÃ­xeles)
 * y agrega la fecha+hora inmediatamente debajo de la firma.
 *
 * @param string $inputPdf    Ruta al PDF original
 * @param string $signaturePng Ruta al PNG de la firma (temporal)
 * @param string $outputPdf   Ruta de salida del PDF firmado
 * @param int    $pageIndex   Ãndice 0-based de la pÃ¡gina a firmar
 * @param int    $xPx         PosiciÃ³n X en pÃ­xeles (esquina superior izquierda de la firma)
 * @param int    $yPx         PosiciÃ³n Y en pÃ­xeles (esquina superior)
 * @param int    $sigW        Ancho de la firma en pÃ­xeles
 * @param int    $sigH        Alto de la firma en pÃ­xeles
 * @param int    $dpi         DPI (debe coincidir con el usado en find_arca_firma_position_px)
 * @return bool
 */
function rp_embed_signature_arca(
    string $inputPdf,
    string $signaturePng,
    string $outputPdf,
    int    $pageIndex,
    int    $xPx,
    int    $yPx,
    int    $sigW  = 200,
    int    $sigH  = 100,
    int    $dpi   = 200
): bool {
    if (!class_exists('Imagick')) return false;
    if (!is_file($inputPdf) || !is_file($signaturePng)) return false;

    try {
        $pdf = new Imagick();
        $pdf->setResolution($dpi, $dpi);
        $pdf->readImage($inputPdf);

        $sig = new Imagick();
        $sig->readImage($signaturePng);
        $sig->setImageFormat('png');
        $sig->trimImage(0);
        $sig->setImagePage(0, 0, 0, 0);
        $sig->resizeImage($sigW, $sigH, Imagick::FILTER_LANCZOS, 1, true);

        $pageCount = $pdf->getNumberImages();
        $pages = [];

        // Fecha y hora en zona horaria Buenos Aires
        $tz = new DateTimeZone('America/Argentina/Buenos_Aires');
        $now = new DateTime('now', $tz);
        $dateLabel = 'Fecha y hora: ' . $now->format('d/m/Y H:i');

        for ($i = 0; $i < $pageCount; $i++) {
            $pdf->setIteratorIndex($i);
            $page = $pdf->getImage();
            $page->setImageFormat('png');

            if ($i === $pageIndex) {
                // â”€â”€ Colocar imagen de firma â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
                $sigClone = clone $sig;
                $page->compositeImage($sigClone, Imagick::COMPOSITE_OVER, $xPx, $yPx);
                $sigClone->clear();
                $sigClone->destroy();

                // â”€â”€ Agregar texto de fecha/hora debajo de la firma â”€â”€â”€â”€â”€â”€â”€
                $draw = new ImagickDraw();
                $draw->setFillColor(new ImagickPixel('#1a1a1a'));
                $draw->setFontSize(18);  // ~9pt a 200 DPI â†’ legible en el PDF final
                $draw->setFontWeight(700);
                // Intentar usar fuente monospace si estÃ¡ disponible
                @$draw->setFont('DejaVu-Sans-Mono');

                $textY = $yPx + $sigH + 20; // justo debajo de la firma
                $page->annotateImage($draw, $xPx, $textY, 0, $dateLabel);
                $draw->destroy();
            }

            $pages[] = $page;
        }

        $sig->clear();
        $sig->destroy();
        $pdf->clear();
        $pdf->destroy();

        // Reconstruir PDF
        $output = new Imagick();
        foreach ($pages as $p) {
            $output->addImage($p);
            $p->clear();
            $p->destroy();
        }
        $output->setImageFormat('pdf');
        $ok = $output->writeImages($outputPdf, true);
        $output->clear();
        $output->destroy();

        return $ok && is_file($outputPdf) && filesize($outputPdf) > 0;

    } catch (Exception $e) {
        return false;
    }
}

/**
 * Punto de entrada unificado para embeber la firma en una constancia ARCA.
 *
 * Cadena de detecciÃ³n (en orden de prioridad):
 *  1. zlib_decode  â†’ Pure PHP, funciona en Hostinger. Lee los streams del PDF
 *                    y parsea operadores de texto para obtener coordenadas exactas.
 *  2. pdftotext -bbox â†’ Necesita poppler-utils (NO disponible en Hostinger).
 *  3. Imagick probe â†’ Lee la pÃ¡gina con Imagick y aplica ratios calibrados.
 *  4. Ratio simple â†’ Ãšltimo recurso absoluto.
 */
function rp_embed_arca_constancia(
    string $inputPdf,
    string $signaturePng,
    string $outputPdf,
    int    $dpi = 200
): bool {
    // â”€â”€ 1. DetecciÃ³n pure PHP con zlib_decode (PRIMARIA â€” funciona en Hostinger) â”€â”€
    $pos = find_arca_firma_position_zlib($inputPdf, $dpi);

    // â”€â”€ 2. Fallback: pdftotext -bbox (solo si zlib fallÃ³ y hay poppler) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    if ($pos === null) {
        $pos = find_arca_firma_position_px($inputPdf, $dpi);
    }

    if ($pos !== null) {
        return rp_embed_signature_arca(
            $inputPdf, $signaturePng, $outputPdf,
            $pos['page_index'], $pos['x_px'], $pos['y_px'],
            $pos['sig_w'], $pos['sig_h'], $dpi
        );
    }

    // â”€â”€ 3. Fallback: Imagick + ratios calibrados â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    $sigW = 100;
    $sigH = 50;

    if (class_exists('Imagick') && is_file($inputPdf)) {
        try {
            $probe = new Imagick();
            $probe->setResolution($dpi, $dpi);
            $probe->readImage($inputPdf . '[0]');
            $pageW = $probe->getImageWidth();
            $pageH = $probe->getImageHeight();
            $probe->clear();
            $probe->destroy();

            // Firma al ~69.02% desde arriba â†’ top of signature at 44%, which visually sits just above "Firma empleado" label (~49%)
            $xPx = (int)($pageW * 0.52);
            $xPx = $xPx - (int) round($pageW * 0.142857);
            $xPx = max(0, min($xPx, $pageW - $sigW));
            $yPx = max(0, min((int)($pageH * 0.5623), $pageH - $sigH));
return rp_embed_signature_arca(
                $inputPdf, $signaturePng, $outputPdf,
                0, $xPx, $yPx, $sigW, $sigH, $dpi
            );
        } catch (Exception $e) { /* sigue */ }
    }

    // â”€â”€ 4. Ãšltimo recurso: ratio fijo calibrado para constancias ARCA â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    return rp_embed_signature_pdf_imagick($inputPdf, $signaturePng, $outputPdf, 'arca_right', 0, 0.5623);
}


function verify_password_compat(string $input, string $stored): bool {
    if ($stored === '') return false;

    // Soporte hashes modernos (password_hash)
    $looksHashed = (strpos($stored, '$2y$') === 0) || (strpos($stored, '$2a$') === 0) || (strpos($stored, '$argon2') === 0);
    if ($looksHashed) {
        return password_verify($input, $stored);
    }

    // Soporte legacy: hashes hex (MD5 / SHA1 / SHA256)
    $s = strtolower(trim($stored));
    if (preg_match('/^[a-f0-9]{32}$/', $s))  return hash_equals($s, md5($input));
    if (preg_match('/^[a-f0-9]{40}$/', $s))  return hash_equals($s, sha1($input));
    if (preg_match('/^[a-f0-9]{64}$/', $s))  return hash_equals($s, hash('sha256', $input));

    // Legacy: texto plano
    return hash_equals($stored, $input);
}


function column_exists(PDO $pdo, string $table, string $column): bool {
    try {
        $stmt = $pdo->prepare("SHOW COLUMNS FROM `$table` LIKE ?");
        $stmt->execute([$column]);
        return (bool)$stmt->fetch();
    } catch (Exception $e) {
        return false;
    }
}
function tenant_exists(PDO $pdo, $tenant_id): bool {
    $stmt = $pdo->prepare("SELECT id FROM tenants WHERE id = ? LIMIT 1");
    $stmt->execute([$tenant_id]);
    return (bool)$stmt->fetch();
}
function tenant_is_active(PDO $pdo, $tenant_id): bool {
    try {
        $stmt = $pdo->prepare("SELECT is_active FROM tenants WHERE id = ? LIMIT 1");
        $stmt->execute([$tenant_id]);
        $row = $stmt->fetch();
        if (!$row) return false;
        return (bool)$row['is_active'];
    } catch (Exception $e) {
        // Si no existe la columna, consideramos activo
        return true;
    }
}


function rp_force_document_pending(PDO $pdo, int $docId): void {
    if ($docId <= 0) return;
    try {
        if (column_exists($pdo, 'documents', 'status')) {
            $pdo->prepare("UPDATE documents SET status='pendiente' WHERE id = ?")->execute([$docId]);
        }
        if (column_exists($pdo, 'documents', 'signed_at')) {
            $pdo->prepare("UPDATE documents SET signed_at = NULL WHERE id = ?")->execute([$docId]);
        }
        if (column_exists($pdo, 'documents', 'signature_data')) {
            $pdo->prepare("UPDATE documents SET signature_data = '' WHERE id = ?")->execute([$docId]);
        }
        if (column_exists($pdo, 'documents', 'signed_file_path')) {
            $pdo->prepare("UPDATE documents SET signed_file_path = '' WHERE id = ?")->execute([$docId]);
        }
    } catch (Throwable $e) {
        // Silenciar
    }
}



function table_exists(PDO $pdo, string $table): bool {
    try {
        $db = defined('DB_NAME') ? DB_NAME : null;
        if (!$db) {
            $row = $pdo->query('SELECT DATABASE() AS db')->fetch(PDO::FETCH_ASSOC);
            $db = $row['db'] ?? null;
        }
        if (!$db) return false;
        $stmt = $pdo->prepare('SELECT 1 FROM information_schema.tables WHERE table_schema = ? AND table_name = ? LIMIT 1');
        $stmt->execute([$db, $table]);
        return (bool)$stmt->fetchColumn();
    } catch (Exception $e) {
        return false;
    }
}

function normalize_dni(string $dni): string {
    $dni = preg_replace('/\D+/', '', $dni);
    return $dni ? (string)$dni : '';
}

function site_base_url(): string {
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off');
    $scheme = $isHttps ? 'https' : 'http';
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost';

    // Si api.php vive en un subdirectorio, usamos ese base-path
    $basePath = '';
    if (isset($_SERVER['SCRIPT_NAME'])) {
        $dir = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'])), '/');
        if ($dir && $dir !== '.') $basePath = $dir;
    }
    return $scheme . '://' . $host . ($basePath ? $basePath : '');
}

// ------------------------------
// Mail helpers (SMTP preferred)
// ------------------------------

// Defaults (safe fallbacks)
if (!defined('SMTP_HOST')) define('SMTP_HOST', '');
if (!defined('SMTP_PORT')) define('SMTP_PORT', 465);
if (!defined('SMTP_ENCRYPTION')) define('SMTP_ENCRYPTION', 'ssl'); // 'ssl' (465) or 'tls' (587)
if (!defined('SMTP_USER')) define('SMTP_USER', '');
if (!defined('SMTP_PASS')) define('SMTP_PASS', '');
if (!defined('MAIL_FROM')) define('MAIL_FROM', SMTP_USER);
if (!defined('MAIL_FROM_NAME')) define('MAIL_FROM_NAME', 'RecibosPlus');
if (!defined('MAIL_REPLY_TO')) define('MAIL_REPLY_TO', SMTP_USER);
if (!defined('MAIL_ENVELOPE_FROM')) define('MAIL_ENVELOPE_FROM', SMTP_USER);

function generate_temp_password(int $len = 12): string {
    $raw = base64_encode(random_bytes(18));
    $raw = preg_replace('/[^a-zA-Z0-9]/', '', $raw);
    if (strlen($raw) < $len) $raw .= 'A1B2C3D4E5F6';
    return substr($raw, 0, $len);
}

function smtp_read_response($fp): array {
    $lines = [];
    $code = null;
    while (!feof($fp)) {
        $line = fgets($fp, 515);
        if ($line === false) break;
        $lines[] = rtrim($line, "\r\n");
        if (preg_match('/^(\d{3})([ -])/', $line, $m)) {
            $code = (int)$m[1];
            if ($m[2] === ' ') break;
        } else {
            break;
        }
    }
    return [$code, $lines];
}

function smtp_expect($fp, array $okCodes, string $context = ''): void {
    [$code, $lines] = smtp_read_response($fp);
    if ($code === null || !in_array($code, $okCodes, true)) {
        $msg = $context . ' SMTP error';
        if (!empty($lines)) $msg .= ' (' . implode(' | ', $lines) . ')';
        throw new Exception($msg);
    }
}

function smtp_cmd($fp, string $cmd, array $okCodes, string $context = ''): void {
    fwrite($fp, $cmd . "\r\n");
    smtp_expect($fp, $okCodes, $context);
}

function smtp_dot_stuff(string $data): string {
    $data = str_replace(["\r\n", "\r"], "\n", $data);
    $lines = explode("\n", $data);
    foreach ($lines as &$l) {
        if (isset($l[0]) && $l[0] === '.') $l = '.' . $l;
    }
    return implode("\r\n", $lines);
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// SMTP helper (sin dependencias externas)
// Config: crear mail-config.php en la raÃ­z con constantes SMTP_*
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
$SMTP_LAST_ERROR = '';

function smtp_send_mail($to, $subject, $bodyHtml, $bodyText = '', $fromEmail = null, $fromName = 'RecibosPlus') {
    global $SMTP_LAST_ERROR;

    $SMTP_LAST_ERROR = '';

    // Cargar config SMTP si existe (mail-config.php define SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_SECURE)
    $smtpHost = defined('SMTP_HOST') ? SMTP_HOST : '';
    $smtpPort = defined('SMTP_PORT') ? (int)SMTP_PORT : 0;
    $smtpUser = defined('SMTP_USER') ? SMTP_USER : '';
    $smtpPass = defined('SMTP_PASS') ? SMTP_PASS : '';
    $smtpSecure = defined('SMTP_SECURE') ? SMTP_SECURE : ''; // '', 'tls', 'ssl'

    if (!$smtpHost || !$smtpPort || !$smtpUser || !$smtpPass) {
        $SMTP_LAST_ERROR = 'SMTP no configurado (falta mail-config.php o constantes SMTP_*)';
        return false;
    }

    if (!$fromEmail) {
        $fromEmail = defined('MAIL_FROM') ? MAIL_FROM : $smtpUser;
    }

    // Si PHPMailer estuviera disponible lo usamos; si no, usamos SMTP nativo.
    $phpMailerOk = false;
    try {
        if (file_exists(__DIR__ . '/vendor/PHPMailer/src/PHPMailer.php')) {
            require_once __DIR__ . '/vendor/PHPMailer/src/PHPMailer.php';
            require_once __DIR__ . '/vendor/PHPMailer/src/SMTP.php';
            require_once __DIR__ . '/vendor/PHPMailer/src/Exception.php';
            $mail = new PHPMailer\PHPMailer\PHPMailer(true);
            $mail->CharSet = 'UTF-8';
            $mail->isSMTP();
            $mail->Host       = $smtpHost;
            $mail->SMTPAuth   = true;
            $mail->Username   = $smtpUser;
            $mail->Password   = $smtpPass;
            $mail->Port       = $smtpPort;

            if ($smtpSecure === 'ssl' || $smtpPort === 465) {
                $mail->SMTPSecure = PHPMailer\PHPMailer\PHPMailer::ENCRYPTION_SMTPS;
            } elseif ($smtpSecure === 'tls' || $smtpPort === 587) {
                $mail->SMTPSecure = PHPMailer\PHPMailer\PHPMailer::ENCRYPTION_STARTTLS;
            }

            $mail->setFrom($fromEmail, $fromName);
            $mail->addAddress($to);

            $mail->isHTML(true);
            $mail->Subject = $subject;
            $mail->Body    = $bodyHtml;
            $mail->AltBody = $bodyText ?: strip_tags($bodyHtml);

            $phpMailerOk = $mail->send();
            if ($phpMailerOk) return true;
        }
    } catch (Throwable $e) {
        // caemos al SMTP nativo
        $SMTP_LAST_ERROR = 'PHPMailer fallÃ³: ' . $e->getMessage();
    }

    // SMTP nativo (AUTH LOGIN + STARTTLS opcional)
    $ok = smtp_native_send($smtpHost, $smtpPort, $smtpUser, $smtpPass, $smtpSecure, $fromEmail, $fromName, $to, $subject, $bodyHtml, $bodyText);
    if ($ok) return true;

    // Fallback automÃ¡tico (muy comÃºn en Hostinger): probar el otro puerto/seguridad
    // cuando hay errores de autenticaciÃ³n o handshake.
    $err = (string)$SMTP_LAST_ERROR;
    $looksAuth = (stripos($err, '535') !== false) || (stripos($err, 'AUTH') !== false) || (stripos($err, 'authentication') !== false);
    $looksTls  = (stripos($err, 'TLS') !== false) || (stripos($err, 'crypto') !== false) || (stripos($err, 'handshake') !== false);
    if ($looksAuth || $looksTls) {
        // Si el user configurÃ³ 465/ssl, probamos 587/tls (y viceversa)
        if ((int)$smtpPort === 465) {
            $ok2 = smtp_native_send($smtpHost, 587, $smtpUser, $smtpPass, 'tls', $fromEmail, $fromName, $to, $subject, $bodyHtml, $bodyText);
            if ($ok2) {
                $SMTP_LAST_ERROR = '';
                return true;
            }
        } elseif ((int)$smtpPort === 587) {
            $ok2 = smtp_native_send($smtpHost, 465, $smtpUser, $smtpPass, 'ssl', $fromEmail, $fromName, $to, $subject, $bodyHtml, $bodyText);
            if ($ok2) {
                $SMTP_LAST_ERROR = '';
                return true;
            }
        }
    }
    return false;
}

function smtp_native_send($host, $port, $user, $pass, $secure, $fromEmail, $fromName, $to, $subject, $html, $text = '') {
    global $SMTP_LAST_ERROR;

    $timeout = 20;
    $remote = $host;
    $crypto = null;

    if ($secure === 'ssl' || (int)$port === 465) {
        $remote = 'ssl://' . $host;
        $crypto = STREAM_CRYPTO_METHOD_TLS_CLIENT; // ya viene cifrado, pero dejamos por compat
    }

    $fp = @fsockopen($remote, $port, $errno, $errstr, $timeout);
    if (!$fp) {
        $SMTP_LAST_ERROR = "No se pudo conectar a SMTP ($host:$port): $errstr ($errno)";
        return false;
    }
    stream_set_timeout($fp, $timeout);

    $read = function() use ($fp) {
        $data = '';
        while (!feof($fp)) {
            $line = fgets($fp, 515);
            if ($line === false) break;
            $data .= $line;
            // 4xx/5xx or final line (no '-')
            if (preg_match('/^\d{3} /', $line)) break;
        }
        return $data;
    };
    $write = function($cmd) use ($fp) {
        fwrite($fp, $cmd . "\r\n");
    };
    $expect = function($codes, $context) use ($read) {
        global $SMTP_LAST_ERROR;
        $resp = $read();
        $code = (int)substr($resp, 0, 3);
        $codesArr = (array)$codes;
        if (!in_array($code, $codesArr, true)) {
            $SMTP_LAST_ERROR = $context . " | Respuesta SMTP: " . trim($resp);
            return false;
        }
        return $resp;
    };

    // Banner
    if (!$expect([220], 'SMTP: banner')) { fclose($fp); return false; }

    $hostName = $_SERVER['SERVER_NAME'] ?? 'localhost';
    $write("EHLO $hostName");
    $ehlo = $expect([250], 'SMTP: EHLO');
    if ($ehlo === false) { fclose($fp); return false; }

    // STARTTLS si corresponde
    $supportsStarttls = (stripos($ehlo, 'STARTTLS') !== false);
    if (($secure === 'tls' || (int)$port === 587) && $supportsStarttls) {
        $write("STARTTLS");
        if (!$expect([220], 'SMTP: STARTTLS')) { fclose($fp); return false; }
        if (!@stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) {
            $SMTP_LAST_ERROR = 'SMTP: no se pudo habilitar TLS';
            fclose($fp);
            return false;
        }
        // EHLO otra vez
        $write("EHLO $hostName");
        if (!$expect([250], 'SMTP: EHLO post-TLS')) { fclose($fp); return false; }
    }

    // AUTH LOGIN
    $write("AUTH LOGIN");
    if (!$expect([334], 'SMTP: AUTH LOGIN')) { fclose($fp); return false; }
    $write(base64_encode($user));
    if (!$expect([334], 'SMTP: user')) { fclose($fp); return false; }
    $write(base64_encode($pass));
    if (!$expect([235], 'SMTP: pass')) { fclose($fp); return false; }

    $mailFrom = "MAIL FROM:<$fromEmail>";
    $write($mailFrom);
    if (!$expect([250], 'SMTP: MAIL FROM')) { fclose($fp); return false; }

    $rcptTo = "RCPT TO:<$to>";
    $write($rcptTo);
    if (!$expect([250, 251], 'SMTP: RCPT TO')) { fclose($fp); return false; }

    $write("DATA");
    if (!$expect([354], 'SMTP: DATA')) { fclose($fp); return false; }

    // Sanitizar subject (evitar inyecciÃ³n de headers)
    $subject = str_replace(["\r", "\n"], '', (string)$subject);

    $boundary = 'b1_' . bin2hex(random_bytes(8));
    $subjectEnc = '=?UTF-8?B?' . base64_encode($subject) . '?=';
    $fromNameEnc = '=?UTF-8?B?' . base64_encode($fromName) . '?=';

    // Headers recomendados para mejor entregabilidad
    $dateHdr = gmdate('D, d M Y H:i:s') . ' +0000';
    $domainForId = $_SERVER['SERVER_NAME'] ?? (defined('MAIL_FROM_DOMAIN') ? MAIL_FROM_DOMAIN : 'localhost');
    $msgId = '<' . bin2hex(random_bytes(16)) . '@' . preg_replace('/[^A-Za-z0-9\.-]/', '', $domainForId) . '>';

    if ($text === '') $text = strip_tags($html);

    $headers = [];
    $headers[] = "From: $fromNameEnc <$fromEmail>";
    $headers[] = "To: <$to>";
    $headers[] = "Subject: $subjectEnc";
    $headers[] = "Date: $dateHdr";
    $headers[] = "Message-ID: $msgId";
    $headers[] = "X-Mailer: RecibosPlus";
    $headers[] = "MIME-Version: 1.0";
    $headers[] = "Content-Type: multipart/alternative; boundary=\"$boundary\"";
    $headersStr = implode("\r\n", $headers);

    $body  = "--$boundary\r\n";
    $body .= "Content-Type: text/plain; charset=UTF-8\r\n";
    $body .= "Content-Transfer-Encoding: 8bit\r\n\r\n";
    $body .= $text . "\r\n\r\n";
    $body .= "--$boundary\r\n";
    $body .= "Content-Type: text/html; charset=UTF-8\r\n";
    $body .= "Content-Transfer-Encoding: 8bit\r\n\r\n";
    $body .= $html . "\r\n\r\n";
    $body .= "--$boundary--\r\n";

    // DATA termina con \r\n.\r\n y dot-stuffing
    $data = $headersStr . "\r\n\r\n" . preg_replace("/\r\n\./", "\r\n..", $body) . "\r\n.";
    fwrite($fp, $data . "\r\n");

    if (!$expect([250], 'SMTP: envÃ­o DATA')) { fclose($fp); return false; }

    $write("QUIT");
    $read(); // no importa
    fclose($fp);
    return true;
}

function send_mail_safe($to, $subject, $bodyText, $bodyHtml) {
    // Solo SMTP autenticado â€” Hostinger bloquea mail()/sendmail() en envÃ­os masivos.
    // Nota: smtp_send_mail firma: ($to, $subject, $bodyHtml, $bodyText)
    return smtp_send_mail($to, $subject, $bodyHtml, $bodyText);
}

function log_mail_attempt(string $event, array $payload): void {
    $dir = __DIR__ . '/storage';
    if (!is_dir($dir)) @mkdir($dir, 0775, true);
    $file = $dir . '/mail_log.ndjson';
    $row = [
        'ts' => date('c'),
        'event' => $event,
        'payload' => $payload,
    ];
    @file_put_contents($file, json_encode($row, JSON_UNESCAPED_UNICODE) . "\n", FILE_APPEND);
}

function mask_email(string $email): string {
    $email = trim($email);
    $parts = explode('@', $email, 2);
    if (count($parts) !== 2) return $email;
    [$local, $domain] = $parts;
    $local = (string)$local;
    $domain = (string)$domain;
    if ($local === '') return '***@' . $domain;
    $keep = 3;
    if (strlen($local) <= $keep) {
        return str_repeat('*', max(3, strlen($local))) . '@' . $domain;
    }
    $visible = substr($local, -$keep);
    return str_repeat('*', strlen($local) - $keep) . $visible . '@' . $domain;
}

function ensure_password_resets_table(PDO $pdo): void {
    // Tabla simple para tokens de reset (1 uso)
    $sql = "CREATE TABLE IF NOT EXISTS password_resets (\n"
        . "  id INT AUTO_INCREMENT PRIMARY KEY,\n"
        . "  user_id INT NOT NULL,\n"
        . "  token_hash CHAR(64) NOT NULL,\n"
        . "  expires_at DATETIME NOT NULL,\n"
        . "  used_at DATETIME NULL,\n"
        . "  created_at DATETIME NOT NULL,\n"
        . "  ip VARCHAR(45) NULL,\n"
        . "  user_agent VARCHAR(255) NULL,\n"
        . "  INDEX(user_id),\n"
        . "  UNIQUE KEY(token_hash)\n"
        . ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";
    $pdo->exec($sql);
}


function ensure_password_resets_temp_col(PDO $pdo): void {
    if (!column_exists($pdo, 'password_resets', 'temp_password_hash')) {
        $pdo->exec("ALTER TABLE password_resets ADD COLUMN temp_password_hash VARCHAR(255) NULL AFTER token_hash");
    }
}

function ensure_password_reset_locks_table(PDO $pdo): void {
    // Throttle por usuario para evitar envÃ­os duplicados concurrentes
    $sql = "CREATE TABLE IF NOT EXISTS password_reset_locks (
        user_id INT PRIMARY KEY,
        last_sent_at DATETIME NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";
    $pdo->exec($sql);
}


function ensure_requests_status_column(PDO $pdo): void {
    if (!table_exists($pdo, 'requests')) return;
    if (!column_exists($pdo, 'requests', 'status')) {
        try {
            $pdo->exec("ALTER TABLE requests ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT \x27pendiente\x27");
        } catch (Exception $e) {
            // Ignorar si ya existe o si falla por permisos
        }
    }
    // Backfill: normalizar solicitudes antiguas (NULL o vacÃ­o)
    try {
        $pdo->exec("UPDATE requests SET status=\x27pendiente\x27 WHERE status IS NULL OR status=\x27\x27");
    } catch (Exception $e) {
        // no interrumpir
    }
}


function ensure_requests_certificate_columns(PDO $pdo): void {
    if (!table_exists($pdo, 'requests')) return;
    try {
        if (!column_exists($pdo, 'requests', 'cert_required')) {
            $pdo->exec("ALTER TABLE requests ADD COLUMN cert_required TINYINT(1) NOT NULL DEFAULT 0");
        }
        if (!column_exists($pdo, 'requests', 'cert_status')) {
            $pdo->exec("ALTER TABLE requests ADD COLUMN cert_status VARCHAR(30) NULL");
        }
    } catch (Exception $e) {
        // no interrumpir
    }
}

function ensure_calendar_tables(PDO $pdo): void {
    // Prefijo rp_ para evitar colisiones con tablas genÃ©ricas en hosting compartido.
    // Eventos creados por RRHH (calendario general)
    $sqlEvents = "CREATE TABLE IF NOT EXISTS rp_events (\n"
        . "  id INT AUTO_INCREMENT PRIMARY KEY,\n"
        . "  tenant_id INT NOT NULL,\n"
        . "  created_by INT NULL,\n"
        . "  title VARCHAR(200) NOT NULL,\n"
        . "  description TEXT NULL,\n"
        . "  event_type VARCHAR(40) NOT NULL,\n"
        . "  start_date DATE NOT NULL,\n"
        . "  end_date DATE NULL,\n"
        . "  scope_all TINYINT(1) NOT NULL DEFAULT 1,\n"
        . "  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,\n"
        . "  INDEX idx_events_tenant (tenant_id),\n"
        . "  INDEX idx_events_start (start_date)\n"
        . ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";
    $pdo->exec($sqlEvents);

    $sqlEU = "CREATE TABLE IF NOT EXISTS rp_event_users (\n"
        . "  event_id INT NOT NULL,\n"
        . "  user_id INT NOT NULL,\n"
        . "  PRIMARY KEY (event_id, user_id),\n"
        . "  INDEX idx_eu_user (user_id)\n"
        . ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";
    $pdo->exec($sqlEU);

    // Vistos por empleado (para badge y filtros)
    $sqlSeen = "CREATE TABLE IF NOT EXISTS rp_event_seen (\n"
        . "  event_id INT NOT NULL,\n"
        . "  user_id INT NOT NULL,\n"
        . "  seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,\n"
        . "  PRIMARY KEY (event_id, user_id),\n"
        . "  INDEX idx_seen_user (user_id)\n"
        . ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";
    $pdo->exec($sqlSeen);

    // Asegurar columnas en requests (para aprobaciones y certificados)
    ensure_requests_status_column($pdo);
    ensure_requests_certificate_columns($pdo);
}


function ensure_advances_table(PDO $pdo): void {
    // Solicitudes de adelanto de sueldo
    $sql = "CREATE TABLE IF NOT EXISTS rp_advances (\n"
        . "  id INT AUTO_INCREMENT PRIMARY KEY,\n"
        . "  tenant_id INT NOT NULL,\n"
        . "  user_id INT NOT NULL,\n"
        . "  amount DECIMAL(12,2) NOT NULL,\n"
        . "  comments TEXT NULL,\n"
        . "  file_attachment VARCHAR(255) NULL,\n"
        . "  status VARCHAR(20) NOT NULL DEFAULT 'pendiente',\n"
        . "  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,\n"
        . "  decided_at DATETIME NULL,\n"
        . "  decided_by INT NULL,\n"
        . "  decision_comment TEXT NULL,\n"
        . "  INDEX idx_adv_tenant (tenant_id),\n"
        . "  INDEX idx_adv_user (user_id),\n"
        . "  INDEX idx_adv_status (status),\n"
        . "  INDEX idx_adv_created (created_at)\n"
        . ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";
    $pdo->exec($sql);
}

function ensure_users_email_notify_column(PDO $pdo): void {
    // Preferencia del usuario para recibir notificaciones por email (1=si, 0=no).
    if (!column_exists($pdo, 'users', 'email_notify')) {
        try {
            $pdo->exec("ALTER TABLE users ADD COLUMN email_notify TINYINT(1) NOT NULL DEFAULT 1");
        } catch (Throwable $e) {
            // Si no hay permisos, no cortamos el flujo.
        }
    }
}

function base_url(): string {
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
    // Forzamos https en producciÃ³n
    return 'https://' . $host;
}


$HAS_USERS_IS_ACTIVE = column_exists($pdo, 'users', 'is_active');
$HAS_USERS_FIRST_LOGIN = column_exists($pdo, 'users', 'first_login');
$HAS_TENANTS_IS_ACTIVE = column_exists($pdo, 'tenants', 'is_active');

// CUIL separado del DNI (login). Si no existe, intentamos crear la columna automÃ¡ticamente.
$HAS_USERS_CUIL = column_exists($pdo, 'users', 'cuil');
if (!$HAS_USERS_CUIL) {
    try {
        $pdo->exec("ALTER TABLE users ADD COLUMN cuil VARCHAR(20) NULL AFTER cuil_dni");
        $HAS_USERS_CUIL = true;
    } catch (Throwable $e) {
        $HAS_USERS_CUIL = false;
    }
}

// CUIT del empleador por empresa (tenants). Se agrega automÃ¡ticamente si no existe.
$HAS_TENANTS_CUIT = column_exists($pdo, 'tenants', 'cuit');
if (!$HAS_TENANTS_CUIT) {
    try {
        $pdo->exec("ALTER TABLE tenants ADD COLUMN cuit VARCHAR(20) NULL DEFAULT NULL COMMENT 'CUIT del empleador'");
        $HAS_TENANTS_CUIT = true;
    } catch (Throwable $e) {
        $HAS_TENANTS_CUIT = false;
    }
}

// Carpeta para guardar los PDFs (crear si no existe)
$upload_dir = __DIR__ . '/uploads/documents/';
if (!is_dir($upload_dir)) { @mkdir($upload_dir, 0777, true); }

// â”€â”€ Helpers para mÃ³dulo Recibos â”€â”€

function ensure_signed_file_path_column(PDO $pdo): void {
    if (!column_exists($pdo, 'documents', 'signed_file_path')) {
        try {
            $pdo->exec("ALTER TABLE documents ADD COLUMN signed_file_path VARCHAR(255) NULL AFTER file_path");
        } catch (Throwable $e) { /* silenciar */ }
    }
}

function ensure_employer_signature_columns(PDO $pdo): void {
    // Firma del empleador en constancias (alta/baja ARCA)
    if (!column_exists($pdo, 'documents', 'employer_signature_data')) {
        try { $pdo->exec("ALTER TABLE documents ADD COLUMN employer_signature_data LONGTEXT NULL"); } catch (Throwable $e) {}
    }
    if (!column_exists($pdo, 'documents', 'employer_signed_at')) {
        try { $pdo->exec("ALTER TABLE documents ADD COLUMN employer_signed_at DATETIME NULL"); } catch (Throwable $e) {}
    }
    if (!column_exists($pdo, 'documents', 'employer_user_id')) {
        try { $pdo->exec("ALTER TABLE documents ADD COLUMN employer_user_id INT NULL COMMENT 'Usuario RRHH que firmÃ³'"); } catch (Throwable $e) {}
    }
}

/** Tipos de documentos que requieren firma doble (empleado + empleador) */
function is_dual_sign_doc(string $type): bool {
    return in_array(strtolower(trim($type)), ['alta', 'baja'], true);
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Firma â€“ preferencia por empresa y guardado por documento (lado de firma)
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function ensure_signature_side_columns(PDO $pdo): void {
  // Preferencia por empresa (tenants)
  try {
    $cols = $pdo->query("SHOW COLUMNS FROM tenants LIKE 'signature_side_pref'")->fetchAll();
    if (count($cols) === 0) {
      $pdo->exec("ALTER TABLE tenants ADD COLUMN signature_side_pref VARCHAR(10) NULL DEFAULT NULL");
    }
  } catch (Throwable $e) {
    // ignore
  }

  // Guardado en cada documento
  try {
    $cols = $pdo->query("SHOW COLUMNS FROM documents LIKE 'signature_side'")->fetchAll();
    if (count($cols) === 0) {
      $pdo->exec("ALTER TABLE documents ADD COLUMN signature_side VARCHAR(10) NULL DEFAULT NULL");
    }
  } catch (Throwable $e) {
    // ignore
  }
}

function normalize_signature_side(?string $side): ?string {
  if (!$side) return null;
  $s = strtolower(trim($side));
  if (in_array($s, ['izquierda','left','l'], true)) return 'left';
  if (in_array($s, ['derecha','right','r'], true)) return 'right';
  return null;
}

function get_tenant_signature_side(PDO $pdo, int $tenantId): ?string {
  try {
    $st = $pdo->prepare("SELECT signature_side_pref FROM tenants WHERE id=? LIMIT 1");
    $st->execute([$tenantId]);
    $row = $st->fetch();
    return normalize_signature_side($row['signature_side_pref'] ?? null);
  } catch (Throwable $e) {
    return null;
  }
}

function set_tenant_signature_side(PDO $pdo, int $tenantId, string $side): void {
  try {
    $st = $pdo->prepare("UPDATE tenants SET signature_side_pref=? WHERE id=?");
    $st->execute([$side, $tenantId]);
  } catch (Throwable $e) {
    // ignore
  }
}

function ensure_document_hash_columns(PDO $pdo): void {
    // Hashes SHA-256 para integridad (no requiere shell_exec)
    if (!column_exists($pdo, 'documents', 'original_hash')) {
        try { $pdo->exec("ALTER TABLE documents ADD COLUMN original_hash VARCHAR(64) NULL AFTER file_path"); } catch (Throwable $e) {}
    }
    if (!column_exists($pdo, 'documents', 'signed_hash')) {
        try { $pdo->exec("ALTER TABLE documents ADD COLUMN signed_hash VARCHAR(64) NULL AFTER signed_file_path"); } catch (Throwable $e) {}
    }
}

/**
 * Detecta automÃ¡ticamente el lado de la firma del empleado en un PDF.
 * Usa pdftotext -layout que preserva la disposiciÃ³n espacial del texto.
 * En recibos argentinos con 2 columnas: ORIGINAL (izq) = Firma del Empleado,
 * DUPLICADO (der) = Firma del Empleador.
 * Retorna 'left' o 'right'.
 */
/**
 * Detecta el tipo de documento PDF para determinar en quÃ© pÃ¡gina/lugar va la firma.
 *
 * Retorna un array con:
 *   'type'        : 'recibo' | 'constancia_alta' | 'constancia_baja' | 'generico'
 *   'sign_page'   : null (todas) | 0 (pÃ¡g 1) | 1 (pÃ¡g 2) ...
 *   'side'        : 'left' | 'right'
 *   'y_ratio'     : posiciÃ³n vertical (0.0 - 1.0)
 */
/**
 * Config de firma fija para Constancias ARCA (Alta / Baja).
 * PosiciÃ³n hardcodeada: la Constancia del Trabajador siempre tiene el mismo layout.
 * - PÃ¡gina 1 (talÃ³n empleador): "Firma empleado y fecha de notificacion" â†’ derecha, y_ratio 0.5623
 */
function arca_constancia_signature_config(string $tipo = 'constancia_alta'): array {
    return [
        'type'      => $tipo,
        'sign_page' => 0,       // Solo pÃ¡gina 1 (talÃ³n empleador)
        'side'      => 'arca_right', // Columna derecha: "Firma empleado y fecha de notificacion"
        'y_ratio'   => 0.5623,    // 56.23% desde arriba (16.70cm en A4) â€” ajuste fino
    ];
}

function normalize_doc_type_key(string $t): string {
    $dt = strtolower(trim($t));
    if ($dt === '') return '';
    if (strpos($dt, 'alta') !== false) return 'alta';
    if (strpos($dt, 'baja') !== false) return 'baja';
    if (strpos($dt, 'constancia') !== false) return 'constancia';
    return $dt;
}

function detect_doc_signature_config(string $pdfPath, string $docType = ''): array {
    $default = ['type' => 'generico', 'sign_page' => null, 'side' => 'right', 'y_ratio' => 0.87];

    // â”€â”€ Atajo: si ya sabemos que es Alta o Baja, usamos config fija sin leer el PDF â”€â”€
    $dtKey = normalize_doc_type_key($docType);
    if (in_array($dtKey, ['alta', 'baja', 'constancia'], true)) {
        $tipo = ($dtKey === 'baja') ? 'constancia_baja' : 'constancia_alta';
        return arca_constancia_signature_config($tipo);
    }

    if (!file_exists($pdfPath)) return $default;
    if (!function_exists('shell_exec')) return $default;

    $text = @shell_exec('pdftotext ' . escapeshellarg($pdfPath) . ' - 2>/dev/null') ?: '';
    if (!$text) return $default;

    $textLower = strtolower($text);

    // â”€â”€ Constancia del Trabajador (ARCA / AFIP) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    // DetecciÃ³n por contenido como fallback (cuando doc_type no estÃ¡ disponible)
    if (strpos($textLower, 'constancia del trabajador') !== false ||
        strpos($textLower, 'simplificacion registral') !== false ||
        strpos($textLower, 'simplificaciÃ³n registral') !== false) {

        $tipo = strpos($textLower, 'baja') !== false ? 'constancia_baja' : 'constancia_alta';
        return arca_constancia_signature_config($tipo);
    }

    // â”€â”€ Recibo de haberes â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    if (strpos($textLower, 'recibo de haberes') !== false ||
        strpos($textLower, 'recibo de sueldo') !== false) {

        // Detectar si firma del empleado estÃ¡ en columna izquierda o derecha
        $side = detect_signature_side_from_pdf($pdfPath);
        return [
            'type'      => 'recibo',
            'sign_page' => null,    // Aplica a todas las pÃ¡ginas (normalmente 1)
            'side'      => $side,
            'y_ratio'   => 0.87,
        ];
    }

    // â”€â”€ GenÃ©rico: detectar lado y firmar en todas las pÃ¡ginas â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    $side = detect_signature_side_from_pdf($pdfPath);
    return [
        'type'      => 'generico',
        'sign_page' => null,
        'side'      => $side,
        'y_ratio'   => 0.87,
    ];
}


function detect_signature_side_from_pdf(string $pdfPath): string {
    if (!file_exists($pdfPath)) return 'right';
    if (!function_exists('shell_exec')) return 'right';

    // pdftotext -layout preserva columnas con espacios
    $text = @shell_exec('pdftotext -layout ' . escapeshellarg($pdfPath) . ' - 2>/dev/null');
    if (!$text) {
        // Fallback sin -layout
        $text = @shell_exec('pdftotext ' . escapeshellarg($pdfPath) . ' - 2>/dev/null');
    }
    if (!$text) return 'right';

    $lines = explode("
", $text);
    foreach ($lines as $line) {
        $lineLower = strtolower($line);
        // Buscar "firma del empleado" (no "empleador")
        // Estrategia: encontrar posiciÃ³n de "empleado" que NO vaya seguido de "r"
        $posEmpleado = false;
        $offset = 0;
        while (($pos = strpos($lineLower, 'empleado', $offset)) !== false) {
            // Verificar que no sea "empleador"
            $nextChar = isset($lineLower[$pos + 8]) ? $lineLower[$pos + 8] : '';
            if ($nextChar !== 'r') {
                $posEmpleado = $pos;
                break;
            }
            $offset = $pos + 1;
        }
        if ($posEmpleado === false) continue;

        // Verificar que "firma" aparezca cerca antes (dentro de 30 chars)
        $before = substr($lineLower, max(0, $posEmpleado - 30), 30);
        if (strpos($before, 'firma') === false) continue;

        // Determinar lado: si la posiciÃ³n en la lÃ­nea estÃ¡ en la primera mitad
        $lineLen = strlen($line);
        if ($lineLen < 10) continue;
        $ratio = $posEmpleado / $lineLen;
        return ($ratio < 0.5) ? 'left' : 'right';
    }

    // Segunda pasada: buscar en lÃ­neas separadas "Firma" y luego "Empleado"
    for ($i = 0; $i < count($lines) - 2; $i++) {
        $l = strtolower($lines[$i]);
        if (strpos($l, 'firma') !== false) {
            // Buscar "empleado" en las siguientes 3 lÃ­neas
            for ($j = $i; $j < min($i+4, count($lines)); $j++) {
                $nl = strtolower($lines[$j]);
                $posEmp = strpos($nl, 'empleado');
                if ($posEmp !== false) {
                    $nextChar = isset($nl[$posEmp + 8]) ? $nl[$posEmp + 8] : '';
                    if ($nextChar !== 'r') {
                        $lineLen = strlen($lines[$j]);
                        if ($lineLen < 5) continue;
                        return ($posEmp / $lineLen < 0.5) ? 'left' : 'right';
                    }
                }
            }
        }
    }

    return 'right'; // default
}


function is_executable_python(): bool {
    // En muchos hostings (p.ej. Hostinger) shell_exec/exec estÃ¡n deshabilitadas.
    if (!function_exists('shell_exec')) return false;
    $out = @shell_exec('python3 --version 2>&1');
    return (bool)$out && stripos($out, 'python') !== false;
}

/**
 * Extrae texto legible de un PDF usando solo PHP puro (sin pdftotext ni python).
 * Descomprime los streams FlateDecode y extrae strings entre parÃ©ntesis.
 * Funciona con PDFs de ARCA/AFIP y la mayorÃ­a de generadores modernos.
 */
function extract_text_from_pdf_php(string $filePath): string {
    $raw = @file_get_contents($filePath);
    if (!$raw) return '';
    $allText = '';
    $offset = 0;
    while (($streamStart = strpos($raw, 'stream', $offset)) !== false) {
        $nlPos = strpos($raw, "\n", $streamStart);
        if ($nlPos === false) break;
        $endStream = strpos($raw, 'endstream', $nlPos);
        if ($endStream === false) break;
        $streamData = substr($raw, $nlPos + 1, $endStream - $nlPos - 1);
        $streamData = rtrim($streamData, "\r\n");
        $decoded = @zlib_decode($streamData);
        if ($decoded !== false && strlen($decoded) > 10) {
            // Extraer strings entre parÃ©ntesis (operandos de texto PDF)
            preg_match_all('/\(([^\)]{1,200})\)/', $decoded, $matches);
            foreach ($matches[1] as $s) {
                // Solo strings con caracteres legibles
                $clean = preg_replace('/[^\x20-\x7E\xC0-\xFF]/', ' ', $s);
                $clean = trim($clean);
                if (strlen($clean) >= 2) $allText .= ' ' . $clean;
            }
        }
        $offset = $endStream + 9;
    }
    return $allText;
}

function extract_cuil_from_text(string $text): ?string {
    // Buscar todos los patrones XX-XXXXXXXX-X
    if (preg_match_all('/(\d{2})-(\d{7,8})-(\d)/', $text, $matches, PREG_SET_ORDER)) {
        // Filtrar CUILs de empleados (prefijo 20,23,24,27) - excluir CUIT (30,33)
        foreach ($matches as $m) {
            $prefix = $m[1];
            if (in_array($prefix, ['20','23','24','27'])) {
                $cuil = $m[1] . $m[2] . $m[3];
                if (strlen($cuil) === 11) return $cuil;
            }
        }
    }
    // Fallback: buscar 11 dÃ­gitos que empiecen con 20,23,24,27
    $clean = preg_replace('/[\-\s]/', '', $text);
    if (preg_match('/\b((?:20|23|24|27)\d{9})\b/', $clean, $m)) {
        return $m[1];
    }
    return null;
}

function find_or_create_user_by_cuil(PDO $pdo, string $cuil, string $name, int $tenant_id, bool $hasCuil, bool $hasIsActive, bool $hasFirstLogin, int &$newUsers): int {
    // Buscar usuario existente
    if ($hasCuil) {
        $stmt = $pdo->prepare("SELECT id FROM users WHERE cuil = ? AND tenant_id = ?");
        $stmt->execute([$cuil, $tenant_id]);
    } else {
        $stmt = $pdo->prepare("SELECT id FROM users WHERE cuil_dni = ? AND tenant_id = ?");
        $stmt->execute([$cuil, $tenant_id]);
    }
    $user = $stmt->fetch();
    if ($user) return (int)$user['id'];

    // Crear usuario nuevo
    $dniFromCuil = '';
    if (preg_match('/^\d{11}$/', $cuil)) {
        $dniFromCuil = substr($cuil, 2, 8);
    }
    $login = $dniFromCuil ?: $cuil;
    $pass  = password_hash($login, PASSWORD_DEFAULT);

    $cols = ["name", "cuil_dni", "tenant_id", "role", "password", "position"];
    $vals = [$name ?: 'Empleado', $login, $tenant_id, 'empleado', $pass, "Importado"];
    if ($hasCuil) { $cols[] = "cuil"; $vals[] = $cuil; }
    if ($hasIsActive) { $cols[] = "is_active"; $vals[] = 1; }
    if ($hasFirstLogin) { $cols[] = "first_login"; $vals[] = 1; }

    $sql = "INSERT INTO users (" . implode(",", $cols) . ") VALUES (" . implode(",", array_fill(0, count($cols), "?")) . ")";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($vals);
    $newUsers++;
    return (int)$pdo->lastInsertId();
}



/**
 * Extrae el CUIT del EMPLEADOR desde el texto de un PDF.
 * Soporta: Constancias ARCA, recibos de haberes, telegramas.
 * Retorna string de 11 dÃ­gitos o '' si no encuentra.
 */
function extract_employer_cuit_from_pdf_text(string $text): string {
    // â”€â”€ Constancias ARCA: "Empleador: CUIT: 23-43084582-9"
    if (preg_match('/empleador[\s\S]{0,40}?CUIT\s*[:\-]?\s*(\d{2}-\d{7,8}-\d)/i', $text, $m)) {
        $c = preg_replace('/\D/', '', $m[1]);
        if (strlen($c) === 11) return $c;
    }
    // â”€â”€ Recibos y otros: lÃ­nea "CUIT Empleador" o "CUIT del empleador"
    if (preg_match('/CUIT\s+(?:del\s+)?[Ee]mpleador\s*[:\-]?\s*(\d{2}-\d{7,8}-\d)/i', $text, $m)) {
        $c = preg_replace('/\D/', '', $m[1]);
        if (strlen($c) === 11) return $c;
    }
    // â”€â”€ PatrÃ³n "CUIT: XX-XXXXXXXX-X" seguido de un nombre de empresa (no de empleado)
    // Buscamos el PRIMER CUIT que aparezca con prefijo 20,23,24,27,30,33,34
    // (30/33/34 son prefijos de empresas/jurÃ­dicas)
    if (preg_match_all('/(\d{2})-(\d{7,8})-(\d)/i', $text, $matches, PREG_SET_ORDER)) {
        foreach ($matches as $m) {
            if (in_array($m[1], ['30','33','34']) && strlen($m[1].$m[2].$m[3]) === 11) {
                return $m[1].$m[2].$m[3];
            }
        }
    }
    return '';
}

function extract_employee_data_from_pdf_text(string $text): array {
    $data = ['cuil' => null, 'name' => '', 'dni' => ''];
    $textLower = strtolower($text);
    $lines = preg_split('/\r?\n/', $text);

    // â”€â”€ 1. Detectar CUIL â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

    // PatrÃ³n explÃ­cito "CUIL: 20-39561856-4" (constancias ARCA, telegramas, etc.)
    if (preg_match('/C\.?U\.?I\.?L\.?\s*[:\-]?\s*(\d{2}-\d{7,8}-\d)/i', $text, $mc)) {
        $raw = preg_replace('/\D/', '', $mc[1]);
        if (strlen($raw) === 11 && in_array(substr($raw,0,2), ['20','23','24','27'])) {
            $data['cuil'] = $raw;
        }
    }
    // PatrÃ³n genÃ©rico XX-XXXXXXXX-X en cualquier parte del texto
    if (!$data['cuil'] && preg_match_all('/(\d{2})-(\d{7,8})-(\d)/', $text, $matches, PREG_SET_ORDER)) {
        foreach ($matches as $m) {
            if (in_array($m[1], ['20','23','24','27']) && strlen($m[1].$m[2].$m[3]) === 11) {
                $data['cuil'] = $m[1].$m[2].$m[3];
                break;
            }
        }
    }

    // â”€â”€ 2. Derivar DNI del CUIL â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    if ($data['cuil'] && strlen($data['cuil']) === 11) {
        $data['dni'] = substr($data['cuil'], 2, 8);
    }
    // DNI explÃ­cito en texto
    if (preg_match('/D\.?N\.?I\.?\s*[:\-]?\s*(\d{7,8})/i', $text, $m2)) {
        $data['dni'] = $m2[1];
    }

    // â”€â”€ 3. Detectar Nombre â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

    // PatrÃ³n constancia ARCA: "Apellido y nombre: TORRES AXEL MIGUEL"
    if (preg_match('/apellido\s+y\s+nombre\s*[:\-]\s*([A-Z][A-Z\s,\.]{3,60})/i', $text, $nm)) {
        $data['name'] = trim($nm[1]);
    }

    // PatrÃ³n telegrama/baja: "Apellido y Nombre del Trabajador: ..."
    if (!$data['name'] && preg_match('/apellido[\s\w]*trabajador\s*[:\-]\s*([A-Z][A-Z\s,\.]{3,60})/i', $text, $nm)) {
        $data['name'] = trim($nm[1]);
    }

    // PatrÃ³n recibo de haberes: nÃºmero de legajo + NOMBRE APELLIDO + CUIL en misma lÃ­nea
    if (!$data['name'] && $data['cuil']) {
        $cf = substr($data['cuil'],0,2).'-'.substr($data['cuil'],2,8).'-'.substr($data['cuil'],10,1);
        foreach ($lines as $i => $line) {
            if (strpos($line, $cf) !== false) {
                $afterCuil = trim(str_replace($cf, '', $line));
                if (strlen($afterCuil) > 4 && preg_match('/^[A-Z][A-Za-z\s,\.]{4,50}$/', $afterCuil)) {
                    $data['name'] = $afterCuil;
                    break;
                }
                $nextLine = isset($lines[$i+1]) ? trim($lines[$i+1]) : '';
                if (strlen($nextLine) > 4 && preg_match('/^[A-Z][A-Za-z\s,\.]{4,50}$/', $nextLine)) {
                    $data['name'] = $nextLine;
                    break;
                }
            }
            if (preg_match('/^\s*\d+\s+([A-Z][A-Za-z\s,\.]{4,50})\s+\d{2}-\d{7,8}-\d/', $line, $nm)) {
                $data['name'] = trim($nm[1]);
                break;
            }
        }
    }

    // â”€â”€ 4. Limpiar nombre â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    if ($data['name']) {
        // Cortar en el primer dato que no sea nombre (nÃºmero, fecha, etc.)
        $data['name'] = preg_replace('/\s+[0-9].*$/', '', $data['name']);
        $data['name'] = trim(preg_replace('/\s+/', ' ', $data['name']), " \t,.");
        // Limitar longitud razonable
        if (strlen($data['name']) > 60) $data['name'] = substr($data['name'], 0, 60);
    }

    return $data;
}

function process_pdf_fallback(string $tmpFile, string $tmpDir, PDO $pdo, int $tenant_id, string $period, string $docType, string $upload_dir, string $sigSide, bool $hasCuil, bool $hasIsActive, bool $hasFirstLogin, int $processed, int $skipped, int $newUsers, array $details): array {
    // Contar pÃ¡ginas con pdfinfo o Python
    $pageCount = 1;
    $out = @shell_exec("pdfinfo " . escapeshellarg($tmpFile) . " 2>/dev/null | grep '^Pages:'");
    if ($out && preg_match('/Pages:\s*(\d+)/', $out, $m)) {
        $pageCount = (int)$m[1];
    }

    if ($pageCount <= 1) {
        // PDF de una sola pÃ¡gina: extraer CUIL con pdftotext
        $textOut = @shell_exec("pdftotext " . escapeshellarg($tmpFile) . " - 2>/dev/null");
        $cuil = extract_cuil_from_text($textOut ?: '');

        if ($cuil) {
            $userId = find_or_create_user_by_cuil($pdo, $cuil, '', $tenant_id, $hasCuil, $hasIsActive, $hasFirstLogin, $newUsers);
            $newName = $cuil . '_' . time() . '.pdf';
            copy($tmpFile, $upload_dir . $newName);
            $stmt = $pdo->prepare("INSERT INTO documents (user_id, tenant_id, period, type, status, file_path, signature_side) VALUES (?, ?, ?, ?, 'pendiente', ?, ?)");
            $stmt->execute([$userId, $tenant_id, $period, $docType, $newName, $sigSide]);
            $processed++;
            $details[] = ['page' => 1, 'cuil' => $cuil];
        } else {
            $skipped++;
            $details[] = ['page' => 1, 'cuil' => null, 'error' => 'CUIL no encontrado'];
        }
    } else {
        // Multi-pÃ¡gina: separar con pdfseparate (poppler-utils) o qpdf
        $hasPdfSep = (bool)@shell_exec("which pdfseparate 2>/dev/null");
        $hasQpdf   = (bool)@shell_exec("which qpdf 2>/dev/null");

        for ($pg = 1; $pg <= $pageCount; $pg++) {
            $singleFile = $tmpDir . "/page_$pg.pdf";

            if ($hasQpdf) {
                @shell_exec("qpdf " . escapeshellarg($tmpFile) . " --pages . $pg -- " . escapeshellarg($singleFile) . " 2>/dev/null");
            } elseif ($hasPdfSep) {
                @shell_exec("pdfseparate -f $pg -l $pg " . escapeshellarg($tmpFile) . " " . escapeshellarg($singleFile) . " 2>/dev/null");
            }

            if (!file_exists($singleFile)) {
                $skipped++;
                $details[] = ['page' => $pg, 'cuil' => null, 'error' => 'No se pudo extraer la pÃ¡gina'];
                continue;
            }

            $textOut = @shell_exec("pdftotext " . escapeshellarg($singleFile) . " - 2>/dev/null");
            $cuil = extract_cuil_from_text($textOut ?: '');

            if ($cuil) {
                $userId = find_or_create_user_by_cuil($pdo, $cuil, '', $tenant_id, $hasCuil, $hasIsActive, $hasFirstLogin, $newUsers);
                $newName = $cuil . '_' . time() . '_' . ($pg - 1) . '.pdf';
                copy($singleFile, $upload_dir . $newName);
                $stmt = $pdo->prepare("INSERT INTO documents (user_id, tenant_id, period, type, status, file_path, signature_side) VALUES (?, ?, ?, ?, 'pendiente', ?, ?)");
                $stmt->execute([$userId, $tenant_id, $period, $docType, $newName, $sigSide]);
                $processed++;
                $details[] = ['page' => $pg, 'cuil' => $cuil];
            } else {
                $skipped++;
                $details[] = ['page' => $pg, 'cuil' => null, 'error' => 'CUIL no encontrado en esta pÃ¡gina'];
            }
        }
    }

    return ['processed' => $processed, 'skipped' => $skipped, 'new_users' => $newUsers, 'details' => $details];
}

switch ($action) {
    case 'login':
        $input = json_decode(file_get_contents('php://input'), true);
        try {
            $dni = $input['dni'] ?? '';
            $pass = $input['password'] ?? '';
            $stmt = $pdo->prepare("SELECT u.*, t.name as tenant_name FROM users u LEFT JOIN tenants t ON u.tenant_id = t.id WHERE u.cuil_dni = ? LIMIT 1");
            $stmt->execute([$dni]);
            $user = $stmt->fetch();
            // ValidaciÃ³n compatible:
            // - Si la contraseÃ±a estÃ¡ hasheada: password_verify
            // - Si por algÃºn motivo quedÃ³ en texto plano: comparaciÃ³n directa
            $isValid = false;
            $usedTempPassword = false;
            if ($user) {
                $stored = (string)($user['password'] ?? '');
                if ($stored !== '') {
                    $looksHashed = (strpos($stored, '$2y$') === 0) || (strpos($stored, '$argon2') === 0) || (strpos($stored, '$2a$') === 0);
                    $isValid = $looksHashed ? password_verify($pass, $stored) : hash_equals($stored, $pass);
                }

                // Si la contraseÃ±a normal NO matcheÃ³, intentar con contraseÃ±a temporal
                if (!$isValid && $user) {
                    try {
                        ensure_password_resets_table($pdo);
                        ensure_password_resets_temp_col($pdo);
                        $stmtTmp = $pdo->prepare("SELECT id, temp_password_hash, expires_at FROM password_resets WHERE user_id = ? AND used_at IS NULL AND temp_password_hash IS NOT NULL AND expires_at > NOW() ORDER BY created_at DESC LIMIT 1");
                        $stmtTmp->execute([(int)$user['id']]);
                        $tmpRow = $stmtTmp->fetch(PDO::FETCH_ASSOC);
                        if ($tmpRow && password_verify($pass, $tmpRow['temp_password_hash'])) {
                            $isValid = true;
                            $usedTempPassword = true;
                            // Marcar como usada
                            $pdo->prepare("UPDATE password_resets SET used_at = NOW() WHERE id = ?")->execute([(int)$tmpRow['id']]);
                            // Forzar cambio de contraseÃ±a (como primer login)
                            $pdo->prepare("UPDATE users SET first_login = 1 WHERE id = ?")->execute([(int)$user['id']]);
                            $user['first_login'] = 1;
                        }
                    } catch (Throwable $e) {
                        // Si la tabla no existe aÃºn, ignorar
                    }
                }
            }
            if (!$user || !$isValid) {
                json_err('DNI o contraseÃ±a incorrectos');
            }
            // Bloqueo por baja (si la columna existe)
            if ($HAS_USERS_IS_ACTIVE && $user['role'] !== 'superadmin' && isset($user['is_active']) && (int)$user['is_active'] === 0) {
                json_err('Tu cuenta estÃ¡ desactivada. ContactÃ¡ a RRHH.');
            }
            if (!empty($user['tenant_id']) && $HAS_TENANTS_IS_ACTIVE && $user['role'] !== 'superadmin') {
                if (!tenant_is_active($pdo, $user['tenant_id'])) {
                    json_err('La empresa estÃ¡ desactivada. ContactÃ¡ al administrador.');
                }
            }

            // Importante (compatibilidad con el front):
            // El bundle del front enruta al panel de empresa SOLO si role === 'admin'.
            // Por eso:
            // - Si en la BD existe role 'rrhh', devolvemos role 'admin' y ademÃ¡s agregamos effective_role='rrhh'.
            // - Si en la BD RRHH quedÃ³ como 'admin' con tenant_id, mantenemos role 'admin' y agregamos effective_role='rrhh'.
            // AsÃ­ el sistema funciona sin â€œcaerâ€ al modo empleado.
            $rawRole = strtolower((string)($user['role'] ?? ''));
            $effective = $rawRole;
            if ($rawRole === 'rrhh') {
                $user['role'] = 'admin';
                $effective = 'rrhh';
            } elseif ($rawRole === 'admin' && !empty($user['tenant_id'])) {
                $effective = 'rrhh';
            }
            $user['effective_role'] = $effective;

            unset($user['password']);
            json_ok(['user' => $user]);
        } catch (PDOException $e) { echo json_encode(['ok' => false, 'message' => 'Error DB: ' . $e->getMessage()]); }
        break;

    // ----- SuperAdmin: Empresas (Tenants) -----
    case 'get_tenants':
        try {
            $cuitCol = $HAS_TENANTS_CUIT ? ', cuit' : ", '' as cuit";
            if ($HAS_TENANTS_IS_ACTIVE) {
                $stmt = $pdo->query("SELECT id, name, is_active, created_at{$cuitCol} FROM tenants ORDER BY name ASC");
            } else {
                $stmt = $pdo->query("SELECT id, name, 1 as is_active, created_at{$cuitCol} FROM tenants ORDER BY name ASC");
            }
            json_ok(['data' => $stmt->fetchAll()]);
        } catch (PDOException $e) {
            json_err('Error DB: ' . $e->getMessage());
        }

        break;
    case 'create_tenant':
        $input = json_decode(file_get_contents('php://input'), true);
        $name = trim($input['name'] ?? '');
        $cuit = preg_replace('/[^0-9]/', '', trim($input['cuit'] ?? ''));
        if ($name === '') json_err('Nombre de empresa requerido');
        // Validar CUIT si se enviÃ³ (11 dÃ­gitos)
        if ($cuit !== '' && strlen($cuit) !== 11) json_err('El CUIT debe tener 11 dÃ­gitos (sin guiones).');
        try {
            if ($HAS_TENANTS_CUIT) {
                $cuitVal = $cuit !== '' ? $cuit : null;
                if ($HAS_TENANTS_IS_ACTIVE) {
                    $stmt = $pdo->prepare("INSERT INTO tenants (name, cuit, is_active) VALUES (?, ?, TRUE)");
                    $stmt->execute([$name, $cuitVal]);
                } else {
                    $stmt = $pdo->prepare("INSERT INTO tenants (name, cuit) VALUES (?, ?)");
                    $stmt->execute([$name, $cuitVal]);
                }
            } else {
                if ($HAS_TENANTS_IS_ACTIVE) {
                    $stmt = $pdo->prepare("INSERT INTO tenants (name, is_active) VALUES (?, TRUE)");
                    $stmt->execute([$name]);
                } else {
                    $stmt = $pdo->prepare("INSERT INTO tenants (name) VALUES (?)");
                    $stmt->execute([$name]);
                }
            }
            json_ok(['id' => $pdo->lastInsertId()]);
        } catch (PDOException $e) {
            json_err('Error DB: ' . $e->getMessage());
        }

        break;
    case 'update_tenant':
        $input = json_decode(file_get_contents('php://input'), true);
        $tenant_id = (int)($input['tenant_id'] ?? 0);
        $name = trim($input['name'] ?? '');
        $cuit = preg_replace('/[^0-9]/', '', trim($input['cuit'] ?? ''));
        if (!$tenant_id) json_err('tenant_id invÃ¡lido');
        if ($name === '') json_err('Nombre requerido');
        if ($cuit !== '' && strlen($cuit) !== 11) json_err('El CUIT debe tener 11 dÃ­gitos (sin guiones).');
        try {
            if ($HAS_TENANTS_CUIT) {
                $cuitVal = $cuit !== '' ? $cuit : null;
                $stmt = $pdo->prepare("UPDATE tenants SET name = ?, cuit = ? WHERE id = ?");
                $stmt->execute([$name, $cuitVal, $tenant_id]);
            } else {
                $stmt = $pdo->prepare("UPDATE tenants SET name = ? WHERE id = ?");
                $stmt->execute([$name, $tenant_id]);
            }
            json_ok();
        } catch (PDOException $e) {
            json_err('Error DB: ' . $e->getMessage());
        }

        break;
    case 'set_tenant_active':
        if (!$HAS_TENANTS_IS_ACTIVE) {
            json_err("Falta la columna tenants.is_active. EjecutÃ¡ el ALTER TABLE indicado en el instructivo.");
        }
        $input = json_decode(file_get_contents('php://input'), true);
        $tenant_id = (int)($input['tenant_id'] ?? 0);
        $active = (int)($input['is_active'] ?? 1);
        if (!$tenant_id) json_err('tenant_id invÃ¡lido');
        try {
            $stmt = $pdo->prepare("UPDATE tenants SET is_active = ? WHERE id = ?");
            $stmt->execute([$active ? 1 : 0, $tenant_id]);
            json_ok();
        } catch (PDOException $e) {
            json_err('Error DB: ' . $e->getMessage());
        }

    // ----- SuperAdmin: Usuarios RRHH -----
        break;
    case 'get_rrhh_users':
        try {
            $sql = "SELECT u.id, u.name, u.cuil_dni, u.email, u.tenant_id, t.name as tenant_name";
            if ($HAS_USERS_IS_ACTIVE) $sql .= ", u.is_active";
            else $sql .= ", 1 as is_active";
            $sql .= " FROM users u LEFT JOIN tenants t ON u.tenant_id = t.id WHERE u.tenant_id IS NOT NULL AND u.role IN ('rrhh','admin') ORDER BY u.name ASC";
            $stmt = $pdo->query($sql);
            json_ok(['data' => $stmt->fetchAll()]);
        } catch (PDOException $e) {
            json_err('Error DB: ' . $e->getMessage());
        }

        break;
    case 'create_rrhh_user':
        $input = json_decode(file_get_contents('php://input'), true);
        $tenant_id = (int)($input['tenant_id'] ?? 0);
        $name = trim($input['name'] ?? '');
        $dni = trim($input['dni'] ?? '');
        $email = trim($input['email'] ?? '');
        $cuil = trim($input['cuil'] ?? '');  // opcional: CUIL del usuario RRHH
        if (!$tenant_id || !tenant_exists($pdo, $tenant_id)) json_err('Empresa invÃ¡lida');
        if ($name === '' || $dni === '' || $email === '') json_err('Nombre, DNI y Email requeridos');
        // Verificar que no exista otro usuario con el mismo DNI
        try {
            $chk = $pdo->prepare("SELECT id, role FROM users WHERE cuil_dni = ? LIMIT 1");
            $chk->execute([$dni]);
            $existing = $chk->fetch();
            if ($existing) {
                json_err('Ya existe un usuario con DNI ' . $dni . ' (rol: ' . $existing['role'] . '). UsÃ¡ otro DNI.');
            }
        } catch (Exception $e) {
            // Si falla la verificaciÃ³n, continuar con el INSERT que fallarÃ¡ por unique constraint
        }
        try {
            // Password temporal: se envÃ­a por email y se fuerza cambio en el primer login.
            $tempPassPlain = generate_temp_password(12);
            $pass = password_hash($tempPassPlain, PASSWORD_DEFAULT);

            if ($HAS_USERS_IS_ACTIVE) {
                $stmt = $pdo->prepare("INSERT INTO users (name, cuil_dni, cuil, email, password, role, tenant_id, first_login, is_active) VALUES (?,?,?,?,?, 'admin', ?, 1, 1)");
                $stmt->execute([$name, $dni, $cuil ?: $dni, $email, $pass, $tenant_id]);
            } else {
                $stmt = $pdo->prepare("INSERT INTO users (name, cuil_dni, cuil, email, password, role, tenant_id, first_login) VALUES (?,?,?,?,?, 'admin', ?, 1)");
                $stmt->execute([$name, $dni, $cuil ?: $dni, $email, $pass, $tenant_id]);
            }

            $loginUrl = (isset($_SERVER['HTTPS']) ? 'https://' : 'http://') . ($_SERVER['HTTP_HOST'] ?? 'recibosplus.com') . '/';
            // Obtener nombre de la empresa para el email
            $stmtTn = $pdo->prepare("SELECT name FROM tenants WHERE id = ? LIMIT 1");
            $stmtTn->execute([$tenant_id]);
            $tenantName = ($stmtTn->fetchColumn()) ?: 'Tu empresa';

            $subject = "La empresa {$tenantName} te generÃ³ acceso a RecibosPlus";
            $bodyText = "Hola {$name},\n\nLa empresa {$tenantName} te creÃ³ un usuario de RRHH en RecibosPlus.\n\nDNI: {$dni}\nContraseÃ±a temporal: {$tempPassPlain}\n\nIngresÃ¡ aquÃ­: {$loginUrl}\n\nPor seguridad, el sistema te pedirÃ¡ cambiar la contraseÃ±a al iniciar sesiÃ³n.\n\nSaludos.\n";
            $bodyHtml = "<p>Hola <b>" . htmlspecialchars($name) . "</b>,</p>"
                      . "<p>La empresa <b>" . htmlspecialchars($tenantName) . "</b> te creÃ³ un usuario de RRHH en RecibosPlus.</p>"
                      . "<p><b>DNI:</b> " . htmlspecialchars($dni) . "<br>"
                      . "<b>ContraseÃ±a temporal:</b> " . htmlspecialchars($tempPassPlain) . "</p>"
                      . "<p>IngresÃ¡ aquÃ­: <a href=\"{$loginUrl}\">{$loginUrl}</a></p>"
                      . "<p><i>Por seguridad, el sistema te pedirÃ¡ cambiar la contraseÃ±a al iniciar sesiÃ³n.</i></p>";
            $emailOk = send_mail_safe($email, $subject, $bodyText, $bodyHtml);

            json_ok([
                'message' => $emailOk 
                    ? 'Usuario RRHH creado. Se enviÃ³ un email con el acceso.' 
                    : 'Usuario RRHH creado, pero NO se pudo enviar el email. VerificÃ¡ la configuraciÃ³n SMTP en mail-config.php. ContraseÃ±a temporal: ' . $tempPassPlain,
                'email_sent' => $emailOk,
                'mail_error' => $emailOk ? null : ($GLOBALS['SMTP_LAST_ERROR'] ?? null),
                'temp_password' => $emailOk ? null : $tempPassPlain
            ]);
        } catch (Exception $e) {
            if ($pdo->inTransaction()) {
                try { $pdo->rollBack(); } catch (Exception $__) {}
            }
            json_err('Error: ' . $e->getMessage());
        }
        break;


    case 'update_user':
        $input = json_decode(file_get_contents('php://input'), true);
        $user_id = (int)($input['user_id'] ?? 0);
        if (!$user_id) json_err('user_id invalido');

        // Obtener datos actuales para detectar cambios
        $stmtOld = $pdo->prepare("SELECT name, email, legajo, position, entry_date, cuil_dni, cuil, tenant_id FROM users WHERE id = ? LIMIT 1");
        $stmtOld->execute([$user_id]);
        $oldUser = $stmtOld->fetch(PDO::FETCH_ASSOC);
        if (!$oldUser) json_err('Usuario no encontrado');

        $fields = [];
        $values = [];
        foreach (['name','email','legajo','position','entry_date','tenant_id','cuil_dni','cuil'] as $f) {
            if (array_key_exists($f, $input)) {
                $fields[] = "$f = ?";
                $values[] = $input[$f];
            }
        }

        // Si cambia el email: nueva contrasena temporal y forzar primer login
        $emailChanged = array_key_exists('email', $input)
            && trim((string)$input['email']) !== ''
            && trim((string)$input['email']) !== trim((string)($oldUser['email'] ?? ''));
        $newPasswordPlain = null;
        if ($emailChanged) {
            $newPasswordPlain = generate_temp_password(12);
            $fields[] = "password = ?";
            $values[] = password_hash($newPasswordPlain, PASSWORD_DEFAULT);
            $fields[] = "first_login = ?";
            $values[] = 1;
        }

        if (empty($fields)) json_err('Nada para actualizar');
        $values[] = $user_id;
        try {
            $sql = "UPDATE users SET " . implode(', ', $fields) . " WHERE id = ?";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($values);
        } catch (PDOException $e) {
            json_err('Error DB: ' . $e->getMessage());
        }

        // Obtener nombre de empresa
        $tidMail = (int)($input['tenant_id'] ?? $oldUser['tenant_id'] ?? 0);
        $tnMail = 'Tu empresa';
        if ($tidMail) {
            $stmtTnm = $pdo->prepare("SELECT name FROM tenants WHERE id = ? LIMIT 1");
            $stmtTnm->execute([$tidMail]);
            $tnMail = ($stmtTnm->fetchColumn()) ?: 'Tu empresa';
        }
        $loginUrlUpd = (isset($_SERVER['HTTPS']) ? 'https://' : 'http://') . ($_SERVER['HTTP_HOST'] ?? 'recibosplus.com') . '/';

        if ($emailChanged && $newPasswordPlain && !empty($input['email'])) {
            // Mail al nuevo email con nueva contrasena
            $newAddr = trim($input['email']);
            $empNm   = $input['name'] ?? $oldUser['name'] ?? 'Empleado';
            $empDniM = $oldUser['cuil_dni'] ?? '';
            $subjUpd = "Tu acceso a RecibosPlus fue actualizado";
            $bodyTUpd = "Hola {$empNm},

Tu email en RecibosPlus fue actualizado por {$tnMail}.

DNI: {$empDniM}
Contrasena temporal: {$newPasswordPlain}

Ingresa aqui: {$loginUrlUpd}

Deberas cambiar la contrasena al iniciar sesion.

Saludos.";
            $bodyHUpd = "<p>Hola <b>" . htmlspecialchars($empNm) . "</b>,</p>"
                      . "<p>Tu email en <b>RecibosPlus</b> fue actualizado por <b>" . htmlspecialchars($tnMail) . "</b>.</p>"
                      . "<p><b>DNI:</b> " . htmlspecialchars($empDniM) . "<br>"
                      . "<b>Contrasena temporal:</b> <code>" . htmlspecialchars($newPasswordPlain) . "</code></p>"
                      . "<p><a href='{$loginUrlUpd}'>Ingresar a RecibosPlus</a></p>"
                      . "<p><i>Deberas cambiar la contrasena al iniciar sesion.</i></p>";
            send_mail_safe($newAddr, $subjUpd, $bodyTUpd, $bodyHUpd);
        } else {
            // Notificar cambios al email actual
            $emailNotify = $input['email'] ?? $oldUser['email'] ?? '';
            if ($emailNotify) {
                $labels = ['name'=>'Nombre','legajo'=>'Legajo','position'=>'Cargo','entry_date'=>'Fecha ingreso','cuil_dni'=>'DNI','cuil'=>'CUIL'];
                $changed = [];
                foreach ($labels as $fk => $fl) {
                    if (array_key_exists($fk, $input) && trim((string)$input[$fk]) !== trim((string)($oldUser[$fk] ?? ''))) {
                        $changed[$fl] = trim((string)$input[$fk]);
                    }
                }
                if (!empty($changed)) {
                    $empNm2 = $input['name'] ?? $oldUser['name'] ?? 'Empleado';
                    $listT = ''; $listH = '<ul>';
                    foreach ($changed as $lbl => $val) {
                        $listT .= "  - {$lbl}: {$val}
";
                        $listH .= '<li><b>' . htmlspecialchars($lbl) . ':</b> ' . htmlspecialchars($val) . '</li>';
                    }
                    $listH .= '</ul>';
                    $subjChg = "Actualizacion de tus datos en RecibosPlus";
                    $bodyTChg = "Hola {$empNm2},

La empresa {$tnMail} actualizo los siguientes datos:

{$listT}
Fecha: " . date('d/m/Y H:i') . "

Si no reconoces este cambio, contacta a tu empresa.

Saludos.";
                    $bodyHChg = "<p>Hola <b>" . htmlspecialchars($empNm2) . "</b>,</p>"
                              . "<p>La empresa <b>" . htmlspecialchars($tnMail) . "</b> actualizo tus datos:</p>"
                              . $listH
                              . "<p><small>Fecha: " . date('d/m/Y H:i') . "</small></p>"
                              . "<p><i>Si no reconoces este cambio, contacta a tu empresa.</i></p>";
                    send_mail_safe($emailNotify, $subjChg, $bodyTChg, $bodyHChg);
                }
            }
        }

        json_ok(['message' => 'Datos actualizados correctamente.']);
        break;
    case 'set_user_active':
        if (!$HAS_USERS_IS_ACTIVE) {
            json_err("Falta la columna users.is_active. EjecutÃ¡ el ALTER TABLE indicado en el instructivo.");
        }
        $input = json_decode(file_get_contents('php://input'), true);
        $user_id = (int)($input['user_id'] ?? 0);
        $active = (int)($input['is_active'] ?? 1);
        if (!$user_id) json_err('user_id invÃ¡lido');
        try {
            $stmt = $pdo->prepare("UPDATE users SET is_active = ? WHERE id = ?");
            $stmt->execute([$active ? 1 : 0, $user_id]);
            json_ok();
        } catch (PDOException $e) {
            json_err('Error DB: ' . $e->getMessage());
        }

        break;
    case 'add_employee':
        $input = json_decode(file_get_contents('php://input'), true);
        $tenant_id = (int)($input['tenant_id'] ?? 0);
        $name = trim($input['name'] ?? '');
        // Login del empleado: DNI
        $dni = preg_replace('/\D+/', '', (string)($input['dni'] ?? ''));
        // CUIL separado (obligatorio en alta manual)
        $cuil = preg_replace('/\D+/', '', (string)($input['cuil'] ?? ''));
        $email = trim($input['email'] ?? '');
        $legajo = trim($input['legajo'] ?? '');
        $position = trim($input['position'] ?? '');
        $entry_date = trim((string)($input['entry_date'] ?? ($input['entryDate'] ?? '')));
        if (!$tenant_id || !tenant_exists($pdo, $tenant_id)) json_err('Empresa invÃ¡lida');
        if ($name === '' || $dni === '' || $cuil === '' || $email === '') json_err('Nombre, DNI, CUIL y Email requeridos');

        // Si falta la columna cuil e hicimos deploy sobre una DB vieja, intentamos agregarla.
        if (!$HAS_USERS_CUIL) {
            try {
                $pdo->exec("ALTER TABLE users ADD COLUMN cuil VARCHAR(20) NULL AFTER cuil_dni");
                $HAS_USERS_CUIL = true;
            } catch (Exception $e) {
                // Si no se puede migrar, no frenamos el alta: guardamos el CUIL dentro de position.
                $HAS_USERS_CUIL = false;
                // Keep position empty if not provided; do not force labels.
                if ($position === '') $position = '';
                $position .= ' (CUIL: ' . $cuil . ')';
            }
        }

        // Si no se informÃ³ categorÃ­a/puesto, no asumir Vendedor B u otro.
        // Keep it empty/null so the UI can show it blank.
        if (trim((string)$position) === '') {
            $position = null;
        }

        try {
            // Para que el alta no quede "a medias": si falla el email, revertimos el INSERT.
            if ($pdo->inTransaction()) {
                // No deberÃ­a pasar, pero por las dudas no anidamos transacciones
                $pdo->rollBack();
            }
            $pdo->beginTransaction();
            $tempPassPlain = generate_temp_password(12);
            $pass = password_hash($tempPassPlain, PASSWORD_DEFAULT);

            // Compatibilidad de rol segÃºn DB: 'empleado' (setup actual) o 'employee' (versiones viejas)
            $roleValue = 'empleado';

            $sqlBaseCols = "name, cuil_dni" . ($HAS_USERS_CUIL ? ", cuil" : "") . ", email, password, role, tenant_id, legajo, position, entry_date, first_login";
            $sqlBaseVals = "? , ?" . ($HAS_USERS_CUIL ? ", ?" : "") . ", ?, ?, ?, ?, ?, ?, ?, 1";

            if ($HAS_USERS_IS_ACTIVE) {
                $sql = "INSERT INTO users ($sqlBaseCols, is_active) VALUES ($sqlBaseVals, 1)";
            } else {
                $sql = "INSERT INTO users ($sqlBaseCols) VALUES ($sqlBaseVals)";
            }

            $params = [$name, $dni];
            if ($HAS_USERS_CUIL) $params[] = $cuil;
            $params = array_merge($params, [$email, $pass, $roleValue, $tenant_id, ($legajo !== '' ? $legajo : null), $position, ($entry_date !== '' ? $entry_date : null)]);

            try {
                $stmt = $pdo->prepare($sql);
                $stmt->execute($params);
            } catch (PDOException $e) {
                // Si la DB tiene enum en inglÃ©s, reintenta con 'employee'
                if (stripos($e->getMessage(), 'Data truncated') !== false || stripos($e->getMessage(), 'Incorrect') !== false) {
                    $roleValue = 'employee';
                    $params[($HAS_USERS_CUIL ? 5 : 4)] = $roleValue; // posiciÃ³n del rol en params
                    $stmt = $pdo->prepare($sql);
                    $stmt->execute($params);
                } else {
                    throw $e;
                }
            }

            $loginUrl = (isset($_SERVER['HTTPS']) ? 'https://' : 'http://') . ($_SERVER['HTTP_HOST'] ?? 'recibosplus.com') . '/';
            // Obtener nombre de la empresa para el email
            $stmtTn = $pdo->prepare("SELECT name FROM tenants WHERE id = ? LIMIT 1");
            $stmtTn->execute([$tenant_id]);
            $tenantName = ($stmtTn->fetchColumn()) ?: 'Tu empresa';

            $subject = "La empresa {$tenantName} te generÃ³ una cuenta en RecibosPlus";
            $bodyText = "Hola {$name},\n\nLa empresa {$tenantName} te creÃ³ un usuario en RecibosPlus.\n\nDNI: {$dni}\nContraseÃ±a temporal: {$tempPassPlain}\n\nIngresÃ¡ aquÃ­: {$loginUrl}\n\nPor seguridad, el sistema te pedirÃ¡ cambiar la contraseÃ±a al iniciar sesiÃ³n.\n\nSaludos.\n";
            $bodyHtml = "<p>Hola <b>" . htmlspecialchars($name) . "</b>,</p>"
                      . "<p>La empresa <b>" . htmlspecialchars($tenantName) . "</b> te generÃ³ una cuenta en RecibosPlus.</p>"
                      . "<p><b>DNI:</b> " . htmlspecialchars($dni) . "<br>"
                      . "<b>CUIL:</b> " . htmlspecialchars($cuil) . "<br>"
                      . "<b>ContraseÃ±a temporal:</b> " . htmlspecialchars($tempPassPlain) . "</p>"
                      . "<p>IngresÃ¡ aquÃ­: <a href=\"{$loginUrl}\">{$loginUrl}</a></p>"
                      . "<p><i>Por seguridad, el sistema te pedirÃ¡ cambiar la contraseÃ±a al iniciar sesiÃ³n.</i></p>";
            $emailOk = send_mail_safe($email, $subject, $bodyText, $bodyHtml);

            log_mail_attempt('add_employee', [
                'tenant_id' => $tenant_id,
                'to' => mask_email($email),
                'ok' => (bool)$emailOk,
                'smtp_error' => $emailOk ? null : ($GLOBALS['SMTP_LAST_ERROR'] ?? null),
            ]);

            if (!$emailOk) {
                // Revertir alta: evitamos usuarios sin credenciales enviadas
                $pdo->rollBack();
                json_err('No se pudo enviar el email (SMTP). No se creÃ³ el empleado. Error: ' . ($GLOBALS['SMTP_LAST_ERROR'] ?? 'desconocido'));
            }

            $pdo->commit();
            json_ok([
                'message' => 'Empleado creado. Se enviÃ³ un email con el acceso.',
                'email_sent' => true
            ]);
        } catch (Exception $e) { json_err('Error: '.$e->getMessage()); }
        break;


    case 'bulk_import_employees':
        // ImportaciÃ³n masiva de empleados (desde Excel/CSV parseado en el navegador)
        $input = json_decode(file_get_contents('php://input'), true) ?: [];

        $actor_id = (int)($input['actor_id'] ?? ($input['user_id'] ?? 0));
        $tenant_id = (int)($input['tenant_id'] ?? 0);
        $send_emails = !empty($input['send_emails']);
        $reset_password = !empty($input['reset_password']);
        $rows = $input['employees'] ?? [];
        if (!is_array($rows)) $rows = [];

        if (!$actor_id) json_err('actor_id requerido');
        if (!$tenant_id || !tenant_exists($pdo, $tenant_id)) json_err('Empresa invÃ¡lida');
        if ($HAS_TENANTS_IS_ACTIVE && !tenant_is_active($pdo, $tenant_id)) json_err('La empresa estÃ¡ desactivada.');

        // Validar permisos del actor (RRHH o SuperAdmin)
        $stmt = $pdo->prepare("SELECT id, role, tenant_id FROM users WHERE id = ? LIMIT 1");
        $stmt->execute([$actor_id]);
        $actor = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$actor) json_err('Usuario invÃ¡lido');
        $actorRole = strtolower((string)($actor['role'] ?? ''));
        if (!in_array($actorRole, ['admin','rrhh','superadmin'], true)) json_err('Sin permisos');
        if ($actorRole !== 'superadmin' && (int)($actor['tenant_id'] ?? 0) !== $tenant_id) {
            json_err('Sin permisos para esta empresa');
        }

        // Asegurar columna CUIL (si es posible)
        if (!$HAS_USERS_CUIL) {
            try {
                $pdo->exec("ALTER TABLE users ADD COLUMN cuil VARCHAR(20) NULL AFTER cuil_dni");
                $HAS_USERS_CUIL = true;
            } catch (Throwable $e) {
                $HAS_USERS_CUIL = false;
            }
        }

        $created = 0;
        $updated = 0;
        $skipped = 0;
        $errors = 0;
        $emails = 0;
        $details = [];

        // Cache de DNI procesados en este lote para evitar duplicados
        $seen = [];

        foreach ($rows as $i => $r) {
            if (!is_array($r)) {
                $errors++;
                $details[] = ['row' => $i+1, 'status' => 'error', 'message' => 'Fila invÃ¡lida'];
                continue;
            }

            $legajo = trim((string)($r['legajo'] ?? ''));
            $name = trim((string)($r['name'] ?? ($r['nombre'] ?? '')));
            $dni = normalize_dni((string)($r['dni'] ?? ''));
            $cuil = preg_replace('/\D+/', '', (string)($r['cuil'] ?? ''));
            $email = trim((string)($r['email'] ?? ($r['mail'] ?? '')));
            $position = trim((string)($r['position'] ?? ($r['puesto'] ?? '')));
            $entry_date = trim((string)($r['entry_date'] ?? ($r['fecha_ingreso'] ?? ($r['fecha de ingreso'] ?? ''))));

            if ($legajo === '' || $name === '' || $dni === '' || $cuil === '' || $email === '') {
                $errors++;
                $details[] = ['row' => $i+1, 'dni' => $dni, 'status' => 'error', 'message' => 'Faltan campos requeridos (legajo, nombre, dni, cuil, mail)'];
                continue;
            }

            if (isset($seen[$dni])) {
                $skipped++;
                $details[] = ['row' => $i+1, 'dni' => $dni, 'status' => 'skipped', 'message' => 'DNI duplicado dentro del archivo'];
                continue;
            }
            $seen[$dni] = true;

            try {
                // Buscar usuario por DNI
                $stmt = $pdo->prepare("SELECT id, tenant_id, role FROM users WHERE cuil_dni = ? LIMIT 1");
                $stmt->execute([$dni]);
                $existing = $stmt->fetch(PDO::FETCH_ASSOC);

                if ($existing && (int)$existing['tenant_id'] !== $tenant_id) {
                    $skipped++;
                    $details[] = ['row' => $i+1, 'dni' => $dni, 'status' => 'skipped', 'message' => 'El DNI ya existe en otra empresa'];
                    continue;
                }

                if ($existing && !in_array(strtolower((string)$existing['role']), ['empleado','employee'], true)) {
                    $skipped++;
                    $details[] = ['row' => $i+1, 'dni' => $dni, 'status' => 'skipped', 'message' => 'El DNI pertenece a un usuario no-empleado'];
                    continue;
                }

                $tempPassPlain = null;
                $shouldEmail = false;

                if (!$existing) {
                    // Crear
                    $tempPassPlain = generate_temp_password(12);
                    $passHash = password_hash($tempPassPlain, PASSWORD_DEFAULT);

                    $roleValue = 'empleado';
                    $cols = ['name','cuil_dni'];
                    $vals = [$name, $dni];

                    if ($HAS_USERS_CUIL) { $cols[] = 'cuil'; $vals[] = $cuil; }
                    $cols = array_merge($cols, ['email','password','role','tenant_id','legajo','position','entry_date']);
                    $vals = array_merge($vals, [$email, $passHash, $roleValue, $tenant_id, $legajo, $position, ($entry_date !== '' ? $entry_date : null)]);

                    if ($HAS_USERS_FIRST_LOGIN) { $cols[] = 'first_login'; $vals[] = 1; }
                    if ($HAS_USERS_IS_ACTIVE) { $cols[] = 'is_active'; $vals[] = 1; }

                    $sql = "INSERT INTO users (" . implode(',', $cols) . ") VALUES (" . implode(',', array_fill(0, count($cols), '?')) . ")";
                    try {
                        $stmt = $pdo->prepare($sql);
                        $stmt->execute($vals);
                    } catch (PDOException $e) {
                        // fallback por enum en inglÃ©s
                        if (stripos($e->getMessage(), 'Data truncated') !== false || stripos($e->getMessage(), 'Incorrect') !== false) {
                            $roleValue = 'employee';
                            // role estÃ¡ justo antes de tenant_id en $vals
                            $roleIndex = array_search('role', $cols, true);
                            if ($roleIndex !== false) $vals[$roleIndex] = $roleValue;
                            $stmt = $pdo->prepare($sql);
                            $stmt->execute($vals);
                        } else {
                            throw $e;
                        }
                    }

                    $created++;
                    $shouldEmail = $send_emails && ($email !== '');

                } else {
                    // Actualizar (y opcional reset)
                    $user_id = (int)$existing['id'];

                    $fields = ['name' => $name, 'email' => $email, 'legajo' => $legajo, 'position' => $position];
                    if ($entry_date !== '') $fields['entry_date'] = $entry_date;
                    if ($HAS_USERS_CUIL) $fields['cuil'] = $cuil;

                    $setParts = [];
                    $params = [];
                    foreach ($fields as $k => $v) {
                        $setParts[] = "$k = ?";
                        $params[] = $v;
                    }

                    if ($reset_password) {
                        $tempPassPlain = generate_temp_password(12);
                        $passHash = password_hash($tempPassPlain, PASSWORD_DEFAULT);
                        $setParts[] = "password = ?";
                        $params[] = $passHash;
                        if ($HAS_USERS_FIRST_LOGIN) {
                            $setParts[] = "first_login = 1";
                        }
                        $shouldEmail = $send_emails && ($email !== '');
                    }

                    $params[] = $user_id;
                    $sql = "UPDATE users SET " . implode(', ', $setParts) . " WHERE id = ?";
                    $stmt = $pdo->prepare($sql);
                    $stmt->execute($params);

                    $updated++;
                }

                if ($shouldEmail && $tempPassPlain) {
                    $loginUrl = (isset($_SERVER['HTTPS']) ? 'https://' : 'http://') . ($_SERVER['HTTP_HOST'] ?? 'recibosplus.com') . '/';
                    // Obtener nombre de la empresa
                    $stmtTn2 = $pdo->prepare("SELECT name FROM tenants WHERE id = ? LIMIT 1");
                    $stmtTn2->execute([$tenant_id]);
                    $tenantName2 = ($stmtTn2->fetchColumn()) ?: 'Tu empresa';

                    $subject = "La empresa {$tenantName2} te generÃ³ una cuenta en RecibosPlus";
                    $bodyText = "Hola {$name},\n\nLa empresa {$tenantName2} te creÃ³/actualizÃ³ el usuario en RecibosPlus.\n\nDNI: {$dni}\nContraseÃ±a temporal: {$tempPassPlain}\n\nIngresÃ¡ aquÃ­: {$loginUrl}\n\nPor seguridad, el sistema te pedirÃ¡ cambiar la contraseÃ±a al iniciar sesiÃ³n.\n\nSaludos.\n";
                    $bodyHtml = "<p>Hola <b>" . htmlspecialchars($name) . "</b>,</p>"
                              . "<p>La empresa <b>" . htmlspecialchars($tenantName2) . "</b> te creÃ³/actualizÃ³ el usuario en RecibosPlus.</p>"
                              . "<p><b>DNI:</b> " . htmlspecialchars($dni) . "<br>"
                              . "<b>CUIL:</b> " . htmlspecialchars($cuil) . "<br>"
                              . "<b>ContraseÃ±a temporal:</b> " . htmlspecialchars($tempPassPlain) . "</p>"
                              . "<p>IngresÃ¡ aquÃ­: <a href=\"{$loginUrl}\">{$loginUrl}</a></p>"
                              . "<p><i>Por seguridad, el sistema te pedirÃ¡ cambiar la contraseÃ±a al iniciar sesiÃ³n.</i></p>";
                    if (send_mail_safe($email, $subject, $bodyText, $bodyHtml)) {
                        $emails++;
                    }
                }

            } catch (Exception $e) {
                $errors++;
                $details[] = ['row' => $i+1, 'dni' => $dni, 'status' => 'error', 'message' => $e->getMessage()];
            }
        }

        json_ok([
            'created' => $created,
            'updated' => $updated,
            'skipped' => $skipped,
            'errors' => $errors,
            'emails_sent' => $emails,
            'details' => $details
        ]);


        break;
    case 'get_employees':
        // Soporta ambos valores por compatibilidad histÃ³rica: 'empleado' y 'employee'
        $stmt = $pdo->prepare("SELECT * FROM users WHERE tenant_id = ? AND role IN ('empleado','employee') ORDER BY name ASC");
        $stmt->execute([$_GET['tenant_id']]);
        $rows = $stmt->fetchAll();
        // No forzar una etiqueta si no hay puesto/categorÃ­a.
        foreach ($rows as &$r) {
            if (!isset($r['puesto']) || trim((string)$r['puesto']) === '') {
                $r['puesto'] = '';
            }
        }
        echo json_encode(['ok' => true, 'data' => $rows]);
        break;

    case 'upload_zip':
        if (!isset($_FILES['file'])) {
            echo json_encode(['ok' => false, 'message' => 'No se recibiÃ³ ningÃºn archivo']);
            exit;
        }

        $tenant_id = (int)($_POST['tenant_id'] ?? 0);
        if (!$tenant_id || !tenant_exists($pdo, $tenant_id)) {
            json_err('La empresa seleccionada no existe en la base (tabla tenants). Creala desde SuperAdmin o revisÃ¡ el ID.');
        }
        if ($HAS_TENANTS_IS_ACTIVE && !tenant_is_active($pdo, $tenant_id)) {
            json_err('La empresa estÃ¡ desactivada. Reactivala para poder subir documentos.');
        }
        $period = $_POST['period'] ?? date('Y-m');
        $doc_type = $_POST['doc_type'] ?? 'recibo';

                $docType = strtolower(trim((string)$doc_type));
// Lado de firma: auto-detectar del PDF, luego preferencia del tenant, luego 'right'
        ensure_signature_side_columns($pdo);
        $sigSide = normalize_signature_side($_POST['signature_side'] ?? null);
        if (!$sigSide) {
            $sigSide = get_tenant_signature_side($pdo, $tenant_id);
        }
        // Si aÃºn no hay lado guardado, detectar del PDF subido
        if (!$sigSide) {
            $tmpForDetect = $_FILES['file']['tmp_name'] ?? '';
            $nameForDetect = strtolower($_FILES['file']['name'] ?? '');
            if ($tmpForDetect && substr($nameForDetect, -4) === '.pdf') {
                $sigSide = detect_signature_side_from_pdf($tmpForDetect);
            } else {
                $sigSide = 'right';
            }
        }
        set_tenant_signature_side($pdo, $tenant_id, $sigSide);

        // Determinar si el archivo es PDF o ZIP
        $upload_file_tmp  = $_FILES['file']['tmp_name'];
        $upload_file_name = $_FILES['file']['name'] ?? '';
        $upload_mime      = $_FILES['file']['type'] ?? '';
        $is_pdf = (
            strtolower(substr($upload_file_name, -4)) === '.pdf' ||
            in_array($upload_mime, ['application/pdf', 'application/x-pdf'])
        );

        $zip_file = $upload_file_tmp;
        $zip = new ZipArchive;
        $processed = 0;
        $new_users = 0;

        // â”€â”€ Flujo PDF directo â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        if ($is_pdf) {
            $hasCuil       = $HAS_USERS_CUIL;
            $hasIsActive   = $HAS_USERS_IS_ACTIVE;
            $hasFirstLogin = $HAS_USERS_FIRST_LOGIN;
            $confirm_create = !empty($_POST['confirm_create']);

            // â”€â”€ Para Alta/Baja ARCA: usar datos enviados por el cliente (PDF.js) â”€â”€â”€â”€â”€â”€
            // El bundle de Vite llama siempre a upload_zip. El interceptor JS en
            // rp-features-patch.js intenta redirigir a upload_constancia, pero como
            // fallback tambiÃ©n aceptamos los campos pdf_* directamente aquÃ­.
            $clientCuil         = preg_replace('/\D/', '', trim($_POST['pdf_cuil']          ?? ''));
            $clientName         = trim($_POST['pdf_name']          ?? '');
            $clientDni          = trim($_POST['pdf_dni']           ?? '');
            $clientEmployerCuit = preg_replace('/\D/', '', trim($_POST['pdf_employer_cuit'] ?? ''));

            if ($clientCuil && strlen($clientCuil) === 11 && in_array($docType, ['alta', 'baja'], true)) {
                // Tenemos datos del cliente â†’ redirigir internamente a upload_constancia
                // Esto evita el error "El nombre del archivo debe contener el CUIL"
                $_POST['pdf_cuil']          = $clientCuil;
                $_POST['pdf_name']          = $clientName;
                $_POST['pdf_dni']           = $clientDni;
                $_POST['pdf_employer_cuit'] = $clientEmployerCuit;
                // Copiar el archivo a tmp y procesar como constancia
                $_FILES['file']['tmp_name'] = $zip_file;
                // Caer al caso upload_constancia re-usando la lÃ³gica ya probada
                // (mÃ¡s simple: procesar aquÃ­ mismo con la misma lÃ³gica)
                $autoName = $clientName;
                $autoDni  = $clientDni ?: (strlen($clientCuil) === 11 ? substr($clientCuil, 2, 8) : '');

                // Verificar CUIT del empleador
                if ($HAS_TENANTS_CUIT && $clientEmployerCuit !== '') {
                    $stmtTn = $pdo->prepare("SELECT cuit FROM tenants WHERE id = ? LIMIT 1");
                    $stmtTn->execute([$tenant_id]);
                    $tnRow = $stmtTn->fetch();
                    $tenantCuit2 = $tnRow ? preg_replace('/\D/', '', (string)($tnRow['cuit'] ?? '')) : '';
                    if ($tenantCuit2 !== '' && $clientEmployerCuit !== $tenantCuit2) {
                        $fmt2 = fn(string $c): string => strlen($c)===11 ? substr($c,0,2).'-'.substr($c,2,8).'-'.substr($c,10) : $c;
                        echo json_encode(['ok'=>false,'cuit_mismatch'=>true,
                            'message'=>'El CUIT del empleador en el PDF ('.$fmt2($clientEmployerCuit).') no coincide '.
                                       'con el CUIT registrado de esta empresa ('.$fmt2($tenantCuit2).'). '.
                                       'VerificÃ¡ que estÃ©s subiendo el archivo correcto.']);
                        break;
                    }
                }

                // Buscar empleado existente
                if ($HAS_USERS_CUIL) {
                    $stmtChkC = $pdo->prepare("SELECT id FROM users WHERE cuil = ? AND tenant_id = ? LIMIT 1");
                } else {
                    $stmtChkC = $pdo->prepare("SELECT id FROM users WHERE cuil_dni = ? AND tenant_id = ? LIMIT 1");
                }
                $stmtChkC->execute([$clientCuil, $tenant_id]);
                $existingC = $stmtChkC->fetch();

                if (!$existingC && !$confirm_create) {
                    $tmpSavedC = 'pending_' . $clientCuil . '_' . time() . '.pdf';
                    copy($zip_file, $upload_dir . $tmpSavedC);
                    echo json_encode([
                        'ok'       => 'pending_registration',
                        'cuil'     => $clientCuil,
                        'name'     => $autoName,
                        'dni'      => $autoDni,
                        'tmp_file' => $tmpSavedC,
                        'period'   => $period,
                        'doc_type' => $docType,
                        'tenant_id'=> $tenant_id,
                        'message'  => 'El empleado con CUIL ' . $clientCuil . ' no estÃ¡ registrado.'
                    ]);
                    break;
                }

                // Crear usuario si es necesario
                $empNameC  = trim($_POST['emp_name']  ?? '') ?: $autoName;
                $empEmailC = trim($_POST['emp_email'] ?? '');
                $empDniC   = trim($_POST['emp_dni']   ?? '') ?: $autoDni;

                if ($existingC) {
                    $userIdC = (int)$existingC['id'];
                } else {
                    $stmtTn3 = $pdo->prepare("SELECT name FROM tenants WHERE id = ? LIMIT 1");
                    $stmtTn3->execute([$tenant_id]);
                    $tenantNameC = ($stmtTn3->fetchColumn()) ?: 'Tu empresa';
                    $tmpPassC  = generate_temp_password(12);
                    $passHashC = password_hash($tmpPassC, PASSWORD_DEFAULT);
                    $loginUrlC = (isset($_SERVER['HTTPS']) ? 'https://' : 'http://') . ($_SERVER['HTTP_HOST'] ?? 'recibosplus.com') . '/';
                    $colsC = ['name','cuil_dni','tenant_id','role','password','first_login'];
                    $valsC = [$empNameC ?: 'Empleado', $empDniC, $tenant_id, 'empleado', $passHashC, 1];
                    if ($HAS_USERS_CUIL)     { $colsC[] = 'cuil';      $valsC[] = $clientCuil; }
                    if ($empEmailC)           { $colsC[] = 'email';     $valsC[] = $empEmailC; }
                    if ($HAS_USERS_IS_ACTIVE) { $colsC[] = 'is_active'; $valsC[] = 1; }
                    $sqlInsC = "INSERT INTO users (" . implode(',', $colsC) . ") VALUES (" . implode(',', array_fill(0, count($colsC), '?')) . ")";
                    $pdo->prepare($sqlInsC)->execute($valsC);
                    $userIdC = (int)$pdo->lastInsertId();
                    $new_users++;
                }

                // Guardar documento
                ensure_signed_file_path_column($pdo);
                ensure_signature_side_columns($pdo);
                $destNameC = $docType . '_' . $clientCuil . '_' . $period . '_' . time() . '.pdf';
                $destPathC = $upload_dir . $destNameC;
                copy($zip_file, $destPathC);
                $stmtInsDocC = $pdo->prepare("INSERT INTO documents (user_id, tenant_id, type, period, file_path, signature_side, doc_type) VALUES (?,?,?,?,?,?,?)");
                $stmtInsDocC->execute([$userIdC, $tenant_id, 'constancia', $period, $destNameC, 'right', $docType]);
                $newDocIdC = (int)$pdo->lastInsertId();
                rp_force_document_pending($pdo, $newDocIdC);

                $processed++;

                echo json_encode(['ok'=>true, 'processed'=>$processed, 'new_users'=>$new_users,
                    'message'=> ucfirst($docType) . ' procesada correctamente.']);
                break;
            }

            // â”€â”€ Flujo normal: recibo/certificado o sin datos de cliente â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

            // Extraer CUIL del nombre del archivo
            preg_match_all('/\d+/', pathinfo($upload_file_name, PATHINFO_FILENAME), $fnMatches);
            $cuilFromFilename = implode('', $fnMatches[0]);

            // Extraer texto del PDF: PHP puro primero (sin dependencias), pdftotext como fallback
            $pdfText = extract_text_from_pdf_php($zip_file);
            if (empty(trim($pdfText)) && function_exists('shell_exec')) {
                $pdfText = @shell_exec('pdftotext ' . escapeshellarg($zip_file) . ' - 2>/dev/null') ?: '';
            }

            // Determinar CUIL: nombre archivo tiene prioridad, luego contenido del PDF
            $detectedCuil = (strlen($cuilFromFilename) >= 10) ? $cuilFromFilename : extract_cuil_from_text($pdfText);

            if (!$detectedCuil) {
                echo json_encode(['ok' => false, 'message' => 'No se encontrÃ³ CUIL en el PDF. PodÃ©s renombrar el archivo con el CUIL (ej: 20-12345678-9.pdf) o verificar que el PDF contenga el CUIL del empleado.']);
                break;
            }

            // â”€â”€ Verificar CUIT del empleador en el PDF vs. CUIT registrado en la empresa â”€â”€
            if ($HAS_TENANTS_CUIT) {
                $stmtTenant = $pdo->prepare("SELECT cuit FROM tenants WHERE id = ?");
                $stmtTenant->execute([$tenant_id]);
                $tenantRow = $stmtTenant->fetch();
                $tenantCuit = $tenantRow ? preg_replace('/\D/', '', (string)($tenantRow['cuit'] ?? '')) : '';

                if ($tenantCuit !== '') {
                    $pdfEmployerCuit = extract_employer_cuit_from_pdf_text($pdfText);
                    if ($pdfEmployerCuit !== '' && $pdfEmployerCuit !== $tenantCuit) {
                        $fmt = function(string $c): string {
                            return strlen($c) === 11
                                ? substr($c,0,2).'-'.substr($c,2,8).'-'.substr($c,10,1)
                                : $c;
                        };
                        echo json_encode([
                            'ok'      => false,
                            'cuit_mismatch' => true,
                            'message' => 'El CUIT del empleador en el PDF ('.$fmt($pdfEmployerCuit).') '
                                       . 'no coincide con el CUIT registrado de esta empresa ('.$fmt($tenantCuit).'). '
                                       . 'VerificÃ¡ que estÃ©s subiendo el archivo correcto.'
                        ]);
                        break;
                    }
                }
            }

            // Verificar si el usuario ya existe
            if ($HAS_USERS_CUIL) {
                $stmtChk = $pdo->prepare("SELECT id FROM users WHERE cuil = ? AND tenant_id = ?");
                $stmtChk->execute([$detectedCuil, $tenant_id]);
            } else {
                $stmtChk = $pdo->prepare("SELECT id FROM users WHERE cuil_dni = ? AND tenant_id = ?");
                $stmtChk->execute([$detectedCuil, $tenant_id]);
            }
            $existingUser = $stmtChk->fetch();

            if (!$existingUser && !$confirm_create) {
                // Pedir confirmaciÃ³n al frontend con datos extraÃ­dos
                $empData = extract_employee_data_from_pdf_text($pdfText);
                if (!$empData['cuil']) $empData['cuil'] = $detectedCuil;
                if (!$empData['dni'])  $empData['dni']  = strlen($detectedCuil) === 11 ? substr($detectedCuil, 2, 8) : '';

                // Guardar archivo temporalmente
                $tmpSavedName = 'pending_' . $detectedCuil . '_' . time() . '.pdf';
                copy($zip_file, $upload_dir . $tmpSavedName);

                echo json_encode([
                    'ok'       => 'pending_registration',
                    'cuil'     => $detectedCuil,
                    'name'     => $empData['name'],
                    'dni'      => $empData['dni'],
                    'tmp_file' => $tmpSavedName,
                    'period'   => $period,
                    'doc_type' => $doc_type,
                    'sig_side' => $sigSide,
                    'tenant_id'=> $tenant_id,
                    'message'  => 'El empleado con CUIL ' . $detectedCuil . ' no esta registrado.'
                ]);
                break;
            }

            // Usuario existe o se confirmÃ³ creaciÃ³n
            $empName  = trim($_POST['emp_name']  ?? '');
            $empEmail = trim($_POST['emp_email'] ?? '');
            $empDni   = trim($_POST['emp_dni']   ?? (strlen($detectedCuil)===11 ? substr($detectedCuil,2,8) : ''));

            if ($existingUser) {
                $userId = (int)$existingUser['id'];
            } else {
                // Crear empleado con email y enviar mail de bienvenida
                if (!$empName) $empName = 'Empleado';
                $loginUrl2 = (isset($_SERVER['HTTPS']) ? 'https://' : 'http://') . ($_SERVER['HTTP_HOST'] ?? 'recibosplus.com') . '/';
                $stmtTn2 = $pdo->prepare("SELECT name FROM tenants WHERE id = ? LIMIT 1");
                $stmtTn2->execute([$tenant_id]);
                $tenantName2 = ($stmtTn2->fetchColumn()) ?: 'Tu empresa';
                $tmpPass2 = generate_temp_password(12);
                $passHash2 = password_hash($tmpPass2, PASSWORD_DEFAULT);
                $cols2 = ['name','cuil_dni','tenant_id','role','password','first_login'];
                $vals2 = [$empName, $empDni, $tenant_id, 'empleado', $passHash2, 1];
                if ($HAS_USERS_CUIL)   { $cols2[] = 'cuil';     $vals2[] = $detectedCuil; }
                if ($empEmail)         { $cols2[] = 'email';    $vals2[] = $empEmail; }
                if ($HAS_USERS_IS_ACTIVE){ $cols2[] = 'is_active'; $vals2[] = 1; }
                $sql2 = "INSERT INTO users (" . implode(',', $cols2) . ") VALUES (" . implode(',', array_fill(0, count($cols2), '?')) . ")";
                $stmt2 = $pdo->prepare($sql2);
                $stmt2->execute($vals2);
                $userId = (int)$pdo->lastInsertId();
                $new_users++;
                if ($empEmail) {
                    $subj2 = "La empresa {$tenantName2} te genero una cuenta en RecibosPlus";
                    $bodyT2 = "Hola {$empName},

La empresa {$tenantName2} te creo un usuario en RecibosPlus.

DNI: {$empDni}
Contrasena temporal: {$tmpPass2}

Ingresa aqui: {$loginUrl2}

El sistema te pedira cambiar la contrasena al iniciar sesion.

Saludos.";
                    $bodyH2 = "<p>Hola <b>" . htmlspecialchars($empName) . "</b>,</p>"
                            . "<p>La empresa <b>" . htmlspecialchars($tenantName2) . "</b> te genero una cuenta en RecibosPlus.</p>"
                            . "<p><b>DNI:</b> " . htmlspecialchars($empDni) . "<br>"
                            . "<b>CUIL:</b> " . htmlspecialchars($detectedCuil) . "<br>"
                            . "<b>Contrasena temporal:</b> <code>" . htmlspecialchars($tmpPass2) . "</code></p>"
                            . "<p>Ingresa aqui: <a href='{$loginUrl2}'>{$loginUrl2}</a></p>"
                            . "<p><i>Deberas cambiar la contrasena al iniciar sesion por primera vez.</i></p>";
                    send_mail_safe($empEmail, $subj2, $bodyT2, $bodyH2);
                }
            }

            // Guardar documento
            if ($confirm_create && !empty($_POST['tmp_file'])) {
                $srcFile = $upload_dir . basename($_POST['tmp_file']);
                $newName = $detectedCuil . '_' . time() . '.pdf';
                if (file_exists($srcFile)) { rename($srcFile, $upload_dir . $newName); }
                else { copy($zip_file, $upload_dir . $newName); }
            } else {
                $newName = $detectedCuil . '_' . time() . '.pdf';
                copy($zip_file, $upload_dir . $newName);
            }
            $stmt = $pdo->prepare("INSERT INTO documents (user_id, tenant_id, period, type, status, file_path, signature_side) VALUES (?, ?, ?, ?, 'pendiente', ?, ?)");
            $stmt->execute([$userId, $tenant_id, $period, $doc_type, $newName, $sigSide]);
            $newDocIdZ = (int)$pdo->lastInsertId();
            rp_force_document_pending($pdo, $newDocIdZ);

            $processed = 1;

            // Notificaciones
            try {
                $stmtTnZ = $pdo->prepare("SELECT name FROM tenants WHERE id = ? LIMIT 1");
                $stmtTnZ->execute([$tenant_id]);
                $tenantNameZ = ($stmtTnZ->fetchColumn()) ?: 'Tu empresa';
                $stmtNotify = $pdo->prepare("SELECT d.id, d.file_path, u.name, u.email FROM documents d JOIN users u ON d.user_id = u.id WHERE d.tenant_id = ? AND d.period = ? AND d.type = ? ORDER BY d.created_at DESC LIMIT 1");
                $stmtNotify->execute([$tenant_id, $period, $doc_type]);
                foreach ($stmtNotify->fetchAll() as $doc) {
                    if (!empty($doc['email'])) {
                        send_mail_safe($doc['email'], "Nuevo documento de {$tenantNameZ} disponible", "Hola {$doc['name']},

Tenes un nuevo documento en RecibosPlus.

Saludos.", "<p>Hola <b>" . htmlspecialchars($doc['name']) . "</b>,</p><p>Tenes un nuevo documento disponible en RecibosPlus.</p><p>- RecibosPlus</p>");
                    }
                }
            } catch (Exception $ex) {}

            echo json_encode(['ok' => true, 'message' => 'Proceso completado.', 'processed' => $processed, 'new_users' => $new_users]);
            break;
        }

        if ($zip->open($zip_file) === TRUE) {
            for ($i = 0; $i < $zip->numFiles; $i++) {
                $filename = $zip->getNameIndex($i);
                
                // Ignorar carpetas y archivos ocultos de Mac/__MACOSX
                if (strpos($filename, '__MACOSX') !== false || substr($filename, -1) == '/' || substr(basename($filename), 0, 1) == '.') {
                    continue;
                }

                // Extraer CUIL del nombre del archivo (ej: 20-17908365-6.pdf -> 20179083656)
                preg_match_all('!\d+!', $filename, $matches);
                $cuil = implode('', $matches[0]);

                // Si el nombre no tiene CUIL, intentar leerlo del contenido del PDF
                if (strlen($cuil) < 10) {
                    // Extraer el archivo del ZIP a un temporal para leerlo
                    $tmpZipEntry = sys_get_temp_dir() . '/rp_zip_entry_' . time() . '_' . $i . '.pdf';
                    $entryContent = $zip->getFromIndex($i);
                    if ($entryContent !== false) {
                        file_put_contents($tmpZipEntry, $entryContent);
                        $pdfTextEntry = extract_text_from_pdf_php($tmpZipEntry);
                        $cuilFromContent = extract_cuil_from_text($pdfTextEntry);
                        if ($cuilFromContent) $cuil = $cuilFromContent;
                        @unlink($tmpZipEntry);
                    }
                }

                if (strlen($cuil) >= 10) {
            // 1. Buscar si el usuario existe (por CUIL si hay columna; si no, por cuil_dni legacy)
            if ($HAS_USERS_CUIL) {
                $stmt = $pdo->prepare("SELECT id FROM users WHERE cuil = ? AND tenant_id = ?");
                $stmt->execute([$cuil, $tenant_id]);
            } else {
                $stmt = $pdo->prepare("SELECT id FROM users WHERE cuil_dni = ? AND tenant_id = ?");
                $stmt->execute([$cuil, $tenant_id]);
            }
            $user = $stmt->fetch();

            // Derivar DNI desde CUIL (11 dÃ­gitos: PP + DNI(8) + DV)
            $dni_from_cuil = '';
            if (preg_match('/^\d{11}$/', $cuil)) {
                $dni_from_cuil = substr($cuil, 2, 8);
            }

            if (!$user) {
                // 2. Crear usuario si no existe
                $temp_login = $dni_from_cuil ?: $cuil; // fallback
                $temp_pass  = password_hash($temp_login, PASSWORD_DEFAULT);

                $cols = ["name", "cuil_dni", "tenant_id", "role", "password", "position"];
                $vals = ["Empleado", $temp_login, $tenant_id, 'empleado', $temp_pass, "Importado por ZIP"];

                if ($HAS_USERS_CUIL) { $cols[] = "cuil"; $vals[] = $cuil; }
                if ($HAS_USERS_IS_ACTIVE) { $cols[] = "is_active"; $vals[] = 1; }
                if ($HAS_USERS_FIRST_LOGIN) { $cols[] = "first_login"; $vals[] = 1; }

                $sql = "INSERT INTO users (" . implode(",", $cols) . ") VALUES (" . implode(",", array_fill(0, count($cols), "?")) . ")";
                $stmt = $pdo->prepare($sql);
                $stmt->execute($vals);

                $user_id = $pdo->lastInsertId();
                $new_users++;
            } else {
                $user_id = $user['id'];
            }
                    // 3. Guardar el archivo fÃ­sicamente
                    $new_name = $cuil . '_' . time() . '_' . $processed . '.pdf';
                    copy("zip://".$zip_file."#".$filename, $upload_dir . $new_name);

                    // 4. Registrar en base de datos
                        $stmt = $pdo->prepare("INSERT INTO documents (user_id, tenant_id, period, type, status, file_path, signature_side) VALUES (?, ?, ?, ?, 'pendiente', ?, ?)");
                        $stmt->execute([$user_id, $tenant_id, $period, $doc_type, $new_name, $sigSide]);
                    
                    $processed++;
                }
            }
            $zip->close();

            // NotificaciÃ³n por correo: se obtienen documentos cargados recientemente y se avisa a cada empleado
            try {
                // Obtener nombre de la empresa
                $stmtTnZ = $pdo->prepare("SELECT name FROM tenants WHERE id = ? LIMIT 1");
                $stmtTnZ->execute([$tenant_id]);
                $tenantNameZ = ($stmtTnZ->fetchColumn()) ?: 'Tu empresa';

                $stmtNotify = $pdo->prepare("SELECT d.id, d.file_path, u.name, u.email FROM documents d JOIN users u ON d.user_id = u.id WHERE d.tenant_id = ? AND d.period = ? AND d.type = ? ORDER BY d.created_at DESC LIMIT ?");
                $stmtNotify->execute([$tenant_id, $period, $doc_type, $processed]);
                $docsToNotify = $stmtNotify->fetchAll();
                foreach ($docsToNotify as $doc) {
                    if (!empty($doc['email'])) {
                        $to      = $doc['email'];
                        $subject = "Nuevo documento de " . $tenantNameZ . " disponible";
                        $message = "Hola " . $doc['name'] . ",\n\nLa empresa " . $tenantNameZ . " cargÃ³ un nuevo documento en tu cuenta de RecibosPlus. Por favor ingresa al sistema para revisarlo y firmarlo.\n\nSaludos.";
                        $messageHtml = '<p>Hola <b>' . htmlspecialchars($doc['name']) . '</b>,</p>' . '<p>La empresa <b>' . htmlspecialchars($tenantNameZ) . '</b> cargÃ³ un nuevo documento en tu cuenta de RecibosPlus.</p>' . '<p><b>Fecha:</b> ' . date('d/m/Y H:i') . '</p>' . '<p>IngresÃ¡ al portal para revisarlo y firmarlo.</p>' . '<p>â€” RecibosPlus</p>';
                        send_mail_safe($to, $subject, $message, $messageHtml);
                    }
                }
            } catch (Exception $ex) {
                // Silenciar errores de notificaciÃ³n
            }

            echo json_encode([
                'ok' => true,
                'message' => "Proceso completado.",
                'processed' => $processed,
                'new_users' => $new_users
            ]);
        } else {
            echo json_encode(['ok' => false, 'message' => 'No se pudo abrir el archivo ZIP']);
        }
        break;

    // â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
    // UPLOAD CONSTANCIA (Alta / Baja ARCA)
    // Endpoint dedicado para Constancias del Trabajador de ARCA.
    // - Extrae CUIL y CUIT del empleador desde el PDF
    // - Verifica que el CUIT coincida con el tenant
    // - Si el empleado existe â†’ guarda el documento y notifica para firma
    // - Si no existe â†’ devuelve pending_registration para confirmar alta
    // - La posiciÃ³n de firma es FIJA (hardcodeada) â€” no requiere sig_side
    // â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
    case 'upload_constancia': {
        if (!isset($_FILES['file'])) json_err('No se recibiÃ³ ningÃºn archivo.');

        $tenant_id = (int)($_POST['tenant_id'] ?? 0);
        if (!$tenant_id || !tenant_exists($pdo, $tenant_id))
            json_err('Empresa invÃ¡lida.');
        if ($HAS_TENANTS_IS_ACTIVE && !tenant_is_active($pdo, $tenant_id))
            json_err('La empresa estÃ¡ desactivada.');

        $period   = trim($_POST['period']   ?? date('Y-m'));
        $docType  = trim($_POST['doc_type'] ?? 'alta'); // 'alta' o 'baja'
        if (!in_array($docType, ['alta', 'baja'], true)) $docType = 'alta';

        $tmpFile  = $_FILES['file']['tmp_name'];
        $origName = $_FILES['file']['name'] ?? 'constancia.pdf';
        if (strtolower(pathinfo($origName, PATHINFO_EXTENSION)) !== 'pdf')
            json_err('Solo se aceptan archivos PDF.');

        ensure_signed_file_path_column($pdo);
        ensure_signature_side_columns($pdo);

        // â”€â”€ 1. Datos pre-extraÃ­dos por el cliente (PDF.js en el navegador) â”€â”€
        // El frontend lee el PDF con PDF.js y envÃ­a pdf_cuil, pdf_name, pdf_dni, pdf_employer_cuit.
        // Esto es mÃ¡s confiable que shell_exec en Hostinger donde pdftotext/python no estÃ¡n disponibles.
        $clientCuil         = preg_replace('/\D/', '', trim($_POST['pdf_cuil']          ?? ''));
        $clientName         = trim($_POST['pdf_name']          ?? '');
        $clientDni          = trim($_POST['pdf_dni']           ?? '');
        $clientEmployerCuit = preg_replace('/\D/', '', trim($_POST['pdf_employer_cuit'] ?? ''));

        // Fallback servidor: PHP puro (sin dependencias externas) para leer el PDF
        $serverCuil = ''; $serverName = ''; $serverDni = ''; $serverEmployerCuit = '';
        if (!$clientCuil) {
            // extract_text_from_pdf_php usa zlib_decode nativo â€” funciona en Hostinger
            $pdfText    = extract_text_from_pdf_php($tmpFile);
            $serverCuil = extract_cuil_from_text($pdfText) ?: '';
            if ($serverCuil) {
                $serverDni          = strlen($serverCuil) === 11 ? substr($serverCuil, 2, 8) : '';
                $serverEmployerCuit = extract_employer_cuit_from_pdf_text($pdfText);
                // Intentar extraer nombre del PDF
                if (preg_match('/(?:Apellido\s+y\s+nombre|Nombre\s+y\s+apellido)\s*[:\-]?\s*([A-ZÃÃ‰ÃÃ“ÃšÃ‘][A-ZÃÃ‰ÃÃ“ÃšÃ‘a-zÃ¡Ã©Ã­Ã³ÃºÃ±\s,\.]{3,60}?)(?:\s{2,}|CUIL|$)/im', $pdfText, $nm)) {
                    $serverName = trim($nm[1]);
                }
            }
            // Fallback a pdftotext si PHP no extrajo nada
            if (!$serverCuil && function_exists('shell_exec')) {
                $pdfText2   = @shell_exec('pdftotext ' . escapeshellarg($tmpFile) . ' - 2>/dev/null') ?: '';
                $serverCuil = extract_cuil_from_text($pdfText2) ?: '';
                if ($serverCuil && !$serverDni) $serverDni = substr($serverCuil, 2, 8);
            }
        }

        // Prioridad: datos del cliente > datos del servidor
        $detectedCuil    = $clientCuil         ?: $serverCuil;
        $autoName        = $clientName         ?: $serverName;
        $autoDni         = $clientDni          ?: $serverDni;
        $detectedEmpCuit = $clientEmployerCuit ?: $serverEmployerCuit;

        if (!$detectedCuil) {
            echo json_encode(['ok' => false, 'message' =>
                'No se pudo leer el CUIL del PDF. VerificÃ¡ que el archivo sea una Constancia del Trabajador ARCA vÃ¡lida y que tenga texto seleccionable (no sea una imagen escaneada).'
            ]);
            break;
        }

        // â”€â”€ 2. Verificar CUIT del empleador vs. CUIT registrado en el tenant â”€
        if ($HAS_TENANTS_CUIT && $detectedEmpCuit !== '') {
            $stmtTn = $pdo->prepare("SELECT cuit FROM tenants WHERE id = ? LIMIT 1");
            $stmtTn->execute([$tenant_id]);
            $tenantRow  = $stmtTn->fetch();
            $tenantCuit = $tenantRow ? preg_replace('/\D/', '', (string)($tenantRow['cuit'] ?? '')) : '';
            if ($tenantCuit !== '' && $detectedEmpCuit !== $tenantCuit) {
                $fmt = fn(string $c): string => strlen($c) === 11
                    ? substr($c,0,2).'-'.substr($c,2,8).'-'.substr($c,10)
                    : $c;
                echo json_encode([
                    'ok'           => false,
                    'cuit_mismatch'=> true,
                    'message'      => 'El CUIT del empleador en el PDF ('.$fmt($detectedEmpCuit).') no coincide '
                                    . 'con el CUIT registrado de esta empresa ('.$fmt($tenantCuit).'). '
                                    . 'VerificÃ¡ que estÃ©s subiendo el archivo correcto.'
                ]);
                break;
            }
        }

        // â”€â”€ 3. Verificar si el empleado ya estÃ¡ registrado â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        if ($HAS_USERS_CUIL) {
            $stmtChk = $pdo->prepare("SELECT id FROM users WHERE cuil = ? AND tenant_id = ? LIMIT 1");
        } else {
            $stmtChk = $pdo->prepare("SELECT id FROM users WHERE cuil_dni = ? AND tenant_id = ? LIMIT 1");
        }
        $stmtChk->execute([$detectedCuil, $tenant_id]);
        $existingUser = $stmtChk->fetch();

        $confirmCreate = !empty($_POST['confirm_create']);

        if (!$existingUser && !$confirmCreate) {
            // Empleado no registrado: pedir confirmaciÃ³n mostrando datos pre-extraÃ­dos del PDF
            $tmpSaved = 'pending_' . $detectedCuil . '_' . time() . '.pdf';
            copy($tmpFile, $upload_dir . $tmpSaved);

            echo json_encode([
                'ok'       => 'pending_registration',
                'cuil'     => $detectedCuil,
                'name'     => $autoName,
                'dni'      => $autoDni ?: (strlen($detectedCuil) === 11 ? substr($detectedCuil, 2, 8) : ''),
                'tmp_file' => $tmpSaved,
                'period'   => $period,
                'doc_type' => $docType,
                'tenant_id'=> $tenant_id,
                'message'  => 'El empleado con CUIL ' . $detectedCuil . ' no estÃ¡ registrado.'
            ]);
            break;
        }

        // â”€â”€ 4. Determinar userId (existente o a crear) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        $empName  = trim($_POST['emp_name']  ?? '') ?: $autoName;
        $empEmail = trim($_POST['emp_email'] ?? '');
        $empDni   = trim($_POST['emp_dni']   ?? '') ?: $autoDni ?: (strlen($detectedCuil) === 11 ? substr($detectedCuil, 2, 8) : '');

                if ($existingUser) {
            $userId = (int)$existingUser['id'];
        } else {
            // Crear empleado nuevo con email de bienvenida
            $stmtTn2 = $pdo->prepare("SELECT name FROM tenants WHERE id = ? LIMIT 1");
            $stmtTn2->execute([$tenant_id]);
            $tenantName = ($stmtTn2->fetchColumn()) ?: 'Tu empresa';

            $tmpPass   = generate_temp_password(12);
            $passHash  = password_hash($tmpPass, PASSWORD_DEFAULT);
            $loginUrl  = (isset($_SERVER['HTTPS']) ? 'https://' : 'http://') . ($_SERVER['HTTP_HOST'] ?? 'recibosplus.com') . '/';

            $cols = ['name','cuil_dni','tenant_id','role','password','first_login'];
            $vals = [$empName ?: 'Empleado', $empDni, $tenant_id, 'empleado', $passHash, 1];
            if ($HAS_USERS_CUIL)    { $cols[] = 'cuil';     $vals[] = $detectedCuil; }
            if ($empEmail)          { $cols[] = 'email';    $vals[] = $empEmail; }
            if ($HAS_USERS_IS_ACTIVE){ $cols[] = 'is_active'; $vals[] = 1; }

            $sqlIns = "INSERT INTO users (" . implode(',', $cols) . ") VALUES (" . implode(',', array_fill(0, count($cols), '?')) . ")";
            $pdo->prepare($sqlIns)->execute($vals);
            $userId = (int)$pdo->lastInsertId();

            if ($empEmail) {
                $subj = "La empresa {$tenantName} te creÃ³ una cuenta en RecibosPlus";
                $bodyTxt = "Hola {$empName},\n\nLa empresa {$tenantName} te creÃ³ un usuario en RecibosPlus.\n\nDNI: {$empDni}\nContraseÃ±a temporal: {$tmpPass}\n\nIngresÃ¡ en: {$loginUrl}\nSaludos.";
                $bodyHtml = '<p>Hola <b>'.htmlspecialchars($empName ?: 'Empleado').'</b>,</p>'
                          . '<p>La empresa <b>'.htmlspecialchars($tenantName).'</b> te creÃ³ un usuario en RecibosPlus.</p>'
                          . '<p><b>DNI:</b> '.htmlspecialchars($empDni).'<br>'
                          . '<b>ContraseÃ±a temporal:</b> '.htmlspecialchars($tmpPass).'</p>'
                          . '<p><a href="'.htmlspecialchars($loginUrl).'" style="color:#2563eb">Ingresar a RecibosPlus</a></p>'
                          . '<p>â€” RecibosPlus</p>';
                send_mail_safe($empEmail, $subj, $bodyTxt, $bodyHtml);
            }
        }

        // â”€â”€ 6. Guardar el PDF en disco â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        // Si viene de tmp_file (segundo intento), usar ese archivo
        $savedTmp = trim($_POST['tmp_file'] ?? '');
        $srcFile  = ($savedTmp && file_exists($upload_dir . $savedTmp))
                    ? $upload_dir . $savedTmp
                    : $tmpFile;

        $newName = $detectedCuil . '_' . time() . '_' . $docType . '.pdf';
        copy($srcFile, $upload_dir . $newName);
        if ($savedTmp && file_exists($upload_dir . $savedTmp)) @unlink($upload_dir . $savedTmp);

        // â”€â”€ 7. Insertar documento con sig_side fijo para constancias ARCA â”€â”€â”€
        // sign_page=0, side='right' â€” posiciÃ³n gestionada por rp_embed_arca_constancia
        $stmt = $pdo->prepare(
            "INSERT INTO documents (user_id, tenant_id, period, type, status, file_path, signature_side)
             VALUES (?, ?, ?, ?, 'pendiente', ?, 'right')"
        );
        $stmt->execute([$userId, $tenant_id, $period, $docType, $newName]);
        $newDocId = (int)$pdo->lastInsertId();

        // Compatibilidad: si existe columna doc_type, la mantenemos sincronizada con type (alta/baja)
        if (column_exists($pdo, 'documents', 'doc_type')) {
            try {
                $pdo->prepare("UPDATE documents SET doc_type = ? WHERE id = ?")->execute([$docType, $newDocId]);
            } catch (Exception $e) {}
        }


        
        // Asegurar estado real PENDIENTE (evita falsos 'FIRMADO' por DEFAULT en signed_at)
        try {
            if (column_exists($pdo, 'documents', 'status')) {
                $pdo->prepare("UPDATE documents SET status = 'pendiente' WHERE id = ?")->execute([$newDocId]);
            }
            if (column_exists($pdo, 'documents', 'signed_at')) {
                $pdo->prepare("UPDATE documents SET signed_at = NULL WHERE id = ?")->execute([$newDocId]);
            }
            if (column_exists($pdo, 'documents', 'signature_data')) {
                $pdo->prepare("UPDATE documents SET signature_data = '' WHERE id = ?")->execute([$newDocId]);
            }
            if (column_exists($pdo, 'documents', 'signed_file_path')) {
                $pdo->prepare("UPDATE documents SET signed_file_path = '' WHERE id = ?")->execute([$newDocId]);
            }
        } catch (Exception $e) {}
// â”€â”€ 8. Notificar al empleado que tiene un documento para firmar â”€â”€â”€â”€â”€
        try {
            $stmtTn3 = $pdo->prepare("SELECT name FROM tenants WHERE id = ? LIMIT 1");
            $stmtTn3->execute([$tenant_id]);
            $tenantName3 = ($stmtTn3->fetchColumn()) ?: 'Tu empresa';

            $stmtUsr = $pdo->prepare("SELECT name, email FROM users WHERE id = ? LIMIT 1");
            $stmtUsr->execute([$userId]);
            $empRow = $stmtUsr->fetch();

            if ($empRow && !empty($empRow['email'])) {
                $docLabel = $docType === 'alta' ? 'Constancia de Alta ARCA' : 'Constancia de Baja ARCA';
                $loginUrl3 = (isset($_SERVER['HTTPS']) ? 'https://' : 'http://') . ($_SERVER['HTTP_HOST'] ?? 'recibosplus.com') . '/';
                $subj3 = "{$docLabel} â€” {$tenantName3} â€” {$period}";
                $bodyTxt3 = "Hola {$empRow['name']},\n\n{$tenantName3} subiÃ³ tu {$docLabel} para el perÃ­odo {$period}.\nIngresÃ¡ a RecibosPlus para revisarla y firmarla:\n{$loginUrl3}\n\nSaludos.";
                $bodyHtml3 = '<p>Hola <b>'.htmlspecialchars($empRow['name']).'</b>,</p>'
                           . '<p>La empresa <b>'.htmlspecialchars($tenantName3).'</b> subiÃ³ tu <b>'.htmlspecialchars($docLabel).'</b> correspondiente al perÃ­odo <b>'.htmlspecialchars($period).'</b>.</p>'
                           . '<p><a href="'.htmlspecialchars($loginUrl3).'" style="color:#2563eb;font-weight:700">Ver y firmar constancia</a></p>'
                           . '<p>â€” RecibosPlus</p>';
                send_mail_safe($empRow['email'], $subj3, $bodyTxt3, $bodyHtml3);
            }
        } catch (Throwable $ex) { /* silenciar */ }

        json_ok([
            'processed' => 1,
            'doc_id'    => $newDocId,
            'cuil'      => $detectedCuil,
            'doc_type'  => $docType,
            'message'   => ucfirst($docType) . ' procesada correctamente y enviada al empleado para firma.'
        ]);
        break;
    }

    case 'get_requests':
        // Devuelve solicitudes de ausencia (con filtros opcionales)
        ensure_requests_status_column($pdo);
        ensure_requests_certificate_columns($pdo);
        $tenant_id = (int)($_GET['tenant_id'] ?? 0);
        if (!$tenant_id) { json_err('Empresa invÃ¡lida'); }
        $user_id = (int)($_GET['user_id'] ?? 0);
        $status = isset($_GET['status']) ? trim((string)$_GET['status']) : '';

        $sql = "SELECT r.*, u.name as user_name, u.cuil_dni FROM requests r JOIN users u ON r.user_id = u.id WHERE r.tenant_id = ?";
        $params = [$tenant_id];

        if ($user_id) {
            $sql .= " AND r.user_id = ?";
            $params[] = $user_id;
        }
        if ($status !== '') {
            // Normalizar status NULL/vacÃ­o como 'pendiente' para compatibilidad.
            $sql .= " AND COALESCE(NULLIF(r.status,''),'pendiente') = ?";
            $params[] = $status;
        }
        $sql .= " ORDER BY r.created_at DESC";

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();
        // Backfill: si hay solicitudes antiguas con tipo vacÃ­o, las mostramos como licencia mÃ©dica.
        foreach ($rows as &$r) {
            if (empty($r['type'])) {
                $r['type'] = 'LICENCIA MEDICA';
            }
            if (empty($r['status'])) {
                $r['status'] = 'pendiente';
            }
        }
        echo json_encode(['ok' => true, 'data' => $rows]);
        break;

    case 'change_password':
        // Cambia la contraseÃ±a de un usuario.
        // Compatibilidad: en primer ingreso (first_login=1) se permite sin contraseÃ±a actual.
        // En otros casos, se requiere current_password.
        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $user_id = (int)($input['user_id'] ?? 0);
        $newPass = (string)($input['new_password'] ?? ($input['password'] ?? ''));
        $current = (string)($input['current_password'] ?? '');

        if (!$user_id || $newPass === '') {
            echo json_encode(['ok' => false, 'message' => 'Datos incompletos']);
            break;
        }

        $stmt = $pdo->prepare("SELECT id, password, first_login FROM users WHERE id = ? LIMIT 1");
        $stmt->execute([$user_id]);
        $u = $stmt->fetch();
        if (!$u) {
            echo json_encode(['ok' => false, 'message' => 'Usuario no encontrado']);
            break;
        }

        $isFirst = !empty($u['first_login']);
        if (!$isFirst) {
            if ($current === '') {
                echo json_encode(['ok' => false, 'message' => 'Falta contraseÃ±a actual']);
                break;
            }
            if (!password_verify($current, (string)$u['password'])) {
                echo json_encode(['ok' => false, 'message' => 'ContraseÃ±a actual incorrecta']);
                break;
            }
        }

        $hash = password_hash($newPass, PASSWORD_DEFAULT);
        $stmt = $pdo->prepare("UPDATE users SET password = ?, first_login = FALSE WHERE id = ?");
        $ok = $stmt->execute([$hash, $user_id]);
        echo json_encode(['ok' => (bool)$ok]);
        break;

    case 'get_email_notify':
        // Devuelve si el usuario quiere recibir notificaciones por email.
        ensure_users_email_notify_column($pdo);
        $user_id = (int)($_GET['user_id'] ?? 0);
        if (!$user_id) { json_err('Usuario invÃ¡lido'); }
        $stmt = $pdo->prepare("SELECT email_notify FROM users WHERE id = ? LIMIT 1");
        $stmt->execute([$user_id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        echo json_encode(['ok' => true, 'email_notify' => (int)($row['email_notify'] ?? 1)]);
        break;

    case 'set_email_notify':
        // Permite activar/desactivar notificaciones por email.
        // Para desactivar (0) se requiere contraseÃ±a actual.
        ensure_users_email_notify_column($pdo);
        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $user_id = (int)($input['user_id'] ?? 0);
        $value = (int)($input['email_notify'] ?? 1);
        $password = (string)($input['password'] ?? '');
        if (!$user_id) { json_err('Usuario invÃ¡lido'); }

        $stmt = $pdo->prepare("SELECT id, password FROM users WHERE id = ? LIMIT 1");
        $stmt->execute([$user_id]);
        $u = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$u) { json_err('Usuario no encontrado'); }

        if ($value === 0) {
            if ($password === '' || !password_verify($password, (string)$u['password'])) {
                echo json_encode(['ok' => false, 'message' => 'ContraseÃ±a incorrecta']);
                break;
            }
        }

        $stmt = $pdo->prepare("UPDATE users SET email_notify = ? WHERE id = ?");
        $ok = $stmt->execute([$value ? 1 : 0, $user_id]);
        echo json_encode(['ok' => (bool)$ok]);
        break;

    case 'forgot_password':
        // Genera una contraseÃ±a temporal (como en el primer login) y la envÃ­a por email.
        // La contraseÃ±a temporal es vÃ¡lida por 1 hora. La contraseÃ±a normal sigue funcionando.
        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $dni = normalize_dni((string)($input['dni'] ?? ''));

        if ($dni === '') {
            echo json_encode(['ok' => false, 'message' => 'DNI requerido.']);
            break;
        }

        $stmt = $pdo->prepare("SELECT id, name, email, role, tenant_id FROM users WHERE cuil_dni = ? LIMIT 1");
        $stmt->execute([$dni]);
        $u = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$u) {
            echo json_encode(['ok' => false, 'message' => 'No encontramos un usuario con ese DNI.']);
            break;
        }

        $email = trim((string)($u['email'] ?? ''));
        if ($email === '') {
            echo json_encode(['ok' => false, 'message' => 'Este usuario no tiene email cargado.']);
            break;
        }

        ensure_password_resets_table($pdo);
        ensure_password_resets_temp_col($pdo);
        ensure_password_reset_locks_table($pdo);

        $uid = (int)$u['id'];

        try {
            $pdo->beginTransaction();

            // Lock por usuario (60s) para evitar spam
            $stmt = $pdo->prepare("SELECT last_sent_at FROM password_reset_locks WHERE user_id = ? FOR UPDATE");
            $stmt->execute([$uid]);
            $lockRow = $stmt->fetch(PDO::FETCH_ASSOC);

            $nowTs  = time();
            $nowSql = date('Y-m-d H:i:s', $nowTs);

            if ($lockRow && !empty($lockRow['last_sent_at'])) {
                $last = strtotime($lockRow['last_sent_at']);
                if ($last !== false && ($nowTs - $last) < 60) {
                    $pdo->commit();
                    echo json_encode([
                        'ok' => true,
                        'masked_email' => mask_email($email),
                        'message' => 'Se enviÃ³ una contraseÃ±a temporal a ' . mask_email($email) . '. RevisÃ¡ tu correo.'
                    ]);
                    break;
                }
                $upd = $pdo->prepare("UPDATE password_reset_locks SET last_sent_at = ? WHERE user_id = ?");
                $upd->execute([$nowSql, $uid]);
            } else {
                $ins = $pdo->prepare("INSERT INTO password_reset_locks (user_id, last_sent_at) VALUES (?, ?)");
                $ins->execute([$uid, $nowSql]);
            }

            // Invalidar temporales anteriores
            $pdo->prepare("UPDATE password_resets SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL")->execute([$uid]);

            // Generar contraseÃ±a temporal (como en primer login)
            $tempPassPlain = generate_temp_password(12);
            $tempPassHash  = password_hash($tempPassPlain, PASSWORD_DEFAULT);
            $expires_at    = date('Y-m-d H:i:s', $nowTs + 3600); // 1 hora

            $stmt = $pdo->prepare("INSERT INTO password_resets (user_id, token_hash, temp_password_hash, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)");
            $stmt->execute([
                $uid,
                hash('sha256', bin2hex(random_bytes(16))), // token_hash placeholder (not used for this flow)
                $tempPassHash,
                $expires_at,
                $_SERVER['REMOTE_ADDR'] ?? null,
                substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 255)
            ]);

            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            echo json_encode(['ok' => false, 'message' => 'Error interno.']);
            break;
        }

        // Enviar email con la contraseÃ±a temporal
        $loginUrl = site_base_url() . '/';
        $userName = htmlspecialchars($u['name'] ?? 'Usuario');

        $subject = "ContraseÃ±a temporal - RecibosPlus";
        $text = "Hola " . ($u['name'] ?? 'Usuario') . ",\n\n"
              . "Recibimos un pedido para recuperar tu contraseÃ±a.\n\n"
              . "Tu contraseÃ±a temporal es: {$tempPassPlain}\n\n"
              . "Esta contraseÃ±a es vÃ¡lida por 1 hora. Al ingresar, el sistema te pedirÃ¡ que elijas una contraseÃ±a nueva.\n\n"
              . "Si no solicitaste esto, podÃ©s ignorar este email y seguir usando tu contraseÃ±a actual.\n\n"
              . "IngresÃ¡ aquÃ­: {$loginUrl}\n\n"
              . "â€” RecibosPlus\n";

        $html = "<div style='font-family:Arial,sans-serif;max-width:480px;margin:0 auto;'>"
              . "<p>Hola <b>{$userName}</b>,</p>"
              . "<p>Recibimos un pedido para recuperar tu contraseÃ±a.</p>"
              . "<div style='background:#f0f9ff;border:1px solid #bae6fd;border-radius:12px;padding:18px;margin:16px 0;text-align:center;'>"
              . "<p style='margin:0 0 6px;color:#64748b;font-size:13px;'>Tu contraseÃ±a temporal:</p>"
              . "<p style='margin:0;font-size:22px;font-weight:800;letter-spacing:2px;color:#0369a1;'>" . htmlspecialchars($tempPassPlain) . "</p>"
              . "</div>"
              . "<p><b>VÃ¡lida por 1 hora.</b> Al ingresar, el sistema te pedirÃ¡ que elijas una contraseÃ±a nueva.</p>"
              . "<p style='color:#64748b;font-size:13px;'>Si no solicitaste esto, podÃ©s ignorar este email y seguir usando tu contraseÃ±a actual.</p>"
              . "<p><a href='{$loginUrl}' style='display:inline-block;padding:10px 24px;background:#2563eb;color:#fff;text-decoration:none;border-radius:8px;font-weight:700;'>Ingresar a RecibosPlus</a></p>"
              . "<p>â€” RecibosPlus</p>"
              . "</div>";

        $sent = send_mail_safe($email, $subject, $text, $html);

        if (!$sent) {
            echo json_encode(['ok' => false, 'message' => 'No se pudo enviar el correo. VerificÃ¡ la configuraciÃ³n SMTP.']);
            break;
        }

        echo json_encode([
            'ok' => true,
            'masked_email' => mask_email($email),
            'message' => 'Se enviÃ³ una contraseÃ±a temporal a ' . mask_email($email) . '. Es vÃ¡lida por 1 hora.'
        ]);
        break;



    case 'reset_password':
        // Valida token de recuperaciÃ³n y define una nueva contraseÃ±a
        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $token = trim((string)($input['token'] ?? ''));
        $newPass = (string)($input['new_password'] ?? ($input['password'] ?? ''));
        if ($token === '' || $newPass === '') {
            echo json_encode(['ok' => false, 'message' => 'Datos incompletos']);
            break;
        }
        if (strlen($newPass) < 8) {
            echo json_encode(['ok' => false, 'message' => 'La contraseÃ±a debe tener al menos 8 caracteres']);
            break;
        }

        ensure_password_resets_table($pdo);
        $token_hash = hash('sha256', $token);
        $stmt = $pdo->prepare("SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token_hash = ? LIMIT 1");
        $stmt->execute([$token_hash]);
        $r = $stmt->fetch();
        if (!$r) {
            echo json_encode(['ok' => false, 'message' => 'Link invÃ¡lido']);
            break;
        }
        if (!empty($r['used_at'])) {
            echo json_encode(['ok' => false, 'message' => 'Este link ya fue utilizado']);
            break;
        }
        if (strtotime((string)$r['expires_at']) < time()) {
            echo json_encode(['ok' => false, 'message' => 'Este link venciÃ³']);
            break;
        }

        $hash = password_hash($newPass, PASSWORD_DEFAULT);
        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare("UPDATE users SET password = ?, first_login = FALSE WHERE id = ?");
            $stmt->execute([$hash, (int)$r['user_id']]);
            $stmt = $pdo->prepare("UPDATE password_resets SET used_at = NOW() WHERE id = ?");
            $stmt->execute([(int)$r['id']]);
            $pdo->commit();
            echo json_encode(['ok' => true]);
        } catch (Throwable $e) {
            $pdo->rollBack();
            echo json_encode(['ok' => false, 'message' => 'No se pudo actualizar la contraseÃ±a']);
        }
        break;

    case 'get_documents':
        $user_id = (int)($_GET['user_id'] ?? 0);
        ensure_signed_file_path_column($pdo);
        ensure_employer_signature_columns($pdo);

        $HAS_DOC_TYPE = column_exists($pdo, 'documents', 'doc_type');
        $HAS_SIGNED_FILE = column_exists($pdo, 'documents', 'signed_file_path');
        $HAS_EMP_SIG = column_exists($pdo, 'documents', 'employer_signature_data');
        $HAS_EMP_SIGNED_AT = column_exists($pdo, 'documents', 'employer_signed_at');

        $signedFileSel = $HAS_SIGNED_FILE ? "COALESCE(signed_file_path,'')" : "''";
        $sigDataSel    = "COALESCE(signature_data,'')";
        $statusSel     = "COALESCE(status,'')";

        // Consideramos firmado SOLO si existe el PDF firmado.
        // Si la columna signed_file_path no existe (instalaciÃ³n vieja), caemos al criterio por signature_data.
        $isSignedExpr = $HAS_SIGNED_FILE
            ? "(TRIM($signedFileSel) <> '')"
            : "(LENGTH(TRIM($sigDataSel)) > 30)";

        $sql = "SELECT id, period, type,
                       CASE WHEN $isSignedExpr THEN 'firmado' ELSE 'pendiente' END AS status,
                       file_path,
                       signature_data,
                       CASE WHEN $isSignedExpr THEN signed_at ELSE NULL END AS signed_at,
                       created_at,
                       CASE WHEN $isSignedExpr THEN 1 ELSE 0 END AS is_signed"
             . ($HAS_DOC_TYPE ? ", doc_type" : ", type AS doc_type")
             . ($HAS_SIGNED_FILE ? ", signed_file_path" : ", '' AS signed_file_path")
             . ($HAS_EMP_SIG ? ", employer_signature_data" : ", '' AS employer_signature_data")
             . ($HAS_EMP_SIGNED_AT ? ", employer_signed_at" : ", NULL AS employer_signed_at")
             . " FROM documents WHERE user_id = ? ORDER BY created_at DESC";
        $stmt = $pdo->prepare($sql);
        $stmt->execute([$user_id]);
        echo json_encode(['ok' => true, 'data' => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
        break;

case 'sign_document':
        // Recibe la firma manuscrita y actualiza el documento como firmado
        // Aceptar firma desde distintos nombres de campo (compatibilidad con versiones viejas)
        $signatureTmp = null;
        if (isset($_FILES['signature']) && ($_FILES['signature']['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_OK) {
            $signatureTmp = $_FILES['signature']['tmp_name'];
        } elseif (isset($_FILES['signature_file']) && ($_FILES['signature_file']['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_OK) {
            $signatureTmp = $_FILES['signature_file']['tmp_name'];
        }
        $signatureRaw = null;
        if ($signatureTmp) {
            $signatureRaw = @file_get_contents($signatureTmp);
        } elseif (!empty($_POST['signature_data'])) {
            $sig = (string)$_POST['signature_data'];
            if (strpos($sig, 'base64,') !== false) {
                $sig = explode('base64,', $sig, 2)[1];
            }
            $signatureRaw = base64_decode($sig);
        }
        if (!$signatureRaw) {
            echo json_encode(['ok' => false, 'message' => 'No se enviÃ³ la firma']);
            break;
        }

        // Aceptar id del documento desde distintos nombres (compatibilidad)
        $doc_id = $_POST['doc_id'] ?? ($_POST['document_id'] ?? ($_POST['receipt_id'] ?? 0));
        $password = $_POST['password'] ?? '';
        $user_id = $_POST['user_id'] ?? 0;
        $save_signature = $_POST['save_signature'] ?? '0'; // Feature 3: guardar firma
        // Verificar contraseÃ±a
        $stmt = $pdo->prepare("SELECT password FROM users WHERE id = ?");
        $stmt->execute([$user_id]);
        $user = $stmt->fetch();
        if (!$user || !password_verify($password, $user['password'])) {
            echo json_encode(['ok' => false, 'message' => 'ContraseÃ±a incorrecta']);
            break;
        }
        // Convertir firma a base64
        $signatureData = base64_encode($signatureRaw);

        // Obtener datos del documento para embeber firma en PDF
        $docTypeCol = column_exists($pdo, 'documents', 'doc_type') ? "COALESCE(NULLIF(doc_type,''), type) AS doc_type" : 'type AS doc_type';
        $stmtDoc = $pdo->prepare("SELECT file_path, tenant_id, signature_side, {$docTypeCol} FROM documents WHERE id = ? AND user_id = ?");
        $stmtDoc->execute([$doc_id, $user_id]);
        $docData = $stmtDoc->fetch();

        // ConfiguraciÃ³n de firma: tipo de doc â†’ pÃ¡gina + lado + posiciÃ³n Y
        ensure_signature_side_columns($pdo);
        $sigSide    = 'right';
        $sigPage    = null;   // null = todas las pÃ¡ginas
        $sigYRatio  = 0.87;

        if ($docData && !empty($docData['file_path'])) {
            $origPdfForDetect = __DIR__ . '/uploads/documents/' . $docData['file_path'];
            // Si el doc_type ya indica Alta/Baja, la funciÃ³n retorna config fija SIN leer el PDF
            $sigConfig  = detect_doc_signature_config($origPdfForDetect, $docData['doc_type'] ?? '');
            $sigSide    = $sigConfig['side'];
            $sigPage    = $sigConfig['sign_page'];
            $sigYRatio  = $sigConfig['y_ratio'];
        }

        // Si en BD tiene lado guardado explÃ­citamente, respetarlo (solo para recibos)
        $storedSide = ($docData && isset($docData['signature_side']))
            ? normalize_signature_side($docData['signature_side'])
            : null;
        if ($storedSide && $sigPage === null) {
            // Solo sobreescribir el lado si no es constancia (que tiene pÃ¡gina fija)
            $sigSide = $storedSide;
        }

        $signedFilePath = '';
        if ($docData && $docData['file_path']) {
            $upload_dir = __DIR__ . '/uploads/documents/';
            $origPdf = $upload_dir . $docData['file_path'];

            // Embebido de firma SIN shell_exec: fallback con Imagick.
            // IMPORTANTE: en algunos hostings sys_get_temp_dir() no es escribible por open_basedir.
            // Usamos una carpeta temporal dentro de /uploads.
            if ($signatureData && file_exists($origPdf)) {
                $tmpDir = __DIR__ . '/uploads/tmp/';
                if (!is_dir($tmpDir)) { @mkdir($tmpDir, 0755, true); }
                if (!is_dir($tmpDir) || !is_writable($tmpDir)) {
                    echo json_encode(['ok' => false, 'message' => 'No se pudo preparar la carpeta temporal para firmar (uploads/tmp).']);
                    break;
                }

                $sigBase = tempnam($tmpDir, 'sig_');
                if ($sigBase === false) {
                    echo json_encode(['ok' => false, 'message' => 'No se pudo crear archivo temporal para la firma.']);
                    break;
                }
                $sigTmpFile = $sigBase . '.png';
                @unlink($sigBase);

                // Normalizar si viene como data URL
                if (strpos($signatureData, 'base64,') !== false) {
                    $signatureData = substr($signatureData, strpos($signatureData, 'base64,') + 7);
                }
                if (@file_put_contents($sigTmpFile, base64_decode($signatureData)) === false) {
                    echo json_encode(['ok' => false, 'message' => 'No se pudo guardar la firma temporal.']);
                    break;
                }

                // Guardamos siempre en /uploads/documents/signed/
                $signedDir = $upload_dir . 'signed/';
                if (!is_dir($signedDir)) @mkdir($signedDir, 0775, true);
                $signedName = 'signed_' . $doc_id . '_' . $user_id . '_' . time() . '.pdf';
                $signedFullPath = $signedDir . $signedName;

                $okEmbed = false;

                // Alta / Baja ARCA: usar detecciÃ³n dinÃ¡mica de posiciÃ³n + fecha/hora
                $dtCheck = normalize_doc_type_key((string)($docData['doc_type'] ?? ''));
                if (in_array($dtCheck, ['alta', 'baja', 'constancia'], true)) {
                    // Constancias ARCA (Alta/Baja): firma fija a 16.7cm desde arriba en A4 (y_ratio=0.5623), pÃ¡gina 1, columna derecha
                    $okEmbed = rp_embed_arca_constancia($origPdf, $sigTmpFile, $signedFullPath);
} else {
                    $okEmbed = rp_embed_signature_pdf_imagick($origPdf, $sigTmpFile, $signedFullPath, $sigSide, $sigPage ?? null, $sigYRatio ?? 0.87);
                }

                if ($okEmbed) {
                    $signedFilePath = 'signed/' . $signedName;
                }
                @unlink($sigTmpFile);
            }
        }

        // Si no se pudo generar el PDF firmado, no marcamos como firmado.
        if (!$signedFilePath) {
            echo json_encode(['ok' => false, 'message' => 'No se pudo incrustar la firma en el PDF']);
            break;
        }

        $signedAt = rp_now_ba();
        $sqlUpdate = "UPDATE documents SET status = 'firmado', signature_data = ?, signed_at = ?";
        $paramsUpdate = [$signatureData, $signedAt];
        if ($signedFilePath && column_exists($pdo, 'documents', 'signed_file_path')) {
            $sqlUpdate .= ", signed_file_path = ?";
            $paramsUpdate[] = $signedFilePath;
        }
        if (column_exists($pdo, 'documents', 'signature_side')) {
            // Persistimos el lado usado/definido para este documento
            $sqlUpdate .= ", signature_side = COALESCE(signature_side, ?)";
            $paramsUpdate[] = $sigSide ?? 'right';
        }
        $sqlUpdate .= " WHERE id = ? AND user_id = ?";
        $paramsUpdate[] = $doc_id;
        $paramsUpdate[] = $user_id;

        $stmt = $pdo->prepare($sqlUpdate);
        $ok = $stmt->execute($paramsUpdate);

        // Feature 3: Guardar firma para reutilizaciÃ³n futura
        if ($save_signature === '1') {
            ensure_table_saved_signatures($pdo);
            $stmt2 = $pdo->prepare("REPLACE INTO saved_signatures (user_id, signature_data) VALUES (?, ?)");
            $stmt2->execute([$user_id, $signatureData]);
        }

        // Feature 3: Registrar log de firma
        ensure_table_signature_log($pdo);
        $ip = $_SERVER['REMOTE_ADDR'] ?? '';
        $ua = $_SERVER['HTTP_USER_AGENT'] ?? '';
        $stmt3 = $pdo->prepare("INSERT INTO signature_log (user_id, document_id, method, ip_address, user_agent) VALUES (?,?,'manual',?,?)");
        $stmt3->execute([$user_id, $doc_id, $ip, $ua]);

        echo json_encode(['ok' => $ok, 'signed_file' => $signedFilePath ?: null, 'doc_id' => (int)$doc_id]);
        break;

    case 'add_request':
        // Registra una nueva solicitud de vacaciones o licencia mÃ©dica
        $user_id = (int)($_POST['user_id'] ?? 0);
        $tenant_id = (int)($_POST['tenant_id'] ?? 0);
        if (!$tenant_id || !tenant_exists($pdo, $tenant_id)) {
            json_err('Empresa invÃ¡lida');
        }
        if ($HAS_TENANTS_IS_ACTIVE && !tenant_is_active($pdo, $tenant_id)) {
            json_err('La empresa estÃ¡ desactivada');
        }
        ensure_requests_status_column($pdo);
        ensure_requests_certificate_columns($pdo);
        $type = trim((string)($_POST['type'] ?? ''));
        // Algunos formularios pueden enviar el tipo vacÃ­o (por ejemplo, licencia mÃ©dica).
        // En ese caso, seteamos un tipo por defecto para que RRHH lo vea en su agenda.
        if ($type === '') {
            $type = 'LICENCIA MEDICA';
        }
        $start_date = $_POST['start_date'] ?? '';
        $end_date = $_POST['end_date'] ?? '';
        $comments = $_POST['comments'] ?? '';
        $file_path = null;
        if (isset($_FILES['file_attachment'])) {
            $dirReq = __DIR__ . '/uploads/requests/';
            if (!is_dir($dirReq)) { @mkdir($dirReq, 0777, true); }
            $filename = $user_id . '_' . time() . '_' . basename($_FILES['file_attachment']['name']);
            move_uploaded_file($_FILES['file_attachment']['tmp_name'], $dirReq . $filename);
            $file_path = 'uploads/requests/' . $filename;
        }

        // Certificado: requerido para licencias (no vacaciones)
        $isVacation = (stripos((string)$type, 'vac') !== false);
        $cert_required = $isVacation ? 0 : 1;
        $cert_status = null;
        if ($cert_required) {
            $cert_status = $file_path ? 'pendiente' : 'pendiente_adjuntar';
        }

        // Antes de crear una nueva licencia que no sea Vacaciones, ajustamos licencias de vacaciones existentes
        if (!$isVacation) {
            try {
                // Definir fechas de la nueva licencia
                $lStart = new DateTime($start_date);
                $lEnd = ($end_date !== '' ? new DateTime($end_date) : clone $lStart);

                // Buscar solicitudes de vacaciones del mismo usuario y empresa con estado pendiente o aprobado que se superpongan
                $q = $pdo->prepare("SELECT * FROM requests WHERE user_id = ? AND tenant_id = ? AND type LIKE ? AND status IN ('pendiente','aprobado')");
                $q->execute([$user_id, $tenant_id, '%vac%']);
                $vacRows = $q->fetchAll(PDO::FETCH_ASSOC);

                foreach ($vacRows as $vr) {
                    $vStart = new DateTime($vr['start_date']);
                    // Si no hay end_date en vacaciones, considerar un solo dÃ­a
                    $vEnd = ($vr['end_date'] && $vr['end_date'] !== '0000-00-00') ? new DateTime($vr['end_date']) : clone $vStart;
                    // Comprobar superposiciÃ³n: si no se superponen, continuar
                    if ($vEnd < $lStart || $vStart > $lEnd) continue;

                    // Hemos detectado una superposiciÃ³n: dividir o ajustar
                    $before = clone $lStart; $before->modify('-1 day');
                    $after  = clone $lEnd;  $after->modify('+1 day');
                    $id = (int)$vr['id'];

                    if ($vStart < $lStart) {
                        // La vacaciÃ³n comienza antes que la nueva licencia
                        // Actualizamos la fecha de fin para que termine el dÃ­a anterior al inicio de la nueva licencia
                        $newEnd = $before->format('Y-m-d');
                        $up = $pdo->prepare("UPDATE requests SET end_date = ? WHERE id = ?");
                        $up->execute([$newEnd, $id]);
                        // Si ademÃ¡s termina despuÃ©s de la licencia, insertamos un nuevo tramo para despuÃ©s de la licencia
                        if ($vEnd > $lEnd) {
                            $newStart = $after->format('Y-m-d');
                            $ins = $pdo->prepare("INSERT INTO requests (user_id, tenant_id, type, start_date, end_date, comments, file_attachment, status, cert_required, cert_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
                            $ins->execute([
                                $vr['user_id'],
                                $vr['tenant_id'],
                                $vr['type'],
                                $newStart,
                                $vEnd->format('Y-m-d'),
                                $vr['comments'],
                                $vr['file_attachment'],
                                $vr['status'],
                                $vr['cert_required'],
                                $vr['cert_status'],
                            ]);
                        }
                    } else {
                        // La vacaciÃ³n comienza durante o despuÃ©s del inicio de la nueva licencia
                        if ($vEnd > $lEnd) {
                            // La vacaciÃ³n termina despuÃ©s: movemos su inicio al dÃ­a posterior al fin de la licencia
                            $newStart = $after->format('Y-m-d');
                            $up = $pdo->prepare("UPDATE requests SET start_date = ? WHERE id = ?");
                            $up->execute([$newStart, $id]);
                        } else {
                            // La vacaciÃ³n queda completamente dentro de la nueva licencia: la eliminamos
                            $del = $pdo->prepare("DELETE FROM requests WHERE id = ?");
                            $del->execute([$id]);
                        }
                    }
                }
            } catch (Throwable $e) {
                // evitar que cualquier error corte la creaciÃ³n de la nueva solicitud
            }
        }

        $stmt = $pdo->prepare("INSERT INTO requests (user_id, tenant_id, type, start_date, end_date, comments, file_attachment, status, cert_required, cert_status) VALUES (?, ?, ?, ?, ?, ?, ?, 'pendiente', ?, ?)");
        $ok = $stmt->execute([$user_id, $tenant_id, $type, $start_date, $end_date, $comments, $file_path, $cert_required, $cert_status]);
        if ($ok) {
            // Notificar a administradores RRHH de ese tenant con el nombre del empleado
            try {
                $stmtEmpReq = $pdo->prepare("SELECT name FROM users WHERE id = ? LIMIT 1");
                $stmtEmpReq->execute([$user_id]);
                $empReq = $stmtEmpReq->fetch();
                $empReqName = $empReq ? $empReq['name'] : 'Un empleado';
            } catch (Throwable $e) { $empReqName = 'Un empleado'; }

            $stmtAdm = $pdo->prepare("SELECT email FROM users WHERE tenant_id = ? AND role IN ('admin','rrhh')");
            $stmtAdm->execute([$tenant_id]);
            $admins = $stmtAdm->fetchAll();
            foreach ($admins as $adm) {
                if (!empty($adm['email'])) {
                    $to = $adm['email'];
                    $subject = 'El empleado ' . $empReqName . ' enviÃ³ una solicitud de ' . $type;
                    $text = 'El empleado ' . $empReqName . ' enviÃ³ una nueva solicitud de ' . $type . ' para su revisiÃ³n en RecibosPlus.';
                    $html = '<p>El empleado <b>' . htmlspecialchars($empReqName) . '</b> enviÃ³ una nueva solicitud de <b>' . htmlspecialchars($type) . '</b> para su revisiÃ³n en RecibosPlus.</p>'
                          . '<p><b>Tipo:</b> ' . htmlspecialchars($type) . '<br><b>Desde:</b> ' . htmlspecialchars($start_date) . ($end_date ? (' <b>Hasta:</b> ' . htmlspecialchars($end_date)) : '') . '</p>'
                          . '<p>IngresÃ¡ al panel de RRHH para revisarla.</p>';
                    send_mail_safe($to, $subject, $text, $html);
                }
            }
        }
        echo json_encode(['ok' => $ok]);
        break;

    

    case 'update_my_request':
        // Empleado: editar una solicitud propia mientras estÃ© pendiente
        ensure_requests_status_column($pdo);
        ensure_requests_certificate_columns($pdo);
        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $request_id = (int)($input['request_id'] ?? 0);
        $user_id    = (int)($input['user_id'] ?? 0);
        $tenant_id  = (int)($input['tenant_id'] ?? 0);
        $start_date = (string)($input['start_date'] ?? '');
        $end_date   = (string)($input['end_date'] ?? '');
        $comments   = (string)($input['comments'] ?? '');

        if (!$request_id || !$user_id || !$tenant_id || $start_date === '') {
            json_err('Datos incompletos');
        }

        $stmt = $pdo->prepare("SELECT id, user_id, tenant_id, status, type FROM requests WHERE id = ? LIMIT 1");
        $stmt->execute([$request_id]);
        $r = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$r) { json_err('Solicitud no encontrada'); }
        if ((int)$r['user_id'] !== $user_id || (int)$r['tenant_id'] !== $tenant_id) { json_err('No autorizado'); }
        $st = strtolower(trim((string)($r['status'] ?? '')));
        if ($st === '') { $st = 'pendiente'; }
        if ($st !== 'pendiente') { json_err('Solo se puede editar si estÃ¡ pendiente'); }

        $end_date_sql = ($end_date === '' ? null : $end_date);

        $stmt = $pdo->prepare("UPDATE requests SET start_date = ?, end_date = ?, comments = ? WHERE id = ? AND user_id = ? AND tenant_id = ?");
        $ok = $stmt->execute([$start_date, $end_date_sql, $comments, $request_id, $user_id, $tenant_id]);
        echo json_encode(['ok' => (bool)$ok]);
        break;

    case 'cancel_my_request':
        // Empleado: cancelar una solicitud propia mientras estÃ© pendiente
        ensure_requests_status_column($pdo);
        ensure_requests_certificate_columns($pdo);
        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $request_id = (int)($input['request_id'] ?? 0);
        $user_id    = (int)($input['user_id'] ?? 0);
        $tenant_id  = (int)($input['tenant_id'] ?? 0);
        if (!$request_id || !$user_id || !$tenant_id) { json_err('Datos incompletos'); }

        $stmt = $pdo->prepare("SELECT id, user_id, tenant_id, status FROM requests WHERE id = ? LIMIT 1");
        $stmt->execute([$request_id]);
        $r = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$r) { json_err('Solicitud no encontrada'); }
        if ((int)$r['user_id'] !== $user_id || (int)$r['tenant_id'] !== $tenant_id) { json_err('No autorizado'); }
        $st = strtolower(trim((string)($r['status'] ?? '')));
        if ($st === '') { $st = 'pendiente'; }
        if ($st !== 'pendiente') { json_err('Solo se puede cancelar si estÃ¡ pendiente'); }

        $stmt = $pdo->prepare("UPDATE requests SET status = 'cancelado' WHERE id = ? AND user_id = ? AND tenant_id = ?");
        $ok = $stmt->execute([$request_id, $user_id, $tenant_id]);
        echo json_encode(['ok' => (bool)$ok]);
        break;
case 'update_request_status':
        // Actualiza el estado de la solicitud (pendiente, aprobado, rechazado, notificado)
        ensure_requests_status_column($pdo);
        ensure_requests_certificate_columns($pdo);
        $input = json_decode(file_get_contents('php://input'), true);
        $req_id = (int)($input['request_id'] ?? 0);
        $status = (string)($input['status'] ?? '');

        if (!$req_id) { echo json_encode(['ok' => false, 'message' => 'Solicitud invÃ¡lida']); break; }
        if (!in_array($status, ['pendiente', 'aprobado', 'rechazado', 'notificado'])) {
            echo json_encode(['ok' => false, 'message' => 'Estado no vÃ¡lido']);
            break;
        }

        $stmt = $pdo->prepare("UPDATE requests SET status = ? WHERE id = ?");
        $ok = $stmt->execute([$status, $req_id]);

        // Notificar al empleado por email al aprobar/rechazar
        if ($ok && in_array($status, ['aprobado', 'rechazado'])) {
            try {
                $q = $pdo->prepare("SELECT r.type, r.start_date, r.end_date, u.email, u.name AS user_name, t.name AS tenant_name
                                    FROM requests r
                                    JOIN users u ON u.id = r.user_id
                                    LEFT JOIN tenants t ON t.id = r.tenant_id
                                    WHERE r.id = ?");
                $q->execute([$req_id]);
                $row = $q->fetch();
                if ($row && !empty($row['email'])) {
                    $estadoTxt = ($status === 'aprobado') ? 'Aprobada' : 'Rechazada';
                    $rango = $row['start_date'] . ($row['end_date'] ? (' a ' . $row['end_date']) : '');
                    $empresa = $row['tenant_name'] ?: 'Tu empresa';

	                    $subject = "Solicitud {$estadoTxt} - RecibosPlus";
	                    $body = "<p>Hola " . htmlspecialchars($row['user_name']) . ",</p>"
	                          . "<p>Tu solicitud fue <b>{$estadoTxt}</b>.</p>"
	                          . "<p><b>Tipo:</b> " . htmlspecialchars($row['type']) . "<br>"
	                          . "<b>Fechas:</b> " . htmlspecialchars($rango) . "<br>"
	                          . "<b>Empresa:</b> " . htmlspecialchars($empresa) . "</p>"
	                          . "<p>PodÃ©s ver el detalle ingresando a la plataforma.</p>"
	                          . "<p>â€” RecibosPlus</p>";
	                    $text = "Hola {$row['user_name']},\n\n" .
	                            "Tu solicitud fue {$estadoTxt}.\n" .
	                            "Tipo: {$row['type']}\n" .
	                            "Fechas: {$rango}\n" .
	                            "Empresa: {$empresa}\n\n" .
	                            "â€” RecibosPlus";
	                    send_mail_safe($row['email'], $subject, $text, $body);
                }
            } catch (Exception $e) {
                // no interrumpir
            }
        }

        echo json_encode(['ok' => $ok]);
        break;

    case 'update_request_cert_status':
        // RRHH aprueba/rechaza el certificado de una licencia
        ensure_requests_status_column($pdo);
        ensure_requests_certificate_columns($pdo);
        $input = json_decode(file_get_contents('php://input'), true);
        $req_id = (int)($input['request_id'] ?? 0);
        $cert_status = trim((string)($input['cert_status'] ?? ''));
        if (!$req_id) { echo json_encode(['ok' => false, 'message' => 'Solicitud invÃ¡lida']); break; }
        if (!in_array($cert_status, ['pendiente', 'pendiente_adjuntar', 'aprobado', 'rechazado'], true)) {
            echo json_encode(['ok' => false, 'message' => 'Estado de certificado no vÃ¡lido']);
            break;
        }
        $stmt = $pdo->prepare("UPDATE requests SET cert_status = ? WHERE id = ?");
        $ok = $stmt->execute([$cert_status, $req_id]);

        // Notificar al empleado por email
        if ($ok && in_array($cert_status, ['aprobado', 'rechazado'], true)) {
            try {
                $q = $pdo->prepare("SELECT r.type, r.start_date, r.end_date, u.email, u.name AS user_name, t.name AS tenant_name
                                    FROM requests r
                                    JOIN users u ON u.id = r.user_id
                                    LEFT JOIN tenants t ON t.id = r.tenant_id
                                    WHERE r.id = ?");
                $q->execute([$req_id]);
                $row = $q->fetch();
                if ($row && !empty($row['email'])) {
                    $estadoTxt = ($cert_status === 'aprobado') ? 'Aprobado' : 'Rechazado';
                    $rango = $row['start_date'] . ($row['end_date'] ? (' a ' . $row['end_date']) : '');
                    $empresa = $row['tenant_name'] ?: 'Tu empresa';
                    $subject = "Certificado {$estadoTxt} - RecibosPlus";
                    $body = "<p>Hola " . htmlspecialchars($row['user_name']) . ",</p>"
                          . "<p>Tu <b>certificado</b> fue <b>{$estadoTxt}</b>.</p>"
                          . "<p><b>Tipo:</b> " . htmlspecialchars($row['type']) . "<br>"
                          . "<b>Fechas:</b> " . htmlspecialchars($rango) . "<br>"
                          . "<b>Empresa:</b> " . htmlspecialchars($empresa) . "</p>"
                          . "<p>â€” RecibosPlus</p>";
                    $text = "Hola {$row['user_name']},\n\nTu certificado fue {$estadoTxt}.\nTipo: {$row['type']}\nFechas: {$rango}\nEmpresa: {$empresa}\n\nâ€” RecibosPlus";
                    send_mail_safe($row['email'], $subject, $text, $body);
                }
            } catch (Exception $e) {
                // no interrumpir
            }
        }
        echo json_encode(['ok' => $ok]);
        break;

    case 'upload_request_certificate':
        // Empleado adjunta/reemplaza certificado para una solicitud existente
        ensure_requests_status_column($pdo);
        ensure_requests_certificate_columns($pdo);
        $req_id = (int)($_POST['request_id'] ?? 0);
        $user_id = (int)($_POST['user_id'] ?? 0);
        if (!$req_id || !$user_id) { json_err('Datos invÃ¡lidos'); }
        if (!isset($_FILES['file_attachment'])) { json_err('No se adjuntÃ³ el certificado'); }

        // Verificar que la solicitud pertenezca al empleado
        $q = $pdo->prepare("SELECT tenant_id, user_id, type FROM requests WHERE id = ?");
        $q->execute([$req_id]);
        $req = $q->fetch();
        if (!$req) { json_err('Solicitud invÃ¡lida'); }
        if ((int)$req['user_id'] !== $user_id) { json_err('No autorizado'); }
        $tenant_id = (int)$req['tenant_id'];

        $dirReq = __DIR__ . '/uploads/requests/';
        if (!is_dir($dirReq)) { @mkdir($dirReq, 0777, true); }
        $filename = $user_id . '_' . time() . '_' . basename($_FILES['file_attachment']['name']);
        move_uploaded_file($_FILES['file_attachment']['tmp_name'], $dirReq . $filename);
        $file_path = 'uploads/requests/' . $filename;

        // Asegurar cert_required segun tipo
        $isVacation = (stripos((string)$req['type'], 'vac') !== false);
        $cert_required = $isVacation ? 0 : 1;
        $stmt = $pdo->prepare("UPDATE requests SET file_attachment = ?, cert_required = ?, cert_status = 'pendiente' WHERE id = ?");
        $ok = $stmt->execute([$file_path, $cert_required, $req_id]);

        // Notificar a RRHH
        if ($ok) {
            try {
                // Obtener nombre del empleado
                $stmtEmpCert = $pdo->prepare("SELECT name FROM users WHERE id = ? LIMIT 1");
                $stmtEmpCert->execute([$user_id]);
                $empCert = $stmtEmpCert->fetch();
                $empCertName = $empCert ? $empCert['name'] : 'Un empleado';

                $stmtAdm = $pdo->prepare("SELECT email FROM users WHERE tenant_id = ? AND role IN ('admin','rrhh')");
                $stmtAdm->execute([$tenant_id]);
                foreach ($stmtAdm->fetchAll() as $adm) {
                    if (!empty($adm['email'])) {
                        $to = $adm['email'];
                        $subject = 'El empleado ' . $empCertName . ' adjuntÃ³ un certificado';
                        $text = 'El empleado ' . $empCertName . ' adjuntÃ³ un certificado en una solicitud de ' . ($req['type'] ?? 'licencia') . ' pendiente.';
                        $html = '<p>El empleado <b>' . htmlspecialchars($empCertName) . '</b> adjuntÃ³ un <b>certificado</b> en una solicitud de <b>' . htmlspecialchars($req['type'] ?? 'licencia') . '</b> pendiente.</p><p>IngresÃ¡ al panel de RRHH para revisarlo.</p>';
                        send_mail_safe($to, $subject, $text, $html);
                    }
                }
            } catch (Exception $e) {
                // no interrumpir
            }
        }
        echo json_encode(['ok' => $ok, 'file_path' => $file_path]);
        break;


    case 'add_advance':
        // Solicitud de adelanto de sueldo (Empleado)
        ensure_advances_table($pdo);
        ensure_users_email_notify_column($pdo);
        $user_id = (int)($_POST['user_id'] ?? 0);
        $tenant_id = (int)($_POST['tenant_id'] ?? 0);
        if (!$tenant_id || !tenant_exists($pdo, $tenant_id)) {
            json_err('Empresa invÃ¡lida');
        }
        if ($HAS_TENANTS_IS_ACTIVE && !tenant_is_active($pdo, $tenant_id)) {
            json_err('La empresa estÃ¡ desactivada');
        }
        $amount = (float)str_replace(',', '.', (string)($_POST['amount'] ?? '0'));
        if ($amount <= 0) {
            json_err('Monto invÃ¡lido');
        }
        $comments = trim((string)($_POST['comments'] ?? ''));
        $file_path = null;

        if (isset($_FILES['file_attachment'])) {
            $dir = __DIR__ . '/uploads/advances/';
            if (!is_dir($dir)) { @mkdir($dir, 0777, true); }
            $filename = $user_id . '_' . time() . '_' . basename($_FILES['file_attachment']['name']);
            move_uploaded_file($_FILES['file_attachment']['tmp_name'], $dir . $filename);
            $file_path = 'uploads/advances/' . $filename;
        }

        $stmt = $pdo->prepare("INSERT INTO rp_advances (tenant_id, user_id, amount, comments, file_attachment, status) VALUES (?, ?, ?, ?, ?, 'pendiente')");
        $ok = $stmt->execute([$tenant_id, $user_id, $amount, $comments, $file_path]);
        if ($ok) {
            // Notificar a RRHH
            try {
                // Compatibilidad: la columna es cuil_dni (login DNI)
                $stmtEmp = $pdo->prepare("SELECT name, cuil_dni AS dni FROM users WHERE id = ? LIMIT 1");
                $stmtEmp->execute([$user_id]);
                $emp = $stmtEmp->fetch() ?: ['name' => 'Empleado', 'dni' => ''];

                $stmtAdm = $pdo->prepare("SELECT email, email_notify, name FROM users WHERE tenant_id = ? AND role IN ('admin','rrhh')");
                $stmtAdm->execute([$tenant_id]);
                foreach ($stmtAdm->fetchAll() as $adm) {
                    if (!empty($adm['email']) && (int)($adm['email_notify'] ?? 1) === 1) {
                        $to = $adm['email'];
                        $subject = 'El empleado ' . ($emp['name'] ?? 'Empleado') . ' solicitÃ³ un adelanto de sueldo';
                        $montoFmt = '$ ' . number_format($amount, 2, ',', '.');
                        $empName = htmlspecialchars((string)($emp['name'] ?? 'Empleado'));
                        $empDni  = htmlspecialchars((string)($emp['dni'] ?? ''));
                        $text = "Nueva solicitud de adelanto de sueldo. Empleado: {$empName}" . ($empDni ? " (DNI {$empDni})" : '') . ". Monto: {$montoFmt}.";
                        $html = '<p>El empleado <b>' . $empName . '</b>' . ($empDni ? ' (DNI ' . $empDni . ')' : '') . ' ha solicitado un <b>adelanto de sueldo</b>.</p>'
                            . '<ul>'
                            . '<li><b>Empleado:</b> ' . $empName . ($empDni ? ' (DNI ' . $empDni . ')' : '') . '</li>'
                            . '<li><b>Monto:</b> ' . htmlspecialchars($montoFmt) . '</li>'
                            . (!empty($comments) ? '<li><b>Comentario:</b> ' . nl2br(htmlspecialchars($comments)) . '</li>' : '')
                            . '</ul>'
                            . '<p>IngresÃ¡ al panel de RRHH para revisarla.</p>';
                        send_mail_safe($to, $subject, $text, $html);
                    }
                }
            } catch (Exception $e) {
                // no interrumpir
            }
        }
        echo json_encode(['ok' => $ok]);
        break;


    case 'get_advances':
        // Listado de adelantos (RRHH o Empleado)
        ensure_advances_table($pdo);
        $tenant_id = (int)($_GET['tenant_id'] ?? 0);
        if (!$tenant_id || !tenant_exists($pdo, $tenant_id)) {
            json_err('Empresa invÃ¡lida');
        }
        $user_id = (int)($_GET['user_id'] ?? 0); // opcional (para empleado)
        $month = trim((string)($_GET['month'] ?? ''));
        $status = trim((string)($_GET['status'] ?? ''));

        $where = "a.tenant_id = ?";
        $params = [$tenant_id];

        if ($user_id) {
            $where .= " AND a.user_id = ?";
            $params[] = $user_id;
        }
        if ($status !== '') {
            $where .= " AND a.status = ?";
            $params[] = $status;
        }
        if (preg_match('/^\d{4}-\d{2}$/', $month)) {
            $from = $month . '-01';
            $to = date('Y-m-d', strtotime($from . ' +1 month'));
            $where .= " AND a.created_at >= ? AND a.created_at < ?";
            $params[] = $from . ' 00:00:00';
            $params[] = $to . ' 00:00:00';
        }

        $sql = "SELECT a.*, u.name AS user_name, u.cuil_dni AS user_dni, u.email AS user_email, u.legajo AS user_legajo
                FROM rp_advances a
                LEFT JOIN users u ON u.id = a.user_id
                WHERE $where
                ORDER BY a.created_at DESC";
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        echo json_encode(['ok' => true, 'data' => $stmt->fetchAll()]);
        break;


    case 'update_advance_status':
        // RRHH aprueba/rechaza
        ensure_advances_table($pdo);
        $input = json_decode(file_get_contents('php://input'), true);
        $adv_id = (int)($input['advance_id'] ?? 0);
        $status = strtolower((string)($input['status'] ?? ''));
        $decided_by = (int)($input['decided_by'] ?? 0);
        $decision_comment = trim((string)($input['decision_comment'] ?? ''));

        if (!$adv_id) { echo json_encode(['ok' => false, 'message' => 'Solicitud invÃ¡lida']); break; }
        if (!in_array($status, ['pendiente', 'aprobado', 'rechazado'], true)) {
            echo json_encode(['ok' => false, 'message' => 'Estado no vÃ¡lido']);
            break;
        }

        // Validar decisor (rol y tenant) si viene.
        if ($decided_by) {
            // 1) Leer usuario decisor
            $q = $pdo->prepare("SELECT role, tenant_id FROM users WHERE id = ?");
            $q->execute([$decided_by]);
            $decUser = $q->fetch();
            if (!$decUser) { echo json_encode(['ok' => false, 'message' => 'Usuario invÃ¡lido']); break; }

            $r = strtolower((string)($decUser['role'] ?? ''));
            if (!in_array($r, ['rrhh','admin','superadmin'], true)) {
                echo json_encode(['ok' => false, 'message' => 'No autorizado']);
                break;
            }

            // 2) ValidaciÃ³n extra: el adelanto debe pertenecer a la empresa del decisor
            // (salvo superadmin)
            if ($r !== 'superadmin') {
                $q2 = $pdo->prepare("SELECT tenant_id FROM rp_advances WHERE id = ?");
                $q2->execute([$adv_id]);
                $advTenant = (int)($q2->fetchColumn() ?: 0);
                if ($advTenant && (int)($decUser['tenant_id'] ?? 0) !== $advTenant) {
                    echo json_encode(['ok' => false, 'message' => 'No autorizado']);
                    break;
                }
            }
        }

        $stmt = $pdo->prepare("UPDATE rp_advances SET status = ?, decided_at = NOW(), decided_by = ?, decision_comment = ? WHERE id = ?");
        $ok = $stmt->execute([$status, $decided_by ?: null, $decision_comment ?: null, $adv_id]);

        // Notificar al empleado
        if ($ok) {
            try {
                $q = $pdo->prepare("SELECT a.amount, a.created_at, u.email, u.name AS user_name, t.name AS tenant_name
                                    FROM rp_advances a
                                    JOIN users u ON u.id = a.user_id
                                    LEFT JOIN tenants t ON t.id = a.tenant_id
                                    WHERE a.id = ?");
                $q->execute([$adv_id]);
                $row = $q->fetch();
                if ($row && !empty($row['email'])) {
                    $estadoTxt = ($status === 'aprobado') ? 'Aprobada' : (($status === 'rechazado') ? 'Rechazada' : 'Pendiente');
                    $empresa = $row['tenant_name'] ?: 'Tu empresa';
                    $monto = number_format((float)$row['amount'], 2, ',', '.');
                    $subject = "Adelanto de sueldo {$estadoTxt} - RecibosPlus";
                    $body = "<p>Hola " . htmlspecialchars($row['user_name']) . ",</p>"
                          . "<p>Tu solicitud de adelanto de sueldo fue <b>{$estadoTxt}</b>.</p>"
                          . "<p><b>Monto:</b> $ {$monto}<br><b>Empresa:</b> " . htmlspecialchars($empresa) . "</p>"
                          . ($decision_comment ? ("<p><b>Comentario:</b> " . htmlspecialchars($decision_comment) . "</p>") : "")
                          . "<p>â€” RecibosPlus</p>";
                    $text = "Hola {$row['user_name']},\n\n" .
                            "Tu solicitud de adelanto de sueldo fue {$estadoTxt}.\n" .
                            "Monto: $ {$monto}\n" .
                            "Empresa: {$empresa}\n" .
                            ($decision_comment ? ("Comentario: {$decision_comment}\n") : "") .
                            "\nâ€” RecibosPlus";
                    send_mail_safe($row['email'], $subject, $text, $body);
                }
            } catch (Exception $e) {
                // no interrumpir
            }
        }

        echo json_encode(['ok' => $ok]);
        break;

    case 'update_my_advance':
        // Empleado edita su adelanto mientras estÃ© PENDIENTE
        ensure_advances_table($pdo);
        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $adv_id = (int)($input['advance_id'] ?? 0);
        $user_id = (int)($input['user_id'] ?? 0);
        $tenant_id = (int)($input['tenant_id'] ?? 0);
        $amount = (float)($input['amount'] ?? 0);
        $comments = trim((string)($input['comments'] ?? ''));

        if (!$adv_id || !$user_id || !$tenant_id) json_err('Datos incompletos');
        if ($amount <= 0) json_err('Monto invÃ¡lido');

        // Validar propiedad + estado
        $q = $pdo->prepare("SELECT id FROM rp_advances WHERE id = ? AND tenant_id = ? AND user_id = ? AND status = 'pendiente' LIMIT 1");
        $q->execute([$adv_id, $tenant_id, $user_id]);
        if (!$q->fetchColumn()) json_err('No autorizado');

        $stmt = $pdo->prepare("UPDATE rp_advances SET amount = ?, comments = ? WHERE id = ?");
        $ok = $stmt->execute([$amount, $comments ?: null, $adv_id]);
        echo json_encode(['ok' => (bool)$ok]);
        break;

    case 'cancel_my_advance':
        // Empleado cancela su adelanto mientras estÃ© PENDIENTE
        ensure_advances_table($pdo);
        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $adv_id = (int)($input['advance_id'] ?? 0);
        $user_id = (int)($input['user_id'] ?? 0);
        $tenant_id = (int)($input['tenant_id'] ?? 0);

        if (!$adv_id || !$user_id || !$tenant_id) json_err('Datos incompletos');

        $q = $pdo->prepare("SELECT id FROM rp_advances WHERE id = ? AND tenant_id = ? AND user_id = ? AND status = 'pendiente' LIMIT 1");
        $q->execute([$adv_id, $tenant_id, $user_id]);
        if (!$q->fetchColumn()) json_err('No autorizado');

        // Eliminamos definitivamente el registro para que no ensucie el calendario/listado
        $stmt = $pdo->prepare("DELETE FROM rp_advances WHERE id = ?");
        $ok = $stmt->execute([$adv_id]);
        echo json_encode(['ok' => (bool)$ok]);
        break;

    
    case 'add_event':
        // Crea un evento de calendario (RRHH)
        ensure_calendar_tables($pdo);
        $input = json_decode(file_get_contents('php://input'), true);

        $tenant_id = (int)($input['tenant_id'] ?? 0);
        if (!$tenant_id) { json_err('Empresa invÃ¡lida'); }

        if ($HAS_TENANTS_IS_ACTIVE && !tenant_is_active($pdo, $tenant_id)) {
            json_err('La empresa estÃ¡ desactivada');
        }

        $created_by = (int)($input['created_by'] ?? 0);
        $title = trim((string)($input['title'] ?? ''));
        $description = trim((string)($input['description'] ?? ''));
        $event_type = trim((string)($input['event_type'] ?? 'Evento'));
        $start_date = trim((string)($input['start_date'] ?? ''));
        $end_date = trim((string)($input['end_date'] ?? ''));
        $scope_all = !empty($input['scope_all']) ? 1 : 0;
        $user_ids = $input['user_ids'] ?? [];

        if ($title === '' || $start_date === '') { json_err('Datos incompletos'); }
        if ($end_date === '') $end_date = null;

        $stmt = $pdo->prepare("INSERT INTO rp_events (tenant_id, created_by, title, description, event_type, start_date, end_date, scope_all)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
        $ok = $stmt->execute([$tenant_id, $created_by ?: null, $title, $description ?: null, $event_type, $start_date, $end_date, $scope_all]);
        if (!$ok) { json_err('No se pudo crear el evento'); }

        $event_id = (int)$pdo->lastInsertId();

        // AsignaciÃ³n a usuarios especÃ­ficos si no es para todos
        if (!$scope_all) {
            if (!is_array($user_ids) || count($user_ids) === 0) {
                json_err('SeleccionÃ¡ al menos un empleado');
            }
            $ins = $pdo->prepare("INSERT IGNORE INTO rp_event_users (event_id, user_id) VALUES (?, ?)");
            foreach ($user_ids as $uid) {
                $uid = (int)$uid;
                if ($uid > 0) $ins->execute([$event_id, $uid]);
            }
        }

        // Notificar por email a empleados asignados (o a todos los empleados)
        try {
            $recipients = [];
            if ($scope_all) {
                $q = $pdo->prepare("SELECT id, email, name FROM users WHERE tenant_id = ? AND role = 'employee'");
                $q->execute([$tenant_id]);
                $recipients = $q->fetchAll();
            } else {
                $q = $pdo->prepare("SELECT id, email, name FROM users WHERE tenant_id = ? AND role = 'employee' AND id IN (" . implode(',', array_fill(0, count($user_ids), '?')) . ")");
                $params = array_merge([$tenant_id], array_map('intval', $user_ids));
                $q->execute($params);
                $recipients = $q->fetchAll();
            }

            if ($recipients) {
                // Obtener nombre de empresa
                $stmtTnEv = $pdo->prepare("SELECT name FROM tenants WHERE id = ? LIMIT 1");
                $stmtTnEv->execute([$tenant_id]);
                $tenantNameEv = ($stmtTnEv->fetchColumn()) ?: 'Tu empresa';

                $subject = "Nuevo evento de " . $tenantNameEv . " - RecibosPlus";
                $rango = $start_date . ($end_date ? (' a ' . $end_date) : '');
                foreach ($recipients as $r) {
                    if (empty($r['email'])) continue;
                    $body = "<p>Hola " . htmlspecialchars($r['name']) . ",</p>"
                          . "<p>La empresa <b>" . htmlspecialchars($tenantNameEv) . "</b> creÃ³ un nuevo evento en el calendario.</p>"
                          . "<p><b>TÃ­tulo:</b> " . htmlspecialchars($title) . "<br>"
                          . "<b>Tipo:</b> " . htmlspecialchars($event_type) . "<br>"
                          . "<b>Fechas:</b> " . htmlspecialchars($rango) . "</p>"
                          . "<p>PodÃ©s verlo en la plataforma.</p>"
                          . "<p>â€” RecibosPlus</p>";
	                    $text = "Hola {$r['name']},\n\n" .
	                            "La empresa {$tenantNameEv} creÃ³ un nuevo evento en el calendario.\n" .
	                            "TÃ­tulo: {$title}\n" .
	                            "Tipo: {$event_type}\n" .
	                            "Fechas: {$rango}\n\n" .
	                            "PodÃ©s verlo en la plataforma.\n\n" .
	                            "â€” RecibosPlus";
	                    send_mail_safe($r['email'], $subject, $text, $body);
                }
            }
        } catch (Exception $e) {
            // no interrumpir
        }

        json_ok(['event_id' => $event_id]);
        break;

    case 'get_events':
        // Devuelve eventos (todos para RRHH / solo asignados para empleado)
        ensure_calendar_tables($pdo);
        $tenant_id = (int)($_GET['tenant_id'] ?? 0);
        if (!$tenant_id) { json_err('Empresa invÃ¡lida'); }

        $user_id = (int)($_GET['user_id'] ?? 0);

        try {
            /**
             * AdemÃ¡s de los campos de la tabla rp_events incluimos un agregado
             * con los IDs de usuarios asignados al evento (si no es de alcance
             * global). Esto permite que el frontend sepa a quÃ© usuarios se
             * dirige el evento para preseleccionarlos al editar. Usamos
             * GROUP_CONCAT para concatenar los IDs separados por comas y
             * luego los parseamos en la UI. No modificamos la estructura
             * original: simplemente agregamos un campo extra `user_ids`.
             */
            if ($user_id) {
                $stmt = $pdo->prepare("SELECT e.*, GROUP_CONCAT(eu.user_id) AS user_ids,
                        CASE WHEN es.user_id IS NULL THEN 0 ELSE 1 END AS is_seen
                    FROM rp_events e
                    LEFT JOIN rp_event_users eu ON eu.event_id = e.id
                    LEFT JOIN rp_event_users eu2 ON eu2.event_id = e.id AND eu2.user_id = ?
                    LEFT JOIN rp_event_seen es ON es.event_id = e.id AND es.user_id = ?
                    WHERE e.tenant_id = ? AND (e.scope_all = 1 OR eu2.user_id IS NOT NULL)
                    GROUP BY e.id
                    ORDER BY e.start_date DESC, e.id DESC");
                $stmt->execute([$user_id, $user_id, $tenant_id]);
            } else {
                $stmt = $pdo->prepare("SELECT e.*, GROUP_CONCAT(eu.user_id) AS user_ids
                    FROM rp_events e
                    LEFT JOIN rp_event_users eu ON eu.event_id = e.id
                    WHERE e.tenant_id = ?
                    GROUP BY e.id
                    ORDER BY e.start_date DESC, e.id DESC");
                $stmt->execute([$tenant_id]);
            }

            // Agregamos classNames para poder estilizar solo estos eventos en FullCalendar
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
            foreach ($rows as &$row) {
                $row['classNames'] = ['rp-event'];
            }
            unset($row);

            // Wrap events in a `data` array so the frontend can access them via ev.data
            json_ok(['data' => $rows]);
        } catch (Throwable $e) {
            // Si falla el esquema o la consulta, no romper el front con 500.
            error_log("[Vacaciones] get_events error: " . $e->getMessage());
            json_err('No se pudieron cargar los eventos');
        }
        break;

    case 'mark_event_seen':
        // Marca un evento como visto por el empleado
        ensure_calendar_tables($pdo);
        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $tenant_id = (int)($input['tenant_id'] ?? 0);
        $user_id  = (int)($input['user_id'] ?? 0);
        $event_id = (int)($input['event_id'] ?? 0);
        if (!$tenant_id || !$user_id || !$event_id) json_err('Datos incompletos');

        // Validar que el evento pertenezca al tenant y que el usuario estÃ© asignado (o sea global)
        $stmt = $pdo->prepare("SELECT e.id
            FROM rp_events e
            LEFT JOIN rp_event_users eu ON eu.event_id = e.id AND eu.user_id = ?
            WHERE e.id = ? AND e.tenant_id = ? AND (e.scope_all = 1 OR eu.user_id IS NOT NULL)
            LIMIT 1");
        $stmt->execute([$user_id, $event_id, $tenant_id]);
        if (!$stmt->fetchColumn()) json_err('No autorizado');

        $ins = $pdo->prepare("INSERT INTO rp_event_seen (event_id, user_id, seen_at)
                              VALUES (?, ?, NOW())
                              ON DUPLICATE KEY UPDATE seen_at = NOW()");
        $ok = $ins->execute([$event_id, $user_id]);
        echo json_encode(['ok' => (bool)$ok]);
        break;

    case 'get_events_unseen_count':
        // Devuelve cantidad de eventos NO vistos por empleado (badge)
        ensure_calendar_tables($pdo);
        $tenant_id = (int)($_GET['tenant_id'] ?? 0);
        $user_id   = (int)($_GET['user_id'] ?? 0);
        if (!$tenant_id || !$user_id) json_err('Datos incompletos');

        $sql = "SELECT COUNT(DISTINCT e.id)
                FROM rp_events e
                LEFT JOIN rp_event_users eu2 ON eu2.event_id = e.id AND eu2.user_id = ?
                LEFT JOIN rp_event_seen es ON es.event_id = e.id AND es.user_id = ?
                WHERE e.tenant_id = ?
                  AND (e.scope_all = 1 OR eu2.user_id IS NOT NULL)
                  AND es.user_id IS NULL";
        $stmt = $pdo->prepare($sql);
        $stmt->execute([$user_id, $user_id, $tenant_id]);
        $cnt = (int)($stmt->fetchColumn() ?: 0);
        echo json_encode(['ok' => true, 'count' => $cnt]);
        break;

    /*
     * Actualiza los datos de un evento existente.  Permite modificar tÃ­tulo,
     * descripciÃ³n, tipo, fechas y el alcance (todos o usuarios especÃ­ficos).
     *
     * Entrada JSON vÃ­a POST con los campos:
     *   event_id   (int)     ID del evento a actualizar
     *   tenant_id  (int)     ID de la empresa (usado para validar existencia)
     *   title      (string)  Nuevo tÃ­tulo (obligatorio)
     *   description(string)  DescripciÃ³n opcional
     *   event_type (string)  Tipo de evento
     *   start_date (string)  Fecha de inicio (YYYY-MM-DD) obligatoria
     *   end_date   (string)  Fecha de fin (YYYY-MM-DD) opcional
     *   scope_all  (bool|int) 1 si aplica a todos los empleados, 0 de lo contrario
     *   user_ids   (array)   Array de IDs de usuarios cuando scope_all=0
     */
    case 'update_event':
        ensure_calendar_tables($pdo);
        $input = json_decode(file_get_contents('php://input'), true) ?: [];

        $event_id  = (int)($input['event_id'] ?? 0);
        $tenant_id = (int)($input['tenant_id'] ?? 0);
        $title     = trim((string)($input['title'] ?? ''));
        $description = trim((string)($input['description'] ?? ''));
        $event_type  = trim((string)($input['event_type'] ?? 'Evento'));
        $start_date  = trim((string)($input['start_date'] ?? ''));
        $end_date    = trim((string)($input['end_date'] ?? ''));
        $scope_all   = !empty($input['scope_all']) ? 1 : 0;
        $user_ids    = $input['user_ids'] ?? [];

        if (!$event_id || !$tenant_id) {
            json_err('Datos de evento/empresa invÃ¡lidos');
        }

        if ($title === '' || $start_date === '') {
            json_err('CompletÃ¡ tÃ­tulo y fecha de inicio');
        }

        // Verificar que el evento pertenezca a la empresa
        try {
            $stmt = $pdo->prepare("SELECT id FROM rp_events WHERE id = ? AND tenant_id = ? LIMIT 1");
            $stmt->execute([$event_id, $tenant_id]);
            $exists = $stmt->fetchColumn();
            if (!$exists) {
                json_err('Evento inexistente');
            }
        } catch (Throwable $e) {
            json_err('No se pudo actualizar el evento');
        }

        // Actualizar evento
        try {
            $stmt = $pdo->prepare("UPDATE rp_events SET title = ?, description = ?, event_type = ?, start_date = ?, end_date = ?, scope_all = ? WHERE id = ?");
            $ok = $stmt->execute([
                $title,
                $description !== '' ? $description : null,
                $event_type,
                $start_date,
                $end_date !== '' ? $end_date : null,
                $scope_all,
                $event_id
            ]);
            if (!$ok) {
                json_err('No se pudo actualizar el evento');
            }

            // Actualizar asignaciones si no es para todos
            if ($scope_all) {
                // Borrar todas las asignaciones existentes
                $del = $pdo->prepare("DELETE FROM rp_event_users WHERE event_id = ?");
                $del->execute([$event_id]);
            } else {
                if (!is_array($user_ids) || count($user_ids) === 0) {
                    json_err('SeleccionÃ¡ al menos un empleado');
                }
                // Reemplazar asignaciones: borrar las existentes y volver a insertar
                $del = $pdo->prepare("DELETE FROM rp_event_users WHERE event_id = ?");
                $del->execute([$event_id]);
                $ins = $pdo->prepare("INSERT IGNORE INTO rp_event_users (event_id, user_id) VALUES (?, ?)");
                foreach ($user_ids as $uid) {
                    $uid = (int)$uid;
                    if ($uid > 0) $ins->execute([$event_id, $uid]);
                }
            }
            json_ok();
        } catch (Throwable $e) {
            json_err('Error al actualizar el evento');
        }
        break;

    /*
     * Elimina definitivamente un evento del calendario.  Se remueven las
     * asignaciones a usuarios y luego el registro principal.
     *
     * Entrada: se acepta un parÃ¡metro event_id vÃ­a GET (para llamadas
     *  mediante query string) o POST/JSON en el cuerpo con event_id y
     *  tenant_id para validar la empresa.
     */
    case 'delete_event':
        ensure_calendar_tables($pdo);
        $event_id = 0;
        $tenant_id = 0;
        // Permitir event_id/tenant_id por GET
        if (isset($_GET['event_id'])) $event_id = (int)$_GET['event_id'];
        if (isset($_GET['tenant_id'])) $tenant_id = (int)$_GET['tenant_id'];
        // Cargar JSON body si existe
        $in = json_decode(file_get_contents('php://input'), true);
        if (is_array($in)) {
            if (!$event_id) $event_id = (int)($in['event_id'] ?? 0);
            if (!$tenant_id) $tenant_id = (int)($in['tenant_id'] ?? 0);
        }
        if (!$event_id || !$tenant_id) {
            json_err('Datos de evento/empresa invÃ¡lidos');
        }
        // Verificar pertenencia a empresa
        try {
            $stmt = $pdo->prepare("SELECT id FROM rp_events WHERE id = ? AND tenant_id = ? LIMIT 1");
            $stmt->execute([$event_id, $tenant_id]);
            $exists = $stmt->fetchColumn();
            if (!$exists) {
                json_err('Evento inexistente');
            }
        } catch (Throwable $e) {
            json_err('No se pudo borrar el evento');
        }
        try {
            // Borrar asignaciones
            $del = $pdo->prepare("DELETE FROM rp_event_users WHERE event_id = ?");
            $del->execute([$event_id]);
            // Borrar evento
            $delEv = $pdo->prepare("DELETE FROM rp_events WHERE id = ?");
            $delEv->execute([$event_id]);
            json_ok();
        } catch (Throwable $e) {
            json_err('Error al borrar el evento');
        }
        break;

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
    // â•â•â•  MÃ“DULO RECIBOS - Carga, firma digital y gestiÃ³n  â•â•â•
    // â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

    case 'upload_recibo_pdf':
        // Subida de PDF individual (puede tener varias pÃ¡ginas, una por empleado).
        // Cada pÃ¡gina se separa y se asigna al empleado segÃºn CUIL encontrado.
        if (!isset($_FILES['file'])) {
            json_err('No se recibiÃ³ ningÃºn archivo');
        }
        $tenant_id = (int)($_POST['tenant_id'] ?? 0);
        if (!$tenant_id || !tenant_exists($pdo, $tenant_id)) {
            json_err('Empresa invÃ¡lida');
        }
        if ($HAS_TENANTS_IS_ACTIVE && !tenant_is_active($pdo, $tenant_id)) {
            json_err('Empresa desactivada');
        }
        $period  = $_POST['period']   ?? date('Y-m');
        $docType = $_POST['doc_type'] ?? 'recibo';

        // Lado de firma (obligatorio)
        ensure_signature_side_columns($pdo);
        $sigSide = normalize_signature_side($_POST['signature_side'] ?? null);
        if (!$sigSide) {
            json_err('Debes seleccionar el lado de firma del trabajador (Izquierda/Derecha).');
        }
        set_tenant_signature_side($pdo, $tenant_id, $sigSide);
        $tmpFile = $_FILES['file']['tmp_name'];
        $origName = $_FILES['file']['name'];
        $ext = strtolower(pathinfo($origName, PATHINFO_EXTENSION));

        // Asegurar columna signed_file_path
        ensure_signed_file_path_column($pdo);

        if ($ext !== 'pdf') {
            json_err('Solo se aceptan archivos PDF');
        }

        // â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
        // â”€â”€ DETECCIÃ“N TEMPRANA: Empleado no registrado â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        // El frontend (rp-features-patch.js) extrae el CUIL del PDF con PDF.js
        // y lo envÃ­a como pdf_cuil. Si el empleado no existe, devolvemos
        // pending_registration para que el JS muestre el modal de confirmaciÃ³n.
        // Este flujo solo aplica a PDFs con UN solo empleado (cuil conocido).
        // â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
        $pdfCuilR       = preg_replace('/\D/', '', trim($_POST['pdf_cuil']  ?? ''));
        $pdfNameR       = trim($_POST['pdf_name'] ?? '');
        $pdfDniR        = trim($_POST['pdf_dni']  ?? '')
                          ?: ($pdfCuilR && strlen($pdfCuilR) === 11 ? substr($pdfCuilR, 2, 8) : '');
        $confirmCreateR = !empty($_POST['confirm_create']);

        if ($pdfCuilR && strlen($pdfCuilR) === 11) {
            // Buscar si el empleado ya existe en esta empresa
            if ($HAS_USERS_CUIL) {
                $stmtChkR = $pdo->prepare("SELECT id FROM users WHERE cuil = ? AND tenant_id = ? LIMIT 1");
            } else {
                $stmtChkR = $pdo->prepare("SELECT id FROM users WHERE cuil_dni = ? AND tenant_id = ? LIMIT 1");
            }
            $stmtChkR->execute([$pdfCuilR, $tenant_id]);
            $existingEmpR = $stmtChkR->fetch();

            if (!$existingEmpR && !$confirmCreateR) {
                // Guardar PDF temporalmente y pedir confirmaciÃ³n al usuario
                $tmpSavedR = 'pending_' . $pdfCuilR . '_' . time() . '.pdf';
                copy($tmpFile, $upload_dir . $tmpSavedR);
                echo json_encode([
                    'ok'       => 'pending_registration',
                    'cuil'     => $pdfCuilR,
                    'name'     => $pdfNameR,
                    'dni'      => $pdfDniR,
                    'tmp_file' => $tmpSavedR,
                    'period'   => $period,
                    'doc_type' => $docType,
                    'tenant_id'=> $tenant_id,
                    'message'  => 'El empleado con CUIL ' . $pdfCuilR . ' no estÃ¡ registrado.'
                ]);
                break;
            }

            if ($confirmCreateR && !$existingEmpR) {
                // Crear el empleado con los datos confirmados por el admin
                $empNameR2  = trim($_POST['emp_name']  ?? '') ?: $pdfNameR ?: 'Empleado';
                $empEmailR2 = trim($_POST['emp_email'] ?? '');

                $stmtTnR3 = $pdo->prepare("SELECT name FROM tenants WHERE id = ? LIMIT 1");
                $stmtTnR3->execute([$tenant_id]);
                $tenantNameR3 = ($stmtTnR3->fetchColumn()) ?: 'Tu empresa';

                $tmpPassR2  = generate_temp_password(12);
                $passHashR2 = password_hash($tmpPassR2, PASSWORD_DEFAULT);
                $loginUrlR2 = (isset($_SERVER['HTTPS']) ? 'https://' : 'http://') . ($_SERVER['HTTP_HOST'] ?? 'recibosplus.com') . '/';

                $colsR2 = ['name', 'cuil_dni', 'tenant_id', 'role', 'password', 'first_login'];
                $valsR2 = [$empNameR2, $pdfDniR, $tenant_id, 'empleado', $passHashR2, 1];
                if ($HAS_USERS_CUIL)     { $colsR2[] = 'cuil';      $valsR2[] = $pdfCuilR; }
                if ($empEmailR2)          { $colsR2[] = 'email';     $valsR2[] = $empEmailR2; }
                if ($HAS_USERS_IS_ACTIVE) { $colsR2[] = 'is_active'; $valsR2[] = 1; }

                $sqlInsR2 = "INSERT INTO users (" . implode(',', $colsR2) . ") VALUES ("
                           . implode(',', array_fill(0, count($colsR2), '?')) . ")";
                $pdo->prepare($sqlInsR2)->execute($valsR2);
                $newUserIdR2 = (int)$pdo->lastInsertId();
                $newUsers++;

                // Enviar credenciales por email
                if ($empEmailR2) {
                    $subjR2    = "La empresa {$tenantNameR3} te creÃ³ una cuenta en RecibosPlus";
                    $bodyTxtR2 = "Hola {$empNameR2},\n\nLa empresa {$tenantNameR3} te creÃ³ un usuario en RecibosPlus.\n\nDNI: {$pdfDniR}\nContraseÃ±a temporal: {$tmpPassR2}\n\nIngresÃ¡ en: {$loginUrlR2}\nSaludos.";
                    $bodyHtmlR2 = '<p>Hola <b>'.htmlspecialchars($empNameR2).'</b>,</p>'
                                . '<p>La empresa <b>'.htmlspecialchars($tenantNameR3).'</b> te creÃ³ un usuario en RecibosPlus.</p>'
                                . '<p><b>DNI:</b> '.htmlspecialchars($pdfDniR).'<br>'
                                . '<b>ContraseÃ±a temporal:</b> '.htmlspecialchars($tmpPassR2).'</p>'
                                . '<p><a href="'.htmlspecialchars($loginUrlR2).'" style="color:#2563eb">Ingresar a RecibosPlus</a></p>'
                                . '<p>â€” RecibosPlus</p>';
                    send_mail_safe($empEmailR2, $subjR2, $bodyTxtR2, $bodyHtmlR2);
                }

                // Copiar el PDF al directorio de uploads
                $savedTmpR2 = trim($_POST['tmp_file'] ?? '');
                $srcFileR2  = ($savedTmpR2 && file_exists($upload_dir . $savedTmpR2))
                              ? $upload_dir . $savedTmpR2
                              : $tmpFile;

                $newNameR2 = $pdfCuilR . '_' . time() . '_' . $docType . '.pdf';
                copy($srcFileR2, $upload_dir . $newNameR2);
                if ($savedTmpR2 && file_exists($upload_dir . $savedTmpR2)) @unlink($upload_dir . $savedTmpR2);

                // Insertar documento
                $stmtInsR2 = $pdo->prepare(
                    "INSERT INTO documents (user_id, tenant_id, period, type, status, file_path, signature_side)
                     VALUES (?, ?, ?, ?, 'pendiente', ?, ?)"
                );
                $stmtInsR2->execute([$newUserIdR2, $tenant_id, $period, $docType, $newNameR2, $sigSide]);
                $processed++;
                $details[] = ['cuil' => $pdfCuilR, 'name' => $empNameR2, 'new_user' => true];

                // Limpiar temp
                array_map('unlink', glob("$tmpDir/*"));
                @rmdir($tmpDir);

                json_ok([
                    'processed' => $processed,
                    'skipped'   => 0,
                    'new_users' => $newUsers,
                    'details'   => $details,
                    'message'   => "Se procesÃ³ el recibo y se registrÃ³ el empleado {$empNameR2}."
                ]);
                break;
            }
        }
        // â”€â”€ FIN detecciÃ³n empleado no registrado â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€


        $skipped   = 0;
        $newUsers  = 0;
        $details   = [];

        // Intentar usar Python helper para dividir PDF multi-pÃ¡gina
        $pythonHelper = __DIR__ . '/pdf_helper.py';
        $tmpDir = sys_get_temp_dir() . '/rp_split_' . uniqid();
        @mkdir($tmpDir, 0777, true);

        $usePython = file_exists($pythonHelper) && is_executable_python();

        if ($usePython) {
            // Usar Python para dividir PDF por CUIL
            $cmd = escapeshellcmd("python3 " . escapeshellarg($pythonHelper) . " split " . escapeshellarg($tmpFile) . " " . escapeshellarg($tmpDir));
            $output = shell_exec($cmd . ' 2>&1');
            $result = @json_decode($output, true);

            if ($result && $result['ok'] && !empty($result['results'])) {
                foreach ($result['results'] as $r) {
                    if (!$r['cuil']) {
                        $skipped++;
                        $details[] = ['page' => $r['page'], 'cuil' => null, 'error' => $r['error'] ?? 'CUIL no encontrado'];
                        continue;
                    }
                    $cuil = $r['cuil'];
                    $empName = $r['name'] ?? 'Empleado';

                    // Buscar o crear usuario
                    $userId = find_or_create_user_by_cuil($pdo, $cuil, $empName, $tenant_id, $HAS_USERS_CUIL, $HAS_USERS_IS_ACTIVE, $HAS_USERS_FIRST_LOGIN, $newUsers);

                    // Copiar PDF al directorio de uploads
                    $splitFile = $tmpDir . '/' . $r['filename'];
                    if (file_exists($splitFile)) {
                        $newName = $cuil . '_' . time() . '_' . $processed . '.pdf';
                        copy($splitFile, $upload_dir . $newName);

                        $stmt = $pdo->prepare("INSERT INTO documents (user_id, tenant_id, period, type, status, file_path, signature_side) VALUES (?, ?, ?, ?, 'pendiente', ?, ?)");
                        $stmt->execute([$userId, $tenant_id, $period, $docType, $newName, $sigSide]);
                        $processed++;
                        $details[] = ['page' => $r['page'], 'cuil' => $cuil, 'name' => $empName];
                    }
                }
            } else {
                // Fallback: si Python falla, intentar con pdftotext
                $fallbackResult = process_pdf_fallback($tmpFile, $tmpDir, $pdo, $tenant_id, $period, $docType, $upload_dir, $sigSide, $HAS_USERS_CUIL, $HAS_USERS_IS_ACTIVE, $HAS_USERS_FIRST_LOGIN, $processed, $skipped, $newUsers, $details);
                $processed = $fallbackResult['processed'];
                $skipped   = $fallbackResult['skipped'];
                $newUsers  = $fallbackResult['new_users'];
                $details   = $fallbackResult['details'];
            }
        } else {
            // Fallback: usar pdftotext (poppler) o tratar como PDF de una pÃ¡gina
            $fallbackResult = process_pdf_fallback($tmpFile, $tmpDir, $pdo, $tenant_id, $period, $docType, $upload_dir, $sigSide, $HAS_USERS_CUIL, $HAS_USERS_IS_ACTIVE, $HAS_USERS_FIRST_LOGIN, $processed, $skipped, $newUsers, $details);
            $processed = $fallbackResult['processed'];
            $skipped   = $fallbackResult['skipped'];
            $newUsers  = $fallbackResult['new_users'];
            $details   = $fallbackResult['details'];
        }

        // Limpiar archivos temporales
        array_map('unlink', glob("$tmpDir/*"));
        @rmdir($tmpDir);

        // Notificar por email a los empleados
        try {
            // Obtener nombre de la empresa
            $stmtTnR = $pdo->prepare("SELECT name FROM tenants WHERE id = ? LIMIT 1");
            $stmtTnR->execute([$tenant_id]);
            $tenantNameR = ($stmtTnR->fetchColumn()) ?: 'Tu empresa';

            $stmtN = $pdo->prepare("SELECT d.id, u.name, u.email FROM documents d JOIN users u ON d.user_id = u.id WHERE d.tenant_id = ? AND d.period = ? AND d.type = ? ORDER BY d.created_at DESC LIMIT ?");
            $stmtN->execute([$tenant_id, $period, $docType, $processed]);
            foreach ($stmtN->fetchAll() as $doc) {
                if (!empty($doc['email'])) {
                    $subj = "Nuevo recibo de " . $tenantNameR . " disponible - " . $period;
                    $body = "Hola " . $doc['name'] . ",\n\nLa empresa " . $tenantNameR . " cargÃ³ un nuevo recibo en tu cuenta. IngresÃ¡ a RecibosPlus para verlo y firmarlo.\n\nSaludos.";
                    $html = '<p>Hola <b>' . htmlspecialchars($doc['name']) . '</b>,</p><p>La empresa <b>' . htmlspecialchars($tenantNameR) . '</b> cargÃ³ un nuevo recibo de haberes.</p><p><b>PerÃ­odo:</b> ' . htmlspecialchars($period) . '</p><p>IngresÃ¡ al portal para revisarlo y firmarlo.</p><p>â€” RecibosPlus</p>';
                    send_mail_safe($doc['email'], $subj, $body, $html);
                }
            }
        } catch (Exception $ex) { /* silenciar */ }

        json_ok([
            'processed' => $processed,
            'skipped'   => $skipped,
            'new_users' => $newUsers,
            'details'   => $details,
            'message'   => "Se procesaron $processed recibos."
        ]);
        break;

    case 'get_recibos_panel':
        // Panel de estado: devuelve todos los recibos con datos del empleado
        $tenant_id = (int)($_GET['tenant_id'] ?? 0);
        $period    = $_GET['period'] ?? '';

        ensure_signed_file_path_column($pdo);

        ensure_employer_signature_columns($pdo);
        $sql = "SELECT d.id, d.period, d.type, d.status, d.file_path, d.signed_at, d.created_at, d.signature_data,
                       u.name AS employee_name, u.cuil_dni, u.legajo"
             . ($HAS_USERS_CUIL ? ", u.cuil" : ", '' AS cuil")
             . (column_exists($pdo, 'documents', 'signed_file_path')        ? ", d.signed_file_path"       : ", '' AS signed_file_path")
             . (column_exists($pdo, 'documents', 'employer_signature_data') ? ", d.employer_signature_data" : ", '' AS employer_signature_data")
             . (column_exists($pdo, 'documents', 'employer_signed_at')      ? ", d.employer_signed_at"      : ", NULL AS employer_signed_at")
             . (column_exists($pdo, 'documents', 'employer_user_id')        ? ", d.employer_user_id"        : ", NULL AS employer_user_id")
             . " FROM documents d JOIN users u ON d.user_id = u.id WHERE d.tenant_id = ? AND d.type = 'recibo'";
        $params = [$tenant_id];

        if ($period) {
            $sql .= " AND d.period = ?";
            $params[] = $period;
        }
        $sql .= " ORDER BY d.created_at DESC";

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        // Truncar signature_data para no enviar mucho payload (solo necesitamos preview)
        foreach ($rows as &$row) {
            if (!empty($row['signature_data']) && strlen($row['signature_data']) > 500) {
                $row['has_signature'] = true;
                // Mantener signature_data para preview (es base64 de PNG, necesario)
            }
        }
        unset($row);

        json_ok(['data' => $rows]);
        break;


    case 'rebuild_signed_pdf':
        // Regenera el PDF firmado usando signature_data guardada en DB + Imagick
        // Ãštil para documentos firmados cuando faltaba el case sign_recibo
        $doc_id  = (int)($_POST['doc_id'] ?? 0);
        $user_id = (int)($_POST['user_id'] ?? 0); // 0 = SuperAdmin bypass
        if (!$doc_id) json_err('doc_id requerido');

        $selCols = "SELECT d.id, d.file_path, d.type, d.signature_data, d.signed_file_path, d.status, d.tenant_id";
        $selCols .= column_exists($pdo, 'documents', 'doc_type') ? ', d.doc_type' : ", '' AS doc_type";
        $selCols .= " FROM documents d WHERE d.id = ?";
        $binds = [$doc_id];
        if ($user_id > 0) { $selCols .= " AND d.user_id = ?"; $binds[] = $user_id; }
        $stmt = $pdo->prepare($selCols);
        $stmt->execute($binds);
        $doc = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$doc) json_err('Documento no encontrado');
        if ($doc['status'] !== 'firmado') json_err('El documento no estÃ¡ firmado');
        if (empty($doc['signature_data'])) json_err('No hay firma almacenada para este documento');

        // Ya tiene PDF firmado?
        $upload_dir2 = __DIR__ . '/uploads/documents/';
        if (!empty($doc['signed_file_path']) && is_file($upload_dir2 . $doc['signed_file_path'])) {
            json_ok(['signed_file_path' => $doc['signed_file_path'], 'rebuilt' => false]);
        }

        // Reconstruir usando Imagick
        ensure_signed_file_path_column($pdo);
        $origPdf = $upload_dir2 . $doc['file_path'];
        if (!is_file($origPdf)) json_err('PDF original no encontrado en disco');

        $sigData    = base64_decode($doc['signature_data']);
        $sigTmpFile = tempnam(sys_get_temp_dir(), 'rp_sig_') . '.png';
        file_put_contents($sigTmpFile, $sigData);

        $sigConfig2  = detect_doc_signature_config($origPdf, $doc['type'] ?: $doc['doc_type']);
        $sigSide2    = $sigConfig2['side']    ?? 'right';
        $sigPage2    = $sigConfig2['sign_page'] ?? 0;
        $sigYRatio2  = $sigConfig2['y_ratio']  ?? 0.87;

        $signedName2     = pathinfo($doc['file_path'], PATHINFO_FILENAME) . '_firmado.pdf';
        $signedFullPath2 = $upload_dir2 . $signedName2;

        // Alta / Baja ARCA: usar detecciÃ³n dinÃ¡mica de posiciÃ³n + fecha/hora
        $dtCheck3 = normalize_doc_type_key((string)($doc['doc_type'] ?: ($doc['type'] ?? '')));
        if (in_array($dtCheck3, ['alta','baja','constancia'], true)) {
            $ok2 = rp_embed_arca_constancia($origPdf, $sigTmpFile, $signedFullPath2);
        } else {
            $ok2 = rp_embed_signature_pdf_imagick($origPdf, $sigTmpFile, $signedFullPath2, $sigSide2, $sigPage2, $sigYRatio2);
        }
        @unlink($sigTmpFile);

        if (!$ok2) json_err('No se pudo reconstruir el PDF firmado (requiere Imagick)');

        // Guardar ruta en DB
        $pdo->prepare("UPDATE documents SET signed_file_path = ? WHERE id = ?")->execute([$signedName2, $doc_id]);

        json_ok(['signed_file_path' => $signedName2, 'rebuilt' => true]);
        break;

    case 'get_docs_panel':
        // Panel de documentos (Alta / Baja / Certificado) para admin, rrhh y superadmin
        $tenant_id = (int)($_GET['tenant_id'] ?? 0);
        $doc_type_filter = trim($_GET['doc_type'] ?? '');

        ensure_signed_file_path_column($pdo);
        $docTypeCol3 = column_exists($pdo, 'documents', 'doc_type') ? ', d.doc_type' : ", '' AS doc_type";

        $sql = "SELECT d.id, d.period, d.type, d.status, d.file_path, d.signed_at, d.created_at, d.signature_data,
                       u.name AS employee_name, u.cuil_dni, u.id AS employee_user_id, u.legajo"
             . ($HAS_USERS_CUIL ? ", u.cuil" : ", '' AS cuil")
             . (column_exists($pdo, 'documents', 'signed_file_path') ? ", d.signed_file_path" : ", '' AS signed_file_path")
             . $docTypeCol3
             . " FROM documents d JOIN users u ON d.user_id = u.id"
             . " WHERE d.tenant_id = ? AND d.type IN ('alta','baja','certificado')";
        $params = [$tenant_id];

        if ($doc_type_filter && in_array($doc_type_filter, ['alta','baja','certificado'], true)) {
            $sql .= " AND d.type = ?";
            $params[] = $doc_type_filter;
        }

        $sql .= " ORDER BY d.created_at DESC";

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        foreach ($rows as &$row) {
            if (!empty($row['signature_data']) && strlen($row['signature_data']) > 500) {
                $row['has_signature'] = true;
            }
        }
        unset($row);

        json_ok(['data' => $rows]);
        break;

    case 'sign_recibo':
        // Firma digital del recibo por el empleado
        ensure_signed_file_path_column($pdo);
        ensure_document_hash_columns($pdo);

        $docId    = (int)($_POST['receipt_id'] ?? 0);
        $userId   = (int)($_POST['user_id'] ?? 0);
        $password = $_POST['password'] ?? '';

        if (!$docId || !$userId) json_err('Datos incompletos');

        // Verificar contraseÃ±a del empleado
        $stmt = $pdo->prepare("SELECT password FROM users WHERE id = ?");
        $stmt->execute([$userId]);
        $user = $stmt->fetch();
        if (!$user) json_err('Usuario no encontrado');
        if (!verify_password_compat($password, $user['password'])) {
            json_err('ContraseÃ±a incorrecta');
        }

        // Verificar que el documento pertenece al usuario y estÃ¡ pendiente
        $select = "SELECT id, file_path, status, tenant_id";
        if (column_exists($pdo, 'documents', 'original_hash')) $select .= ", original_hash";
        $select .= " FROM documents WHERE id = ? AND user_id = ?";
        $stmt = $pdo->prepare($select);
        $stmt->execute([$docId, $userId]);
        $doc = $stmt->fetch();
        if (!$doc) json_err('Documento no encontrado');
        // Si ya estÃ¡ firmado, devolvemos OK para que el front pueda refrescar el listado.
        if ($doc['status'] === 'firmado') {
            json_ok([
                'already_signed' => true,
                'document_id' => (int)$doc_id,
                'status' => 'firmado'
            ]);
        }

        // Integridad: calcular hash del PDF original y comparar si ya habÃ­a uno guardado
        $origPdfFull = $upload_dir . $doc['file_path'];
        $currentOrigHash = (file_exists($origPdfFull) ? hash_file('sha256', $origPdfFull) : '');
        if (!empty($doc['original_hash']) && $currentOrigHash && $doc['original_hash'] !== $currentOrigHash) {
            json_err('El PDF cambiÃ³ desde que se subiÃ³. VolvÃ© a cargar el recibo y firmÃ¡ nuevamente.');
        }

        // Guardar firma (imagen PNG)
        $signatureData = '';
        if (isset($_FILES['signature']) && $_FILES['signature']['error'] === UPLOAD_ERR_OK) {
            $signatureData = base64_encode(file_get_contents($_FILES['signature']['tmp_name']));
        }

        // Si se enviÃ³ PDF firmado (generado en el cliente con pdf-lib)
        $signedFilePath = '';
        if (isset($_FILES['signed_pdf']) && $_FILES['signed_pdf']['error'] === UPLOAD_ERR_OK) {
            $signedName = pathinfo($doc['file_path'], PATHINFO_FILENAME) . '_firmado.pdf';
            $signedFullPath = $upload_dir . $signedName;
            move_uploaded_file($_FILES['signed_pdf']['tmp_name'], $signedFullPath);
            $signedFilePath = $signedName;
        } else if ($signatureData && file_exists(__DIR__ . '/pdf_helper.py') && is_executable_python()) {
            // Fallback: intentar embeber firma server-side con Python (si el hosting lo permite)
            $sigTmpFile = tempnam(sys_get_temp_dir(), 'sig_') . '.png';
            file_put_contents($sigTmpFile, base64_decode($signatureData));
            $origPdf = $upload_dir . $doc['file_path'];
            $signedName = pathinfo($doc['file_path'], PATHINFO_FILENAME) . '_firmado.pdf';
            $signedFullPath = $upload_dir . $signedName;

            $cmd = escapeshellcmd("python3 " . escapeshellarg(__DIR__ . '/pdf_helper.py') . " embed_signature "
                 . escapeshellarg($origPdf) . " " . escapeshellarg($sigTmpFile) . " " . escapeshellarg($signedFullPath));
            $out = shell_exec($cmd . ' 2>&1');
            $res = @json_decode($out, true);
            if ($res && $res['ok']) {
                $signedFilePath = $signedName;
            }
            @unlink($sigTmpFile);
        } else {
            // En Hostinger (shared) suele estar bloqueado shell_exec, asÃ­ que requerimos el PDF firmado desde el navegador
            json_err('No se pudo generar el PDF firmado. ReintentÃ¡: si persiste, avisÃ¡ a soporte (se requiere insertar la firma en el PDF).');
        }

        // Actualizar documento â€” todos los tipos firman una sola vez
        $sqlUpdate = "UPDATE documents SET status = 'firmado', signature_data = ?, signed_at = NOW()";
        $paramsUpdate = [$signatureData];

        // Guardar hash del original si no existÃ­a
        if ($currentOrigHash && column_exists($pdo, 'documents', 'original_hash')) {
            $sqlUpdate .= ", original_hash = COALESCE(original_hash, ?)";
            $paramsUpdate[] = $currentOrigHash;
        }

        // Hash del PDF firmado (si existe)
        if ($signedFilePath && column_exists($pdo, 'documents', 'signed_hash')) {
            $signedFull = $upload_dir . $signedFilePath;
            $signedHash = (file_exists($signedFull) ? hash_file('sha256', $signedFull) : null);
            if ($signedHash) {
                $sqlUpdate .= ", signed_hash = ?";
                $paramsUpdate[] = $signedHash;
            }
        }
        if ($signedFilePath && column_exists($pdo, 'documents', 'signed_file_path')) {
            $sqlUpdate .= ", signed_file_path = ?";
            $paramsUpdate[] = $signedFilePath;
        }
        $sqlUpdate .= " WHERE id = ? AND user_id = ?";
        $paramsUpdate[] = $docId;
        $paramsUpdate[] = $userId;

        $stmt = $pdo->prepare($sqlUpdate);
        $ok = $stmt->execute($paramsUpdate);

        if ($ok) {

            // âœ… Guardar firma para prÃ³ximos documentos (si el empleado lo eligiÃ³)
            $save_signature = isset($_POST['save_signature']) ? (int)$_POST['save_signature'] : 0;
            if ($save_signature === 1 && !empty($signatureData)) {
                ensure_table_saved_signatures($pdo);
                // En producciÃ³n la tabla no tiene columna updated_at, evitamos error 1054.
                $stmtSave = $pdo->prepare("REPLACE INTO saved_signatures (user_id, signature_data) VALUES (?,?)");
                $stmtSave->execute([$userId, $signatureData]);
            }

            // Registrar log de firma
            ensure_table_signature_log($pdo);
            $ip = $_SERVER['REMOTE_ADDR'] ?? '';
            $ua = $_SERVER['HTTP_USER_AGENT'] ?? '';
            $stmtLog = $pdo->prepare("INSERT INTO signature_log (user_id, document_id, method, ip_address, user_agent) VALUES (?,?,'manual',?,?)");
            $stmtLog->execute([$userId, $docId, $ip, $ua]);

            // Notificar a RRHH/Admin que se firmÃ³ un recibo
            try {
                $stmtEmp = $pdo->prepare("SELECT name FROM users WHERE id = ?");
                $stmtEmp->execute([$userId]);
                $emp = $stmtEmp->fetch();
                $empName = $emp ? $emp['name'] : 'Empleado';

                // Buscar admins/rrhh del tenant
                $stmtAdmins = $pdo->prepare("SELECT email, name FROM users WHERE tenant_id = ? AND role IN ('admin','rrhh') AND is_active = 1 AND email IS NOT NULL AND email != ''");
                $stmtAdmins->execute([$doc['tenant_id']]);
                foreach ($stmtAdmins->fetchAll() as $admin) {
                    $subj = "Recibo firmado por " . $empName;
                    $body = "El empleado $empName firmÃ³ su recibo de haberes. PodÃ©s verlo desde el panel de RecibosPlus.";
                    $html = '<p>El empleado <b>' . htmlspecialchars($empName) . '</b> firmÃ³ su recibo de haberes.</p><p>PodÃ©s verlo desde el panel de Recibos en RecibosPlus.</p>';
                    send_mail_safe($admin['email'], $subj, $body, $html);
                }
            } catch (Exception $ex) { /* silenciar */ }

            json_ok(['signed_file_path' => $signedFilePath]);
        } else {
            json_err('Error al guardar la firma');
        }
        break;


    case 'get_recibo_file':
        // Sirve un archivo PDF de recibo (verificando permisos)
        $docId = (int)($_GET['doc_id'] ?? 0);
        $userId = (int)($_GET['user_id'] ?? 0);
        $type = $_GET['type'] ?? 'original'; // 'original' o 'signed'

        ensure_signed_file_path_column($pdo);

        $stmt = $pdo->prepare("SELECT d.*, u.tenant_id AS user_tenant FROM documents d JOIN users u ON d.user_id = u.id WHERE d.id = ?");
        $stmt->execute([$docId]);
        $doc = $stmt->fetch();

        if (!$doc) { json_err('Documento no encontrado'); }

        $filePath = ($type === 'signed' && !empty($doc['signed_file_path']))
            ? $upload_dir . $doc['signed_file_path']
            : $upload_dir . $doc['file_path'];

        if (!file_exists($filePath)) { json_err('Archivo no encontrado'); }

        header('Content-Type: application/pdf');
        header('Content-Disposition: inline; filename="recibo_' . $doc['period'] . '.pdf"');
        header('Content-Length: ' . filesize($filePath));
        readfile($filePath);
        exit;

        break;
case 'ping':
        json_ok(['pong' => true]);
        break;

    
// ----- SuperAdmin: Borrado fuerte de usuarios (RRHH o Empleados) -----
case 'delete_user_hard':
    $input = json_decode(file_get_contents('php://input'), true);
    $user_id = (int)($input['user_id'] ?? 0);
    $sa_dni = trim($input['superadmin_dni'] ?? '');
    $sa_pass = (string)($input['superadmin_password'] ?? '');
    if (!$user_id) json_err('Usuario invÃ¡lido');
    if ($sa_pass === '') json_err('ConfirmaciÃ³n requerida');

    try {
        // Verificar superadmin (si no llega DNI, valida contra cualquier superadmin)
        $ok = false;
        if ($sa_dni !== '') {
            $stmt = $pdo->prepare("SELECT password FROM users WHERE cuil_dni = ? AND role = 'superadmin' LIMIT 1");
            $stmt->execute([$sa_dni]);
            $su = $stmt->fetch(PDO::FETCH_ASSOC);
            $ok = ($su && verify_password_compat($sa_pass, (string)$su['password']));
        } else {
            $stmt = $pdo->query("SELECT password FROM users WHERE role = 'superadmin'");
            while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
                if (verify_password_compat($sa_pass, (string)$row['password'])) { $ok = true; break; }
            }
        }
        if (!$ok) json_err('ContraseÃ±a incorrecta');

        // No permitir borrar superadmins
        $stmt = $pdo->prepare("SELECT id, role FROM users WHERE id = ? LIMIT 1");
        $stmt->execute([$user_id]);
        $urow = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$urow) json_err('Usuario inexistente');
        if (($urow['role'] ?? '') === 'superadmin') json_err('No se puede eliminar un SuperAdmin');

        $pdo->beginTransaction();
        $stmt = $pdo->prepare("DELETE FROM users WHERE id = ?");
        $stmt->execute([$user_id]);
        $pdo->commit();

        json_ok(['message' => 'Usuario eliminado definitivamente']);
    } catch (Exception $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        json_err('Error: ' . $e->getMessage());
    }
    break;

// ----- RRHH/SuperAdmin: Borrado definitivo de EMPLEADOS con confirmaciÃ³n de contraseÃ±a -----
case 'delete_employee_hard':
    $input = json_decode(file_get_contents('php://input'), true) ?: [];
    $target_user_id = (int)($input['user_id'] ?? 0);
    $actor_dni = trim((string)($input['actor_dni'] ?? ''));
    $actor_pass = (string)($input['actor_password'] ?? '');
    if (!$target_user_id) json_err('Empleado invÃ¡lido');
    if ($actor_dni === '' || $actor_pass === '') json_err('ConfirmaciÃ³n requerida');

    try {
        // Actor (RRHH o SuperAdmin)
        $stmt = $pdo->prepare("SELECT id, role, tenant_id, password FROM users WHERE cuil_dni = ? LIMIT 1");
        $stmt->execute([$actor_dni]);
        $actor = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$actor) json_err('Usuario invÃ¡lido');
        if (!verify_password_compat($actor_pass, (string)($actor['password'] ?? ''))) json_err('ContraseÃ±a incorrecta');
        $actorRole = strtolower((string)($actor['role'] ?? ''));
        if (!in_array($actorRole, ['rrhh','admin','superadmin'], true)) json_err('No autorizado');

        // Target debe ser empleado
        $stmt = $pdo->prepare("SELECT id, role, tenant_id FROM users WHERE id = ? LIMIT 1");
        $stmt->execute([$target_user_id]);
        $t = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$t) json_err('Empleado inexistente');
        $tRole = strtolower((string)($t['role'] ?? ''));
        if (!in_array($tRole, ['empleado','employee'], true)) json_err('Solo se puede eliminar un empleado');

        // RRHH/admin solo puede borrar empleados de su empresa
        if ($actorRole !== 'superadmin' && (int)$actor['tenant_id'] !== (int)$t['tenant_id']) {
            json_err('No autorizado');
        }

        $pdo->beginTransaction();
        // Limpiar datos asociados (best-effort)
        try { $pdo->prepare("DELETE FROM requests WHERE user_id = ?")->execute([$target_user_id]); } catch (Throwable $e) {}
        try { $pdo->prepare("DELETE FROM rp_advances WHERE user_id = ?")->execute([$target_user_id]); } catch (Throwable $e) {}
        try { $pdo->prepare("DELETE FROM rp_event_users WHERE user_id = ?")->execute([$target_user_id]); } catch (Throwable $e) {}
        try { $pdo->prepare("DELETE FROM documents WHERE user_id = ?")->execute([$target_user_id]); } catch (Throwable $e) {}
        $pdo->prepare("DELETE FROM users WHERE id = ?")->execute([$target_user_id]);
        $pdo->commit();

        json_ok(['message' => 'Empleado eliminado definitivamente']);
    } catch (Exception $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        json_err('Error: ' . $e->getMessage());
    }
    break;


case 'delete_tenant_hard':
        $input = json_decode(file_get_contents('php://input'), true);
        $tenant_id = (int)($input['tenant_id'] ?? 0);
        $sa_dni = trim($input['superadmin_dni'] ?? '');
        $sa_pass = (string)($input['superadmin_password'] ?? '');
        if (!$tenant_id) json_err('Empresa invÃ¡lida');
        if ($sa_pass === '') json_err('ConfirmaciÃ³n requerida');

        try {
            // Verificar superadmin (si no llega DNI, valida contra cualquier superadmin)
            $ok = false;
            if ($sa_dni !== '') {
                $stmt = $pdo->prepare("SELECT password FROM users WHERE cuil_dni = ? AND role = 'superadmin' LIMIT 1");
                $stmt->execute([$sa_dni]);
                $su = $stmt->fetch(PDO::FETCH_ASSOC);
                $ok = ($su && verify_password_compat($sa_pass, (string)$su['password']));
            } else {
                $stmt = $pdo->query("SELECT password FROM users WHERE role = 'superadmin'");
                while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
                    if (verify_password_compat($sa_pass, (string)$row['password'])) { $ok = true; break; }
                }
            }
            if (!$ok) json_err('ContraseÃ±a incorrecta');

            // Borrado fuerte: elimina usuarios de la empresa y luego la empresa (y cascadas por FK)
            $pdo->beginTransaction();
            $stmt = $pdo->prepare("DELETE FROM users WHERE tenant_id = ?");
            $stmt->execute([$tenant_id]);

            $stmt = $pdo->prepare("DELETE FROM tenants WHERE id = ?");
            $stmt->execute([$tenant_id]);

            $pdo->commit();
            json_ok(['message' => 'Empresa eliminada definitivamente']);
        } catch (Exception $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            json_err('Error: ' . $e->getMessage());
        }
        break;




    // â”€â”€â”€ Feature 3: Guardar firma del empleado â”€â”€â”€
    case 'save_signature':
        $input = json_decode(file_get_contents('php://input'), true);
        $user_id = (int)($input['user_id'] ?? 0);
        $sig_data = $input['signature_data'] ?? '';
        if (!$user_id || !$sig_data) { echo json_encode(['ok'=>false,'message'=>'Datos incompletos']); exit; }

        ensure_table_saved_signatures($pdo);
        $stmt = $pdo->prepare("REPLACE INTO saved_signatures (user_id, signature_data) VALUES (?, ?)");
        $stmt->execute([$user_id, $sig_data]);
        echo json_encode(['ok' => true]);
        exit;

        break;
    case 'get_saved_signature':
        $user_id = (int)($_GET['user_id'] ?? 0);
        if (!$user_id) { echo json_encode(['ok'=>false,'message'=>'user_id requerido']); exit; }
        ensure_table_saved_signatures($pdo);
        $stmt = $pdo->prepare("SELECT signature_data, created_at FROM saved_signatures WHERE user_id = ?");
        $stmt->execute([$user_id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        echo json_encode(['ok' => true, 'has_signature' => !!$row, 'data' => $row]);
        exit;

        break;
    case 'sign_with_saved':
        ensure_signed_file_path_column($pdo);

        $input = json_decode(file_get_contents('php://input'), true);
        $doc_id = (int)($input['receipt_id'] ?? 0);
        $password = $input['password'] ?? '';
        $user_id = (int)($input['user_id'] ?? 0);
        if (!$doc_id || !$user_id || !$password) {
            json_err('Datos incompletos');
        }
        $stmt = $pdo->prepare("SELECT password FROM users WHERE id = ?");
        $stmt->execute([$user_id]);
        $u = $stmt->fetch();
        if (!$u || !verify_password_compat($password, $u['password'])) {
            json_err('ContraseÃ±a incorrecta');
        }
        ensure_table_saved_signatures($pdo);
        $stmt = $pdo->prepare("SELECT signature_data FROM saved_signatures WHERE user_id = ?");
        $stmt->execute([$user_id]);
        $sig = $stmt->fetch();
        if (!$sig) {
            json_err('No hay firma guardada');
        }

        // Verificar que el documento pertenece al usuario y estÃ¡ pendiente
        ensure_signature_side_columns($pdo);
        $docTypeCol2 = column_exists($pdo, 'documents', 'doc_type') ? "COALESCE(NULLIF(doc_type,''), type) AS doc_type" : 'type AS doc_type';
        $stmt = $pdo->prepare("SELECT id, file_path, status, tenant_id, signature_side, {$docTypeCol2} FROM documents WHERE id = ? AND user_id = ?");
        $stmt->execute([$doc_id, $user_id]);
        $doc = $stmt->fetch();
        if (!$doc) json_err('Documento no encontrado');
        if ($doc['status'] === 'firmado') {
            json_ok([
                'already_signed' => true,
                'document_id' => (int)$doc_id,
                'status' => 'firmado'
            ]);
        }

        // Intentar generar PDF firmado server-side (SIN shell_exec)
        $signedFilePath = '';
        $signatureData = $sig['signature_data'];
        if ($signatureData) {
            $sigTmpFile = tempnam(sys_get_temp_dir(), 'sig_') . '.png';
            file_put_contents($sigTmpFile, base64_decode($signatureData));

            $origPdf = $upload_dir . $doc['file_path'];
            if (is_file($origPdf)) {
                $signedDir = $upload_dir . 'signed/';
                if (!is_dir($signedDir)) @mkdir($signedDir, 0775, true);
                $signedName = 'signed_' . $doc_id . '_' . $user_id . '_' . time() . '.pdf';
                $signedFullPath = $signedDir . $signedName;

                // Config de firma: usa doc_type para evitar leer el PDF en Alta/Baja
                $sigConfig = detect_doc_signature_config($origPdf, $doc['doc_type'] ?? '');
                $sigSide   = $sigConfig['side'];
                $sigPage   = $sigConfig['sign_page'];
                $sigYRatio = $sigConfig['y_ratio'];

                // Si el doc no es constancia y tiene lado guardado en BD, respetarlo
                if ($sigPage === null) {
                    $storedSide = normalize_signature_side($doc['signature_side'] ?? null)
                        ?? get_tenant_signature_side($pdo, (int)$doc['tenant_id']);
                    if ($storedSide) $sigSide = $storedSide;
                }

                $okEmbed = false;

                // Alta / Baja ARCA: usar detecciÃ³n dinÃ¡mica de posiciÃ³n + fecha/hora
                $dtCheck2 = normalize_doc_type_key((string)($doc['doc_type'] ?? ''));
                if (in_array($dtCheck2, ['alta', 'baja', 'constancia'], true)) {
                    $okEmbed = rp_embed_arca_constancia($origPdf, $sigTmpFile, $signedFullPath);
                } else {
                    $okEmbed = rp_embed_signature_pdf_imagick($origPdf, $sigTmpFile, $signedFullPath, $sigSide, $sigPage, $sigYRatio);
                }

                if ($okEmbed) {
                    $signedFilePath = 'signed/' . $signedName;
                }
            }
            @unlink($sigTmpFile);
        }

        // Actualizar documento (hora local)
        $sqlUpdate = "UPDATE documents SET status = 'firmado', signature_data = ?, signed_at = ?";
        $paramsUpdate = [$signatureData, rp_now_ba()];
        if ($signedFilePath && column_exists($pdo, 'documents', 'signed_file_path')) {
            $sqlUpdate .= ", signed_file_path = ?";
            $paramsUpdate[] = $signedFilePath;
        }
        if (column_exists($pdo, 'documents', 'signature_side')) {
            $sqlUpdate .= ", signature_side = COALESCE(signature_side, ?)";
            $paramsUpdate[] = $sigSide ?? 'right';
        }
        $sqlUpdate .= " WHERE id = ? AND user_id = ?";
        $paramsUpdate[] = $doc_id;
        $paramsUpdate[] = $user_id;

        $stmt = $pdo->prepare($sqlUpdate);
        $ok = $stmt->execute($paramsUpdate);

        if (!$ok) {
            // Si el UPDATE fallÃ³, retornar error en lugar de un falso Ã©xito
            $errInfo = $stmt->errorInfo();
            json_err('Error al actualizar el documento en la base de datos: ' . ($errInfo[2] ?? 'desconocido'));
        }

        ensure_table_signature_log($pdo);
        $ip = $_SERVER['REMOTE_ADDR'] ?? '';
        $ua = $_SERVER['HTTP_USER_AGENT'] ?? '';
        $stmtLog = $pdo->prepare("INSERT INTO signature_log (user_id, document_id, method, ip_address, user_agent) VALUES (?,?,'saved',?,?)");
        $stmtLog->execute([$user_id, $doc_id, $ip, $ua]);

        json_ok(['signed_file_path' => $signedFilePath]);
        exit;

    case 'attach_signed_pdf':
        // Recibe un PDF firmado generado client-side (pdf-lib) para un doc ya marcado como 'firmado'
        // Permite retroactivamente guardar el PDF con firma incrustada cuando Imagick fallÃ³
        ensure_signed_file_path_column($pdo);

        $doc_id  = (int)($_POST['doc_id'] ?? 0);
        $user_id = (int)($_POST['user_id'] ?? 0);
        if (!$doc_id || !$user_id) json_err('Datos incompletos');

        // Verificar que el doc existe, pertenece al user y estÃ¡ firmado
        $stmt = $pdo->prepare("SELECT id, file_path, status, user_id FROM documents WHERE id = ? AND user_id = ?");
        $stmt->execute([$doc_id, $user_id]);
        $doc = $stmt->fetch();
        if (!$doc) json_err('Documento no encontrado');
        if ($doc['status'] !== 'firmado') json_err('El documento no estÃ¡ firmado');

        // Ya tiene PDF firmado? No sobrescribir si es vÃ¡lido
        if (column_exists($pdo, 'documents', 'signed_file_path')) {
            $chkStmt = $pdo->prepare("SELECT signed_file_path FROM documents WHERE id = ?");
            $chkStmt->execute([$doc_id]);
            $existing = $chkStmt->fetchColumn();
            if ($existing && file_exists($upload_dir . $existing)) {
                json_ok(['signed_file_path' => $existing, 'skipped' => true]);
                exit;
            }
        }

        if (!isset($_FILES['signed_pdf']) || $_FILES['signed_pdf']['error'] !== UPLOAD_ERR_OK) {
            json_err('No se recibiÃ³ el PDF firmado');
        }

        $signedName     = pathinfo($doc['file_path'], PATHINFO_FILENAME) . '_firmado.pdf';
        $signedFullPath = $upload_dir . $signedName;
        move_uploaded_file($_FILES['signed_pdf']['tmp_name'], $signedFullPath);

        if (!file_exists($signedFullPath) || filesize($signedFullPath) < 100) {
            json_err('El PDF firmado recibido estÃ¡ vacÃ­o');
        }

        if (column_exists($pdo, 'documents', 'signed_file_path')) {
            $stmt = $pdo->prepare("UPDATE documents SET signed_file_path = ? WHERE id = ? AND user_id = ?");
            $stmt->execute([$signedName, $doc_id, $user_id]);
        }

        json_ok(['signed_file_path' => $signedName]);
        exit;

    // â”€â”€â”€ Get firma position from PDF (for client-side embedding) â”€â”€â”€
        break;
    case 'get_firma_position':
        $file = $_GET['file'] ?? '';
        if (!$file) json_err('Archivo no especificado');
        $fullPath = $upload_dir . basename($file);
        if (!file_exists($fullPath)) json_err('Archivo no encontrado');

        // Hostinger suele bloquear shell_exec, por lo que no podemos calcular coordenadas con Python.
        // SoluciÃ³n simple/recomendada: devolver una posiciÃ³n estÃ¡ndar (A4) cerca del recuadro "Firma del Empleado".
        // Estas coordenadas estÃ¡n en el sistema de referencia de pdfplumber (origen arriba-izquierda).
        // Ajuste pedido: un poco mÃ¡s arriba y ~5% mÃ¡s a la derecha.
        echo json_encode([
            'ok' => true,
            'position' => [
                'x' => 390,   // ~5% mÃ¡s a la derecha (A4)
                'y' => 720,   // un poco mÃ¡s arriba (top-left origin)
                'width' => 150,
                'height' => 42
            ]
        ]);
        exit;

    // â”€â”€â”€ Feature 4: Obtener adjunto de certificado mÃ©dico â”€â”€â”€
        break;
    case 'get_request_attachment':
        $request_id = (int)($_GET['request_id'] ?? 0);
        if (!$request_id) { echo json_encode(['ok'=>false,'message'=>'request_id requerido']); exit; }
        $stmt = $pdo->prepare("SELECT file_attachment FROM requests WHERE id = ?");
        $stmt->execute([$request_id]);
        $row = $stmt->fetch();
        if ($row && $row['file_attachment']) {
            echo json_encode(['ok' => true, 'file_path' => $row['file_attachment']]);
        } else {
            echo json_encode(['ok' => false, 'message' => 'Sin adjunto']);
        }
        exit;

	    // â”€â”€â”€ Feature 4b: Ver / Descargar adjunto de certificado mÃ©dico â”€â”€â”€
	    // (se sirve el archivo vÃ­a PHP para evitar rewrites del hosting)
        break;
    case 'view_request_attachment': {
        // Devuelve el archivo adjunto (certificado mÃ©dico) de una solicitud
        $tenant_id  = (int)($_GET['tenant_id'] ?? 0);
        $request_id = (int)($_GET['request_id'] ?? 0);

        if ($tenant_id <= 0 || $request_id <= 0) {
            http_response_code(400);
            echo "ParÃ¡metros invÃ¡lidos";
            exit;
        }

        $stmt = $pdo->prepare("SELECT file_attachment FROM requests WHERE id = ? AND tenant_id = ? LIMIT 1");
        $stmt->execute([$request_id, $tenant_id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$row || empty(trim((string)($row['file_attachment'] ?? '')))) {
            http_response_code(404);
            echo "Sin adjunto para esta solicitud";
            exit;
        }

        $raw = trim((string)$row['file_attachment']);
        // Si viene como URL completa (http://...), extraer solo el path
        $raw = preg_replace('#^https?://[^/]+#i', '', $raw);
        $rel = trim($raw);
        // Normalizar barras
        $rel = str_replace(["\\", "\r", "\n"], ["/", "", ""], $rel);
        $rel = ltrim($rel, "/");

        $candidates = [];

        if ($rel !== '') {
            $candidates[] = __DIR__ . '/' . $rel;                // relativo a public_html
            $candidates[] = ($_SERVER['DOCUMENT_ROOT'] ?? __DIR__) . '/' . $rel; // relativo a docroot
        }

        // Fallback: buscar por patrÃ³n en uploads/requests/ (sin subdirectorio tenant)
        $baseNoTenant = __DIR__ . "/uploads/requests";
        if (is_dir($baseNoTenant)) {
            foreach (glob($baseNoTenant . "/*" . $request_id . "*.*") as $g) $candidates[] = $g;
        }
        // Fallback: buscar en uploads/requests/tenant_{id}/ (por si existe)
        $baseTenant = __DIR__ . "/uploads/requests/tenant_" . $tenant_id;
        if (is_dir($baseTenant)) {
            foreach (glob($baseTenant . "/*" . $request_id . "*.*") as $g) $candidates[] = $g;
        }

        $full = '';
        foreach ($candidates as $cand) {
            $rp = @realpath($cand);
            if ($rp && is_file($rp)) { $full = $rp; break; }
            if (!$rp && is_file($cand)) { $full = $cand; break; }
        }

        if ($full === '' || !is_file($full)) {
            http_response_code(404);
            echo "Archivo no encontrado";
            exit;
        }

        $mime = @mime_content_type($full) ?: 'application/octet-stream';
        header('Content-Type: ' . $mime);
        header('Content-Disposition: inline; filename="' . basename($full) . '"');
        header('Content-Length: ' . filesize($full));
        readfile($full);
        exit;
    }
    case 'download_request_attachment':
        $request_id = (int)($_GET['request_id'] ?? 0);
        $tenant_id = (int)($_GET['tenant_id'] ?? 0);
        if (!$request_id) {
            header('Content-Type: application/json; charset=utf-8');
            echo json_encode(['ok'=>false,'message'=>'request_id requerido']);
            exit;
        }
        if ($tenant_id > 0) {
            $stmt = $pdo->prepare("SELECT r.file_attachment FROM requests r JOIN users u ON u.id = r.user_id WHERE r.id = ? AND u.tenant_id = ?");
            $stmt->execute([$request_id, $tenant_id]);
        } else {
            $stmt = $pdo->prepare("SELECT file_attachment FROM requests WHERE id = ?");
            $stmt->execute([$request_id]);
        }
        $row = $stmt->fetch();
        $rel = trim((string)($row['file_attachment'] ?? ''));
        if (!$rel) {
            http_response_code(404);
            echo 'Sin adjunto';
            exit;
        }
        $rel = str_replace(["\\", "\r", "\n"], ["/", "", ""], $rel);
        $rel = preg_replace('#^https?://[^/]+#i', '', $rel);
        $rel = ltrim($rel, '/');

        $candidates = [];
        if ($rel !== '') {
            $candidates[] = __DIR__ . '/' . $rel;
            $candidates[] = ($_SERVER['DOCUMENT_ROOT'] ?? __DIR__) . '/' . $rel;
        }
        $baseNoTenant = __DIR__ . "/uploads/requests";
        if (is_dir($baseNoTenant)) {
            foreach (glob($baseNoTenant . "/*" . $request_id . "*.*") as $g) $candidates[] = $g;
        }
        if ($tenant_id > 0) {
            $baseTenant = __DIR__ . "/uploads/requests/tenant_" . $tenant_id;
            if (is_dir($baseTenant)) {
                foreach (glob($baseTenant . "/*" . $request_id . "*.*") as $g) $candidates[] = $g;
            }
        }

        $full = '';
        foreach ($candidates as $cand) {
            $rp = @realpath($cand);
            if ($rp && is_file($rp)) { $full = $rp; break; }
            if (!$rp && is_file($cand)) { $full = $cand; break; }
        }

        if ($full === '' || !is_file($full)) {
            http_response_code(404);
            echo 'Archivo no encontrado';
            exit;
        }
        $ext = strtolower(pathinfo($full, PATHINFO_EXTENSION));
        $mime = 'application/octet-stream';
        if ($ext === 'pdf') $mime = 'application/pdf';
        if (in_array($ext, ['jpg','jpeg'])) $mime = 'image/jpeg';
        if ($ext === 'png') $mime = 'image/png';
        if ($ext === 'webp') $mime = 'image/webp';
        if (ob_get_level()) { while (ob_get_level()) ob_end_clean(); }
        header('Content-Type: ' . $mime);
        header('Content-Length: ' . filesize($full));
        header('Content-Disposition: attachment; filename="' . basename($full) . '"');
        readfile($full);
        exit;

    case 'get_monthly_stats':
        $month = $_GET['month'] ?? date('Y-m');
        try {
            $sql = "SELECT 
                        t.id as tenant_id, 
                        t.name as tenant_name,
                        COUNT(d.id) as recibos
                    FROM tenants t
                    LEFT JOIN documents d ON d.tenant_id = t.id 
                        AND d.type = 'recibo'
                        AND DATE_FORMAT(d.created_at, '%Y-%m') = ?
                    GROUP BY t.id, t.name
                    ORDER BY t.name ASC";
            $stmt = $pdo->prepare($sql);
            $stmt->execute([$month]);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
            if (ob_get_level()) ob_end_clean();
            echo json_encode(['ok' => true, 'data' => $rows, 'month' => $month]);
        } catch (Exception $e) {
            if (ob_get_level()) ob_end_clean();
            echo json_encode(['ok' => false, 'message' => $e->getMessage()]);
        }
        exit;

    // â”€â”€â”€ Feature 5: Obtener recordatorios pendientes (para cron) â”€â”€â”€
        break;
    case 'get_pending_reminders':
        ensure_reminder_columns($pdo);
        $sql = "SELECT d.id, d.user_id, d.period, d.type, d.created_at, d.last_reminder_sent, d.reminder_count,
                       u.name as user_name, u.email as user_email, t.name as tenant_name
                FROM documents d
                JOIN users u ON d.user_id = u.id
                JOIN tenants t ON d.tenant_id = t.id
                WHERE d.status = 'pendiente'
                  AND d.created_at <= DATE_SUB(NOW(), INTERVAL 5 DAY)
                  AND (d.last_reminder_sent IS NULL OR d.last_reminder_sent <= DATE_SUB(NOW(), INTERVAL 5 DAY))
                ORDER BY d.created_at ASC";
        $stmt = $pdo->query($sql);
        echo json_encode(['ok' => true, 'data' => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
        exit;

        break;
    case 'mark_reminder_sent':
        $input = json_decode(file_get_contents('php://input'), true);
        $doc_id = (int)($input['document_id'] ?? 0);
        if (!$doc_id) { echo json_encode(['ok'=>false,'message'=>'document_id requerido']); exit; }
        ensure_reminder_columns($pdo);
        $stmt = $pdo->prepare("UPDATE documents SET last_reminder_sent = NOW(), reminder_count = reminder_count + 1 WHERE id = ?");
        $stmt->execute([$doc_id]);
        echo json_encode(['ok' => true]);
        exit;

    // â”€â”€â”€ Feature debug: Test SMTP â”€â”€â”€
        break;
    case 'test_smtp':
        $test_to = $_GET['email'] ?? '';
        if (!$test_to) { echo json_encode(['ok'=>false,'message'=>'Falta ?email=']); exit; }
        try {
            $ok = smtp_send_mail($test_to, 'Test RecibosPlus SMTP', 'Este es un email de prueba desde RecibosPlus.', '<p>Este es un email de <b>prueba</b> desde RecibosPlus.</p>');
            echo json_encode(['ok' => $ok, 'message' => $ok ? 'Email enviado correctamente' : 'SMTP fallÃ³ - verificar credenciales en mail-config.php', 'smtp_host' => SMTP_HOST, 'smtp_user' => SMTP_USER, 'smtp_port' => SMTP_PORT]);
        } catch (Exception $e) {
            echo json_encode(['ok' => false, 'message' => 'SMTP error: ' . $e->getMessage()]);
        }
        exit;

    default:
        if (ob_get_level()) ob_end_clean();
        echo json_encode(['ok' => false, 'message' => 'AcciÃ³n no reconocida']);
        exit;
}

// â”€â”€â”€ Helper functions para crear tablas/columnas si no existen â”€â”€â”€
function ensure_table_saved_signatures($pdo) {
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS saved_signatures (
            id INT AUTO_INCREMENT PRIMARY KEY,
            user_id INT NOT NULL UNIQUE,
            signature_data LONGTEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )");
    } catch (Exception $e) { /* tabla ya existe o no se puede crear */ }
}

function ensure_table_signature_log($pdo) {
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS signature_log (
            id INT AUTO_INCREMENT PRIMARY KEY,
            user_id INT NOT NULL,
            document_id INT NOT NULL,
            method ENUM('manual','saved') NOT NULL DEFAULT 'manual',
            ip_address VARCHAR(45),
            user_agent TEXT,
            signed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )");
    } catch (Exception $e) { /* */ }
}

function ensure_reminder_columns($pdo) {
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        $pdo->exec("ALTER TABLE documents ADD COLUMN last_reminder_sent TIMESTAMP NULL DEFAULT NULL");
    } catch (Exception $e) { /* ya existe */ }
    try {
        $pdo->exec("ALTER TABLE documents ADD COLUMN reminder_count INT DEFAULT 0");
    } catch (Exception $e) { /* ya existe */ }
}
