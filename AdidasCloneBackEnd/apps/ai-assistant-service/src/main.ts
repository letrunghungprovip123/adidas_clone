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
    serviceName: 'ai-assistant-service',
    swaggerTitle: 'NikeAI Assistant Service API',
    swaggerDescription:
      'Independent Agentic NikeAI Shopping Concierge microservice (Vercel AI SDK + Gemini 2.5 Flash Function Calling + Live Microservice Tools).',
    swaggerPath: 'ai/api/docs',
    swaggerTags: [
      ['ai', 'Agentic NikeAI Shopping Concierge (Gemini Function Calling + Live Microservices)'],
      ['observability', 'Prometheus metrics scraping and service observability endpoints'],
      ['health', 'Service liveness and dependency readiness probes']
    ],
    jsonLimit: '3mb'
  });

  await app.listen(readPort(process.env.PORT, 4109), '0.0.0.0');
}

void bootstrap();
