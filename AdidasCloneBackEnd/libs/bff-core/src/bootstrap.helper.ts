import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { json, urlencoded, type Request } from 'express';
import helmet from 'helmet';
import { readCorsOrigins } from '../../config/src';
import { correlationMiddleware } from '../../observability/src/correlation.middleware';
import { normalizeOpenApiDocument } from './openapi-normalizer';

export interface BffBootstrapOptions {
  serviceName: string;
  swaggerTitle: string;
  swaggerDescription: string;
  swaggerPath?: string;
  swaggerTags: Array<[string, string]>;
  jsonLimit?: string;
}

export function configureBffApplication(app: INestApplication, options: BffBootstrapOptions): void {
  const limit = options.jsonLimit ?? '1mb';
  // Preserve exact raw request bytes in req.rawBody so Stripe HMAC-SHA256 webhook verification never fails
  app.use(
    json({
      limit,
      verify: (req: Request & { rawBody?: Buffer }, _res, buf) => {
        if (Buffer.isBuffer(buf) && buf.length > 0) {
          req.rawBody = Buffer.from(buf);
        }
      }
    })
  );
  app.use(urlencoded({ extended: true, limit }));
  app.use(
    helmet({
      contentSecurityPolicy: process.env.NODE_ENV === 'production' ? undefined : false
    })
  );
  app.use(correlationMiddleware);
  app.enableCors({
    origin: readCorsOrigins(process.env.V2_ALLOWED_ORIGINS, process.env.NODE_ENV)
  });
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true
    })
  );

  if (process.env.NODE_ENV !== 'production' || process.env.V2_SWAGGER_ENABLED === 'true') {
    const builder = new DocumentBuilder()
      .setTitle(options.swaggerTitle)
      .setDescription(options.swaggerDescription)
      .setVersion('2.0.0')
      .addBearerAuth({
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'RS256 Access Token obtained from POST /api/v1/auth/login'
      });

    for (const [tag, description] of options.swaggerTags) {
      builder.addTag(tag, description);
    }

    const docsPath = options.swaggerPath || 'api/docs';
    const document = normalizeOpenApiDocument(SwaggerModule.createDocument(app, builder.build()));
    SwaggerModule.setup(docsPath, app, document, {
      jsonDocumentUrl: `${docsPath}-json`,
      swaggerOptions: {
        persistAuthorization: true,
        filter: true,
        docExpansion: 'none',
        displayRequestDuration: true,
        tryItOutEnabled: true
      }
    });
  }

  app.enableShutdownHooks();
}
