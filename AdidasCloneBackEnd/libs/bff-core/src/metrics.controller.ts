import { Controller, ForbiddenException, Get, Header, Headers, Redirect, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { MetricsService } from '../../observability/src/metrics.service';
import { Public, Roles } from './current-user.decorator';

function isInternalNetworkIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/, '').trim();
  return (
    clean === '127.0.0.1' ||
    clean === '::1' ||
    clean.startsWith('10.') ||
    clean.startsWith('172.') ||
    clean.startsWith('192.168.')
  );
}

@ApiTags('observability')
@Controller()
export class MetricsController {
  constructor(private readonly metrics: MetricsService) {}

  @Public()
  @Get(['metrics', 'api/v1/metrics', 'api/metrics'])
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  @ApiOperation({ summary: 'Scrape Prometheus metrics (internal network or V2_METRICS_TOKEN)' })
  @ApiHeader({ name: 'authorization', required: false, description: 'Optional Bearer V2_METRICS_TOKEN when configured' })
  @ApiResponse({ status: 200, description: 'Prometheus text exposition format metrics' })
  getMetrics(@Req() req?: Request, @Headers('authorization') authHeader?: string): string {
    if (req) {
      const configuredToken = (process.env.V2_METRICS_TOKEN || '').trim();
      if (configuredToken) {
        const provided = (authHeader || '').replace(/^Bearer\s+/i, '').trim();
        const eBuf = Buffer.from(configuredToken);
        const aBuf = Buffer.from(provided);
        if (aBuf.length !== eBuf.length || !timingSafeEqual(aBuf, eBuf)) {
          throw new ForbiddenException('Metrics scrape token required');
        }
      } else if (process.env.NODE_ENV === 'production') {
        const ip = req.ip || req.socket?.remoteAddress || '';
        if (!isInternalNetworkIp(ip)) {
          throw new ForbiddenException('Metrics endpoint restricted to internal network');
        }
      }
    }
    return this.metrics.getMetricsText();
  }

  @Roles('ADMIN')
  @ApiBearerAuth()
  @Get(['api/v1/observability/stats', 'observability/stats', 'api/observability/stats'])
  @ApiOperation({ summary: 'Get live observability statistics (Admin only)' })
  @ApiResponse({ status: 200, description: 'Live traffic, latency and memory statistics' })
  getStats() {
    return this.metrics.getDashboardStats();
  }

  @Roles('ADMIN')
  @ApiBearerAuth()
  @Get(['observability', 'dashboard', 'api/v1/observability'])
  @Redirect('http://localhost:3100', 302)
  @ApiOperation({ summary: 'Redirects to official Grafana Observability Dashboard (:3100)' })
  @ApiResponse({ status: 302, description: 'Redirects to Grafana (:3100)' })
  redirectToGrafana() {
    return { url: 'http://localhost:3100' };
  }
}
