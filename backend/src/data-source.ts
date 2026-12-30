import 'reflect-metadata';
import * as dotenv from 'dotenv';
import { join } from 'path';
import { DataSource, DataSourceOptions } from 'typeorm';
import { ALL_ENTITIES } from './entities';

dotenv.config({ quiet: true } as any);

/**
 * Database-এর গঠন বদলায় শুধু migration দিয়ে (synchronize কখনো নয়), যাতে production-এ data না হারায়।
 *   নতুন migration:  npm run migration:generate -- src/migrations/NameHere
 *   চালানো:          npm run migration:run   (server চালু হলেও নিজে থেকে চলে)
 */
/**
 * Vercel/Neon-এর মতো জায়গায় একটা connection string আসে (DATABASE_URL বা POSTGRES_URL); না থাকলে আলাদা DB_* মান।
 * APP_DATABASE_URL সবার আগে: Neon integration-এর DATABASE_URL (demo database) বদলানো যায় না, তাই আসল database এখানে।
 */
const dbUrl = () => process.env.APP_DATABASE_URL || process.env.DATABASE_URL || process.env.POSTGRES_URL || '';

export const dbOptions = (): DataSourceOptions => ({
  type: 'postgres',
  driver: require('pg'), // সরাসরি: Vercel bundle-এ যেন ঢোকে
  ...(dbUrl()
    ? { url: dbUrl() }
    : { host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 5432), username: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME }),
  // cloud database-এ SSL লাগে (sslmode=require বা DB_SSL=1)
  ...(/sslmode=require/.test(dbUrl()) || process.env.DB_SSL === '1' ? { ssl: { rejectUnauthorized: false } } : {}),
  // serverless-এ প্রতিটা চালু কপির জন্য অল্প connection
  ...(process.env.VERCEL ? { extra: { max: 3, idleTimeoutMillis: 10_000 } } : {}),
  entities: ALL_ENTITIES,
  migrations: process.env.VERCEL ? [] : [join(__dirname, 'migrations', '*.{ts,js}')],
  synchronize: false,
});

export default new DataSource(dbOptions());
