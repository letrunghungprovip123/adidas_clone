import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import {
  JwtAuthGuard,
  JwtVerifier,
  MetricsController,
  RateLimitGuard,
  RedisService,
  ResponseWrapperInterceptor,
  Rfc7807ExceptionFilter,
  RolesGuard
} from '../../../libs/bff-core/src';
import {
  EcsLoggerService,
  MetricsInterceptor,
  MetricsService,
  TracingMiddleware
} from '../../../libs/observability/src';
import {
  CatalogGrpcClient,
  CustomerGrpcClient,
  OrderGrpcClient,
  PromotionGrpcClient,
  RmqClientService
} from '../../../libs/service-clients/src';
import { AdminCatalogController } from './controllers/admin-catalog.controller';
import { AdminInventoryController } from './controllers/admin-inventory.controller';
import { AdminOrdersController } from './controllers/admin-orders.controller';
import { AdminPromotionsController } from './controllers/admin-promotions.controller';
import { AdminUsersLoyaltyController } from './controllers/admin-users-loyalty.controller';
import { AdminHealthController } from './controllers/health.controller';

@Module({
  imports: [],
  controllers: [
    AdminHealthController,
    AdminOrdersController,
    AdminCatalogController,
    AdminInventoryController,
    AdminPromotionsController,
    AdminUsersLoyaltyController,
    MetricsController
  ],
  providers: [
    JwtVerifier,
    CatalogGrpcClient,
    CustomerGrpcClient,
    OrderGrpcClient,
    PromotionGrpcClient,
    RmqClientService,
    RedisService,
    MetricsService,
    EcsLoggerService,
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard
    },
    {
      provide: APP_GUARD,
      useClass: RateLimitGuard
    },
    {
      provide: APP_FILTER,
      useClass: Rfc7807ExceptionFilter
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: MetricsInterceptor
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: ResponseWrapperInterceptor
    }
  ]
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(TracingMiddleware).forRoutes('*');
  }
}
