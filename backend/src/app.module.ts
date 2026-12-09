import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthController } from './auth/auth.controller';
import { AuthGuard } from './auth/auth.guard';
import { AuditInterceptor } from './audit.interceptor';
import { ALL_ENTITIES } from './entities';
import { AdminController } from './modules/admin.controller';
import { CustomersController } from './modules/customers.controller';
import { DashboardController } from './modules/dashboard.controller';
import { ProductsController } from './modules/products.controller';
import { StockController } from './modules/stock.controller';
import { SuppliersController } from './modules/suppliers.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (c: ConfigService) => ({
        type: 'postgres', host: c.get('DB_HOST'), port: +c.get('DB_PORT'), username: c.get('DB_USER'), password: c.get('DB_PASS'), database: c.get('DB_NAME'),
        entities: ALL_ENTITIES,
        synchronize: c.get('DB_SYNC', 'true') === 'true', // production-এ false করে migration ব্যবহার করুন
      }),
    }),
    TypeOrmModule.forFeature(ALL_ENTITIES),
    JwtModule.registerAsync({ global: true, inject: [ConfigService], useFactory: (c: ConfigService) => ({ secret: c.get('JWT_SECRET'), signOptions: { expiresIn: c.get('JWT_EXPIRES', '12h') } }) }),
  ],
  controllers: [AuthController, AdminController, ProductsController, SuppliersController, CustomersController, StockController, DashboardController],
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }, { provide: APP_INTERCEPTOR, useClass: AuditInterceptor }],
})
export class AppModule {}
