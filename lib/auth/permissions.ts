// Granular RBAC (Phase 2). Pure module: safe on client and server.
//
// Roles: super_admin, shop_admin, manager, inventory_staff, order_staff,
// finance_staff, customer. Legacy roles keep working: "admin" maps to
// super_admin and "shop" maps to shop_admin (existing user docs / claims).
// The same matrix is mirrored in firestore.rules — keep both in sync.
// Server code should additionally guard with lib/security/serverGuard.ts,
// which verifies the token (checkRevoked) instead of trusting a role string
// supplied by the client.

export type StaffRole =
  | 'super_admin' | 'shop_admin' | 'manager'
  | 'inventory_staff' | 'order_staff' | 'finance_staff';
export type CanonicalRole = StaffRole | 'customer';
/** Legacy aliases retained for existing imports / stored user docs. */
export type LegacyRole = 'admin' | 'shop';
export type UserRole = CanonicalRole | LegacyRole;

export type PermissionAction = 'create' | 'read' | 'update' | 'delete';
export type Permission = string; // "resource:action", e.g. "orders:update"

export interface UserPermission {
  resource: string;
  action: PermissionAction;
}

export const CANONICAL_ROLES: CanonicalRole[] = [
  'super_admin', 'shop_admin', 'manager',
  'inventory_staff', 'order_staff', 'finance_staff', 'customer',
];
export const STAFF_ROLES: StaffRole[] = [
  'super_admin', 'shop_admin', 'manager',
  'inventory_staff', 'order_staff', 'finance_staff',
];

/** Normalise any stored/claimed role; unknown values fail closed to customer. */
export function normalizeRole(role: unknown): CanonicalRole {
  switch (String(role || '').trim().toLowerCase()) {
    case 'super_admin':
    case 'admin': // legacy
      return 'super_admin';
    case 'shop_admin':
    case 'shop': // legacy
      return 'shop_admin';
    case 'manager': return 'manager';
    case 'inventory_staff': return 'inventory_staff';
    case 'order_staff': return 'order_staff';
    case 'finance_staff': return 'finance_staff';
    default: return 'customer';
  }
}

export function isStaffRole(role: unknown): boolean {
  return (STAFF_ROLES as string[]).includes(normalizeRole(role));
}

// Permission matrix. "*" = everything (super_admin only); "resource:*" is
// also honoured by hasPermission for future-proofing.
export const ROLE_PERMISSIONS: Record<CanonicalRole, ReadonlySet<Permission>> = {
  super_admin: new Set(['*']),

  shop_admin: new Set([
    'products:create', 'products:read', 'products:update', 'products:delete',
    'categories:create', 'categories:read', 'categories:update', 'categories:delete',
    'brands:create', 'brands:read', 'brands:update', 'brands:delete',
    'collections:create', 'collections:read', 'collections:update', 'collections:delete',
    'inventory:read', 'inventory:update', 'inventory:adjust', 'inventory:count',
    'orders:read', 'orders:update', 'orders:cancel',
    'payments:read', 'payments:refund',
    'finance:read', 'finance:update', 'finance:export',
    'settings:read', 'settings:update',
    'users:read', 'users:update', // role assignment stays super_admin-only
    'reviews:read', 'reviews:update', 'reviews:delete',
    'sales:read', 'sales:update',
    'coupons:create', 'coupons:read', 'coupons:update', 'coupons:delete',
    'marketing:create', 'marketing:read', 'marketing:update', 'marketing:delete',
    'suppliers:create', 'suppliers:read', 'suppliers:update', 'suppliers:delete',
    'purchases:create', 'purchases:read', 'purchases:update', 'purchases:approve',
    'reports:read', 'media:create', 'media:read', 'media:delete',
    'returns:read', 'returns:update', 'returns:delete',
    'pages:create', 'pages:read', 'pages:update', 'pages:delete',
    'audit:read',
  ]),

  manager: new Set([
    'products:create', 'products:read', 'products:update', 'products:delete',
    'categories:create', 'categories:read', 'categories:update',
    'brands:create', 'brands:read', 'brands:update',
    'collections:create', 'collections:read', 'collections:update',
    'inventory:read', 'inventory:update', 'inventory:adjust', 'inventory:count',
    'orders:read', 'orders:update', 'orders:cancel',
    'payments:read', // no refunds
    'finance:read', // no finance writes / export
    'settings:read', // no settings writes
    'users:read',
    'reviews:read', 'reviews:update', 'reviews:delete',
    'sales:read', 'sales:update',
    'coupons:create', 'coupons:read', 'coupons:update',
    'marketing:create', 'marketing:read', 'marketing:update',
    'suppliers:create', 'suppliers:read', 'suppliers:update',
    'purchases:create', 'purchases:read', 'purchases:update', 'purchases:approve',
    'reports:read', 'media:create', 'media:read', 'media:delete',
    'returns:read', 'returns:update',
    'pages:create', 'pages:read', 'pages:update',
  ]),

  inventory_staff: new Set([
    'products:create', 'products:read', 'products:update', // no delete
    'categories:read', 'brands:read', 'collections:read',
    'inventory:read', 'inventory:update', 'inventory:adjust', 'inventory:count',
    'suppliers:create', 'suppliers:read', 'suppliers:update',
    'purchases:create', 'purchases:read', 'purchases:update', // no approve
    'media:create', 'media:read',
    'reports:read',
    // deliberately no orders / finance / settings / users
  ]),

  order_staff: new Set([
    'products:read', 'categories:read', 'brands:read',
    'inventory:read',
    'orders:read', 'orders:update', 'orders:cancel',
    'users:read',
    'reviews:read', 'reviews:update',
    'sales:read', 'sales:update',
    'returns:read', 'returns:update',
    'reports:read',
    // deliberately no finance / payments:refund / settings / product writes
  ]),

  finance_staff: new Set([
    'products:read',
    'inventory:read',
    'orders:read', // read-only: no fulfilment changes
    'payments:read', 'payments:refund',
    'finance:read', 'finance:update', 'finance:export',
    'sales:read',
    'suppliers:read', 'purchases:read',
    'reports:read',
    // deliberately no settings / users / product or order writes
  ]),

  customer: new Set([
    'products:read', 'categories:read', 'brands:read', 'collections:read',
    'orders:create', 'orders:read', // own orders only — enforced by rules/queries
    'reviews:create', 'reviews:read',
    'cart:create', 'cart:read', 'cart:update', 'cart:delete',
    'wishlist:create', 'wishlist:read', 'wishlist:update', 'wishlist:delete',
    'returns:create', 'returns:read',
  ]),
};

function toUserPermissions(role: CanonicalRole): UserPermission[] {
  let perms: string[];
  if (role === 'super_admin') {
    const all = new Set<string>(['users:assign_role', 'users:delete']);
    for (const set of Object.values(ROLE_PERMISSIONS))
      for (const p of set) if (p !== '*') all.add(p);
    perms = [...all];
  } else {
    perms = [...ROLE_PERMISSIONS[role]];
  }
  return perms.sort().map((p) => {
    const [resource, action] = p.split(':');
    return { resource, action: action as PermissionAction };
  });
}

/** Legacy shape, now covering every role (admin/shop alias the new roles). */
export const USER_PERMISSIONS: Record<UserRole, UserPermission[]> = {
  super_admin: toUserPermissions('super_admin'),
  shop_admin: toUserPermissions('shop_admin'),
  manager: toUserPermissions('manager'),
  inventory_staff: toUserPermissions('inventory_staff'),
  order_staff: toUserPermissions('order_staff'),
  finance_staff: toUserPermissions('finance_staff'),
  customer: toUserPermissions('customer'),
  admin: toUserPermissions('super_admin'),
  shop: toUserPermissions('shop_admin'),
};

/**
 * hasPermission(role, "orders:update")
 * hasPermission(role, "orders", "update")
 * Unknown role/permission fails closed.
 */
export function hasPermission(
  role: UserRole | string | null | undefined,
  permissionOrResource: string,
  action?: string,
): boolean {
  if (!role || !permissionOrResource) return false;
  const permission = action ? `${permissionOrResource}:${action}` : permissionOrResource;
  if (!/^[\w-]+:[\w-]+$/.test(permission)) return false;
  const perms = ROLE_PERMISSIONS[normalizeRole(role)];
  if (perms.has('*') || perms.has(permission)) return true;
  return perms.has(`${permission.split(':')[0]}:*`);
}

/** Short alias: can(role, 'orders:cancel') / can(role, 'orders', 'cancel'). */
export const can = hasPermission;

export function permissionsForRole(role: UserRole | string | null | undefined): string[] {
  const canonical = normalizeRole(role);
  if (canonical === 'super_admin') return ['*'];
  return [...ROLE_PERMISSIONS[canonical]].sort();
}

export class PermissionError extends Error {
  status = 403;
  constructor(permission: string) {
    super(`Forbidden: missing permission ${permission}`);
    this.name = 'PermissionError';
  }
}

/** Throws PermissionError (status 403) when the role lacks the permission. */
export function assertPermission(
  role: UserRole | string | null | undefined,
  permission: string,
): void {
  if (!hasPermission(role, permission)) throw new PermissionError(permission);
}

// --- Legacy helpers (signatures preserved for existing imports) ---

export function hasUserPermission(
  userRole: UserRole | null,
  resource: string,
  action: PermissionAction,
): boolean {
  return hasPermission(userRole, resource, action);
}

export function canAccessAdminPanel(userRole: UserRole | string | null): boolean {
  return isStaffRole(userRole);
}

export function canManageProducts(userRole: UserRole | string | null): boolean {
  return hasPermission(userRole, 'products:create');
}

export function canViewOrders(userRole: UserRole | string | null): boolean {
  // Staff order visibility; a customer reading their own orders is separate.
  return isStaffRole(userRole) && hasPermission(userRole, 'orders:read');
}
