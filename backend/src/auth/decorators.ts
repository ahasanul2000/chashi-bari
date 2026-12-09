import { ExecutionContext, ForbiddenException, SetMetadata, createParamDecorator } from '@nestjs/common';
import { tr, ze } from '../common/i18n';

export const Public = () => SetMetadata('public', true);
/** সবগুলো permission লাগবে */
export const Perm = (...perms: string[]) => SetMetadata('perms', perms);
/** যেকোনো একটা permission থাকলেই চলবে */
export const AnyPerm = (...perms: string[]) => SetMetadata('anyPerms', perms);
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().user);

export interface AuthUser {
  id: number;
  name: string;
  username: string;
  roles: string[];
  isOwner: boolean;
  permissions: string[];
  /** null = সব গুদাম */
  warehouseIds: number[] | null;
}

export const can = (u: AuthUser, p: string) => u.permissions.includes(p);

/** এই গুদামে কাজ করার অনুমতি আছে কি না */
export function assertWarehouse(u: AuthUser, warehouseId: number) {
  if (u.warehouseIds && !u.warehouseIds.includes(Number(warehouseId))) throw new ForbiddenException(tr('এই গুদামে আপনার অনুমতি নেই', 'You do not have access to this warehouse'));
}
