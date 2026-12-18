import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Transport } from '@nestjs/microservices';
import { AppModule } from './app.module';
import { readPort } from '../../../libs/config/src';
import { OrderDatabase } from './order/database';
import { OrderDomainService } from './order/order.domain.service';
import { OrderBrokerWorkers } from './order/workers';

function resolveProtoPath(filename: string): string {
  const candidates = [
    join(__dirname, '../../../../libs/contracts/proto', filename),
    join(__dirname, '../../../libs/contracts/proto', filename),
    join(process.cwd(), 'libs/contracts/proto', filename),
    join(process.cwd(), 'AdidasCloneBackEnd/libs/contracts/proto', filename)
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return candidates[0];
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    logger: new ConsoleLogger({ json: true })
  });
  const active = process.env.V2_ORDER_ENABLED === 'true';
  const rmq = process.env.V2_ORDER_RMQ_ENABLED === 'true';
  if (rmq && !active) throw new Error('Order broker requires active domain');
  let workers: OrderBrokerWorkers | undefined;
  if (active) await app.get(OrderDatabase).ready();
  if (rmq) {
    if ((process.env.V2_ORDER_INTERNAL_TOKEN || '').length < 32) {
      throw new Error('Order internal token of at least 32 characters is required');
    }
    const user = process.env.V2_ORDER_RMQ_USER;
    const password = process.env.V2_ORDER_RMQ_PASSWORD;
    if (!user || !password) throw new Error('Order RabbitMQ credentials missing');
    const uri =
      'amqp://' +
      encodeURIComponent(user) +
      ':' +
      encodeURIComponent(password) +
      '@' +
      (process.env.V2_ORDER_RMQ_HOST || 'rabbitmq') +
      ':' +
      (process.env.V2_ORDER_RMQ_PORT || '5672');
    workers = await OrderBrokerWorkers.start(
      app.get(OrderDatabase),
      app.get(OrderDomainService),
      uri
    );
    app.connectMicroservice({
      transport: Transport.RMQ,
      options: {
        urls: [uri],
        queue: 'order.commands.q',
        queueOptions: {
          durable: true,
          arguments: {
            'x-dead-letter-exchange': 'order.dlx',
            'x-dead-letter-routing-key': 'order.failed'
          }
        },
        noAck: false,
        prefetchCount: 10
      }
    });
  }

  const grpcEnabled = process.env.V2_ORDER_GRPC_ENABLED !== 'false';
  if (grpcEnabled) {
    const grpcPort = process.env.V2_ORDER_GRPC_PORT || '50055';
    const grpcHost = process.env.V2_ORDER_GRPC_HOST || '0.0.0.0';
    app.connectMicroservice({
      transport: Transport.GRPC,
      options: {
        package: 'adidas.order.v1',
        protoPath: resolveProtoPath('order.proto'),
        url: `${grpcHost}:${grpcPort}`,
        loader: { keepCase: true, longs: Number }
      }
    });
  }

  if (rmq || grpcEnabled) {
    await app.startAllMicroservices();
  }

  app.enableShutdownHooks();
  await app.listen(readPort(process.env.PORT, 4105), '0.0.0.0');
  if (workers) {
    process.once('SIGTERM', () => {
      void workers?.close().catch(() => undefined);
    });
  }
}

void bootstrap().catch(e => {
  console.error('Order bootstrap failure: ' + (e instanceof Error ? e.message : 'error'));
  process.exitCode = 1;
});
