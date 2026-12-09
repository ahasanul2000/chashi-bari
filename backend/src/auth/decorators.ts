import { SetMetadata, createParamDecorator, ExecutionContext } from '@nestjs/common';
export const Public = () => SetMetadata('public', true);
export const Perm = (...perms: string[]) => SetMetadata('perms', perms);
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().user);
export interface AuthUser { id: number; name: string; username: string; role: string; permissions: string[] }
