import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Transport } from '@nestjs/microservices';
import { AppModule } from './app.module';
import { readPort } from '../../../libs/config/src';
import { InventoryDatabase } from './inventory/database';
import { InventoryOutboxPublisher } from './inventory/workers';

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

function amqpUrl(): string {
  const username = process.env.V2_INVENTORY_RMQ_USER;
  const password = process.env.V2_INVENTORY_RMQ_PASSWORD;
  const host = process.env.V2_INVENTORY_RMQ_HOST || 'rabbitmq';
  const port = process.env.V2_INVENTORY_RMQ_PORT || '5672';
  if (!username || !password) throw new Error('RabbitMQ credentials required');
  return 'amqp://' + encodeURIComponent(username) + ':' + encodeURIComponent(password) + '@' + host + ':' + port;
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { logger: new ConsoleLogger({ json: true }) });
  const active = process.env.V2_INVENTORY_ENABLED === 'true';
  const rmq = process.env.V2_INVENTORY_RMQ_ENABLED === 'true';
  if (rmq && !active) throw new Error('RabbitMQ requires V2_INVENTORY_ENABLED=true');
  let publisher: InventoryOutboxPublisher | undefined;
  if (rmq) {
    const url = amqpUrl();
    const db = app.get(InventoryDatabase);
    await db.ready();
    publisher = await InventoryOutboxPublisher.start(db, url);
    app.connectMicroservice({
      transport: Transport.RMQ,
      options: {
        urls: [url],
        queue: 'inventory.commands.q',
        queueOptions: {
          durable: true,
          arguments: { 'x-dead-letter-exchange': 'inventory.dlx', 'x-dead-letter-routing-key': 'inventory.failed' }
        },
        noAck: false,
        prefetchCount: 10
      }
    });
  }

  const grpcEnabled = process.env.V2_INVENTORY_GRPC_ENABLED !== 'false';
  if (grpcEnabled) {
    const grpcPort = process.env.V2_INVENTORY_GRPC_PORT || '50054';
    const grpcHost = process.env.V2_INVENTORY_GRPC_HOST || '0.0.0.0';
    app.connectMicroservice({
      transport: Transport.GRPC,
      options: {
        package: 'adidas.inventory.v1',
        protoPath: resolveProtoPath('inventory.proto'),
        url: `${grpcHost}:${grpcPort}`,
        loader: { keepCase: true, longs: Number }
      }
    });
  }

  if (rmq || grpcEnabled) {
    await app.startAllMicroservices();
  }

  app.enableShutdownHooks();
  const server = await app.listen(readPort(process.env.PORT, 4104), '0.0.0.0');
  if (publisher) {
    const cleanup = () => { void publisher?.close().catch(() => undefined); };
    process.once('SIGTERM', cleanup);
    process.once('SIGINT', cleanup);
  }
  return server;
}
void bootstrap().catch(e => { console.error('inventory bootstrap failed: ' + (e instanceof Error ? e.message : 'unknown')); process.exitCode = 1; });
