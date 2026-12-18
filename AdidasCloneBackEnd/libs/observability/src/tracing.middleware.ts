import { Injectable, NestMiddleware } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

export interface RequestTraceContext {
  traceId: string;
  spanId: string;
  traceparent: string;
}

export const traceContextStorage = new AsyncLocalStorage<RequestTraceContext>();

export function getActiveTraceContext(): RequestTraceContext | undefined {
  return traceContextStorage.getStore();
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      traceId?: string;
      spanId?: string;
      correlationId?: string;
    }
  }
}

function generateHex(bytes: number): string {
  return randomBytes(bytes).toString('hex');
}

@Injectable()
export class TracingMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const incomingTraceparent = req.headers['traceparent'];
    let traceId = '';

    if (typeof incomingTraceparent === 'string') {
      const parts = incomingTraceparent.split('-');
      if (parts.length >= 4 && parts[1]?.length === 32 && parts[2]?.length === 16) {
        traceId = parts[1].toLowerCase();
      }
    }

    if (!traceId) {
      const incomingTraceId = req.headers['x-trace-id'] || req.headers['x-correlation-id'];
      if (typeof incomingTraceId === 'string' && incomingTraceId.trim()) {
        const clean = incomingTraceId.trim().replace(/[^a-fA-F0-9]/g, '').toLowerCase();
        traceId = clean.length === 32 ? clean : generateHex(16);
      } else {
        traceId = generateHex(16);
      }
    }

    const currentSpanId = generateHex(8);
    const traceparent = `00-${traceId}-${currentSpanId}-01`;

    req.traceId = traceId;
    req.spanId = currentSpanId;
    if (!req.correlationId) {
      req.correlationId = traceId;
    }

    res.setHeader('X-Trace-Id', traceId);
    res.setHeader('X-Span-Id', currentSpanId);
    if (!res.getHeader('x-correlation-id') && !res.getHeader('X-Correlation-Id')) {
      res.setHeader('X-Correlation-Id', req.correlationId);
    }
    res.setHeader('traceparent', traceparent);

    traceContextStorage.run({ traceId, spanId: currentSpanId, traceparent }, () => {
      next();
    });
  }
}
