import { Controller, Get, Optional, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { JwtVerifier, Public, RedisService } from '../../../../libs/bff-core/src';
import { RmqClientService } from '../../../../libs/service-clients/src';
import { GeminiClientService } from '../ai/gemini-client.service';

@ApiTags('health')
@Public()
@Controller('health')
export class AiHealthController {
  constructor(
    private readonly jwtVerifier: JwtVerifier,
    private readonly gemini: GeminiClientService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly rmq?: RmqClientService
  ) {}

  @Get('live')
  @ApiOperation({ summary: 'AI Assistant Service process liveness probe' })
  @ApiResponse({ status: 200, description: 'Service process is alive with uptime_seconds' })
  live() {
    return {
      status: 'ok',
      service: 'ai-assistant-service',
      uptime_seconds: Math.floor(process.uptime())
    };
  }

  @Get('ready')
  @ApiOperation({
    summary: 'AI Assistant Service dependency readiness probe (JWT, Redis, Gemini mode, gRPC circuits)'
  })
  @ApiResponse({
    status: 200,
    description: 'Readiness report for JWT verifier, Redis, Gemini mode, and gRPC circuit breakers'
  })
  @ApiResponse({ status: 503, description: 'Critical dependency unavailable in production' })
  ready() {
    const jwtReady = this.jwtVerifier.isConfigured();
    const redisReady = this.redis?.isReady() ?? false;
    const geminiMode = this.gemini.isConfigured() ? 'live' : 'grounded_fallback';
    const circuits = this.rmq?.getCircuitStates() ?? {};

    if (!jwtReady && process.env.NODE_ENV === 'production') {
      throw new ServiceUnavailableException({
        status: 'error',
        info: {
          jwt_verifier: { status: 'down' },
          redis: { status: redisReady ? 'up' : 'degraded_fallback' },
          gemini_mode: geminiMode,
          grpc_circuits: circuits
        }
      });
    }

    return {
      status: 'ok',
      info: {
        jwt_verifier: { status: jwtReady ? 'up' : 'unconfigured' },
        redis: { status: redisReady ? 'up' : 'degraded_fallback' },
        gemini_mode: geminiMode,
        grpc_circuits: circuits
      }
    };
  }
}
