import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ClientGrpc, ClientProxyFactory, Transport } from '@nestjs/microservices';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { lastValueFrom, Observable, timeout } from 'rxjs';
import { COMMANDS, MessageActor } from '../../contracts/src';
import { DomainRpcException, mapDomainErrorCodeToStatus } from '../../bff-core/src/rfc7807.filter';

interface GrpcCustomerResponse {
  ok: boolean;
  data_json: string;
  error_code?: string;
  error_message?: string;
}

interface CustomerGrpcServiceClient {
  getCart(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  addCartItem(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  updateCartItem(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  removeCartItem(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  mergeCart(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  clearCart(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;

  getProfile(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  updateProfile(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  ensureProfile(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  listProfiles(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;

  listAddresses(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  createAddress(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  updateAddress(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  setDefaultAddress(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  deleteAddress(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  getShippingAddress(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;

  getWishlist(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  addWishlist(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  removeWishlist(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;

  getLoyaltyBalance(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  getLoyaltyLedger(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  createLoyaltyHold(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  commitLoyaltyHold(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  releaseLoyaltyHold(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  getLoyaltyHoldStatus(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
  adjustLoyalty(data: Record<string, unknown>): Observable<GrpcCustomerResponse>;
}

function resolveProtoPath(filename: string): string {
  const candidates = [
    join(__dirname, '../../contracts/proto', filename),
    join(__dirname, '../../../../libs/contracts/proto', filename),
    join(__dirname, '../../../libs/contracts/proto', filename),
    join(process.cwd(), 'libs/contracts/proto', filename),
    join(process.cwd(), 'AdidasCloneBackEnd/libs/contracts/proto', filename)
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return candidates[0];
}

@Injectable()
export class CustomerGrpcClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CustomerGrpcClient.name);
  private client: ClientGrpc | null = null;
  private service: CustomerGrpcServiceClient | null = null;

  onModuleInit() {
    this.initClient();
  }

  onModuleDestroy() {
    this.client = null;
    this.service = null;
  }

  private initClient(): void {
    if (process.env.V2_CUSTOMER_GRPC_ENABLED === 'false') {
      return;
    }
    const host = process.env.V2_CUSTOMER_GRPC_HOST || '127.0.0.1';
    const port = process.env.V2_CUSTOMER_GRPC_PORT || '50052';
    try {
      this.client = ClientProxyFactory.create({
        transport: Transport.GRPC,
        options: {
          package: 'adidas.customer.v1',
          protoPath: resolveProtoPath('customer.proto'),
          url: `${host}:${port}`,
          loader: { keepCase: true, longs: Number }
        }
      }) as ClientGrpc;
      this.service = this.client.getService<CustomerGrpcServiceClient>('CustomerGrpcService');
      this.logger.log(`Customer gRPC client initialized on ${host}:${port}`);
    } catch (e) {
      this.logger.warn(`Failed to initialize Customer gRPC client: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  canHandle(cmd: string): boolean {
    if (!this.service || process.env.V2_CUSTOMER_GRPC_ENABLED === 'false') return false;
    const handled: string[] = [
      COMMANDS.customerCartGet,
      COMMANDS.customerCartItemAdd,
      COMMANDS.customerCartItemUpdate,
      COMMANDS.customerCartItemRemove,
      COMMANDS.customerCartMerge,
      COMMANDS.customerCartClear,
      COMMANDS.customerProfileGet,
      COMMANDS.customerProfileUpdate,
      COMMANDS.customerProfileEnsure,
      COMMANDS.customerProfileList,
      COMMANDS.customerAddressList,
      COMMANDS.customerAddressCreate,
      COMMANDS.customerAddressUpdate,
      COMMANDS.customerAddressDefault,
      COMMANDS.customerAddressDelete,
      COMMANDS.customerShippingAddressGet,
      COMMANDS.customerWishlistGet,
      COMMANDS.customerWishlistAdd,
      COMMANDS.customerWishlistRemove,
      COMMANDS.customerLoyaltyBalanceGet,
      COMMANDS.customerLoyaltyLedgerGet,
      COMMANDS.customerLoyaltyHoldCreate,
      COMMANDS.customerLoyaltyHoldCommit,
      COMMANDS.customerLoyaltyHoldRelease,
      COMMANDS.customerLoyaltyHoldStatusGet,
      COMMANDS.customerLoyaltyAdjust
    ];
    return handled.includes(cmd);
  }

  async execute<T>(
    cmd: string,
    payload: Record<string, unknown>,
    actor: MessageActor,
    internalToken?: string
  ): Promise<T | null> {
    if (!this.service) return null;
    let call$: Observable<GrpcCustomerResponse> | null = null;
    const req: Record<string, unknown> = {
      ...payload,
      actor,
      internal_token: internalToken
    };

    if (cmd === COMMANDS.customerCartGet) {
      call$ = this.service.getCart(req);
    } else if (cmd === COMMANDS.customerCartItemAdd) {
      call$ = this.service.addCartItem(req);
    } else if (cmd === COMMANDS.customerCartItemUpdate) {
      call$ = this.service.updateCartItem(req);
    } else if (cmd === COMMANDS.customerCartItemRemove) {
      call$ = this.service.removeCartItem(req);
    } else if (cmd === COMMANDS.customerCartMerge) {
      if (payload.guest_session_id) return null;
      call$ = this.service.mergeCart(req);
    } else if (cmd === COMMANDS.customerCartClear) {
      if (payload.session_id) return null;
      call$ = this.service.clearCart(req);
    } else if (cmd === COMMANDS.customerProfileGet) {
      call$ = this.service.getProfile(req);
    } else if (cmd === COMMANDS.customerProfileUpdate) {
      req.data_json = JSON.stringify(payload.data ?? payload.patch ?? {});
      call$ = this.service.updateProfile(req);
    } else if (cmd === COMMANDS.customerProfileEnsure) {
      call$ = this.service.ensureProfile(req);
    } else if (cmd === COMMANDS.customerProfileList) {
      call$ = this.service.listProfiles(req);
    } else if (cmd === COMMANDS.customerAddressList) {
      call$ = this.service.listAddresses(req);
    } else if (cmd === COMMANDS.customerAddressCreate) {
      req.data_json = JSON.stringify(payload.data ?? {});
      call$ = this.service.createAddress(req);
    } else if (cmd === COMMANDS.customerAddressUpdate) {
      req.data_json = JSON.stringify(payload.data ?? payload.patch ?? {});
      call$ = this.service.updateAddress(req);
    } else if (cmd === COMMANDS.customerAddressDefault) {
      call$ = this.service.setDefaultAddress(req);
    } else if (cmd === COMMANDS.customerAddressDelete) {
      call$ = this.service.deleteAddress(req);
    } else if (cmd === COMMANDS.customerShippingAddressGet) {
      call$ = this.service.getShippingAddress(req);
    } else if (cmd === COMMANDS.customerWishlistGet) {
      call$ = this.service.getWishlist(req);
    } else if (cmd === COMMANDS.customerWishlistAdd) {
      call$ = this.service.addWishlist(req);
    } else if (cmd === COMMANDS.customerWishlistRemove) {
      call$ = this.service.removeWishlist(req);
    } else if (cmd === COMMANDS.customerLoyaltyBalanceGet) {
      call$ = this.service.getLoyaltyBalance(req);
    } else if (cmd === COMMANDS.customerLoyaltyLedgerGet) {
      call$ = this.service.getLoyaltyLedger(req);
    } else if (cmd === COMMANDS.customerLoyaltyHoldCreate) {
      call$ = this.service.createLoyaltyHold(req);
    } else if (cmd === COMMANDS.customerLoyaltyHoldCommit) {
      call$ = this.service.commitLoyaltyHold(req);
    } else if (cmd === COMMANDS.customerLoyaltyHoldRelease) {
      call$ = this.service.releaseLoyaltyHold(req);
    } else if (cmd === COMMANDS.customerLoyaltyHoldStatusGet) {
      call$ = this.service.getLoyaltyHoldStatus(req);
    } else if (cmd === COMMANDS.customerLoyaltyAdjust) {
      call$ = this.service.adjustLoyalty(req);
    }

    if (!call$) return null;

    const timeoutMs = Number(process.env.V2_GRPC_TIMEOUT_MS) || 3000;
    const res = await lastValueFrom(call$.pipe(timeout(timeoutMs)));
    if (!res || !res.ok) {
      const code = res?.error_code || 'INTERNAL_ERROR';
      throw new DomainRpcException(
        code,
        res?.error_message || 'Customer gRPC call failed',
        mapDomainErrorCodeToStatus(code)
      );
    }
    return JSON.parse(res.data_json) as T;
  }
}
