import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Account, AccountEntry } from '../entities';
import { tr } from './i18n';
import { round2 } from './validation';

/** Default account (Cash) — account না বাছলে */
export async function defaultAccountId(em: EntityManager) {
  const [a] = await em.query(`SELECT id FROM account WHERE active ORDER BY "isDefault" DESC, "sortOrder", id LIMIT 1`);
  return (a?.id as number | undefined) ?? null;
}

/** চালু account; না থাকলে বা বন্ধ হলে ভুল */
export async function activeAccount(em: EntityManager, id: number | null | undefined) {
  if (!id) throw new BadRequestException(tr('Account বাছুন', 'Select an account'));
  const a = await em.findOne(Account, { where: { id } });
  if (!a) throw new BadRequestException(tr('Account পাওয়া যায়নি', 'Account not found'));
  if (!a.active) throw new BadRequestException(tr(`"${a.name}" account বন্ধ আছে`, `The "${a.name}" account is inactive`));
  return a;
}

export interface EntryInput {
  date: string; accountId: number; kind: string;
  /** চিহ্নসহ: + ঢুকল, − বেরোল */
  amount: number;
  refType?: string | null; refId?: number | null; refCode?: string | null; note?: string | null; userId?: number | null;
}

/** টাকার ledger-এ এক সারি। সব টাকা-ঘটিত কাজ এখান দিয়েই */
export async function postEntry(em: EntityManager, e: EntryInput) {
  const amount = round2(e.amount);
  if (!amount) return null;
  return em.save(em.create(AccountEntry, {
    date: e.date, account: { id: e.accountId } as any, kind: e.kind, amount,
    refType: e.refType ?? null, refId: e.refId ?? null, refCode: e.refCode ?? null, note: e.note ?? null,
    createdBy: e.userId ? ({ id: e.userId } as any) : null,
  }));
}

/** বাতিল: ওই কাগজের সব entry-র উল্টো সারি (মোছা নয়) */
export async function reverseEntries(em: EntityManager, refType: string, refId: number, date: string, note: string, userId?: number | null) {
  const rows = await em.query(
    `SELECT "accountId", kind, SUM(amount)::float AS amount, MAX("refCode") AS code FROM account_entry WHERE "refType" = $1 AND "refId" = $2 GROUP BY "accountId", kind`, [refType, refId]);
  for (const r of rows) if (round2(r.amount)) await postEntry(em, { date, accountId: r.accountId, kind: r.kind, amount: -r.amount, refType, refId, refCode: r.code, note, userId });
}

export const todayDhaka = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
