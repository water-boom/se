import { SetMetadata } from '@nestjs/common';
import { UserRole } from '@syncnote/shared';

export const WORKSPACE_ROLE_KEY = 'workspace_role';

/**
 * 空间 RBAC 权限装饰器
 * 要求当前用户在指定工作空间内至少具备目标角色权限（OWNER > ADMIN > EDITOR > VIEWER）
 */
export const RequireWorkspaceRole = (role: UserRole) => SetMetadata(WORKSPACE_ROLE_KEY, role);

/**
 * 别名装饰器 @Roles
 */
export const Roles = RequireWorkspaceRole;
