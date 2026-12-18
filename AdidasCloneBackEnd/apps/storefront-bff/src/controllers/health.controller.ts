import { Controller, Get, Optional, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { JwtVerifier, Public, RedisService } from '../../../../libs/bff-core/src';
import { RmqClientService } from '../../../../libs/service-clients/src';

@ApiTags('health')
@Public()
@Controller('health')
export class StorefrontHealthController {
  constructor(
    private readonly jwtVerifier: JwtVerifier,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly rmq?: RmqClientService
  ) {}

  @Get('live')
  @ApiOperation({ summary: 'Storefront BFF process liveness probe' })
  @ApiResponse({ status: 200, description: 'Storefront BFF process is alive with uptime_seconds' })
  live() {
    return {
      status: 'ok',
      service: 'storefront-bff',
      uptime_seconds: Math.floor(process.uptime())
    };
  }

  @Get('ready')
  @ApiOperation({ summary: 'Storefront BFF dependency readiness probe (JWT, Redis, gRPC circuit breakers)' })
  @ApiResponse({ status: 200, description: 'Readiness report for JWT verifier, Redis cache, and per-service gRPC circuit breakers' })
  @ApiResponse({ status: 503, description: 'Critical dependency unavailable in production' })
  ready() {
    const jwtReady = this.jwtVerifier.isConfigured();
    const redisReady = this.redis?.isReady() ?? false;
    const circuits = this.rmq?.getCircuitStates() ?? {};

    if (!jwtReady && process.env.NODE_ENV === 'production') {
      throw new ServiceUnavailableException({
        status: 'error',
        info: {
          jwt_verifier: { status: 'down' },
          redis: { status: redisReady ? 'up' : 'degraded_fallback' },
          grpc_circuits: circuits
        }
      });
    }

    return {
      status: 'ok',
      info: {
        jwt_verifier: { status: jwtReady ? 'up' : 'unconfigured' },
        redis: { status: redisReady ? 'up' : 'degraded_fallback' },
        grpc_circuits: circuits
      }
    };
  }
}
