const router = require('express').Router();
const { query, queryOne } = require('../database');

router.get('/stats', async (_req, res, next) => {
  try {
    const totalActive = (await queryOne(`SELECT COUNT(*) as count FROM employees WHERE status='active'`)).count;

    const clockedInToday = (await queryOne(`
      SELECT COUNT(DISTINCT employee_id) as count FROM attendance_logs
      WHERE DATE(timestamp) = CURDATE() AND type = 'clock_in'
    `)).count;

    // Employees whose most recent log today is a clock_in (currently inside)
    const currentlyIn = (await queryOne(`
      SELECT COUNT(*) as count FROM (
        SELECT al.employee_id
        FROM attendance_logs al
        WHERE DATE(al.timestamp) = CURDATE()
          AND al.id = (
            SELECT id FROM attendance_logs al2
            WHERE al2.employee_id = al.employee_id AND DATE(al2.timestamp) = CURDATE()
            ORDER BY al2.timestamp DESC LIMIT 1
          )
          AND al.type = 'clock_in'
        GROUP BY al.employee_id
      ) AS inside
    `)).count;

    const lateToday = (await queryOne(`
      SELECT COUNT(DISTINCT employee_id) as count FROM attendance_logs
      WHERE DATE(timestamp) = CURDATE() AND type = 'clock_in' AND is_late = 1
    `)).count;

    const onLeave = (await queryOne(`
      SELECT COUNT(*) as count FROM leaves WHERE date = CURDATE() AND status = 'approved'
    `)).count;

    const absent = Math.max(0, totalActive - clockedInToday - onLeave);

    const recentActivity = await query(`
      SELECT al.*, e.name as employee_name, e.employee_id as emp_id, dev.name as device_name
      FROM attendance_logs al
      JOIN employees e ON e.id = al.employee_id
      LEFT JOIN devices dev ON dev.id = al.device_id
      ORDER BY al.timestamp DESC LIMIT 10
    `);

    const weeklyData = await query(`
      SELECT DATE(timestamp) as date,
             COUNT(CASE WHEN type='clock_in' THEN 1 END) as clock_ins,
             COUNT(CASE WHEN type='clock_in' AND is_late=1 THEN 1 END) as late_count
      FROM attendance_logs
      WHERE DATE(timestamp) >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
      GROUP BY DATE(timestamp)
      ORDER BY DATE(timestamp)
    `);

    res.json({ totalActive, clockedInToday, currentlyIn, lateToday, absent, onLeave, recentActivity, weeklyData });
  } catch (err) { next(err); }
});

router.get('/live', async (_req, res, next) => {
  try {
    const live = await query(`
      SELECT e.id, e.employee_id as emp_id, e.name, d.name as department,
             al.timestamp as clocked_in_at
      FROM employees e
      JOIN attendance_logs al ON al.employee_id = e.id
      LEFT JOIN departments d ON d.id = e.department_id
      WHERE DATE(al.timestamp) = CURDATE()
        AND al.type = 'clock_in'
        AND al.id = (
          SELECT id FROM attendance_logs al2
          WHERE al2.employee_id = e.id AND DATE(al2.timestamp) = CURDATE()
          ORDER BY al2.timestamp DESC LIMIT 1
        )
      ORDER BY al.timestamp DESC
    `);
    res.json(live);
  } catch (err) { next(err); }
});

module.exports = router;
