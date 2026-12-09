import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

/** Zod schema দিয়ে body যাচাই; ভুল হলে প্রথম ভুলটা বাংলায় ফেরত দেয় (field সহ) */
export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  const path = issue.path.join('.');
  throw new BadRequestException({ message: issue.message, field: path || undefined, issues: r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })) });
}

const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);

export const zs = {
  text: (label: string, max = 200) => z.string({ error: `${label} দিন` }).trim().min(1, `${label} দিন`).max(max, `${label} অনেক বড়`),
  optText: (max = 2000) => z.preprocess(emptyToNull, z.string().trim().max(max).nullable().optional()),
  id: (label: string) => z.coerce.number({ error: `${label} বাছুন` }).int().positive(`${label} বাছুন`),
  optId: () => z.preprocess(emptyToNull, z.coerce.number().int().positive().nullable().optional()),
  money: (label: string) => z.coerce.number({ error: `${label} সঠিক সংখ্যা দিন` }).min(0, `${label} মাইনাস হতে পারে না`).max(1e11),
  optMoney: (label: string) => z.preprocess(emptyToNull, z.coerce.number({ error: `${label} সঠিক সংখ্যা দিন` }).min(0, `${label} মাইনাস হতে পারে না`).nullable().optional()),
  qty: (label = 'পরিমাণ') => z.coerce.number({ error: `${label} দিন` }).positive(`${label} ০-এর বেশি হতে হবে`).max(1e9),
  /** YYYY-MM-DD, ভবিষ্যতের তারিখ নয় (Dhaka সময়) */
  pastDate: (label = 'তারিখ') => z.string({ error: `${label} দিন` }).regex(/^\d{4}-\d{2}-\d{2}$/, `${label} দিন`).refine((d) => d <= todayDhaka(), `${label} ভবিষ্যতের হতে পারে না`),
  bool: () => z.coerce.boolean(),
  /** বাংলাদেশি মোবাইল: +8801…, 8801…, 01… সব 01XXXXXXXXX-এ */
  optPhone: () => z.preprocess(emptyToNull, z.string().transform(normalizePhone).refine((p) => /^01[3-9]\d{8}$/.test(p), 'ফোন নম্বর ঠিক নেই (01XXXXXXXXX)').nullable().optional()),
};

export function normalizePhone(raw: string) {
  const bn = '০১২৩৪৫৬৭৮৯';
  let p = String(raw).replace(/[০-৯]/g, (d) => String(bn.indexOf(d))).replace(/[^\d]/g, '');
  if (p.startsWith('880')) p = p.slice(2);
  else if (p.startsWith('88')) p = p.slice(2);
  return p;
}

export function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const round4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;
export const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
