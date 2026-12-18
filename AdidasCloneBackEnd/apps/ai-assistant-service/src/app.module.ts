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
import { AiFallbackService } from './ai/ai-fallback.service';
import { NikeAiToolsRegistry } from './ai/ai-tools.registry';
import { GeminiClientService } from './ai/gemini-client.service';
import { NikeAiService } from './ai/nike-ai.service';
import { AiController } from './controllers/ai.controller';
import { AiHealthController } from './controllers/health.controller';

@Module({
  imports: [],
  controllers: [AiHealthController, AiController, MetricsController],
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
    NikeAiToolsRegistry,
    GeminiClientService,
    AiFallbackService,
    NikeAiService,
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
