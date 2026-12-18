import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor
} from '@nestjs/common';
import type { Request } from 'express';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

@Injectable()
export class ResponseWrapperInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<Request>();
    const path = req?.path || '';

    if (
      path.startsWith('/api/docs') ||
      path.startsWith('/admin/api/docs') ||
      path.startsWith('/ai/api/docs') ||
      path.startsWith('/health') ||
      path.includes('/webhooks/') ||
      path.startsWith('/observability') ||
      path.startsWith('/dashboard') ||
      path.includes('/metrics')
    ) {
      return next.handle();
    }

    return next.handle().pipe(
      map(data => {
        if (data === null || data === undefined) {
          return { data: null, ok: true };
        }

        if (Array.isArray(data)) {
          return {
            data,
            items: data,
            count: data.length
          };
        }

        if (typeof data !== 'object') {
          return { data, value: data };
        }

        const obj = data as Record<string, unknown>;
        if ('data' in obj && obj.data !== undefined) {
          return obj;
        }

        return {
          data: obj,
          ...obj
        };
      })
    );
  }
}
