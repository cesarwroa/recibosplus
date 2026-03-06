
-- Estructura de tablas completa para RecibosPlus
CREATE TABLE IF NOT EXISTS tenants (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    cuil_dni VARCHAR(20) UNIQUE NOT NULL,
    cuil VARCHAR(20),
    email VARCHAR(255),
    password VARCHAR(255) NOT NULL,
    role ENUM('superadmin', 'admin', 'empleado') NOT NULL,
    tenant_id INT,
    legajo VARCHAR(50),
    position VARCHAR(100),
    entry_date DATE,
    first_login BOOLEAN DEFAULT TRUE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS documents (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    tenant_id INT NOT NULL,
    period VARCHAR(50),
    type ENUM('recibo', 'alta', 'baja', 'certificado', 'adelanto', 'vacaciones') NOT NULL,
    status ENUM('pendiente', 'firmado') DEFAULT 'pendiente',
    file_path VARCHAR(255),
    signed_file_path VARCHAR(255),
    signature_data LONGTEXT, -- Almacena la firma en Base64
    signed_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS requests (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    tenant_id INT NOT NULL,
    type ENUM('vacaciones', 'licencia_medica', 'otro') NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    status ENUM('pendiente', 'aprobado', 'rechazado', 'notificado') DEFAULT 'pendiente',
    comments TEXT,
    file_attachment VARCHAR(255), -- Ruta al certificado médico
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
);

-- Tabla para guardar la firma del empleado (Feature 3)
CREATE TABLE IF NOT EXISTS saved_signatures (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL UNIQUE,
    signature_data LONGTEXT NOT NULL, -- Firma en Base64
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Tabla de log de firmas (Feature 3)
CREATE TABLE IF NOT EXISTS signature_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    document_id INT NOT NULL,
    method ENUM('manual','saved') NOT NULL DEFAULT 'manual', -- manual=dibujó, saved=usó guardada
    ip_address VARCHAR(45),
    user_agent TEXT,
    signed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
);

-- Columna para tracking de recordatorios (Feature 5)
ALTER TABLE documents ADD COLUMN IF NOT EXISTS last_reminder_sent TIMESTAMP NULL DEFAULT NULL;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS reminder_count INT DEFAULT 0;

-- Usuario SuperAdmin (Password: Tylor2021!)
INSERT INTO users (name, cuil_dni, password, role, email, first_login) 
VALUES ('SuperAdmin Tylor', '31985215', '$2y$10$vY7.D2D9H7H7H7H7H7H7H.8P6G5F4D3S2A1Q0W9E8R7T6Y5U4I3O2', 'superadmin', 'admin31985215@recibosplus.com', FALSE);
