/**
 * Server-side permission policy, NOT an authentication mechanism.
 * Build the actor from a verified server-side session and current database user;
 * never populate it directly from a request body, query, or unverified token.
 * Every resource lookup must still be constrained to the current cafe in SQL.
 */
export const PERMISSIONS = [
  'orders.view',
  'orders.create_manual',
  'orders.accept',
  'orders.reject',
  'orders.transition',
  'payments.collect_cash',
  'menu.set_availability',
  'receipts.print',
  'menu.manage',
  'tables.manage',
  'users.manage',
  'settings.manage',
  'reports.view',
  'reports.export',
  'refunds.manage',
  'audit.view',
] as const;

export type Permission = (typeof PERMISSIONS)[number];
export type Role = 'admin' | 'cashier' | 'waiter';

export interface AuthenticatedActor {
  userId: string;
  cafeId: string;
  role: Role;
  active: boolean;
  /** True only after the server has verified MFA for the current session. */
  mfaVerified: boolean;
}

const knownPermissions = new Set<string>(PERMISSIONS);
const cashierPermissions = new Set<Permission>([
  'orders.view',
  'orders.create_manual',
  'orders.accept',
  'orders.reject',
  'orders.transition',
  'payments.collect_cash',
  'menu.set_availability',
  'receipts.print',
]);

/**
 * Fail closed for missing or invalid identities and unknown roles/permissions.
 * An empty waiter grant is intentional until waiter workflows are specified.
 * This check does not enforce order transitions, optimistic locking, CSRF,
 * socket-room ownership, or authentication; those require separate guards.
 */
export function hasPermission(actor: AuthenticatedActor | null | undefined, cafeId: unknown, permission: unknown): boolean {
  if (!actor || typeof actor !== 'object') return false;
  if (typeof actor.userId !== 'string' || actor.userId.trim().length === 0) return false;
  if (typeof actor.cafeId !== 'string' || actor.cafeId.trim().length === 0) return false;
  if (typeof cafeId !== 'string' || cafeId.trim().length === 0 || actor.cafeId !== cafeId) return false;
  if (actor.active !== true || typeof permission !== 'string' || !knownPermissions.has(permission)) return false;

  if (actor.role === 'admin') return actor.mfaVerified === true;
  if (actor.role === 'cashier') return cashierPermissions.has(permission as Permission);
  return false;
}
