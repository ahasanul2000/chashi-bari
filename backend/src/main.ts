import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  app.enableCors({ origin: (process.env.CORS_ORIGIN || '*').split(','), credentials: true });
  await app.listen(process.env.PORT || 3000);
  console.log(`API চলছে: http://localhost:${process.env.PORT || 3000}/api`);
}
bootstrap();
