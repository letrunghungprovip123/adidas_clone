import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const ROLES_KEY = 'roles';
export type UserRole = 'CUSTOMER' | 'ADMIN';
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

export interface GatewayUser {
  sub: string;
  user_id: number;
  roles: UserRole[];
  email?: string;
  email_verified?: boolean;
  auth_provider?: string;
}

export const CurrentUser = createParamDecorator(
  (data: keyof GatewayUser | undefined, ctx: ExecutionContext): GatewayUser | unknown => {
    const request = ctx.switchToHttp().getRequest<{ user?: GatewayUser }>();
    const user = request.user;
    if (!user) return null;
    return data ? user[data] : user;
  }
);
