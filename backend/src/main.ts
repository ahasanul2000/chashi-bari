import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { json } from 'express';
import { AppModule } from './app.module';
import { langMiddleware } from './common/i18n';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  // Logo (data URL) এর জন্য একটু বড় body; এর বেশি হলে আটকে যায়
  app.use(langMiddleware);
  app.use(json({ limit: '1mb' }));
  app.setGlobalPrefix('api');
  const origins = (process.env.CORS_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
  app.enableCors({ origin: origins.length ? origins : false });
  await app.listen(process.env.PORT || 3000);
  console.log(`API চলছে: http://localhost:${process.env.PORT || 3000}/api`);
}
bootstrap();
