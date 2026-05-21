const router = require('express').Router();
const { query, queryOne, execute } = require('../database');

router.get('/', async (req, res, next) => {
  try {
    const companies = await query(`
      SELECT c.*,
             COUNT(DISTINCT e.id) as employee_count,
             COUNT(DISTINCT d.id) as department_count
      FROM companies c
      LEFT JOIN employees e ON e.company_id = c.id AND e.status = 'active'
      LEFT JOIN departments d ON d.company_id = c.id
      GROUP BY c.id
      ORDER BY c.name
    `);
    res.json(companies);
  } catch (err) { next(err); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const company = await queryOne('SELECT * FROM companies WHERE id = ?', [req.params.id]);
    if (!company) return res.status(404).json({ error: 'Company not found' });
    res.json(company);
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const { name, address, latitude, longitude, radius_meters } = req.body;
    if (!name) return res.status(400).json({ error: 'Name is required' });

    const result = await execute(
      `INSERT INTO companies (name, address, latitude, longitude, radius_meters) VALUES (?, ?, ?, ?, ?)`,
      [name.trim(), address || null, latitude || null, longitude || null, radius_meters || 100]
    );
    await execute(
      'INSERT INTO audit_logs (action, entity, entity_id, details) VALUES (?, ?, ?, ?)',
      ['CREATE', 'company', result.insertId, JSON.stringify({ name })]
    );
    res.status(201).json({ id: result.insertId, name });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Company name already exists' });
    next(err);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    const { name, address, radius_meters } = req.body;
    if (!name) return res.status(400).json({ error: 'Name is required' });

    const company = await queryOne('SELECT id FROM companies WHERE id = ?', [req.params.id]);
    if (!company) return res.status(404).json({ error: 'Company not found' });

    await execute(
      `UPDATE companies SET name = ?, address = ?, radius_meters = ? WHERE id = ?`,
      [name.trim(), address || null, radius_meters || 100, req.params.id]
    );
    res.json({ success: true });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Company name already exists' });
    next(err);
  }
});

// Set or update the GPS location for a company
router.patch('/:id/location', async (req, res, next) => {
  try {
    const { latitude, longitude, radius_meters } = req.body;
    if (latitude == null || longitude == null) {
      return res.status(400).json({ error: 'latitude and longitude are required' });
    }

    await execute(
      `UPDATE companies SET latitude = ?, longitude = ?, radius_meters = ? WHERE id = ?`,
      [latitude, longitude, radius_meters || 100, req.params.id]
    );
    res.json({ success: true, latitude, longitude, radius_meters: radius_meters || 100 });
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const company = await queryOne('SELECT id FROM companies WHERE id = ?', [req.params.id]);
    if (!company) return res.status(404).json({ error: 'Company not found' });

    // Unlink employees and departments before deleting
    await execute('UPDATE employees SET company_id = NULL WHERE company_id = ?', [req.params.id]);
    await execute('UPDATE departments SET company_id = NULL WHERE company_id = ?', [req.params.id]);
    await execute('DELETE FROM companies WHERE id = ?', [req.params.id]);

    await execute(
      'INSERT INTO audit_logs (action, entity, entity_id, details) VALUES (?, ?, ?, ?)',
      ['DELETE', 'company', req.params.id, null]
    );
    res.json({ success: true });
  } catch (err) { next(err); }
});

// Departments scoped to a company
router.get('/:id/departments', async (req, res, next) => {
  try {
    const depts = await query(
      `SELECT d.*, COUNT(e.id) as employee_count
       FROM departments d
       LEFT JOIN employees e ON e.department_id = d.id AND e.status = 'active'
       WHERE d.company_id = ?
       GROUP BY d.id
       ORDER BY d.name`,
      [req.params.id]
    );
    res.json(depts);
  } catch (err) { next(err); }
});

router.post('/:id/departments', async (req, res, next) => {
  try {
    const { name } = req.body;
    if (!name) return res.status(400).json({ error: 'Name is required' });

    const result = await execute(
      'INSERT INTO departments (name, company_id) VALUES (?, ?)',
      [name.trim(), req.params.id]
    );
    res.status(201).json({ id: result.insertId, name, company_id: parseInt(req.params.id) });
  } catch (err) { next(err); }
});

router.delete('/:companyId/departments/:deptId', async (req, res, next) => {
  try {
    await execute('UPDATE employees SET department_id = NULL WHERE department_id = ?', [req.params.deptId]);
    await execute('DELETE FROM departments WHERE id = ? AND company_id = ?', [req.params.deptId, req.params.companyId]);
    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;
