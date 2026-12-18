import { Module } from '@nestjs/common';
import { HealthModule } from '../../../libs/health/src/health.module';
import { PaymentModule } from './payment/payment.module';

/** No business logic, database, or message consumers are connected in Phase 1 unless V2_PAYMENT_ENABLED is true. */
@Module({
  imports: process.env.V2_PAYMENT_ENABLED === 'true' ? [PaymentModule] : [HealthModule]
})
export class AppModule {}
