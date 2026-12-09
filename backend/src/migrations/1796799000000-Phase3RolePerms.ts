import { MigrationInterface, QueryRunner } from 'typeorm';
import { DEFAULT_ROLES } from '../permissions';

/** Phase 3-এর নতুন অনুমতি: আগে থেকে থাকা default role-গুলোতে শুধু যোগ হয় (কিছু সরানো হয় না); নতুন "Shop" role তৈরি */
const PHASE3 = ['orders.', 'pos.', 'wholesale.', 'sales.', 'cod.', 'expenses.', 'accounts.', 'reports.', 'customers.balance', 'customers.pay', 'settings.delivery'];
const isNew = (p: string) => PHASE3.some((x) => (x.endsWith('.') ? p.startsWith(x) : p === x));

export class Phase3RolePerms1796799000000 implements MigrationInterface {
  name = 'Phase3RolePerms1796799000000';

  public async up(q: QueryRunner): Promise<void> {
    for (const r of DEFAULT_ROLES) {
      if (r.isOwner) continue;
      const add = r.permissions.filter(isNew);
      const [row] = await q.query(`SELECT id FROM role WHERE name = $1`, [r.name]);
      if (row) {
        if (add.length) await q.query(`UPDATE role SET permissions = ARRAY(SELECT DISTINCT unnest(permissions || $2::text[])) WHERE id = $1`, [row.id, add]);
      } else {
        // role নেই: খালি নতুন database-এ seed নিজেই বানাবে; শুধু পুরনো database-এ নতুন role যোগ
        const [{ n }] = await q.query(`SELECT COUNT(*)::int AS n FROM role`);
        if (n > 0) await q.query(`INSERT INTO role (name, description, permissions) VALUES ($1, $2, $3)`, [r.name, r.description, r.permissions]);
      }
    }
  }

  public async down(): Promise<void> {}
}
