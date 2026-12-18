import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { MetricsService } from './metrics.service';

@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  constructor(private readonly metrics: MetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    const path = req.path || '';
    if (
      path === '/metrics' ||
      path === '/api/v1/metrics' ||
      path === '/observability' ||
      path === '/dashboard' ||
      path.startsWith('/api/v1/observability')
    ) {
      return next.handle();
    }

    const start = process.hrtime.bigint();

    return next.handle().pipe(
      tap({
        next: () => {
          const durationNs = process.hrtime.bigint() - start;
          const durationSec = Number(durationNs) / 1e9;
          const durationMs = Math.round((Number(durationNs) / 1e6) * 100) / 100;
          const status = res.statusCode || 200;

          this.metrics.recordHttpRequest(req.method, path, status, durationSec);
          this.metrics.addTraceSample({
            traceId: req.traceId || 'unknown',
            spanId: req.spanId || 'unknown',
            method: req.method,
            path,
            status,
            durationMs,
            timestamp: new Date().toISOString()
          });
        },
        error: (err) => {
          const durationNs = process.hrtime.bigint() - start;
          const durationSec = Number(durationNs) / 1e9;
          const durationMs = Math.round((Number(durationNs) / 1e6) * 100) / 100;
          const status = err?.status || err?.statusCode || 500;

          this.metrics.recordHttpRequest(req.method, path, status, durationSec);
          this.metrics.addTraceSample({
            traceId: req.traceId || 'unknown',
            spanId: req.spanId || 'unknown',
            method: req.method,
            path,
            status,
            durationMs,
            timestamp: new Date().toISOString()
          });
        }
      })
    );
  }
}
