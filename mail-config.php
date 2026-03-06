<?php
/**
 * CONFIG SMTP (Hostinger)
 *
 * Datos provistos por el usuario para el buzón contacto@recibosplus.com
 * Host SMTP: smtp.hostinger.com
 * Puerto: 465 (SSL)
 */

define('SMTP_HOST', 'smtp.hostinger.com');
define('SMTP_PORT', 465);                 // 465 (SSL) | 587 (TLS)
define('SMTP_USER', 'contacto@recibosplus.com');
define('SMTP_PASS', 'Tylor2021!');

define('SMTP_SECURE', 'ssl');            // 'ssl' | 'tls' | ''

define('MAIL_FROM', SMTP_USER);
define('MAIL_FROM_NAME', 'RecibosPlus');
