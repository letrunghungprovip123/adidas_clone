import { Module } from '@nestjs/common';
import { ShippingModule } from '../shipping/shipping.module';
import { OrderDatabase } from './database';
import { OrderDomainService } from './order.domain.service';
import { ORDER_SAGA_PEERS, RmqOrderSagaPeers } from './peers.client';
import { OrderHealthController, OrderRmqController } from './transport';
import { OrderGrpcController } from './order.grpc.controller';
import { OrderExpiryWorker } from './workers';

@Module({
  imports: [ShippingModule],
  controllers: [OrderHealthController, OrderRmqController, OrderGrpcController],
  providers: [
    OrderDatabase,
    RmqOrderSagaPeers,
    {
      provide: ORDER_SAGA_PEERS,
      useExisting: RmqOrderSagaPeers
    },
    OrderDomainService,
    OrderExpiryWorker
  ],
  exports: [OrderDatabase, OrderDomainService, ORDER_SAGA_PEERS, ShippingModule]
})
export class OrderModule {}
