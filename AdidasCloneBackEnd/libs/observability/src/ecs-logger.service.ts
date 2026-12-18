import { ConsoleLogger, Injectable, Scope } from '@nestjs/common';

export interface EcsLogEntry {
  '@timestamp': string;
  'log.level': string;
  'service.name': string;
  'trace.id'?: string;
  'span.id'?: string;
  message: string;
  context?: string;
  error?: {
    type?: string;
    message?: string;
    stack_trace?: string;
  };
  http?: {
    request?: {
      method?: string;
    };
    response?: {
      status_code?: number;
    };
  };
  event?: {
    duration_ms?: number;
  };
}

@Injectable({ scope: Scope.DEFAULT })
export class EcsLoggerService extends ConsoleLogger {
  private readonly serviceName: string;

  constructor(serviceName?: string) {
    super();
    this.serviceName = serviceName || process.env.V2_SERVICE_NAME || 'adidas-v2-service';
  }

  private formatEcs(
    level: string,
    message: unknown,
    context?: string,
    traceId?: string,
    spanId?: string
  ): string {
    const entry: EcsLogEntry = {
      '@timestamp': new Date().toISOString(),
      'log.level': level.toUpperCase(),
      'service.name': this.serviceName,
      message: typeof message === 'string' ? message : JSON.stringify(message),
      context: context || this.context
    };

    if (traceId) entry['trace.id'] = traceId;
    if (spanId) entry['span.id'] = spanId;

    return JSON.stringify(entry);
  }

  log(message: unknown, context?: string, traceId?: string, spanId?: string) {
    if (process.env.LOG_FORMAT === 'plain') {
      super.log(message, context);
      return;
    }
    process.stdout.write(this.formatEcs('info', message, context, traceId, spanId) + '\n');
  }

  error(message: unknown, stack?: string, context?: string, traceId?: string, spanId?: string) {
    if (process.env.LOG_FORMAT === 'plain') {
      super.error(message, stack, context);
      return;
    }
    const entry: EcsLogEntry = {
      '@timestamp': new Date().toISOString(),
      'log.level': 'ERROR',
      'service.name': this.serviceName,
      message: typeof message === 'string' ? message : JSON.stringify(message),
      context: context || this.context
    };

    if (traceId) entry['trace.id'] = traceId;
    if (spanId) entry['span.id'] = spanId;
    if (stack) {
      entry.error = {
        message: String(message),
        stack_trace: stack
      };
    }

    process.stderr.write(JSON.stringify(entry) + '\n');
  }

  warn(message: unknown, context?: string, traceId?: string, spanId?: string) {
    if (process.env.LOG_FORMAT === 'plain') {
      super.warn(message, context);
      return;
    }
    process.stdout.write(this.formatEcs('warn', message, context, traceId, spanId) + '\n');
  }

  debug(message: unknown, context?: string, traceId?: string, spanId?: string) {
    if (process.env.LOG_FORMAT === 'plain') {
      super.debug(message, context);
      return;
    }
    process.stdout.write(this.formatEcs('debug', message, context, traceId, spanId) + '\n');
  }
}
