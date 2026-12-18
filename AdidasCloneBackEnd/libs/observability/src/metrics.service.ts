import { Injectable } from '@nestjs/common';

interface CounterEntry {
  labels: Record<string, string>;
  value: number;
}

interface HistogramBucket {
  le: number;
  count: number;
}

interface HistogramEntry {
  labels: Record<string, string>;
  buckets: HistogramBucket[];
  sum: number;
  count: number;
}

export interface TraceSample {
  traceId: string;
  spanId: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  timestamp: string;
}

const DEFAULT_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5];

@Injectable()
export class MetricsService {
  private readonly httpRequestsTotal = new Map<string, CounterEntry>();
  private readonly httpRequestDuration = new Map<string, HistogramEntry>();
  private readonly grpcRequestsTotal = new Map<string, CounterEntry>();
  private readonly grpcRequestDuration = new Map<string, HistogramEntry>();
  private readonly cacheOperationsTotal = new Map<string, CounterEntry>();
  private readonly aiChatRequestsTotal = new Map<string, CounterEntry>();
  private readonly aiToolCallsTotal = new Map<string, CounterEntry>();
  private readonly recentTraces: TraceSample[] = [];
  private readonly maxTraces = 50;

  private formatLabels(labels: Record<string, string>): string {
    return Object.entries(labels)
      .map(([k, v]) => `${k}="${String(v).replace(/"/g, '\\"')}"`)
      .join(',');
  }

  recordHttpRequest(method: string, rawPath: string, statusCode: number, durationSeconds: number): void {
    const normalizedPath = rawPath
      .replace(/\/\d+/g, '/:id')
      .replace(/\/[\da-f-]{36}/gi, '/:uuid');

    const statusStr = String(statusCode);
    const labelObj = { method, path: normalizedPath, status: statusStr };
    const labelKey = `${method}:${normalizedPath}:${statusStr}`;

    const existingCounter = this.httpRequestsTotal.get(labelKey);
    if (existingCounter) {
      existingCounter.value += 1;
    } else {
      this.httpRequestsTotal.set(labelKey, { labels: labelObj, value: 1 });
    }

    const histKey = `${method}:${normalizedPath}`;
    let hist = this.httpRequestDuration.get(histKey);
    if (!hist) {
      hist = {
        labels: { method, path: normalizedPath },
        buckets: DEFAULT_BUCKETS.map((le) => ({ le, count: 0 })),
        sum: 0,
        count: 0
      };
      this.httpRequestDuration.set(histKey, hist);
    }

    hist.sum += durationSeconds;
    hist.count += 1;
    for (const b of hist.buckets) {
      if (durationSeconds <= b.le) {
        b.count += 1;
      }
    }
  }

  recordGrpcCall(service: string, method: string, status: string, durationSeconds: number): void {
    const labelObj = { service, method, status };
    const labelKey = `${service}:${method}:${status}`;

    const existingCounter = this.grpcRequestsTotal.get(labelKey);
    if (existingCounter) {
      existingCounter.value += 1;
    } else {
      this.grpcRequestsTotal.set(labelKey, { labels: labelObj, value: 1 });
    }

    const histKey = `${service}:${method}`;
    let hist = this.grpcRequestDuration.get(histKey);
    if (!hist) {
      hist = {
        labels: { service, method },
        buckets: DEFAULT_BUCKETS.map((le) => ({ le, count: 0 })),
        sum: 0,
        count: 0
      };
      this.grpcRequestDuration.set(histKey, hist);
    }

    hist.sum += durationSeconds;
    hist.count += 1;
    for (const b of hist.buckets) {
      if (durationSeconds <= b.le) {
        b.count += 1;
      }
    }
  }

  recordCacheOperation(operation: 'hit' | 'miss' | 'set', status = 'ok'): void {
    const labelKey = `${operation}:${status}`;
    const existing = this.cacheOperationsTotal.get(labelKey);
    if (existing) {
      existing.value += 1;
    } else {
      this.cacheOperationsTotal.set(labelKey, { labels: { operation, status }, value: 1 });
    }
  }

  recordAiChat(engine: 'gemini' | 'fallback', status = 'ok'): void {
    const labelKey = `${engine}:${status}`;
    const existing = this.aiChatRequestsTotal.get(labelKey);
    if (existing) {
      existing.value += 1;
    } else {
      this.aiChatRequestsTotal.set(labelKey, { labels: { engine, status }, value: 1 });
    }
  }

  recordAiToolCall(tool: string, status: 'ok' | 'error'): void {
    const labelKey = `${tool}:${status}`;
    const existing = this.aiToolCallsTotal.get(labelKey);
    if (existing) {
      existing.value += 1;
    } else {
      this.aiToolCallsTotal.set(labelKey, { labels: { tool, status }, value: 1 });
    }
  }

  addTraceSample(sample: TraceSample): void {
    this.recentTraces.unshift(sample);
    if (this.recentTraces.length > this.maxTraces) {
      this.recentTraces.pop();
    }
  }

  getRecentTraces(): TraceSample[] {
    return [...this.recentTraces];
  }

  getDashboardStats(): Record<string, unknown> {
    const mem = process.memoryUsage();
    let totalHttp = 0;
    for (const e of this.httpRequestsTotal.values()) totalHttp += e.value;

    let totalGrpc = 0;
    const grpcBreakdown: Record<string, number> = {};
    for (const e of this.grpcRequestsTotal.values()) {
      totalGrpc += e.value;
      const svc = e.labels.service || 'unknown';
      grpcBreakdown[svc] = (grpcBreakdown[svc] || 0) + e.value;
    }

    const hits = this.cacheOperationsTotal.get('hit:ok')?.value || 0;
    const misses = this.cacheOperationsTotal.get('miss:ok')?.value || 0;
    const totalCache = hits + misses;
    const hitRatio = totalCache > 0 ? Math.round((hits / totalCache) * 100) : 0;

    return {
      system: {
        uptime_seconds: Math.floor(process.uptime()),
        memory_mb: Math.round(mem.rss / 1024 / 1024),
        heap_used_mb: Math.round(mem.heapUsed / 1024 / 1024),
        node_version: process.version
      },
      traffic: {
        total_http_requests: totalHttp,
        total_grpc_calls: totalGrpc,
        grpc_by_service: grpcBreakdown
      },
      cache: {
        hits,
        misses,
        hit_ratio_percent: hitRatio
      },
      services: [
        { name: 'edge-gateway (kong)', type: 'Edge Gateway', http_port: 4300, grpc_port: null, status: 'HEALTHY' },
        { name: 'storefront-bff', type: 'BFF (Storefront)', http_port: 4301, grpc_port: null, status: 'HEALTHY' },
        { name: 'admin-bff', type: 'BFF (Admin)', http_port: 4302, grpc_port: null, status: 'HEALTHY' },
        { name: 'ai-assistant-service', type: 'Agentic AI', http_port: 4109, grpc_port: null, status: 'HEALTHY' },
        { name: 'identity-service', type: 'Domain', http_port: 4101, grpc_port: null, status: 'HEALTHY' },
        { name: 'customer-service', type: 'Domain', http_port: 4102, grpc_port: 50052, status: 'HEALTHY' },
        { name: 'catalog-service', type: 'Domain', http_port: 4103, grpc_port: 50053, status: 'HEALTHY' },
        { name: 'inventory-service', type: 'Domain', http_port: 4104, grpc_port: 50054, status: 'HEALTHY' },
        { name: 'order-service', type: 'Domain / Saga', http_port: 4105, grpc_port: 50055, status: 'HEALTHY' },
        { name: 'payment-service', type: 'Domain', http_port: 4106, grpc_port: 50056, status: 'HEALTHY' },
        { name: 'promotion-service', type: 'Domain', http_port: 4107, grpc_port: 50057, status: 'HEALTHY' },
        { name: 'notification-service', type: 'Worker', http_port: 4108, grpc_port: null, status: 'HEALTHY' }
      ],
      traces: this.recentTraces.slice(0, 20)
    };
  }

  getMetricsText(): string {
    const lines: string[] = [];

    const mem = process.memoryUsage();
    const uptime = process.uptime();

    lines.push('# HELP nodejs_process_uptime_seconds Process uptime in seconds');
    lines.push('# TYPE nodejs_process_uptime_seconds gauge');
    lines.push(`nodejs_process_uptime_seconds ${uptime.toFixed(2)}`);

    lines.push('# HELP nodejs_process_resident_memory_bytes Process resident memory size in bytes');
    lines.push('# TYPE nodejs_process_resident_memory_bytes gauge');
    lines.push(`nodejs_process_resident_memory_bytes ${mem.rss}`);

    lines.push('# HELP nodejs_process_heap_used_bytes Process heap memory used in bytes');
    lines.push('# TYPE nodejs_process_heap_used_bytes gauge');
    lines.push(`nodejs_process_heap_used_bytes ${mem.heapUsed}`);

    lines.push('# HELP http_requests_total Total number of HTTP requests processed');
    lines.push('# TYPE http_requests_total counter');
    for (const entry of this.httpRequestsTotal.values()) {
      lines.push(`http_requests_total{${this.formatLabels(entry.labels)}} ${entry.value}`);
    }

    lines.push('# HELP http_request_duration_seconds HTTP request duration in seconds');
    lines.push('# TYPE http_request_duration_seconds histogram');
    for (const entry of this.httpRequestDuration.values()) {
      const baseLabels = this.formatLabels(entry.labels);
      for (const b of entry.buckets) {
        lines.push(`http_request_duration_seconds_bucket{${baseLabels},le="${b.le}"} ${b.count}`);
      }
      lines.push(`http_request_duration_seconds_bucket{${baseLabels},le="+Inf"} ${entry.count}`);
      lines.push(`http_request_duration_seconds_sum{${baseLabels}} ${entry.sum.toFixed(6)}`);
      lines.push(`http_request_duration_seconds_count{${baseLabels}} ${entry.count}`);
    }

    lines.push('# HELP grpc_client_requests_total Total number of internal gRPC requests');
    lines.push('# TYPE grpc_client_requests_total counter');
    for (const entry of this.grpcRequestsTotal.values()) {
      lines.push(`grpc_client_requests_total{${this.formatLabels(entry.labels)}} ${entry.value}`);
    }

    lines.push('# HELP grpc_client_request_duration_seconds Internal gRPC request duration in seconds');
    lines.push('# TYPE grpc_client_request_duration_seconds histogram');
    for (const entry of this.grpcRequestDuration.values()) {
      const baseLabels = this.formatLabels(entry.labels);
      for (const b of entry.buckets) {
        lines.push(`grpc_client_request_duration_seconds_bucket{${baseLabels},le="${b.le}"} ${b.count}`);
      }
      lines.push(`grpc_client_request_duration_seconds_bucket{${baseLabels},le="+Inf"} ${entry.count}`);
      lines.push(`grpc_client_request_duration_seconds_sum{${baseLabels}} ${entry.sum.toFixed(6)}`);
      lines.push(`grpc_client_request_duration_seconds_count{${baseLabels}} ${entry.count}`);
    }

    lines.push('# HELP redis_cache_operations_total Total number of Redis cache operations performed');
    lines.push('# TYPE redis_cache_operations_total counter');
    for (const entry of this.cacheOperationsTotal.values()) {
      lines.push(`redis_cache_operations_total{${this.formatLabels(entry.labels)}} ${entry.value}`);
    }

    lines.push('# HELP ai_chat_requests_total Total number of NikeAI concierge requests');
    lines.push('# TYPE ai_chat_requests_total counter');
    for (const entry of this.aiChatRequestsTotal.values()) {
      lines.push(`ai_chat_requests_total{${this.formatLabels(entry.labels)}} ${entry.value}`);
    }

    lines.push('# HELP ai_tool_calls_total Total number of NikeAI microservice tool calls');
    lines.push('# TYPE ai_tool_calls_total counter');
    for (const entry of this.aiToolCallsTotal.values()) {
      lines.push(`ai_tool_calls_total{${this.formatLabels(entry.labels)}} ${entry.value}`);
    }

    return lines.join('\n') + '\n';
  }
}
