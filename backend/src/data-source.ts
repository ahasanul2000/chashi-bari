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
export const dbOptions = (): DataSourceOptions => ({
  type: 'postgres',
  host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 5432),
  username: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME,
  entities: ALL_ENTITIES,
  migrations: [join(__dirname, 'migrations', '*.{ts,js}')],
  synchronize: false,
});

export default new DataSource(dbOptions());
