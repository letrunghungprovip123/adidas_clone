import { Module } from '@nestjs/common';
import { PaymentDatabase } from './database';
import { PaymentDomainService } from './payment.domain.service';
import { parsePaymentConfig } from './payment.core';
import { MockPaymentProvider, PAYMENT_GATEWAY_PROVIDER, StripePaymentProvider } from './stripe.provider';
import { PaymentHealthController, PaymentRmqController } from './transport';
import { PaymentGrpcController } from './payment.grpc.controller';

@Module({
  controllers: [PaymentHealthController, PaymentRmqController, PaymentGrpcController],
  providers: [
    PaymentDatabase,
    {
      provide: PAYMENT_GATEWAY_PROVIDER,
      useFactory: () => {
        const cfg = parsePaymentConfig(process.env);
        return cfg.mode === 'stripe' ? new StripePaymentProvider(cfg) : new MockPaymentProvider();
      }
    },
    PaymentDomainService
  ],
  exports: [PaymentDatabase, PaymentDomainService, PAYMENT_GATEWAY_PROVIDER]
})
export class PaymentModule {}
