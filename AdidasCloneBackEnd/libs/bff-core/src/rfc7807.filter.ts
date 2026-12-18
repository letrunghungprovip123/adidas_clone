import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger
} from '@nestjs/common';
import type { Request, Response } from 'express';

export class DomainRpcException extends HttpException {
  constructor(
    public readonly code: string,
    message: string,
    status: number = HttpStatus.BAD_REQUEST
  ) {
    super({ code, message }, status);
  }
}

export function mapDomainErrorCodeToStatus(code?: string): number {
  switch (code) {
    case 'VALIDATION_FAILED':
    case 'BAD_REQUEST':
      return HttpStatus.BAD_REQUEST;
    case 'UNAUTHORIZED':
      return HttpStatus.UNAUTHORIZED;
    case 'FORBIDDEN':
      return HttpStatus.FORBIDDEN;
    case 'NOT_FOUND':
      return HttpStatus.NOT_FOUND;
    case 'CONFLICT':
    case 'IDEMPOTENCY_CONFLICT':
      return HttpStatus.CONFLICT;
    case 'DEPENDENCY_UNAVAILABLE':
      return HttpStatus.SERVICE_UNAVAILABLE;
    default:
      return HttpStatus.INTERNAL_SERVER_ERROR;
  }
}

@Catch()
export class Rfc7807ExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(Rfc7807ExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_ERROR';
    let detail = 'An unexpected error occurred';
    let title = 'Internal Server Error';

    if (exception instanceof DomainRpcException) {
      status = exception.getStatus();
      code = exception.code;
      detail = exception.message;
      title = exception.code.replace(/_/g, ' ');
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'object' && res !== null) {
        const obj = res as Record<string, unknown>;
        detail = (Array.isArray(obj.message) ? obj.message.join(', ') : (obj.message as string)) || exception.message;
        code = (obj.error as string) || (obj.code as string) || HttpStatus[status] || 'ERROR';
      } else {
        detail = String(res);
        code = HttpStatus[status] || 'ERROR';
      }
      title = HttpStatus[status] || 'HTTP Error';
    } else if (exception instanceof Error) {
      detail = exception.message;
      this.logger.error(`Unhandled error on ${request.method} ${request.url}: ${exception.stack}`);
    }

    response.status(status).json({
      type: `https://api.adidas-clone.local/errors/${code}`,
      title,
      status,
      detail,
      instance: request.originalUrl || request.url,
      code,
      timestamp: new Date().toISOString()
    });
  }
}
