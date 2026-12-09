import { EntityManager } from 'typeorm';

/**
 * ধারাবাহিক নম্বর: prefix-YYMM-0001 (যেমন PU-2612-0001)।
 * একই transaction-এর ভেতরে চালাতে হবে; row lock থাকায় দুজন একসাথে একই নম্বর পায় না।
 */
export async function nextDocCode(em: EntityManager, prefix: string, date: string) {
  const yymm = date.slice(2, 4) + date.slice(5, 7);
  const key = `${prefix}-${yymm}`;
  const [row] = await em.query(
    `INSERT INTO sequence ("key", "value") VALUES ($1, 1)
     ON CONFLICT ("key") DO UPDATE SET "value" = sequence."value" + 1
     RETURNING "value"`,
    [key],
  );
  return `${key}-${String(row.value).padStart(4, '0')}`;
}

/** মাস ছাড়া নম্বর: P001, S001, W01 */
export async function nextSimpleCode(em: EntityManager, prefix: string, width = 3) {
  const [row] = await em.query(
    `INSERT INTO sequence ("key", "value") VALUES ($1, 1)
     ON CONFLICT ("key") DO UPDATE SET "value" = sequence."value" + 1
     RETURNING "value"`,
    [prefix],
  );
  return prefix + String(row.value).padStart(width, '0');
}
