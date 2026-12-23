// moves the generated days back in time (server must be stopped)
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(process.argv[2]);
const plan = JSON.parse(require('fs').readFileSync(process.argv[3], 'utf8'));
const pad = (n) => String(n).padStart(2, '0');
const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
db.exec('BEGIN');
for (const [off, term, ids, shiftId] of plan) {
  const base = new Date(); base.setDate(base.getDate() - off); base.setHours(term === 'كاشير 1' ? 9 : 15, 0, 0, 0);
  const span = 6 * 3600 * 1000;
  ids.forEach((id, i) => {
    const t = new Date(base.getTime() + 600000 + (span - 1200000) * (i / Math.max(1, ids.length - 1)));
    db.prepare('UPDATE sales SET created_at = ? WHERE id = ?').run(fmt(t), id);
    db.prepare("UPDATE sales_returns SET created_at = ? WHERE sale_id = ?").run(fmt(new Date(t.getTime() + 300000)), id);
  });
  db.prepare('UPDATE shifts SET opened_at = ?, closed_at = ? WHERE id = ?').run(fmt(base), fmt(new Date(base.getTime() + span)), shiftId);
  db.prepare('UPDATE cash_movements SET created_at = ? WHERE shift_id = ?').run(fmt(new Date(base.getTime() + span - 900000)), shiftId);
}
db.exec("DELETE FROM activity_logs");
db.exec('COMMIT');
console.log('backdated');
