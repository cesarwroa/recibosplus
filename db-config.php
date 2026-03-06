<?php
/**
 * db-config.php - Configuración de base de datos
 */
define('DB_HOST', 'localhost');
define('DB_NAME', 'u308949476_recibos'); 
define('DB_USER', 'u308949476_admin');   
define('DB_PASS', 'Tylor2021!'); 

try {
    $pdo = new PDO("mysql:host=" . DB_HOST . ";dbname=" . DB_NAME . ";charset=utf8", DB_USER, DB_PASS);
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
} catch (PDOException $e) {
    die(json_encode(['ok' => false, 'message' => 'Error de conexión: ' . $e->getMessage()]));
}