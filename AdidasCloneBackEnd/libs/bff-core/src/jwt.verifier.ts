import { createPublicKey, type JsonWebKey, KeyObject, verify } from 'node:crypto';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import type { GatewayUser, UserRole } from './current-user.decorator';

const ISSUER = 'adidas-clone-v2-identity';
const VALID_AUDIENCES = ['adidas-clone-v2-api', 'adidas-clone-v2-commerce'];
const VALID_KEY_IDS = ['v2-identity-rs256-1', 'v2-identity-key-1'];

interface RawTokenHeader {
  alg?: string;
  typ?: string;
  kid?: string;
}

interface RawTokenClaims {
  iss?: string;
  aud?: string;
  sub?: string;
  exp?: number;
  iat?: number;
  ver?: number;
  jti?: string;
  roles?: UserRole[];
  email?: string;
  email_verified?: boolean;
  auth_provider?: string;
}

interface JwksResponse {
  keys?: Array<JsonWebKey & { kid?: string; alg?: string; use?: string }>;
}

@Injectable()
export class JwtVerifier implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JwtVerifier.name);
  private publicKey: KeyObject | null = null;
  private readonly jwksKeys = new Map<string, KeyObject>();
  private refreshTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.initPublicKey();
  }

  onModuleInit(): void {
    if (process.env.V2_JWKS_ENABLED === 'true' || (!this.publicKey && process.env.V2_IDENTITY_SERVICE_URL)) {
      void this.refreshJwksFromIdentity();
      const refreshMs = Math.max(30_000, Number(process.env.V2_JWKS_REFRESH_MS) || 300_000);
      this.refreshTimer = setInterval(() => {
        void this.refreshJwksFromIdentity();
      }, refreshMs);
      this.refreshTimer.unref?.();
    }
  }

  onModuleDestroy(): void {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  private initPublicKey(): void {
    const b64 = process.env.V2_IDENTITY_JWT_PUBLIC_KEY_B64 || process.env.V2_JWT_PUBLIC_KEY_B64 || '';
    const pem = process.env.V2_IDENTITY_JWT_PUBLIC_KEY || process.env.V2_JWT_PUBLIC_KEY || '';

    let keyString = '';
    if (b64) {
      try {
        keyString = Buffer.from(b64, 'base64').toString('utf8');
      } catch {
        this.logger.error('Failed to decode base64 public key');
      }
    } else if (pem) {
      keyString = pem;
    }

    if (keyString) {
      try {
        this.publicKey = createPublicKey(keyString);
        this.logger.log('JWT RS256 public key initialized from environment');
      } catch (err) {
        this.logger.error('Failed to parse RSA public key: ' + (err instanceof Error ? err.message : String(err)));
      }
    } else {
      this.logger.warn('No static RSA public key configured; awaiting JWKS discovery or explicit setPublicKey');
    }
  }

  async refreshJwksFromIdentity(jwksUrl?: string): Promise<number> {
    const base = (process.env.V2_IDENTITY_SERVICE_URL || 'http://127.0.0.1:4101').replace(/\/+$/, '');
    const targetUrl = jwksUrl || process.env.V2_IDENTITY_JWKS_URL || `${base}/.well-known/jwks.json`;
    try {
      const res = await fetch(targetUrl, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) return this.jwksKeys.size;
      const body = (await res.json()) as JwksResponse;
      if (!Array.isArray(body?.keys)) return this.jwksKeys.size;
      let loaded = 0;
      for (const jwk of body.keys) {
        if (!jwk || jwk.kty !== 'RSA' || !jwk.kid) continue;
        try {
          const keyObj = createPublicKey({ key: jwk, format: 'jwk' });
          this.jwksKeys.set(jwk.kid, keyObj);
          loaded += 1;
        } catch {
          // ignore malformed jwk entry
        }
      }
      if (loaded > 0) {
        this.logger.log(`Refreshed ${loaded} RS256 public key(s) from JWKS (${targetUrl})`);
      }
      return loaded;
    } catch {
      return this.jwksKeys.size;
    }
  }

  isConfigured(): boolean {
    if (!this.publicKey && this.jwksKeys.size === 0) {
      this.initPublicKey();
    }
    return this.publicKey !== null || this.jwksKeys.size > 0;
  }

  setPublicKey(pemOrKeyObject: string | KeyObject, kid?: string): void {
    const keyObj = typeof pemOrKeyObject === 'string' ? createPublicKey(pemOrKeyObject) : pemOrKeyObject;
    this.publicKey = keyObj;
    if (kid) {
      this.jwksKeys.set(kid, keyObj);
    }
  }

  private resolveVerificationKey(kid?: string): KeyObject | null {
    if (kid && this.jwksKeys.has(kid)) {
      return this.jwksKeys.get(kid) || null;
    }
    if (!this.publicKey) {
      this.initPublicKey();
    }
    return this.publicKey;
  }

  verifyToken(token: string): GatewayUser {
    if (!token || typeof token !== 'string') {
      throw new UnauthorizedException('Missing token');
    }

    const parts = token.split('.');
    if (parts.length !== 3) {
      throw new UnauthorizedException('Malformed token');
    }

    let header: RawTokenHeader;
    let claims: RawTokenClaims;
    try {
      header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    } catch {
      throw new UnauthorizedException('Token payload is not valid JSON');
    }

    if (!header || !claims || typeof claims !== 'object') {
      throw new UnauthorizedException('Invalid token structure');
    }

    const key = this.resolveVerificationKey(header.kid);
    if (!key) {
      throw new UnauthorizedException('Identity public key unavailable');
    }

    const kidAllowed = Boolean(
      header.kid && (VALID_KEY_IDS.includes(header.kid) || this.jwksKeys.has(header.kid))
    );

    let validSignature = false;
    try {
      validSignature =
        header.alg === 'RS256' &&
        kidAllowed &&
        verify(
          'RSA-SHA256',
          Buffer.from(`${parts[0]}.${parts[1]}`),
          key,
          Buffer.from(parts[2], 'base64url')
        );
    } catch {
      throw new UnauthorizedException('Signature verification failed');
    }

    if (!validSignature) {
      throw new UnauthorizedException('Invalid token signature');
    }

    const now = Math.floor(Date.now() / 1000);
    if (claims.iss !== ISSUER || !VALID_AUDIENCES.includes(claims.aud || '')) {
      throw new UnauthorizedException('Token issuer or audience mismatch');
    }

    if (typeof claims.sub !== 'string' || !/^[1-9][0-9]*$/.test(claims.sub)) {
      throw new UnauthorizedException('Invalid token subject');
    }

    const userId = Number(claims.sub);
    if (!Number.isSafeInteger(userId) || userId <= 0) {
      throw new UnauthorizedException('Invalid subject id');
    }

    if (!claims.exp || claims.exp <= now) {
      throw new UnauthorizedException('Token has expired');
    }

    if (!Array.isArray(claims.roles) || claims.roles.length === 0) {
      throw new UnauthorizedException('Token has no roles');
    }

    return {
      sub: claims.sub,
      user_id: userId,
      roles: claims.roles,
      email: claims.email,
      email_verified: claims.email_verified,
      ...(typeof claims.auth_provider === 'string' ? { auth_provider: claims.auth_provider } : {})
    };
  }
}
