import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { PermissionCode } from '@nexora/shared';
import type { AuthContext, AuthRequest } from '../core/request';

export const IS_PUBLIC = 'nexora:public';
export const REQUIRED_ALL = 'nexora:permissions';
export const REQUIRED_ANY = 'nexora:any-permission';

export const Public = () => SetMetadata(IS_PUBLIC, true);
export const RequirePermissions = (...codes: PermissionCode[]) => SetMetadata(REQUIRED_ALL, codes);
export const RequireAnyPermission = (...codes: PermissionCode[]) => SetMetadata(REQUIRED_ANY, codes);

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthContext =>
    context.switchToHttp().getRequest<AuthRequest>().auth!,
);
