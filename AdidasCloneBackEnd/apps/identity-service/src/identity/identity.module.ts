import {
  BadRequestException, ConflictException, Controller, Delete, ForbiddenException, Get, Headers, HttpCode,
  Injectable, Logger, Module, OnModuleDestroy, OnModuleInit, Param, Post, Body, Req, Query,
  HttpException, HttpStatus, ServiceUnavailableException, UnauthorizedException
} from '@nestjs/common';
import { ClientProxy, ClientProxyFactory, Transport } from '@nestjs/microservices';
import { Pool, type PoolClient, type QueryResultRow } from 'pg';
import {
  createHash, createPrivateKey, createPublicKey, randomBytes, randomUUID,
  scrypt, scryptSync, sign, timingSafeEqual, verify, type KeyObject
} from 'node:crypto';
import { lastValueFrom, timeout } from 'rxjs';
import amqp from 'amqplib';
import type { ChannelModel, ConfirmChannel } from 'amqplib';
import type { Request } from 'express';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { COMMANDS, EVENTS } from '../../../../libs/contracts/src';

const ISSUER = 'adidas-clone-v2-identity';
const AUDIENCE = 'adidas-clone-v2-api';
const KEY_ID = 'v2-identity-rs256-1';
const ACCESS_SECONDS = (() => {
  const raw = Number(process.env.V2_IDENTITY_ACCESS_SECONDS);
  if (Number.isInteger(raw) && raw >= 300 && raw <= 86400) return raw;
  return 1800; // 30 minutes (short-lived access token paired with 30-day refresh rotation)
})();
const REFRESH_DAYS = 30;
const CHALLENGE_WINDOW_MS = 15 * 60 * 1000;
const FIREBASE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

interface FirebaseJwkCache {
  keys: Map<string, KeyObject>;
  expiresAt: number;
  lastFetchedAt: number;
}

const firebaseJwkCache: FirebaseJwkCache = {
  keys: new Map<string, KeyObject>(),
  expiresAt: 0,
  lastFetchedAt: 0
};

async function getFirebasePublicKey(kid: string, forceRefresh = false): Promise<KeyObject | null> {
  const now = Date.now();
  if (!forceRefresh && firebaseJwkCache.expiresAt > now && firebaseJwkCache.keys.has(kid)) {
    return firebaseJwkCache.keys.get(kid) || null;
  }
  if (forceRefresh && now - firebaseJwkCache.lastFetchedAt < 10_000 && firebaseJwkCache.keys.size > 0) {
    return firebaseJwkCache.keys.get(kid) || null;
  }
  const resp = await fetch(FIREBASE_JWKS_URL, { signal: AbortSignal.timeout(5000) });
  if (!resp.ok) {
    throw new ServiceUnavailableException('Unable to fetch Firebase public signing keys');
  }
  const data = (await resp.json()) as { keys?: Array<Record<string, unknown>> };
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 3600 * 1000;

  const nextKeys = new Map<string, KeyObject>();
  for (const jwk of data.keys || []) {
    if (typeof jwk.kid === 'string' && jwk.kty === 'RSA') {
      try {
        nextKeys.set(jwk.kid, createPublicKey({ key: jwk as never, format: 'jwk' }));
      } catch {
        // skip malformed key
      }
    }
  }
  firebaseJwkCache.keys = nextKeys;
  firebaseJwkCache.expiresAt = now + ttlMs;
  firebaseJwkCache.lastFetchedAt = now;
  return nextKeys.get(kid) || null;
}

export async function verifyFirebaseIdToken(
  idToken: string,
  options?: { projectId?: string; keyResolver?: (kid: string) => Promise<KeyObject | null> | KeyObject | null }
): Promise<{ email: string; sub: string; email_verified: boolean; provider: 'google' | 'facebook' }> {
  if (!idToken || typeof idToken !== 'string') {
    throw new BadRequestException('idToken is required');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new UnauthorizedException('Malformed Firebase idToken');
  }
  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as Record<string, unknown>;
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    throw new UnauthorizedException('Invalid Firebase idToken encoding');
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid.trim()) {
    throw new UnauthorizedException('Unsupported Firebase token algorithm or missing kid');
  }

  let publicKey: KeyObject | null = null;
  if (options?.keyResolver) {
    publicKey = await options.keyResolver(header.kid);
  } else {
    publicKey = await getFirebasePublicKey(header.kid, false);
    if (!publicKey) {
      publicKey = await getFirebasePublicKey(header.kid, true);
    }
  }
  if (!publicKey) {
    throw new UnauthorizedException('Unknown Firebase signing key');
  }

  let signatureValid = false;
  try {
    signatureValid = verify(
      'RSA-SHA256',
      Buffer.from(`${parts[0]}.${parts[1]}`),
      publicKey,
      Buffer.from(parts[2], 'base64url')
    );
  } catch {
    signatureValid = false;
  }
  if (!signatureValid) {
    throw new UnauthorizedException('Invalid Firebase idToken signature');
  }

  const projectId = (options?.projectId || process.env.V2_FIREBASE_PROJECT_ID || 'airbnb-app-5c057').trim();
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  const nowSec = Math.floor(Date.now() / 1000);

  if (payload.aud !== projectId || payload.iss !== expectedIssuer) {
    throw new UnauthorizedException('Firebase idToken audience or issuer mismatch');
  }
  if (typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 128) {
    throw new UnauthorizedException('Invalid Firebase token subject');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new UnauthorizedException('Firebase idToken has expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new UnauthorizedException('Firebase idToken issued-at claim is invalid');
  }
  if (payload.auth_time !== undefined && (typeof payload.auth_time !== 'number' || payload.auth_time > nowSec + 300)) {
    throw new UnauthorizedException('Firebase idToken auth_time claim is invalid');
  }
  if (payload.email_verified !== true) {
    throw new UnauthorizedException('Social account email must be verified');
  }
  const rawEmail = typeof payload.email === 'string' ? payload.email : '';
  if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail.trim())) {
    throw new UnauthorizedException('Firebase idToken must contain a valid email');
  }

  const firebaseMeta =
    payload.firebase && typeof payload.firebase === 'object' && !Array.isArray(payload.firebase)
      ? (payload.firebase as Record<string, unknown>)
      : null;
  const signInProvider =
    typeof firebaseMeta?.sign_in_provider === 'string'
      ? firebaseMeta.sign_in_provider.toLowerCase()
      : '';
  const provider: 'google' | 'facebook' = signInProvider.includes('facebook')
    ? 'facebook'
    : 'google';

  return {
    email: emailAddress(rawEmail),
    sub: payload.sub.trim(),
    email_verified: true,
    provider
  };
}

function assertIdentityInternalToken(provided: string | undefined): void {
  const expected = process.env.V2_IDENTITY_INTERNAL_TOKEN || process.env.V2_CUSTOMER_INTERNAL_TOKEN || '';
  const actual = typeof provided === 'string' ? provided : '';
  const eBuf = Buffer.from(expected);
  const aBuf = Buffer.from(actual);
  if (eBuf.length < 32 || aBuf.length !== eBuf.length || !timingSafeEqual(aBuf, eBuf)) {
    throw new UnauthorizedException('Trusted internal identity token required');
  }
}

type Account = {
  id: number;
  email: string;
  password_hash: string | null;
  roles: string[];
  status: 'ACTIVE' | 'SUSPENDED' | 'DELETED';
  email_verified_at: Date | null;
  password_reset_required: boolean;
  token_version: number;
  provisioning_state: 'PENDING' | 'READY';
  created_at: Date;
};

type AccountClaims = {
  iss: string; aud: string; sub: string; iat: number; exp: number;
  jti: string; roles: string[]; ver: number; email_verified: boolean;
  customer_provisioned: boolean;
  email?: string;
  auth_provider?: string;
};

type KeyClaims = Record<string, unknown> & {
  iss: string; aud: string; sub: string; iat: number; exp: number;
  jti: string; roles: string[]; ver: number; email_verified: boolean;
  customer_provisioned: boolean;
};

const passwordKdf = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const dummySalt = Buffer.from('v2-identity-fixed-dummy-salt');
const dummyDigest = scryptSync('never-a-real-account-password', dummySalt, 32, passwordKdf);
const DUMMY_PASSWORD_HASH = 'scrypt$32768$8$1$' +
  dummySalt.toString('base64url') + '$' + dummyDigest.toString('base64url');

function scryptAsync(password: string, salt: Buffer, length: number,
  options: {N: number; r: number; p: number; maxmem: number}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, length, options, (error, result) => {
      if (error) reject(error); else resolve(result as Buffer);
    });
  });
}
function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
function emailAddress(value: string): string {
  return value.trim().toLowerCase();
}
function exposeTestTokens(): boolean {
  // Raw reset/verification values are never returned outside a dedicated test process.
  return process.env.NODE_ENV === 'test' &&
    process.env.V2_IDENTITY_EXPOSE_TEST_TOKENS === 'true';
}
function safeRequestValue(value: string | undefined): string {
  return (value || '').slice(0, 512);
}
function accountView(account: Account) {
  return {
    id: account.id,
    email: account.email,
    roles: account.roles,
    status: account.status,
    email_verified: Boolean(account.email_verified_at),
    password_reset_required: account.password_reset_required,
    customer_provisioned: account.provisioning_state === 'READY',
    created_at: account.created_at
  };
}

export class RegisterIdentityDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @MinLength(12) @MaxLength(128) password!: string;
}
export class LoginIdentityDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @MinLength(1) @MaxLength(128) password!: string;
}
export class RefreshIdentityDto {
  @IsString() @MinLength(32) @MaxLength(200) refresh_token!: string;
}
export class ResetRequestDto {
  @IsEmail() @MaxLength(254) email!: string;
}
export class ResetConfirmDto {
  @IsString() @MinLength(32) @MaxLength(200) token!: string;
  @IsString() @MinLength(12) @MaxLength(128) new_password!: string;
}
export class VerifyEmailDto {
  @IsString() @MinLength(32) @MaxLength(200) token!: string;
}
export class ChangePasswordDto {
  @IsString() @MinLength(1) @MaxLength(128) old_password!: string;
  @IsString() @MinLength(12) @MaxLength(128) new_password!: string;
}
export class SocialLoginDto {
  @IsString() @MinLength(10) @MaxLength(4096) idToken!: string;
}

@Injectable()
export class IdentityDatabase implements OnModuleDestroy {
  readonly pool: Pool;
  constructor() {
    if (!process.env.V2_IDENTITY_DB_HOST || !process.env.V2_IDENTITY_DB_PASSWORD ||
        process.env.V2_IDENTITY_DB_NAME !== 'identity_db') {
      throw new Error('Identity requires dedicated V2 identity_db credentials');
    }
    this.pool = new Pool({
      host: process.env.V2_IDENTITY_DB_HOST,
      port: Number(process.env.V2_IDENTITY_DB_PORT || 5432),
      user: process.env.V2_IDENTITY_DB_USER || 'v2_local',
      password: process.env.V2_IDENTITY_DB_PASSWORD,
      database: 'identity_db',
      max: 10,
      connectionTimeoutMillis: 3000,
      idleTimeoutMillis: 30000,
      statement_timeout: 7500,
      query_timeout: 8000,
      application_name: 'adidas-v2-identity'
    });
    this.pool.on('error', error => console.error('identity database pool unavailable', error.message));
  }
  query<T extends QueryResultRow>(sql: string, args?: unknown[]) {
    return this.pool.query<T>(sql, args);
  }
  async transaction<T>(callback: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await callback(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
      throw error;
    } finally {
      client.release();
    }
  }
  async ready(): Promise<void> {
    await this.query('SELECT id FROM identity_accounts LIMIT 1');
  }
  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}

@Injectable()
export class IdentityKeys {
  private readonly privateKey: KeyObject;
  private readonly publicKey: KeyObject;
  constructor() {
    const privateB64 = process.env.V2_IDENTITY_JWT_PRIVATE_KEY_B64 || '';
    const publicB64 = process.env.V2_IDENTITY_JWT_PUBLIC_KEY_B64 || '';
    if (!privateB64 || !publicB64) throw new Error('Identity RS256 key pair is required');
    try {
      this.privateKey = createPrivateKey(Buffer.from(privateB64, 'base64').toString('utf8'));
      this.publicKey = createPublicKey(Buffer.from(publicB64, 'base64').toString('utf8'));
    } catch {
      throw new Error('Identity RS256 key configuration is invalid');
    }
    const details = this.privateKey.asymmetricKeyDetails;
    const derivedPublic = createPublicKey(this.privateKey).export({ type: 'spki', format: 'der' });
    const configuredPublic = this.publicKey.export({ type: 'spki', format: 'der' });
    if (this.privateKey.asymmetricKeyType !== 'rsa' || this.publicKey.asymmetricKeyType !== 'rsa' ||
        (details?.modulusLength || 0) < 2048 ||
        !Buffer.from(derivedPublic).equals(Buffer.from(configuredPublic))) {
      throw new Error('Identity requires a matching RSA key pair of at least 2048 bits');
    }
  }
  signAccess(claims: AccountClaims): string {
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: KEY_ID })).toString('base64url');
    const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const input = header + '.' + payload;
    const signature = sign('RSA-SHA256', Buffer.from(input), this.privateKey).toString('base64url');
    return input + '.' + signature;
  }
  verifyAccess(token: string): KeyClaims {
    const parts = token.split('.');
    if (parts.length !== 3) throw new UnauthorizedException('Invalid access token');
    let header: Record<string, unknown>;
    let claims: KeyClaims;
    try {
      header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as KeyClaims;
    } catch {
      throw new UnauthorizedException('Invalid access token');
    }
    if (!header || typeof header !== 'object' || Array.isArray(header) ||
        !claims || typeof claims !== 'object' || Array.isArray(claims)) {
      throw new UnauthorizedException('Invalid access token');
    }
    let validSignature = false;
    try {
      validSignature = header.alg === 'RS256' && header.kid === KEY_ID &&
        verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), this.publicKey,
          Buffer.from(parts[2], 'base64url'));
    } catch {
      throw new UnauthorizedException('Invalid access token');
    }
    const now = Math.floor(Date.now() / 1000);
    if (!validSignature || claims.iss !== ISSUER || claims.aud !== AUDIENCE ||
        typeof claims.sub !== 'string' || !/^[1-9][0-9]*$/.test(claims.sub) ||
        !Number.isSafeInteger(Number(claims.sub)) ||
        !Number.isInteger(claims.exp) || claims.exp <= now || claims.exp <= claims.iat ||
        claims.exp - claims.iat > ACCESS_SECONDS ||
        !Number.isInteger(claims.iat) || claims.iat > now + 30 ||
        !Number.isInteger(claims.ver) || claims.ver < 1 ||
        typeof claims.jti !== 'string' || claims.jti.length < 16 ||
        !Array.isArray(claims.roles) || claims.roles.length < 1 ||
        !claims.roles.every(role => role === 'CUSTOMER' || role === 'ADMIN') ||
        typeof claims.email_verified !== 'boolean' ||
        typeof claims.customer_provisioned !== 'boolean') {
      throw new UnauthorizedException('Invalid or expired access token');
    }
    return claims;
  }
  jwks() {
    const key = this.publicKey.export({ format: 'jwk' }) as { kty: string; n: string; e: string };
    return {
      keys: [{
        kty: key.kty, n: key.n, e: key.e,
        alg: 'RS256', use: 'sig', kid: KEY_ID
      }]
    };
  }
}

@Injectable()
export class IdentityRmqGateway implements OnModuleInit, OnModuleDestroy {
  private proxy?: ClientProxy;
  private readonly logger = new Logger(IdentityRmqGateway.name);
  async onModuleInit(): Promise<void> {
    if (process.env.V2_IDENTITY_RMQ_ENABLED !== 'true') return;
    const user = process.env.V2_IDENTITY_RMQ_USER;
    const password = process.env.V2_IDENTITY_RMQ_PASSWORD;
    const token = process.env.V2_CUSTOMER_INTERNAL_TOKEN || '';
    if (!user || !password || token.length < 32) {
      throw new Error('Identity requires broker credentials and trusted Customer transport token');
    }
    const uri = 'amqp://' + encodeURIComponent(user) + ':' + encodeURIComponent(password) +
      '@' + (process.env.V2_IDENTITY_RMQ_HOST || 'rabbitmq') + ':' + (process.env.V2_IDENTITY_RMQ_PORT || '5672');
    this.proxy = ClientProxyFactory.create({
      transport: Transport.RMQ,
      options: {
        urls: [uri],
        queue: 'customer.commands.q',
        queueOptions: { durable: true, arguments: {
          'x-dead-letter-exchange': 'customer.dlx',
          'x-dead-letter-routing-key': 'customer.failed'
        }}
      }
    });
    await this.proxy.connect();
  }
  async ensureCustomerProfile(customerId: number): Promise<void> {
    if (process.env.V2_IDENTITY_RMQ_ENABLED !== 'true' || !this.proxy) {
      throw new ServiceUnavailableException('Customer profile provisioning is unavailable');
    }
    const token = process.env.V2_CUSTOMER_INTERNAL_TOKEN || '';
    const messageId = randomUUID();
    const envelope = {
      contract_version: 1,
      message_id: messageId,
      correlation_id: messageId,
      occurred_at: new Date().toISOString(),
      actor: { kind: 'system' },
      internal_token: token,
      payload: { customer_id: customerId, idempotency_key: 'identity:provision:' + customerId }
    };
    try {
      const result = await lastValueFrom(this.proxy.send(
        { cmd: COMMANDS.customerProfileEnsure }, envelope
      ).pipe(timeout(6000)));
      if (!result?.ok) throw new Error('Customer rejected provisioning command');
    } catch {
      this.logger.warn('Customer profile provisioning pending; retry scheduled');
      throw new ServiceUnavailableException('Customer profile provisioning is unavailable');
    }
  }
  async onModuleDestroy(): Promise<void> {
    if (this.proxy) await this.proxy.close();
  }
}

@Injectable()
export class IdentityOutboxPublisher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(IdentityOutboxPublisher.name);
  private connection?: ChannelModel;
  private channel?: ConfirmChannel;
  private timer?: NodeJS.Timeout;
  private busy = false;

  constructor(private readonly db: IdentityDatabase) {}

  async onModuleInit(): Promise<void> {
    if (process.env.V2_IDENTITY_RMQ_ENABLED !== 'true') return;
    const user = process.env.V2_IDENTITY_RMQ_USER;
    const password = process.env.V2_IDENTITY_RMQ_PASSWORD;
    if (!user || !password) throw new Error('Identity outbox broker credentials are required');
    const uri = 'amqp://' + encodeURIComponent(user) + ':' + encodeURIComponent(password) +
      '@' + (process.env.V2_IDENTITY_RMQ_HOST || 'rabbitmq') + ':' + (process.env.V2_IDENTITY_RMQ_PORT || '5672');
    this.connection = await amqp.connect(uri);
    this.connection.on('error', err => { this.logger.warn('Identity connection error: ' + (err?.message || err)); });
    this.channel = await this.connection.createConfirmChannel();
    this.channel.on('error', err => { this.logger.warn('Identity channel error: ' + (err?.message || err)); });
    await this.channel.assertExchange('commerce.events', 'topic', { durable: true });
    await this.channel.assertQueue('notification.identity-events.q', { durable: true });
    await this.channel.bindQueue('notification.identity-events.q', 'commerce.events',
      EVENTS.identityEmailVerificationRequested);
    await this.channel.bindQueue('notification.identity-events.q', 'commerce.events',
      EVENTS.identityPasswordResetRequested);
    await this.channel.bindQueue('notification.identity-events.q', 'commerce.events',
      EVENTS.identityWelcomeEmailRequested);
    const publisher = this.channel;
    await publisher.assertExchange('identity.dlx', 'direct', { durable: true });
    await publisher.assertQueue('identity.commands.dlq', { durable: true });
    await publisher.bindQueue('identity.commands.dlq', 'identity.dlx', 'identity.failed');
    this.timer = setInterval(() => { void this.tick(); }, 1000);
    this.timer.unref();
  }

  private async tick(): Promise<void> {
    if (this.busy || !this.channel) return;
    this.busy = true;
    try {
      await this.db.transaction(async client => {
        const pending = await client.query<{id: string; topic: string; envelope: Record<string, unknown>}>(
          'SELECT id,topic,envelope FROM identity_outbox WHERE published_at IS NULL ' +
          'ORDER BY created_at,id LIMIT 20 FOR UPDATE SKIP LOCKED'
        );
        for (const row of pending.rows) {
          this.channel!.publish('commerce.events', row.topic, Buffer.from(JSON.stringify(row.envelope)), {
            persistent: true, contentType: 'application/json', messageId: row.id, type: row.topic
          });
        }
        if (pending.rowCount) await this.channel!.waitForConfirms();
        for (const row of pending.rows) {
          await client.query(
            "UPDATE identity_outbox SET published_at=clock_timestamp(), envelope=CASE " +
            "WHEN envelope#>'{payload,token}' IS NOT NULL THEN " +
            "jsonb_set(envelope,'{payload,token}','null'::jsonb,true) ELSE envelope END WHERE id=$1",
            [row.id]
          );
        }
      });
    } catch {
      this.logger.warn('Identity outbox delivery will retry');
    } finally {
      this.busy = false;
    }
  }
  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    if (this.channel) await this.channel.close();
    if (this.connection) await this.connection.close();
  }
}

@Injectable()
export class IdentityService {
  constructor(
    private readonly db: IdentityDatabase,
    private readonly keys: IdentityKeys,
    private readonly customer: IdentityRmqGateway
  ) {}

  private async audit(eventType: string, accountId: number | null, ip: string,
    metadata: Record<string, string | number | boolean> = {}): Promise<void> {
    await this.db.query(
      'INSERT INTO identity_audit(event_type,account_id,actor_ip_hash,metadata) VALUES($1,$2,$3,$4)',
      [eventType, accountId, ip ? sha256(ip) : null, JSON.stringify(metadata)]
    );
  }

  private requestFingerprint(scope: string, email: string, ip: string): string {
    return sha256(scope + '\u0000' + email + '\u0000' + ip);
  }
  private async reserveLoginAttempt(key: string): Promise<void> {
    const allowed = await this.db.transaction(async client => {
      await client.query(
        'INSERT INTO identity_login_throttles(throttle_key,window_started_at,failure_count) ' +
        'VALUES($1,clock_timestamp(),0) ON CONFLICT DO NOTHING', [key]
      );
      const selected = await client.query<{
        window_started_at: Date; failure_count: number; blocked_until: Date | null
      }>(
        'SELECT window_started_at,failure_count,blocked_until FROM identity_login_throttles ' +
        'WHERE throttle_key=$1 FOR UPDATE', [key]
      );
      const row = selected.rows[0];
      if (row.blocked_until && row.blocked_until.getTime() > Date.now()) return false;
      let count = row.failure_count;
      const blockExpired = row.blocked_until !== null && row.blocked_until.getTime() <= Date.now();
      const reset = blockExpired ||
        Date.now() - row.window_started_at.getTime() >= CHALLENGE_WINDOW_MS;
      if (reset) count = 0;
      if (count >= 5) {
        await client.query(
          "UPDATE identity_login_throttles SET blocked_until=clock_timestamp()+interval '15 minutes' WHERE throttle_key=$1",
          [key]
        );
        return false;
      }
      await client.query(
        'UPDATE identity_login_throttles SET window_started_at=CASE WHEN $2 THEN clock_timestamp() ' +
        'ELSE window_started_at END,failure_count=$3,blocked_until=NULL WHERE throttle_key=$1',
        [key, reset, count + 1]
      );
      return true;
    });
    if (!allowed) throw new HttpException('Too many attempts; try again later', HttpStatus.TOO_MANY_REQUESTS);
  }

  private async consumeRegisterLimit(key: string): Promise<void> {
    await this.db.transaction(async client => {
      await client.query(
        'INSERT INTO identity_login_throttles(throttle_key,window_started_at,failure_count) ' +
        'VALUES($1,clock_timestamp(),0) ON CONFLICT DO NOTHING', [key]
      );
      const result = await client.query<{window_started_at: Date; failure_count: number; blocked_until: Date | null}>(
        'SELECT window_started_at,failure_count,blocked_until FROM identity_login_throttles ' +
        'WHERE throttle_key=$1 FOR UPDATE', [key]
      );
      let count = result.rows[0].failure_count;
      if (Date.now() - result.rows[0].window_started_at.getTime() >= CHALLENGE_WINDOW_MS) count = 0;
      if (result.rows[0].blocked_until && result.rows[0].blocked_until.getTime() > Date.now()) {
        throw new HttpException('Too many registration attempts; try again later', HttpStatus.TOO_MANY_REQUESTS);
      }
      if (count >= 3) {
        await client.query(
          "UPDATE identity_login_throttles SET blocked_until=clock_timestamp()+interval '15 minutes' WHERE throttle_key=$1",
          [key]
        );
        throw new HttpException('Too many registration attempts; try again later', HttpStatus.TOO_MANY_REQUESTS);
      }
      count += 1;
      await client.query(
        'UPDATE identity_login_throttles SET window_started_at=CASE WHEN $2=1 THEN clock_timestamp() ' +
        'ELSE window_started_at END,failure_count=$2 WHERE throttle_key=$1', [key, count]
      );
    });
  }

  private async hashPassword(password: string): Promise<string> {
    const salt = randomBytes(16);
    const digest = await scryptAsync(password, salt, 32, passwordKdf);
    return 'scrypt$32768$8$1$' + salt.toString('base64url') + '$' + digest.toString('base64url');
  }
  private async verifyPassword(stored: string | null, supplied: string): Promise<boolean> {
    let hashValue = stored || DUMMY_PASSWORD_HASH;
    let parts = hashValue.split('$');
    const validFormat = parts.length === 6 && parts[0] === 'scrypt' &&
      Number(parts[1]) === 32768 && Number(parts[2]) === 8 && Number(parts[3]) === 1;
    if (!validFormat) {
      hashValue = DUMMY_PASSWORD_HASH;
      parts = hashValue.split('$');
    }
    let candidate: Buffer;
    try {
      candidate = await scryptAsync(supplied, Buffer.from(parts[4], 'base64url'), 32, passwordKdf);
    } catch {
      candidate = Buffer.alloc(32);
    }
    const expected = Buffer.from(parts[5], 'base64url');
    const match = candidate.length === expected.length && timingSafeEqual(candidate, expected);
    return Boolean(stored) && validFormat && match;
  }

  private async createChallenge(
    client: PoolClient,
    account: Account,
    purpose: 'EMAIL_VERIFY' | 'PASSWORD_RESET',
    requestFingerprint: string
  ): Promise<string> {
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = sha256(rawToken);
    const expiry = new Date(Date.now() + (purpose === 'EMAIL_VERIFY' ? 24 : 1) * 60 * 60 * 1000);
    const eventType = purpose === 'EMAIL_VERIFY'
      ? EVENTS.identityEmailVerificationRequested
      : EVENTS.identityPasswordResetRequested;
    const messageId = randomUUID();
    const envelope = {
      contract_version: 1,
      message_id: messageId,
      correlation_id: messageId,
      occurred_at: new Date().toISOString(),
      actor: { kind: 'system' },
      payload: {
        account_id: account.id, email: account.email,
        token: rawToken, expires_at: expiry.toISOString()
      }
    };
    await client.query(
      'INSERT INTO identity_challenges(account_id,purpose,token_hash,expires_at,requested_ip_hash) ' +
      'VALUES($1,$2,$3,$4,$5)',
      [account.id, purpose, tokenHash, expiry, requestFingerprint]
    );
    await client.query(
      'INSERT INTO identity_outbox(topic,envelope) VALUES($1,$2)',
      [eventType, JSON.stringify(envelope)]
    );
    return rawToken;
  }

  private async makeChallenge(emailInput: string, purpose: 'EMAIL_VERIFY' | 'PASSWORD_RESET',
    ip: string): Promise<string | null> {
    const email = emailAddress(emailInput);
    const requestKey = this.requestFingerprint(purpose, email, ip);
    return this.db.transaction(async client => {
      const found = await client.query<Account>(
        'SELECT * FROM identity_accounts WHERE email=$1 FOR UPDATE', [email]
      );
      if (!found.rowCount || found.rows[0].status !== 'ACTIVE') return null;
      const account = found.rows[0];
      if (purpose === 'EMAIL_VERIFY' && account.email_verified_at) return null;
      const recent = await client.query<{n: number}>(
        "SELECT count(*)::integer AS n FROM identity_challenges WHERE account_id=$1 AND purpose=$2 " +
        "AND created_at >= clock_timestamp()-interval '15 minutes'",
        [account.id, purpose]
      );
      if (recent.rows[0].n >= 3) return null;
      return this.createChallenge(client, account, purpose, requestKey);
    });
  }

  private async tryProvisionCustomer(accountId: number): Promise<boolean> {
    try {
      await this.customer.ensureCustomerProfile(accountId);
      await this.db.query(
        "UPDATE identity_accounts SET provisioning_state='READY',updated_at=clock_timestamp() WHERE id=$1",
        [accountId]
      );
      return true;
    } catch {
      await this.db.query(
        "UPDATE identity_accounts SET provisioning_state='PENDING',updated_at=clock_timestamp() WHERE id=$1",
        [accountId]
      );
      return false;
    }
  }
  private async reloadAccount(id: number): Promise<Account> {
    const row = await this.db.query<Account>('SELECT * FROM identity_accounts WHERE id=$1', [id]);
    if (!row.rowCount) throw new UnauthorizedException('Account is unavailable');
    return row.rows[0];
  }
  private accessToken(account: Account, authProvider?: string): string {
    const now = Math.floor(Date.now() / 1000);
    const claims: AccountClaims = {
      iss: ISSUER, aud: AUDIENCE, sub: String(account.id),
      iat: now, exp: now + ACCESS_SECONDS, jti: randomUUID(),
      roles: account.roles, ver: Number(account.token_version),
      email_verified: Boolean(account.email_verified_at),
      customer_provisioned: account.provisioning_state === 'READY',
      email: account.email,
      ...(authProvider ? { auth_provider: authProvider } : {})
    };
    return this.keys.signAccess(claims);
  }
  private async newSession(account: Account, userAgent: string, ip: string, familyId = randomUUID(),
    parentId: string | null = null, sessionId = randomUUID(), authProvider?: string) {
    const token = randomBytes(48).toString('base64url');
    const expiresAt = new Date(Date.now() + REFRESH_DAYS * 24 * 60 * 60 * 1000);
    await this.db.query(
      'INSERT INTO identity_refresh_sessions(id,family_id,account_id,token_hash,expires_at,parent_id,client_fingerprint_hash) ' +
      'VALUES($1,$2,$3,$4,$5,$6,$7)',
      [sessionId, familyId, account.id, sha256(token), expiresAt, parentId,
        sha256(safeRequestValue(userAgent) + '\u0000' + safeRequestValue(ip))]
    );
    const socialProvider = authProvider && authProvider !== 'local' ? authProvider : null;
    return {
      token_type: 'Bearer',
      access_token: this.accessToken(account, authProvider),
      expires_in: ACCESS_SECONDS,
      refresh_token: token,
      refresh_expires_at: expiresAt.toISOString(),
      account: {
        ...accountView(account),
        ...(socialProvider ? { social_provider: socialProvider } : {}),
        has_password: Boolean(account.password_hash)
      }
    };
  }

  async register(dto: RegisterIdentityDto, ip: string, userAgent: string) {
    const email = emailAddress(dto.email);
    await this.consumeRegisterLimit(this.requestFingerprint('register', email, ip));
    const passwordHash = await this.hashPassword(dto.password);
    let account: Account;
    let verificationToken: string;
    try {
      const created = await this.db.transaction(async client => {
        const result = await client.query<Account>(
          "INSERT INTO identity_accounts(email,password_hash,roles,status,password_reset_required,provisioning_state) " +
          "VALUES($1,$2,ARRAY['CUSTOMER'],'ACTIVE',false,'PENDING') RETURNING *",
          [email, passwordHash]
        );
        const newAccount = result.rows[0];
        const token = await this.createChallenge(client, newAccount, 'EMAIL_VERIFY',
          this.requestFingerprint('email-verify', email, ip));
        const welcomeId = randomUUID();
        await client.query(
          'INSERT INTO identity_outbox(topic,envelope) VALUES($1,$2)',
          [EVENTS.identityWelcomeEmailRequested, JSON.stringify({
            contract_version: 1,
            message_id: welcomeId,
            correlation_id: welcomeId,
            occurred_at: new Date().toISOString(),
            actor: { kind: 'system' },
            payload: { account_id: newAccount.id, email: newAccount.email }
          })]
        );
        return { account: newAccount, token };
      });
      account = created.account;
      verificationToken = created.token;
    } catch (error) {
      if ((error as {code?: string})?.code === '23505') {
        throw new ConflictException('Email already registered');
      }
      throw error;
    }
    await this.audit('ACCOUNT_REGISTERED', account.id, ip);
    await this.tryProvisionCustomer(account.id);
    account = await this.reloadAccount(account.id);
    const session = await this.newSession(account, userAgent, ip);
    return {
      ...session,
      ...(exposeTestTokens() ? { verification_token: verificationToken } : {})
    };
  }

  async login(dto: LoginIdentityDto, ip: string, userAgent: string) {
    const email = emailAddress(dto.email);
    const throttleKey = this.requestFingerprint('login', email, ip);
    await this.reserveLoginAttempt(throttleKey);
    const result = await this.db.query<Account>('SELECT * FROM identity_accounts WHERE email=$1', [email]);
    const account = result.rows[0];
    const matches = await this.verifyPassword(account?.password_hash || null, dto.password);
    if (!account || account.status !== 'ACTIVE' || account.password_reset_required || !matches) {
      await this.audit('LOGIN_FAILED', account?.id ?? null, ip, {reason: 'INVALID_CREDENTIALS'});
      throw new UnauthorizedException('Invalid email or password');
    }
    await this.db.query('DELETE FROM identity_login_throttles WHERE throttle_key=$1', [throttleKey]);
    await this.audit('LOGIN_SUCCEEDED', account.id, ip);
    await this.tryProvisionCustomer(account.id);
    const current = await this.reloadAccount(account.id);
    return this.newSession(current, userAgent, ip);
  }

  async refresh(rawToken: string, userAgent: string, ip: string) {
    const tokenHash = sha256(rawToken);
    const newToken = randomBytes(48).toString('base64url');
    const newSessionId = randomUUID();
    const result = await this.db.transaction(async client => {
      const selected = await client.query<Account & {
        refresh_id: string; family_id: string; expires_at: Date; revoked_at: Date | null
      }>(
        'SELECT s.id AS refresh_id,s.family_id,s.expires_at,s.revoked_at,a.id,a.email,a.password_hash,a.roles,' +
        'a.status,a.email_verified_at,a.password_reset_required,a.token_version,a.provisioning_state,a.created_at ' +
        'FROM identity_refresh_sessions s JOIN identity_accounts a ON a.id=s.account_id ' +
        'WHERE s.token_hash=$1 FOR UPDATE OF s,a', [tokenHash]
      );
      if (!selected.rowCount) return { kind: 'invalid' as const };
      const row = selected.rows[0];
      if (row.revoked_at) {
        await client.query(
          'UPDATE identity_refresh_sessions SET revoked_at=COALESCE(revoked_at,clock_timestamp()) WHERE family_id=$1',
          [row.family_id]
        );
        return { kind: 'replay' as const, accountId: row.id };
      }
      if (row.expires_at.getTime() <= Date.now() || row.status !== 'ACTIVE') {
        await client.query(
          'UPDATE identity_refresh_sessions SET revoked_at=COALESCE(revoked_at,clock_timestamp()) WHERE family_id=$1',
          [row.family_id]
        );
        return { kind: 'expired' as const, accountId: row.id };
      }
      const expiry = new Date(Date.now() + REFRESH_DAYS * 24 * 60 * 60 * 1000);
      // Create the child first so the parent.replaced_by foreign key is valid.
      await client.query(
        'INSERT INTO identity_refresh_sessions(id,family_id,account_id,token_hash,expires_at,parent_id,client_fingerprint_hash) ' +
        'VALUES($1,$2,$3,$4,$5,$6,$7)',
        [newSessionId, row.family_id, row.id, sha256(newToken), expiry, row.refresh_id,
          sha256(safeRequestValue(userAgent) + '\u0000' + safeRequestValue(ip))]
      );
      await client.query(
        'UPDATE identity_refresh_sessions SET revoked_at=clock_timestamp(),replaced_by=$2 WHERE id=$1',
        [row.refresh_id, newSessionId]
      );
      return { kind: 'ok' as const, account: row, token: newToken, expiresAt: expiry };
    });
    if (result.kind !== 'ok') {
      const accountId = result.kind === 'invalid' ? null : result.accountId;
      await this.audit('REFRESH_' + result.kind.toUpperCase(), accountId, ip);
      throw new UnauthorizedException(result.kind === 'replay'
        ? 'Refresh token reuse detected; session family revoked'
        : 'Invalid refresh token');
    }
    await this.tryProvisionCustomer(result.account.id);
    const account = await this.reloadAccount(result.account.id);
    return {
      token_type: 'Bearer',
      access_token: this.accessToken(account),
      expires_in: ACCESS_SECONDS,
      refresh_token: result.token,
      refresh_expires_at: result.expiresAt.toISOString(),
      account: accountView(account)
    };
  }

  async logout(rawToken: string, ip: string) {
    const accountId = await this.db.transaction(async client => {
      const result = await client.query<{family_id: string; account_id: number}>(
        'SELECT family_id,account_id FROM identity_refresh_sessions WHERE token_hash=$1 FOR UPDATE', [sha256(rawToken)]
      );
      if (!result.rowCount) return null;
      await client.query(
        'UPDATE identity_refresh_sessions SET revoked_at=COALESCE(revoked_at,clock_timestamp()) WHERE family_id=$1',
        [result.rows[0].family_id]
      );
      return result.rows[0].account_id;
    });
    if (accountId) await this.audit('LOGOUT', accountId, ip);
    return { ok: true };
  }

  async requestPasswordReset(email: string, ip: string) {
    const token = await this.makeChallenge(email, 'PASSWORD_RESET', ip);
    return {
      message: 'If the account exists, password reset instructions will be sent.',
      ...(token && exposeTestTokens() ? { reset_token: token } : {})
    };
  }
  async requestEmailVerification(email: string, ip: string) {
    const token = await this.makeChallenge(email, 'EMAIL_VERIFY', ip);
    return {
      message: 'If the account requires verification, instructions will be sent.',
      ...(token && exposeTestTokens() ? { verification_token: token } : {})
    };
  }

  async confirmChallenge(purpose: 'EMAIL_VERIFY' | 'PASSWORD_RESET', rawToken: string,
    newPassword?: string) {
    const newHash = purpose === 'PASSWORD_RESET' && newPassword
      ? await this.hashPassword(newPassword) : null;
    const result = await this.db.transaction(async client => {
      const selected = await client.query<{
        challenge_id: string; account_id: number; consumed_at: Date | null; expires_at: Date; status: string
      }>(
        'SELECT ch.id AS challenge_id,ch.account_id,ch.consumed_at,ch.expires_at,a.status ' +
        'FROM identity_challenges ch JOIN identity_accounts a ON a.id=ch.account_id ' +
        'WHERE ch.token_hash=$1 AND ch.purpose=$2 FOR UPDATE OF ch,a',
        [sha256(rawToken), purpose]
      );
      if (!selected.rowCount || selected.rows[0].consumed_at ||
          selected.rows[0].expires_at.getTime() <= Date.now() || selected.rows[0].status !== 'ACTIVE') {
        return { ok: false as const };
      }
      const challenge = selected.rows[0];
      await client.query(
        'UPDATE identity_challenges SET consumed_at=clock_timestamp() WHERE id=$1 AND consumed_at IS NULL',
        [challenge.challenge_id]
      );
      if (purpose === 'EMAIL_VERIFY') {
        await client.query(
          'UPDATE identity_accounts SET email_verified_at=COALESCE(email_verified_at,clock_timestamp()),' +
          'token_version=token_version+1,updated_at=clock_timestamp() WHERE id=$1', [challenge.account_id]
        );
      } else {
        await client.query(
          'UPDATE identity_accounts SET password_hash=$2,password_reset_required=false,' +
          'token_version=token_version+1,updated_at=clock_timestamp() WHERE id=$1',
          [challenge.account_id, newHash]
        );
        await client.query(
          'UPDATE identity_refresh_sessions SET revoked_at=COALESCE(revoked_at,clock_timestamp()) ' +
          'WHERE account_id=$1', [challenge.account_id]
        );
      }
      return { ok: true as const, accountId: challenge.account_id };
    });
    if (!result.ok) throw new BadRequestException('Challenge is invalid, expired or already used');
    await this.audit(purpose === 'EMAIL_VERIFY' ? 'EMAIL_VERIFIED' : 'PASSWORD_RESET_COMPLETED', result.accountId, '');
    return { ok: true };
  }

  async me(authorization: string | undefined) {
    if (!authorization || !authorization.startsWith('Bearer ')) {
      throw new UnauthorizedException('Bearer access token required');
    }
    const claims = this.keys.verifyAccess(authorization.slice(7));
    const result = await this.db.query<Account>('SELECT * FROM identity_accounts WHERE id=$1', [Number(claims.sub)]);
    if (!result.rowCount || result.rows[0].status !== 'ACTIVE' ||
        Number(result.rows[0].token_version) !== claims.ver) {
      throw new UnauthorizedException('Access token has been revoked');
    }
    const account = result.rows[0];
    const authMeta = await this.resolveAccountAuthMeta(
      account,
      typeof claims.auth_provider === 'string' ? claims.auth_provider : undefined
    );
    return {
      account: {
        ...accountView(account),
        social_provider: authMeta.social_provider,
        has_password: authMeta.has_password
      }
    };
  }

  private async resolveAccountAuthMeta(
    account: Account,
    tokenAuthProvider?: string
  ): Promise<{ social_provider: string | null; has_password: boolean }> {
    let auditRows: Array<{ event_type: string; metadata?: Record<string, unknown> }> = [];
    try {
      const res = await this.db.query<{ event_type: string; metadata?: Record<string, unknown> }>(
        "SELECT event_type, metadata FROM identity_audit WHERE account_id=$1 " +
        "AND event_type IN ('ACCOUNT_SOCIAL_REGISTERED','ACCOUNT_SOCIAL_LOGIN','LOGIN_SUCCEEDED','ACCOUNT_REGISTERED','PASSWORD_RESET_COMPLETED','PASSWORD_CHANGED') " +
        'ORDER BY created_at DESC LIMIT 10',
        [account.id]
      );
      auditRows = res.rows || [];
    } catch {
      auditRows = [];
    }

    const latestEvent = auditRows[0];
    const registeredViaSocial = auditRows.some(r => r.event_type === 'ACCOUNT_SOCIAL_REGISTERED');
    const setExplicitPassword = auditRows.some(
      r => r.event_type === 'ACCOUNT_REGISTERED' ||
        r.event_type === 'PASSWORD_RESET_COMPLETED' ||
        r.event_type === 'PASSWORD_CHANGED' ||
        r.event_type === 'LOGIN_SUCCEEDED'
    );
    const hasPassword = Boolean(account.password_hash) && (!registeredViaSocial || setExplicitPassword);

    if (tokenAuthProvider && tokenAuthProvider !== 'local') {
      return { social_provider: tokenAuthProvider, has_password: hasPassword };
    }

    const isLatestSocial =
      latestEvent?.event_type === 'ACCOUNT_SOCIAL_LOGIN' ||
      latestEvent?.event_type === 'ACCOUNT_SOCIAL_REGISTERED';

    if (!hasPassword || isLatestSocial) {
      const socialEvt = auditRows.find(
        r => r.event_type === 'ACCOUNT_SOCIAL_LOGIN' || r.event_type === 'ACCOUNT_SOCIAL_REGISTERED'
      );
      const metaProvider =
        typeof socialEvt?.metadata?.provider === 'string' && socialEvt.metadata.provider.trim()
          ? socialEvt.metadata.provider.trim().toLowerCase()
          : 'google';
      return { social_provider: metaProvider, has_password: hasPassword };
    }

    return { social_provider: null, has_password: hasPassword };
  }

  async changePassword(authorization: string | undefined, dto: ChangePasswordDto, ip: string) {
    if (!authorization || !authorization.startsWith('Bearer ')) {
      throw new UnauthorizedException('Bearer access token required');
    }
    const claims = this.keys.verifyAccess(authorization.slice(7));
    const userId = Number(claims.sub);
    const result = await this.db.query<Account>('SELECT * FROM identity_accounts WHERE id=$1', [userId]);
    if (!result.rowCount || result.rows[0].status !== 'ACTIVE' || Number(result.rows[0].token_version) !== claims.ver) {
      throw new UnauthorizedException('Access token has been revoked');
    }
    const account = result.rows[0];
    const authMeta = await this.resolveAccountAuthMeta(
      account,
      typeof claims.auth_provider === 'string' ? claims.auth_provider : undefined
    );
    if (!authMeta.has_password || authMeta.social_provider) {
      throw new BadRequestException(
        'Tài khoản đăng nhập bằng Google không hỗ trợ đổi mật khẩu riêng tại đây.'
      );
    }
    const matches = await this.verifyPassword(account.password_hash, dto.old_password);
    if (!matches) {
      await this.audit('CHANGE_PASSWORD_FAILED', userId, ip, { reason: 'INVALID_CREDENTIALS' });
      throw new BadRequestException('Current password does not match');
    }
    const newHash = await this.hashPassword(dto.new_password);
    await this.db.transaction(async client => {
      await client.query(
        'UPDATE identity_accounts SET password_hash=$2, token_version=token_version+1, updated_at=clock_timestamp() WHERE id=$1',
        [userId, newHash]
      );
      await client.query(
        'UPDATE identity_refresh_sessions SET revoked_at=COALESCE(revoked_at, clock_timestamp()) WHERE account_id=$1',
        [userId]
      );
    });
    await this.audit('PASSWORD_CHANGED', userId, ip);
    return { ok: true, message: 'Password changed successfully' };
  }

  async socialLogin(idToken: string, ip: string, userAgent: string) {
    const verified = await verifyFirebaseIdToken(idToken);
    const email = verified.email;

    const { account, isNew } = await this.db.transaction(async client => {
      const existing = await client.query<Account>(
        'SELECT * FROM identity_accounts WHERE email=$1 FOR UPDATE',
        [email]
      );

      if (existing.rowCount && existing.rows[0]) {
        const found = existing.rows[0];
        if (found.status !== 'ACTIVE') {
          throw new HttpException('Account is not active', HttpStatus.FORBIDDEN);
        }
        if (found.roles.includes('ADMIN')) {
          throw new ForbiddenException('Admin accounts must authenticate with credentials');
        }
        if (!found.email_verified_at) {
          await client.query(
            'UPDATE identity_accounts SET email_verified_at=clock_timestamp(), updated_at=clock_timestamp() WHERE id=$1',
            [found.id]
          );
          found.email_verified_at = new Date();
        }
        return { account: found, isNew: false };
      }

      const res = await client.query<Account>(
        "INSERT INTO identity_accounts(email, password_hash, roles, status, email_verified_at, password_reset_required, provisioning_state) " +
        "VALUES($1, NULL, ARRAY['CUSTOMER'], 'ACTIVE', clock_timestamp(), false, 'PENDING') RETURNING *",
        [email]
      );
      return { account: res.rows[0], isNew: true };
    });

    if (isNew) {
      await this.tryProvisionCustomer(account.id);
    }

    const session = await this.newSession(
      account,
      userAgent,
      ip,
      undefined,
      null,
      undefined,
      verified.provider
    );
    await this.audit(
      isNew ? 'ACCOUNT_SOCIAL_REGISTERED' : 'ACCOUNT_SOCIAL_LOGIN',
      account.id,
      ip,
      { provider: verified.provider }
    );

    return {
      message: 'Đăng nhập thành công',
      data: {
        token: session.access_token,
        ...session
      },
      ...session
    };
  }

  async deactivateAccount(accountId: number, ip: string) {
    if (!Number.isSafeInteger(accountId) || accountId <= 0) {
      throw new BadRequestException('Invalid account id');
    }
    const updated = await this.db.transaction(async client => {
      const existing = await client.query<Account>(
        'SELECT * FROM identity_accounts WHERE id=$1 FOR UPDATE',
        [accountId]
      );
      if (!existing.rowCount) {
        throw new BadRequestException('Account not found');
      }
      if (existing.rows[0].roles.includes('ADMIN')) {
        throw new ForbiddenException('Cannot deactivate an ADMIN account');
      }
      await client.query(
        "UPDATE identity_accounts SET status='SUSPENDED', token_version=token_version+1, updated_at=clock_timestamp() WHERE id=$1",
        [accountId]
      );
      await client.query(
        'UPDATE identity_refresh_sessions SET revoked_at=COALESCE(revoked_at, clock_timestamp()) WHERE account_id=$1',
        [accountId]
      );
      return existing.rows[0];
    });
    await this.audit('ACCOUNT_DEACTIVATED', updated.id, ip);
    return { ok: true, id: updated.id, status: 'SUSPENDED', message: `User ${updated.id} has been deactivated` };
  }

  async listAccounts(page = 1, limit = 100) {
    const p = Math.max(1, page);
    const l = Math.min(100, Math.max(1, limit));
    const offset = (p - 1) * l;
    const res = await this.db.query<Account>(
      'SELECT id, email, roles, status, email_verified_at, password_reset_required, provisioning_state, created_at FROM identity_accounts ORDER BY id ASC LIMIT $1 OFFSET $2',
      [l, offset]
    );
    const countRes = await this.db.query<{ total: string }>('SELECT count(*)::text as total FROM identity_accounts');
    return {
      data: res.rows.map(accountView),
      total: Number(countRes.rows[0]?.total || 0),
      page: p,
      limit: l
    };
  }

  async publicJwks() { return this.keys.jwks(); }

  async provisionPending(limit = 10): Promise<void> {
    const rows = await this.db.query<{id: number}>(
      "SELECT id FROM identity_accounts WHERE status='ACTIVE' AND provisioning_state='PENDING' " +
      'ORDER BY id LIMIT $1', [limit]
    );
    for (const row of rows.rows) await this.tryProvisionCustomer(row.id);
  }
}

@Injectable()
export class IdentityProvisioningWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private busy = false;
  constructor(private readonly service: IdentityService) {}
  onModuleInit(): void {
    if (process.env.V2_IDENTITY_ENABLED !== 'true' || process.env.V2_IDENTITY_RMQ_ENABLED !== 'true') return;
    this.timer = setInterval(() => {
      if (this.busy) return;
      this.busy = true;
      void this.service.provisionPending().catch(() => undefined).finally(() => { this.busy = false; });
    }, 5000);
    this.timer.unref();
  }
  onModuleDestroy(): void { if (this.timer) clearInterval(this.timer); }
}

@Controller('api/v1/auth')
export class IdentityAuthController {
  constructor(private readonly service: IdentityService) {}
  @Post('register')
  register(@Body() body: RegisterIdentityDto, @Req() req: Request) {
    return this.service.register(body, req.ip || '', req.get('user-agent') || '');
  }
  @Post('login') @HttpCode(200)
  login(@Body() body: LoginIdentityDto, @Req() req: Request) {
    return this.service.login(body, req.ip || '', req.get('user-agent') || '');
  }
  @Post('refresh') @HttpCode(200)
  refresh(@Body() body: RefreshIdentityDto, @Req() req: Request) {
    return this.service.refresh(body.refresh_token, req.get('user-agent') || '', req.ip || '');
  }
  @Post('logout') @HttpCode(200)
  logout(@Body() body: RefreshIdentityDto, @Req() req: Request) {
    return this.service.logout(body.refresh_token, req.ip || '');
  }
  @Post('password-reset/request') @HttpCode(200)
  resetRequest(@Body() body: ResetRequestDto, @Req() req: Request) {
    return this.service.requestPasswordReset(body.email, req.ip || '');
  }
  @Post('password-reset/confirm') @HttpCode(200)
  resetConfirm(@Body() body: ResetConfirmDto) {
    return this.service.confirmChallenge('PASSWORD_RESET', body.token, body.new_password);
  }
  @Post('email-verification/request') @HttpCode(200)
  verifyRequest(@Body() body: ResetRequestDto, @Req() req: Request) {
    return this.service.requestEmailVerification(body.email, req.ip || '');
  }
  @Post('email-verification/confirm') @HttpCode(200)
  verifyConfirm(@Body() body: VerifyEmailDto) {
    return this.service.confirmChallenge('EMAIL_VERIFY', body.token);
  }
  @Get('me')
  me(@Headers('authorization') authorization: string | undefined) {
    return this.service.me(authorization);
  }
  @Post('change-password') @HttpCode(200)
  changePassword(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: ChangePasswordDto,
    @Req() req: Request
  ) {
    return this.service.changePassword(authorization, body, req.ip || '');
  }
  @Post('social-login') @HttpCode(200)
  socialLogin(@Body() body: SocialLoginDto, @Req() req: Request) {
    return this.service.socialLogin(body.idToken, req.ip || '', req.get('user-agent') || '');
  }
  @Get('accounts')
  accounts(
    @Headers('x-internal-token') internalToken: string | undefined,
    @Query('page') page?: string,
    @Query('limit') limit?: string
  ) {
    assertIdentityInternalToken(internalToken);
    return this.service.listAccounts(Number(page) || 1, Number(limit) || 100);
  }
  @Delete('accounts/:id')
  deactivate(
    @Headers('x-internal-token') internalToken: string | undefined,
    @Param('id') id: string,
    @Req() req: Request
  ) {
    assertIdentityInternalToken(internalToken);
    return this.service.deactivateAccount(Number(id), req.ip || '');
  }
}

@Controller()
export class IdentityPublicKeysController {
  constructor(private readonly service: IdentityService) {}
  @Get('.well-known/jwks.json')
  jwks() { return this.service.publicJwks(); }
}

@Controller('health')
export class IdentityHealthController {
  constructor(private readonly db: IdentityDatabase) {}
  @Get('live') live() { return { status: 'ok' }; }
  @Get('ready')
  async ready() {
    try {
      await this.db.ready();
      return { status: 'ok', info: { postgres: { status: 'up' }, jwt: { status: 'up' } } };
    } catch {
      throw new ServiceUnavailableException('Identity PostgreSQL unavailable');
    }
  }
}

@Module({
  controllers: [IdentityAuthController, IdentityPublicKeysController, IdentityHealthController],
  providers: [
    IdentityDatabase, IdentityKeys, IdentityRmqGateway, IdentityOutboxPublisher,
    IdentityService, IdentityProvisioningWorker
  ],
  exports: [IdentityDatabase, IdentityService]
})
export class IdentityModule {}
