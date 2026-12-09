import { DataSource, SelectQueryBuilder } from 'typeorm';

export interface ListQuery { page?: string; pageSize?: string; sort?: string; q?: string; [k: string]: string | undefined }
export interface Page<T> { rows: T[]; total: number; page: number; pageSize: number }

/**
 * Data table-এর জন্য server-side pagination ও sort।
 * sortable: UI-এর কলাম নাম → SQL expression (শুধু এগুলোতেই sort চলবে, SQL injection নয়)
 */
export async function paginate<T>(qb: SelectQueryBuilder<T>, q: ListQuery, sortable: Record<string, string>, defaultSort: string): Promise<Page<T>> {
  const page = Math.max(1, parseInt(q.page || '1', 10) || 1);
  const pageSize = Math.min(500, Math.max(1, parseInt(q.pageSize || '25', 10) || 25));
  const [field, dir] = String(q.sort || defaultSort).split(':');
  const expr = sortable[field] ?? sortable[defaultSort.split(':')[0]];
  qb.orderBy(expr, dir?.toLowerCase() === 'asc' ? 'ASC' : 'DESC', 'NULLS LAST');
  if (expr !== `${qb.alias}.id`) qb.addOrderBy(`${qb.alias}.id`, 'DESC');
  const [rows, total] = await qb.skip((page - 1) * pageSize).take(pageSize).getManyAndCount();
  return { rows, total, page, pageSize };
}

/** খোঁজার লেখা থেকে ILIKE pattern (%, _ escape করা) */
export const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => '\\' + c)}%`;

/** কাগজ-প্রতি লাইনের সংখ্যা (তালিকায় "৫টা পণ্য" দেখানোর জন্য)। table/fk কোডে লেখা, user input নয় */
export async function itemCounts(ds: DataSource, table: string, fk: string, ids: number[]) {
  if (!ids.length) return new Map<number, number>();
  const rows = await ds.query(`SELECT "${fk}" AS id, COUNT(*)::int AS n FROM ${table} WHERE "${fk}" = ANY($1) GROUP BY "${fk}"`, [ids]);
  return new Map<number, number>(rows.map((r: any) => [r.id, r.n]));
}
