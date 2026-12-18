import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import {
  HttpCacheInterceptor,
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
import { AuthController } from './controllers/auth.controller';
import { CartController } from './controllers/cart.controller';
import { CatalogPublicController } from './controllers/catalog-public.controller';
import { CustomerController } from './controllers/customer.controller';
import { StorefrontHealthController } from './controllers/health.controller';
import { OrdersController } from './controllers/orders.controller';
import { PromotionsPublicController } from './controllers/promotions-public.controller';
import { ShippingController } from './controllers/shipping.controller';
import { WebhooksController } from './controllers/webhooks.controller';

@Module({
  imports: [],
  controllers: [
    StorefrontHealthController,
    AuthController,
    CatalogPublicController,
    CartController,
    CustomerController,
    OrdersController,
    PromotionsPublicController,
    ShippingController,
    WebhooksController,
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
      useClass: HttpCacheInterceptor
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
