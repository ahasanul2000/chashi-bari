import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditInterceptor } from './audit.interceptor';
import { AuthController } from './auth/auth.controller';
import { AuthGuard } from './auth/auth.guard';
import { dbOptions } from './data-source';
import { ALL_ENTITIES } from './entities';
import { AdminController } from './modules/admin.controller';
import { ProductsController } from './modules/catalog/products.controller';
import { CustomersController } from './modules/customers.controller';
import { DashboardController } from './modules/dashboard.controller';
import { StockController } from './modules/inventory/stock.controller';
import { StockService } from './modules/inventory/stock.service';
import { TransfersController } from './modules/inventory/transfers.controller';
import { PurchasesController } from './modules/purchasing/purchases.controller';
import { SupplierPaymentsController, SuppliersController } from './modules/purchasing/suppliers.controller';
import { SettingsController } from './modules/settings/settings.controller';
import { AccountsController, AccountTransfersController, ExpensesController } from './modules/finance/accounts.controller';
import { CodController } from './modules/finance/cod.controller';
import { ReportsController } from './modules/reports.controller';
import { CustomerPaymentsController } from './modules/sales/customer-payments.controller';
import { OrdersController } from './modules/sales/orders.controller';
import { OrdersService } from './modules/sales/orders.service';
import { ZonesController } from './modules/sales/zones.controller';
import { CourierController, CourierWebhookController } from './modules/courier/courier.controller';
import { CourierService } from './modules/courier/courier.service';
import { SmsController } from './modules/sms/sms.controller';
import { SmsService } from './modules/sms/sms.service';
import { SmsFlushInterceptor } from './modules/sms/sms-flush.interceptor';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // server চালু হলে বাকি migration নিজে থেকে চলে (Vercel-এ নয়: সেখানে আগেই `npm run migration:run`)
    TypeOrmModule.forRootAsync({ useFactory: () => ({ ...dbOptions(), migrationsRun: !process.env.VERCEL }) }),
    TypeOrmModule.forFeature(ALL_ENTITIES),
    JwtModule.registerAsync({
      global: true, inject: [ConfigService],
      useFactory: (c: ConfigService) => {
        const secret = c.get<string>('JWT_SECRET');
        if (!secret || secret.length < 32) throw new Error('JWT_SECRET .env-এ কমপক্ষে ৩২ অক্ষরের হতে হবে');
        return { secret, signOptions: { expiresIn: c.get('JWT_EXPIRES', '12h') } };
      },
    }),
  ],
  controllers: [
    AuthController, AdminController, DashboardController, SettingsController,
    ProductsController, StockController, TransfersController,
    SuppliersController, SupplierPaymentsController, PurchasesController, CustomersController,
    OrdersController, CustomerPaymentsController, ZonesController, AccountsController, AccountTransfersController, ExpensesController, CodController, ReportsController,
    CourierController, CourierWebhookController, SmsController,
  ],
  providers: [StockService, OrdersService, CourierService, SmsService, { provide: APP_GUARD, useClass: AuthGuard }, { provide: APP_INTERCEPTOR, useClass: AuditInterceptor }, { provide: APP_INTERCEPTOR, useClass: SmsFlushInterceptor }],
})
export class AppModule {}
