import 'reflect-metadata';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { configureBffApplication } from '../../../libs/bff-core/src';
import { readPort } from '../../../libs/config/src';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    rawBody: true,
    logger: new ConsoleLogger({ json: true })
  });

  configureBffApplication(app, {
    serviceName: 'admin-bff',
    swaggerTitle: 'Nike Digital Commerce Admin BFF API',
    swaggerDescription:
      'Backoffice Admin BFF (NestJS 11 + gRPC Protobuf + RabbitMQ Saga/Outbox + RS256 JWKS, zero HTTP response caching). ' +
      'All operational routes require an ADMIN RS256 Bearer JWT from POST /api/v1/auth/login.',
    swaggerPath: 'admin/api/docs',
    swaggerTags: [
      ['admin-orders', 'Admin OMS order fulfillment and 4-service RMA return settlement Saga'],
      ['admin-catalog', 'Admin product, variant, category, media upload and review moderation operations'],
      ['admin-promotions', 'Admin voucher and promotion coupon lifecycle management'],
      ['admin-users-loyalty', 'Admin user management, inventory stock adjustments, CSKH loyalty wallet and SQL analytics'],
      ['observability', 'Prometheus metrics scraping and Grafana observability endpoints'],
      ['health', 'Admin BFF liveness and dependency readiness probes']
    ]
  });

  await app.listen(readPort(process.env.PORT, 4302), '0.0.0.0');
}

void bootstrap();
