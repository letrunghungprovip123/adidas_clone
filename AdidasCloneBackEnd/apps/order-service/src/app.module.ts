import { Module } from '@nestjs/common';
import { HealthModule } from '../../../libs/health/src/health.module';
import { OrderModule } from './order/order.module';
import { ShippingModule } from './shipping/shipping.module';

/**
 * Phase 1 keeps order-service inert unless V2_ORDER_ENABLED or V2_ORDER_SHIPPING_ENABLED is set.
 * When V2_ORDER_ENABLED === 'true', OrderModule (including ShippingModule) is activated.
 */
@Module({
  imports:
    process.env.V2_ORDER_ENABLED === 'true'
      ? [OrderModule]
      : process.env.V2_ORDER_SHIPPING_ENABLED === 'true'
        ? [HealthModule, ShippingModule]
        : [HealthModule]
})
export class AppModule {}
