import { Logger, Module } from '@nestjs/common';
import { GhnShippingProvider } from './ghn.client';
import { MockShippingProvider } from './mock.provider';
import { type ShippingConfig, type ShippingProvider, parseShippingConfig } from './shipping.core';
import { SHIPPING_CONFIG, SHIPPING_PROVIDER, ShippingService } from './shipping.service';

/** Chooses the carrier from configuration alone: setting V2_GHN_TOKEN and V2_GHN_SHOP_ID is all it takes. */
export function createShippingProvider(config: ShippingConfig): ShippingProvider {
  return config.provider === 'ghn' ? new GhnShippingProvider(config.ghn) : new MockShippingProvider();
}

@Module({
  providers: [
    { provide: SHIPPING_CONFIG, useFactory: (): ShippingConfig => parseShippingConfig(process.env) },
    {
      provide: SHIPPING_PROVIDER,
      inject: [SHIPPING_CONFIG],
      useFactory: (config: ShippingConfig): ShippingProvider => {
        const log = new Logger('Shipping');
        if (config.provider === 'mock') log.warn('Using the MOCK shipping provider (development only). Set V2_GHN_TOKEN and V2_GHN_SHOP_ID for GHN.');
        else log.log('Using GHN (' + config.environment + ') shop ' + config.ghn.shop_id);
        return createShippingProvider(config);
      }
    },
    ShippingService
  ],
  exports: [ShippingService]
})
export class ShippingModule {}
