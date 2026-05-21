const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '3306'),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'fingerprint_attendance',
  waitForConnections: true,
  connectionLimit: 10,
  multipleStatements: true,
});

async function initializeDatabase() {
  const conn = await pool.getConnection();
  try {
    // companies must exist before employees and departments reference it
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS companies (
        id INT NOT NULL AUTO_INCREMENT,
        name VARCHAR(150) NOT NULL UNIQUE,
        address TEXT,
        latitude DECIMAL(10, 8),
        longitude DECIMAL(11, 8),
        radius_meters INT DEFAULT 100,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id)
      )
    `);

    await conn.execute(`
      CREATE TABLE IF NOT EXISTS departments (
        id INT NOT NULL AUTO_INCREMENT,
        name VARCHAR(100) NOT NULL,
        company_id INT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE SET NULL
      )
    `);

    await conn.execute(`
      CREATE TABLE IF NOT EXISTS employees (
        id INT NOT NULL AUTO_INCREMENT,
        employee_id VARCHAR(50) UNIQUE NOT NULL,
        name VARCHAR(150) NOT NULL,
        email VARCHAR(150),
        phone VARCHAR(30),
        company_id INT,
        department_id INT,
        shift_start VARCHAR(5) DEFAULT '09:00',
        shift_end VARCHAR(5) DEFAULT '17:00',
        status ENUM('active','inactive') DEFAULT 'active',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE SET NULL,
        FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL
      )
    `);

    await conn.execute(`
      CREATE TABLE IF NOT EXISTS attendance_logs (
        id INT NOT NULL AUTO_INCREMENT,
        employee_id INT NOT NULL,
        type ENUM('clock_in','clock_out') NOT NULL,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        is_late TINYINT(1) DEFAULT 0,
        is_manual TINYINT(1) DEFAULT 0,
        notes TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
      )
    `);

    await conn.execute(`
      CREATE TABLE IF NOT EXISTS leaves (
        id INT NOT NULL AUTO_INCREMENT,
        employee_id INT NOT NULL,
        date DATE NOT NULL,
        type ENUM('full_day','half_day') DEFAULT 'full_day',
        reason TEXT,
        status ENUM('approved','pending','rejected') DEFAULT 'approved',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
      )
    `);

    await conn.execute(`
      CREATE TABLE IF NOT EXISTS settings (
        id INT NOT NULL AUTO_INCREMENT,
        \`key\` VARCHAR(100) UNIQUE NOT NULL,
        value TEXT NOT NULL,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id)
      )
    `);

    await conn.execute(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id INT NOT NULL AUTO_INCREMENT,
        action VARCHAR(50) NOT NULL,
        entity VARCHAR(50),
        entity_id INT,
        details TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id)
      )
    `);

    // Migration: add company_id to existing employees table if not present
    try {
      await conn.execute('ALTER TABLE employees ADD COLUMN company_id INT');
    } catch (err) {
      if (err.code !== 'ER_DUP_FIELDNAME') throw err;
    }

    // Migration: add company_id to existing departments table if not present
    try {
      await conn.execute('ALTER TABLE departments ADD COLUMN company_id INT');
    } catch (err) {
      if (err.code !== 'ER_DUP_FIELDNAME') throw err;
    }

    // Migration: drop old global unique constraint on departments.name if it exists
    // (multi-company allows same dept name across companies)
    try {
      await conn.execute('ALTER TABLE departments DROP INDEX name');
    } catch (_) {}

    // Seed default settings
    const defaults = [
      ['late_threshold_minutes', '15'],
      ['work_start_time', '09:00'],
      ['work_end_time', '17:00'],
      ['company_name', 'My Company'],
      ['timezone', 'Africa/Lagos'],
    ];
    for (const [key, value] of defaults) {
      await conn.execute(
        'INSERT IGNORE INTO settings (`key`, value) VALUES (?, ?)',
        [key, value]
      );
    }

    console.log('Database initialized successfully');
  } finally {
    conn.release();
  }
}

async function query(sql, params = []) {
  const [rows] = await pool.execute(sql, params);
  return rows;
}

async function queryOne(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

async function execute(sql, params = []) {
  const [result] = await pool.execute(sql, params);
  return result;
}

async function transaction(fn) {
  const conn = await pool.getConnection();
  await conn.beginTransaction();
  try {
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { pool, initializeDatabase, query, queryOne, execute, transaction };
