import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { ze, type Msg } from './i18n';

/** Zod schema দিয়ে body যাচাই; ভুল হলে প্রথম ভুলটা বাংলায় ফেরত দেয় (field সহ) */
export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  const path = issue.path.join('.');
  throw new BadRequestException({ message: issue.message, field: path || undefined, issues: r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })) });
}

const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);

/** label = [বাংলা, English] — ভুলের বার্তা request-এর ভাষায় */
export const zs = {
  text: ([bn, en]: Msg, max = 200) => z.string(ze(`${bn} দিন`, `${en} is required`)).trim().min(1, ze(`${bn} দিন`, `${en} is required`)).max(max, ze(`${bn} অনেক বড়`, `${en} is too long`)),
  optText: (max = 2000) => z.preprocess(emptyToNull, z.string().trim().max(max, ze('লেখা অনেক বড়', 'Text is too long')).nullable().optional()),
  id: ([bn, en]: Msg) => z.coerce.number(ze(`${bn} বাছুন`, `Select ${en.toLowerCase()}`)).int().positive(ze(`${bn} বাছুন`, `Select ${en.toLowerCase()}`)),
  optId: () => z.preprocess(emptyToNull, z.coerce.number().int().positive().nullable().optional()),
  money: ([bn, en]: Msg) => z.coerce.number(ze(`${bn} সঠিক সংখ্যা দিন`, `${en} must be a number`)).min(0, ze(`${bn} মাইনাস হতে পারে না`, `${en} cannot be negative`)).max(1e11),
  optMoney: ([bn, en]: Msg) => z.preprocess(emptyToNull, z.coerce.number(ze(`${bn} সঠিক সংখ্যা দিন`, `${en} must be a number`)).min(0, ze(`${bn} মাইনাস হতে পারে না`, `${en} cannot be negative`)).nullable().optional()),
  qty: ([bn, en]: Msg = ['পরিমাণ', 'Quantity']) => z.coerce.number(ze(`${bn} দিন`, `${en} is required`)).positive(ze(`${bn} ০-এর বেশি হতে হবে`, `${en} must be more than 0`)).max(1e9),
  /** YYYY-MM-DD, ভবিষ্যতের তারিখ নয় (Dhaka সময়) */
  pastDate: ([bn, en]: Msg = ['তারিখ', 'Date']) => z.string(ze(`${bn} দিন`, `${en} is required`)).regex(/^\d{4}-\d{2}-\d{2}$/, ze(`${bn} দিন`, `${en} is required`)).refine((d) => d <= todayDhaka(), ze(`${bn} ভবিষ্যতের হতে পারে না`, `${en} cannot be in the future`)),
  bool: () => z.coerce.boolean(),
  /** বাংলাদেশি মোবাইল: +8801…, 8801…, 01… সব 01XXXXXXXXX-এ */
  optPhone: () => z.preprocess(emptyToNull, z.string().transform(normalizePhone).refine((p) => /^01[3-9]\d{8}$/.test(p), ze('ফোন নম্বর ঠিক নেই (01XXXXXXXXX)', 'Invalid phone number (01XXXXXXXXX)')).nullable().optional()),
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
