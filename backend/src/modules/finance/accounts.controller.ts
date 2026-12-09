import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { AuthUser, can, CurrentUser, Perm } from '../../auth/decorators';
import { tr, ze } from '../../common/i18n';
import { activeAccount, postEntry, reverseEntries, todayDhaka } from '../../common/money';
import { ListQuery, like } from '../../common/pagination';
import { nextDocCode } from '../../common/sequence';
import { parse, round2, zs } from '../../common/validation';
import { Account, AccountTransfer, Expense } from '../../entities';

const accountSchema = z.object({
  name: zs.text(['Account-এর নাম', 'Account name'], 80), type: z.enum(['cash', 'mobile', 'bank', 'other']).default('cash'),
  number: zs.optText(60), note: zs.optText(500), active: z.boolean().optional(), isDefault: z.boolean().optional(), sortOrder: z.coerce.number().int().optional(),
});
const reasonSchema = z.object({ reason: zs.text(['বাতিলের কারণ', 'Reason for cancelling'], 500) });

/** টাকার account: সবাই নাম দেখে (payment বাছতে), balance শুধু accounts.view-এ */
@Controller('accounts')
export class AccountsController {
  constructor(private ds: DataSource) {}

  @Get()
  async list(@Query('all') all: string | undefined, @CurrentUser() u: AuthUser) {
    const rows = await this.ds.query(
      `SELECT a.id, a.name, a.type, a.number, a.active, a."isDefault", a."sortOrder", a.note,
              COALESCE(SUM(e.amount), 0)::float AS balance, MAX(e.date) AS "lastDate"
       FROM account a LEFT JOIN account_entry e ON e."accountId" = a.id
       WHERE ($1::boolean OR a.active) GROUP BY a.id ORDER BY a."sortOrder", a.name`, [!!all]);
    const show = can(u, 'accounts.view');
    return rows.map((r: any) => (show ? { ...r, balance: round2(r.balance) } : { id: r.id, name: r.name, type: r.type, number: r.number, active: r.active, isDefault: r.isDefault }));
  }

  @Perm('accounts.manage') @Post()
  async create(@Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(accountSchema.extend({ openingBalance: z.coerce.number().default(0), openingDate: zs.pastDate().optional() }), body);
    return this.ds.transaction(async (em) => {
      if (await em.findOne(Account, { where: { name: b.name } })) throw new ConflictException(tr(`"${b.name}" নামে account আছে`, `An account named "${b.name}" already exists`));
      if (b.isDefault) await em.update(Account, { isDefault: true }, { isDefault: false });
      const a = await em.save(em.create(Account, { name: b.name, type: b.type, number: b.number ?? null, note: b.note ?? null, active: b.active ?? true, isDefault: !!b.isDefault, sortOrder: b.sortOrder ?? 0 }));
      if (b.openingBalance) await postEntry(em, { date: b.openingDate ?? todayDhaka(), accountId: a.id, kind: 'opening', amount: b.openingBalance, refType: 'account', refId: a.id, note: tr('শুরুর balance', 'Opening balance'), userId: u.id });
      return a;
    });
  }

  @Perm('accounts.manage') @Put(':id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: any) {
    const b = parse(accountSchema.partial(), body);
    return this.ds.transaction(async (em) => {
      const a = await em.findOne(Account, { where: { id } });
      if (!a) throw new NotFoundException();
      if (b.name && b.name !== a.name && (await em.findOne(Account, { where: { name: b.name } }))) throw new ConflictException(tr(`"${b.name}" নামে account আছে`, `An account named "${b.name}" already exists`));
      if (b.isDefault) await em.update(Account, { isDefault: true }, { isDefault: false });
      Object.assign(a, Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)));
      return em.save(a);
    });
  }

  /** গুনে মেলানো: আসল টাকা আর হিসাবের পার্থক্য এক সারিতে (কারণসহ) */
  @Perm('accounts.manage') @Post(':id/adjust')
  async adjust(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(z.object({ date: zs.pastDate(), amount: z.coerce.number().refine((n) => n !== 0, ze('টাকা ০ হতে পারে না', 'Amount cannot be 0')), note: zs.text(['কারণ', 'Reason'], 500) }), body);
    return this.ds.transaction(async (em) => {
      const a = await activeAccount(em, id);
      await postEntry(em, { date: b.date, accountId: a.id, kind: 'adjust', amount: b.amount, refType: 'account', refId: a.id, note: b.note, userId: u.id });
      return { ok: true };
    });
  }

  /** এক account-এর লেনদেন, চলতি balance সহ (নতুনটা উপরে) */
  @Perm('accounts.view') @Get(':id/ledger')
  async ledger(@Param('id', ParseIntPipe) id: number, @Query() q: ListQuery) {
    const a = await this.ds.getRepository(Account).findOne({ where: { id } });
    if (!a) throw new NotFoundException();
    const page = Math.max(1, Number(q.page) || 1), pageSize = Math.min(500, Math.max(1, Number(q.pageSize) || 50));
    const where = [`e."accountId" = $1`]; const args: any[] = [id];
    if (q.from) { args.push(q.from); where.push(`e.date >= $${args.length}`); }
    if (q.to) { args.push(q.to); where.push(`e.date <= $${args.length}`); }
    if (q.kind) { args.push(q.kind); where.push(`e.kind = $${args.length}`); }
    if (q.q) { args.push(like(q.q)); where.push(`(e."refCode" ILIKE $${args.length} OR e.note ILIKE $${args.length})`); }
    const w = where.join(' AND ');
    const [{ total }] = await this.ds.query(`SELECT COUNT(*)::int AS total FROM account_entry e WHERE ${w}`, args);
    // চলতি balance পুরো ইতিহাস ধরে (filter-এর আগে), তারপর filter
    const rows = await this.ds.query(
      `SELECT * FROM (
         SELECT e.id, e.date, e.kind, e.amount::float AS amount, e."refType", e."refId", e."refCode", e.note, e."createdAt", u.name AS "createdBy",
                SUM(e.amount) OVER (ORDER BY e.date, e.id)::float AS balance, e."accountId"
         FROM account_entry e LEFT JOIN "user" u ON u.id = e."createdById" WHERE e."accountId" = $1
       ) e WHERE ${w} ORDER BY e.date DESC, e.id DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, args);
    const [sum] = await this.ds.query(
      `SELECT COALESCE(SUM(amount) FILTER (WHERE amount > 0), 0)::float AS "in", COALESCE(-SUM(amount) FILTER (WHERE amount < 0), 0)::float AS "out", COALESCE(SUM(amount), 0)::float AS net FROM account_entry e WHERE ${w}`, args);
    const [{ balance }] = await this.ds.query(`SELECT COALESCE(SUM(amount), 0)::float AS balance FROM account_entry WHERE "accountId" = $1`, [id]);
    return { account: a, balance: round2(balance), summary: sum, rows, total, page, pageSize };
  }
}

@Controller('account-transfers')
export class AccountTransfersController {
  constructor(private ds: DataSource) {}

  @Perm('accounts.view') @Get()
  async list(@Query() q: ListQuery) {
    const page = Math.max(1, Number(q.page) || 1), pageSize = Math.min(500, Math.max(1, Number(q.pageSize) || 25));
    const qb = this.ds.getRepository(AccountTransfer).createQueryBuilder('t').leftJoinAndSelect('t.fromAccount', 'fa').leftJoinAndSelect('t.toAccount', 'ta').leftJoinAndSelect('t.createdBy', 'cb');
    if (q.from) qb.andWhere('t.date >= :from', { from: q.from });
    if (q.to) qb.andWhere('t.date <= :to', { to: q.to });
    if (q.accountId) qb.andWhere('(fa.id = :a OR ta.id = :a)', { a: Number(q.accountId) });
    qb.orderBy('t.date', 'DESC').addOrderBy('t.id', 'DESC');
    const [rows, total] = await qb.skip((page - 1) * pageSize).take(pageSize).getManyAndCount();
    return { total, page, pageSize, rows: rows.map((t) => ({ ...t, fromAccount: { id: t.fromAccount.id, name: t.fromAccount.name }, toAccount: { id: t.toAccount.id, name: t.toAccount.name }, createdBy: t.createdBy?.name ?? null })) };
  }

  @Perm('accounts.manage') @Post()
  async create(@Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(z.object({
      date: zs.pastDate(), fromAccountId: zs.id(['যে account থেকে', 'From account']), toAccountId: zs.id(['যে account-এ', 'To account']),
      amount: zs.qty(['টাকা', 'Amount']), fee: zs.money(['Charge', 'Fee']).default(0), note: zs.optText(500),
    }), body);
    if (b.fromAccountId === b.toAccountId) throw new BadRequestException({ message: tr('একই account-এ transfer হয় না', 'Cannot transfer to the same account'), field: 'toAccountId' });
    return this.ds.transaction(async (em) => {
      const from = await activeAccount(em, b.fromAccountId), to = await activeAccount(em, b.toAccountId);
      const t = await em.save(em.create(AccountTransfer, { code: await nextDocCode(em, 'AT', b.date), date: b.date, fromAccount: from, toAccount: to, amount: b.amount, fee: b.fee, note: b.note ?? null, createdBy: { id: u.id } as any }));
      const common = { date: b.date, kind: 'transfer', refType: 'account_transfer', refId: t.id, refCode: t.code, userId: u.id };
      await postEntry(em, { ...common, accountId: from.id, amount: -(b.amount + b.fee), note: `→ ${to.name}${b.fee ? ` (${tr('charge', 'fee')} ${b.fee})` : ''}` });
      await postEntry(em, { ...common, accountId: to.id, amount: b.amount, note: `← ${from.name}` });
      return { id: t.id, code: t.code };
    });
  }

  @Perm('accounts.manage') @Post(':id/void')
  async void(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    const { reason } = parse(reasonSchema, body);
    return this.ds.transaction(async (em) => {
      await em.query(`SELECT id FROM account_transfer WHERE id = $1 FOR UPDATE`, [id]);
      const t = await em.findOne(AccountTransfer, { where: { id } });
      if (!t) throw new NotFoundException();
      if (t.voidedAt) throw new BadRequestException(tr('আগেই বাতিল', 'Already voided'));
      await em.update(AccountTransfer, id, { voidedAt: new Date(), voidReason: reason });
      await reverseEntries(em, 'account_transfer', id, todayDhaka(), `${tr('বাতিল', 'Voided')}: ${reason}`, u.id);
      return { ok: true };
    });
  }
}

const expenseSchema = z.object({
  date: zs.pastDate(), typeId: zs.id(['খরচের ধরন', 'Expense type']), accountId: zs.id(['Account', 'Account']),
  amount: zs.qty(['টাকা', 'Amount']), payee: zs.optText(120), note: zs.optText(1000),
});

@Controller('expenses')
export class ExpensesController {
  constructor(private ds: DataSource) {}

  @Perm('expenses.view') @Get()
  async list(@Query() q: ListQuery) {
    const page = Math.max(1, Number(q.page) || 1), pageSize = Math.min(500, Math.max(1, Number(q.pageSize) || 25));
    const qb = this.ds.getRepository(Expense).createQueryBuilder('x').leftJoinAndSelect('x.type', 't').leftJoinAndSelect('x.account', 'a').leftJoinAndSelect('x.createdBy', 'cb');
    if (q.typeId) qb.andWhere('t.id = :t', { t: Number(q.typeId) });
    if (q.accountId) qb.andWhere('a.id = :a', { a: Number(q.accountId) });
    if (q.from) qb.andWhere('x.date >= :from', { from: q.from });
    if (q.to) qb.andWhere('x.date <= :to', { to: q.to });
    if (q.status === 'active') qb.andWhere('x."voidedAt" IS NULL');
    if (q.status === 'void') qb.andWhere('x."voidedAt" IS NOT NULL');
    if (q.q) qb.andWhere('(x.code ILIKE :q OR x.payee ILIKE :q OR x.note ILIKE :q)', { q: like(q.q) });
    const [field, dir] = String(q.sort || 'date:desc').split(':');
    const col = { date: 'x.date', amount: 'x.amount', code: 'x.code' }[field] ?? 'x.date';
    qb.orderBy(col, dir === 'asc' ? 'ASC' : 'DESC').addOrderBy('x.id', 'DESC');
    const [rows, total] = await qb.skip((page - 1) * pageSize).take(pageSize).getManyAndCount();
    const sumQb = qb.clone().select('COALESCE(SUM(x.amount), 0)', 's').andWhere('x."voidedAt" IS NULL').orderBy().skip(undefined).take(undefined);
    const { s } = (await sumQb.getRawOne()) ?? { s: 0 };
    return {
      total, page, pageSize, sum: round2(Number(s)),
      rows: rows.map((x) => ({ ...x, type: { id: x.type.id, label: x.type.label }, account: { id: x.account.id, name: x.account.name }, createdBy: x.createdBy?.name ?? null })),
    };
  }

  @Perm('expenses.create') @Post()
  async create(@Body() body: any, @CurrentUser() u: AuthUser) {
    const b = parse(expenseSchema, body);
    return this.ds.transaction(async (em) => {
      const [type] = await em.query(`SELECT id, label FROM lookup WHERE id = $1 AND type = 'expense_type'`, [b.typeId]);
      if (!type) throw new BadRequestException({ message: tr('খরচের ধরন পাওয়া যায়নি', 'Expense type not found'), field: 'typeId' });
      const account = await activeAccount(em, b.accountId);
      const x = await em.save(em.create(Expense, { code: await nextDocCode(em, 'EX', b.date), date: b.date, type: { id: type.id } as any, account, amount: b.amount, payee: b.payee ?? null, note: b.note ?? null, createdBy: { id: u.id } as any }));
      await postEntry(em, { date: b.date, accountId: account.id, kind: 'expense', amount: -b.amount, refType: 'expense', refId: x.id, refCode: x.code, note: [type.label, b.payee].filter(Boolean).join(' · '), userId: u.id });
      return { id: x.id, code: x.code };
    });
  }

  @Perm('expenses.void') @Post(':id/void')
  async void(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() u: AuthUser) {
    const { reason } = parse(reasonSchema, body);
    return this.ds.transaction(async (em) => {
      await em.query(`SELECT id FROM expense WHERE id = $1 FOR UPDATE`, [id]);
      const x = await em.findOne(Expense, { where: { id } });
      if (!x) throw new NotFoundException();
      if (x.voidedAt) throw new BadRequestException(tr('আগেই বাতিল', 'Already voided'));
      await em.update(Expense, id, { voidedAt: new Date(), voidReason: reason });
      await reverseEntries(em, 'expense', id, todayDhaka(), `${tr('বাতিল', 'Voided')}: ${reason}`, u.id);
      return { ok: true };
    });
  }
}
