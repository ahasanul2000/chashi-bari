import { BadRequestException } from '@nestjs/common';
import { Repository } from 'typeorm';

export const pick = (obj: any, keys: string[]) => {
  const out: any = {};
  for (const k of keys) if (obj && obj[k] !== undefined) out[k] = obj[k] === '' ? null : obj[k];
  return out;
};
export const toNum = (v: any, field: string, { min = 0, required = false } = {}) => {
  if (v === undefined || v === null || v === '') {
    if (required) throw new BadRequestException(`${field} দিন`);
    return 0;
  }
  const n = Number(v);
  if (Number.isNaN(n) || n < min) throw new BadRequestException(`${field} সঠিক সংখ্যা দিন`);
  return n;
};
export async function nextCode(repo: Repository<any>, prefix: string, width = 3) {
  const rows: { code: string }[] = await repo.createQueryBuilder('x').select('x.code', 'code').where('x.code LIKE :p', { p: prefix + '%' }).getRawMany();
  let max = 0;
  for (const r of rows) { const n = parseInt(r.code.slice(prefix.length), 10); if (!Number.isNaN(n) && n > max) max = n; }
  return prefix + String(max + 1).padStart(width, '0');
}
