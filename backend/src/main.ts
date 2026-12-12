import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { json } from 'express';
import { AppModule } from './app.module';
import { langMiddleware } from './common/i18n';

/** App তৈরি (listen ছাড়া) — সাধারণ server আর Vercel দুটোই এটা ব্যবহার করে */
export async function createApp() {
  const app = await NestFactory.create(AppModule, { bodyParser: false, logger: process.env.VERCEL ? ['error', 'warn'] : undefined });
  app.use(langMiddleware);
  // Vercel আগেই body পড়ে রাখলে আবার পড়ার দরকার নেই
  app.use((req: any, _res: any, next: () => void) => { if (req.body !== undefined && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) req._body = true; next(); });
  // Logo (data URL) এর জন্য একটু বড় body; এর বেশি হলে আটকে যায়
  app.use(json({ limit: '1mb' }));
  app.setGlobalPrefix('api');
  const origins = (process.env.CORS_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
  app.enableCors({ origin: origins.length ? origins : false });
  return app;
}

async function bootstrap() {
  const app = await createApp();
  await app.listen(process.env.PORT || 3000);
  console.log(`API চলছে: http://localhost:${process.env.PORT || 3000}/api`);
}
if (require.main === module) bootstrap();
