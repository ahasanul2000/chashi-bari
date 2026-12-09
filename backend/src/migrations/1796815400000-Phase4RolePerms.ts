import { MigrationInterface, QueryRunner } from 'typeorm';
import { DEFAULT_ROLES } from '../permissions';

/** Phase 4-এর নতুন অনুমতি: আগে থেকে থাকা default role-গুলোতে শুধু যোগ হয় (কিছু সরানো হয় না) */
const PHASE4 = ['orders.courier', 'sms.view', 'sms.send'];

export class Phase4RolePerms1796815400000 implements MigrationInterface {
  name = 'Phase4RolePerms1796815400000';

  public async up(q: QueryRunner): Promise<void> {
    for (const r of DEFAULT_ROLES) {
      if (r.isOwner) continue;
      const add = r.permissions.filter((p) => PHASE4.includes(p));
      if (add.length) await q.query(`UPDATE role SET permissions = ARRAY(SELECT DISTINCT unnest(permissions || $2::text[])) WHERE name = $1`, [r.name, add]);
    }
  }

  public async down(): Promise<void> {}
}
