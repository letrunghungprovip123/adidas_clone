import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  Logger,
  Patch,
  Post,
  Req
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Public, RateLimit } from '../../../../libs/bff-core/src';
import {
  ChangePasswordSwaggerDto,
  EmailVerifyConfirmSwaggerDto,
  EmailVerifyRequestSwaggerDto,
  LoginSwaggerDto,
  LogoutSwaggerDto,
  PasswordResetConfirmSwaggerDto,
  PasswordResetRequestSwaggerDto,
  RefreshTokenSwaggerDto,
  RegisterSwaggerDto,
  SocialLoginSwaggerDto
} from '../swagger/auth.swagger';

@ApiTags('auth')
@Controller()
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  private getIdentityUrl(): string {
    return process.env.V2_IDENTITY_SERVICE_URL || 'http://127.0.0.1:4101';
  }

  private async forward(method: string, path: string, body?: unknown, headers?: Record<string, string>) {
    const url = `${this.getIdentityUrl()}${path}`;
    const reqHeaders: Record<string, string> = {
      'content-type': 'application/json',
      ...(headers || {})
    };

    try {
      const resp = await fetch(url, {
        method,
        headers: reqHeaders,
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000)
      });

      const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      if (!resp.ok) {
        throw new HttpException(data, resp.status);
      }
      if (data && typeof data === 'object') {
        if ('access_token' in data && !('token' in data)) {
          data.token = data.access_token;
        }
      }
      return data;
    } catch (err) {
      if (err instanceof HttpException) throw err;
      this.logger.error(`Forward failed on ${method} ${url}: ${err instanceof Error ? err.message : String(err)}`);
      throw new HttpException(
        {
          code: 'DEPENDENCY_UNAVAILABLE',
          message: 'Identity service unreachable'
        },
        HttpStatus.SERVICE_UNAVAILABLE
      );
    }
  }

  @Public()
  @RateLimit({ limit: 15, ttlSeconds: 60 })
  @Post(['api/v1/auth/signup', 'api/v1/auth/register', 'auth/signup', 'auth/register'])
  @ApiOperation({ summary: 'Register a new customer account' })
  @ApiBody({ type: RegisterSwaggerDto })
  @ApiResponse({ status: 201, description: 'Account registered and RS256 tokens issued' })
  @ApiResponse({ status: 409, description: 'Email already registered' })
  signup(@Body() body: Record<string, unknown>, @Req() req: Request) {
    const cleanPayload = {
      email: body.email,
      password: body.password
    };
    return this.forward('POST', '/api/v1/auth/register', cleanPayload, {
      'x-forwarded-for': req.ip || '',
      'user-agent': req.get('user-agent') || ''
    });
  }

  @Public()
  @RateLimit({ limit: 20, ttlSeconds: 60 })
  @Post(['api/v1/auth/login', 'auth/login'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Login with email and password' })
  @ApiBody({ type: LoginSwaggerDto })
  @ApiResponse({ status: 200, description: 'Login succeeded — returns access_token & refresh_token' })
  @ApiResponse({ status: 401, description: 'Invalid credentials or account throttled' })
  login(@Body() body: Record<string, unknown>, @Req() req: Request) {
    return this.forward('POST', '/api/v1/auth/login', body, {
      'x-forwarded-for': req.ip || '',
      'user-agent': req.get('user-agent') || ''
    });
  }

  @Public()
  @RateLimit({ limit: 20, ttlSeconds: 60 })
  @Post(['api/v1/auth/social-login', 'auth/social-login'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Login via Firebase Social Auth (Google / Facebook)' })
  @ApiBody({ type: SocialLoginSwaggerDto })
  @ApiResponse({ status: 200, description: 'Firebase ID token verified via Google JWKS and session created' })
  socialLogin(@Body() body: Record<string, unknown>, @Req() req: Request) {
    const idToken = body.idToken || body.id_token;
    return this.forward('POST', '/api/v1/auth/social-login', { idToken }, {
      'x-forwarded-for': req.ip || '',
      'user-agent': req.get('user-agent') || ''
    });
  }

  @Public()
  @Post(['api/v1/auth/refresh', 'auth/refresh'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Refresh access token using refresh token' })
  @ApiBody({ type: RefreshTokenSwaggerDto })
  @ApiResponse({ status: 200, description: 'Rotated refresh token and issued new RS256 access token' })
  refresh(@Body() body: Record<string, unknown>, @Req() req: Request) {
    return this.forward('POST', '/api/v1/auth/refresh', body, {
      'x-forwarded-for': req.ip || '',
      'user-agent': req.get('user-agent') || ''
    });
  }

  @Public()
  @Post(['api/v1/auth/logout', 'auth/logout'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Logout and revoke refresh token' })
  @ApiBody({ type: LogoutSwaggerDto })
  @ApiResponse({ status: 200, description: 'Refresh session revoked' })
  logout(@Body() body: Record<string, unknown>, @Req() req: Request) {
    return this.forward('POST', '/api/v1/auth/logout', body, {
      'x-forwarded-for': req.ip || '',
      'user-agent': req.get('user-agent') || ''
    });
  }

  @Public()
  @RateLimit({ limit: 10, ttlSeconds: 60 })
  @Post(['api/v1/auth/password-reset/request', 'auth/forgot-password'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Request password reset challenge' })
  @ApiBody({ type: PasswordResetRequestSwaggerDto })
  @ApiResponse({ status: 200, description: 'Reset challenge queued (anti-enumeration response)' })
  resetRequest(@Body() body: Record<string, unknown>, @Req() req: Request) {
    return this.forward('POST', '/api/v1/auth/password-reset/request', body, {
      'x-forwarded-for': req.ip || '',
      'user-agent': req.get('user-agent') || ''
    });
  }

  @Public()
  @Post(['api/v1/auth/password-reset/confirm', 'auth/reset-password'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Confirm password reset with token' })
  @ApiBody({ type: PasswordResetConfirmSwaggerDto })
  @ApiResponse({ status: 200, description: 'Password updated and existing refresh sessions revoked' })
  resetConfirm(@Body() body: Record<string, unknown>) {
    return this.forward('POST', '/api/v1/auth/password-reset/confirm', body);
  }

  @Public()
  @Post(['api/v1/auth/email-verification/request'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Request email verification' })
  @ApiBody({ type: EmailVerifyRequestSwaggerDto })
  @ApiResponse({ status: 200, description: 'Verification challenge issued' })
  verifyRequest(@Body() body: Record<string, unknown>, @Req() req: Request) {
    return this.forward('POST', '/api/v1/auth/email-verification/request', body, {
      'x-forwarded-for': req.ip || '',
      'user-agent': req.get('user-agent') || ''
    });
  }

  @Public()
  @Post(['api/v1/auth/email-verification/confirm', 'auth/verify-otp'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Confirm email verification' })
  @ApiBody({ type: EmailVerifyConfirmSwaggerDto })
  @ApiResponse({ status: 200, description: 'Email verified successfully' })
  verifyConfirm(@Body() body: Record<string, unknown>) {
    const payload = body.token ? body : { token: body.otp || body.token };
    return this.forward('POST', '/api/v1/auth/email-verification/confirm', payload);
  }

  @ApiBearerAuth()
  @Get(['api/v1/auth/me', 'auth/me', 'users/me'])
  @ApiOperation({ summary: 'Get current user profile from identity' })
  @ApiResponse({ status: 200, description: 'Authenticated identity account details' })
  me(@Headers('authorization') auth?: string) {
    return this.forward('GET', '/api/v1/auth/me', undefined, auth ? { authorization: auth } : undefined);
  }

  @ApiBearerAuth()
  @Post(['api/v1/auth/change-password'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Change current user password' })
  @ApiBody({ type: ChangePasswordSwaggerDto })
  @ApiResponse({ status: 200, description: 'Password changed successfully' })
  changePassword(
    @Headers('authorization') auth: string | undefined,
    @Body() body: Record<string, unknown>,
    @Req() req: Request
  ) {
    const payload = {
      old_password: body.old_password || body.currentPassword || body.current_password,
      new_password: body.new_password || body.newPassword
    };
    return this.forward('POST', '/api/v1/auth/change-password', payload, {
      ...(auth ? { authorization: auth } : {}),
      'x-forwarded-for': req.ip || '',
      'user-agent': req.get('user-agent') || ''
    });
  }

  @ApiBearerAuth()
  @Patch(['auth/change-password'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Change current user password (legacy frontend PATCH alias)' })
  @ApiBody({ type: ChangePasswordSwaggerDto })
  changePasswordPatch(
    @Headers('authorization') auth: string | undefined,
    @Body() body: Record<string, unknown>,
    @Req() req: Request
  ) {
    return this.changePassword(auth, body, req);
  }
}
