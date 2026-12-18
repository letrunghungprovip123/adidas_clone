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
    serviceName: 'storefront-bff',
    swaggerTitle: 'Nike Digital Commerce — Storefront BFF API',
    swaggerDescription:
      'Storefront Backend-for-Frontend (NestJS 11 + gRPC Protobuf + RabbitMQ Saga/Outbox + RS256 JWKS). ' +
      'Public catalog, guest & member cart, checkout Saga, shipping quotes, loyalty wallet (read-only), and signed webhooks.',
    swaggerPath: 'api/docs',
    swaggerTags: [
      ['auth', 'Identity, RS256/JWKS authentication, Firebase OAuth & password lifecycle'],
      ['catalog', 'Public categories, products, Elasticsearch search, Gemini AI suggestions & reviews'],
      ['cart', 'Guest & Member shopping cart sync and guest-to-member merge'],
      ['customer', 'Customer profile, shipping addresses, wishlist & read-only Nike Member loyalty pass'],
      ['shipping', 'GHN Vietnam provinces/districts/wards and live shipping fee quotes'],
      ['promotions', 'Public coupon code discount quote calculation'],
      ['orders', 'Order quotes, 6-service checkout Saga, tracking, cancellation & RMA returns'],
      ['webhooks', 'Signed Stripe and GHN carrier webhook receivers'],
      ['observability', 'Prometheus metrics scraping and Grafana observability endpoints'],
      ['health', 'Storefront BFF liveness and dependency readiness probes']
    ]
  });

  await app.listen(readPort(process.env.PORT, 4301), '0.0.0.0');
}

void bootstrap();
