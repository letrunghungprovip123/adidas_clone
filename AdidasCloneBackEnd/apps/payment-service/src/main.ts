import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Transport } from '@nestjs/microservices';
import { AppModule } from './app.module';
import { readPort } from '../../../libs/config/src';
import { PaymentDatabase } from './payment/database';
import { PaymentOutbox } from './payment/workers';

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
  const active = process.env.V2_PAYMENT_ENABLED === 'true';
  const rmq = process.env.V2_PAYMENT_RMQ_ENABLED === 'true';
  if (rmq && !active) throw new Error('Payment broker requires active domain');
  let outbox: PaymentOutbox | undefined;
  if (active) await app.get(PaymentDatabase).ready();
  if (rmq) {
    if ((process.env.V2_PAYMENT_INTERNAL_TOKEN || '').length < 32) {
      throw new Error('Payment internal token of at least 32 characters is required');
    }
    const user = process.env.V2_PAYMENT_RMQ_USER;
    const password = process.env.V2_PAYMENT_RMQ_PASSWORD;
    if (!user || !password) throw new Error('Payment RabbitMQ credentials missing');
    const uri =
      'amqp://' +
      encodeURIComponent(user) +
      ':' +
      encodeURIComponent(password) +
      '@' +
      (process.env.V2_PAYMENT_RMQ_HOST || 'rabbitmq') +
      ':' +
      (process.env.V2_PAYMENT_RMQ_PORT || '5672');
    outbox = await PaymentOutbox.start(app.get(PaymentDatabase), uri);
    app.connectMicroservice({
      transport: Transport.RMQ,
      options: {
        urls: [uri],
        queue: 'payment.commands.q',
        queueOptions: {
          durable: true,
          arguments: {
            'x-dead-letter-exchange': 'payment.dlx',
            'x-dead-letter-routing-key': 'payment.failed'
          }
        },
        noAck: false,
        prefetchCount: 10
      }
    });
  }

  const grpcEnabled = process.env.V2_PAYMENT_GRPC_ENABLED !== 'false';
  if (grpcEnabled) {
    const grpcPort = process.env.V2_PAYMENT_GRPC_PORT || '50056';
    const grpcHost = process.env.V2_PAYMENT_GRPC_HOST || '0.0.0.0';
    app.connectMicroservice({
      transport: Transport.GRPC,
      options: {
        package: 'adidas.payment.v1',
        protoPath: resolveProtoPath('payment.proto'),
        url: `${grpcHost}:${grpcPort}`,
        loader: { keepCase: true, longs: Number }
      }
    });
  }

  if (rmq || grpcEnabled) {
    await app.startAllMicroservices();
  }

  app.enableShutdownHooks();
  await app.listen(readPort(process.env.PORT, 4106), '0.0.0.0');
  if (outbox) {
    process.once('SIGTERM', () => {
      void outbox?.close().catch(() => undefined);
    });
  }
}
void bootstrap().catch(error => {
  console.error('Payment bootstrap failure: ' + (error instanceof Error ? error.message : 'error'));
  process.exit(1);
});
