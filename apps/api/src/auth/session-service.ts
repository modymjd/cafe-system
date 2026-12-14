import { createHash, randomBytes } from 'node:crypto';
import type { Role, AuthenticatedActor } from './permissions.ts';

/** Development-only domain logic. No HTTP, PostgreSQL, Argon2 or TOTP adapter is implemented here. */
export interface StaffRecord {
  id: string;
  cafeId: string;
  email: string;
  passwordHash: string;
  role: Role;
  active: boolean;
  mfaEnabled: boolean;
}
export interface SessionRecord {
  cafeId: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  mfaVerifiedAt: Date | null;
  /** Must be freshly loaded from the database, never from browser input. */
  user: Pick<StaffRecord, 'id' | 'cafeId' | 'role' | 'active' | 'mfaEnabled'>;
}
export interface NewSession {
  cafeId: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  mfaVerifiedAt: Date | null;
  /** Verification snapshot: compare inside the database transaction, never persist or log. */
  verifiedPasswordHash: string;
  verifiedRole: Role;
}
export interface LoginDependencies {
  /** Required: an atomic, shared account/device/IP-aware limiter. Fail closed if unavailable. */
  reserveLoginAttempt(cafeId: string, normalizedEmail: string): Promise<boolean>;
  findUser(cafeId: string, normalizedEmail: string): Promise<StaffRecord | null>;
  /** Must use Argon2id. The dummy hash must be valid and use equivalent cost parameters. */
  verifyPassword(passwordHash: string, password: string): Promise<boolean>;
  dummyPasswordHash: string;
  /** Must decrypt safely, verify TOTP and prevent reuse; unimplemented is not success. */
  verifyAdminMfa(user: StaffRecord, code: string): Promise<boolean>;
  /** Check active sessions and insert atomically, scoped to cafeId/userId. */
  createSessionIfAllowed(session: NewSession, maxSessions: number): Promise<boolean>;
}
export interface SessionDependencies {
  findSession(cafeId: string, tokenHash: string): Promise<SessionRecord | null>;
  /** Must revoke only the session matching both cafeId and tokenHash. */
  revokeSession(cafeId: string, tokenHash: string): Promise<void>;
}
export interface LoginInput { cafeId: string; email: string; password: string; mfaCode?: string }
export interface LoginSettings { sessionTtlMs: number; maxSessions: number }
export interface LoginSuccess { token: string; expiresAt: Date }

function validRole(role: unknown): role is Role {
  return role === 'admin' || role === 'cashier' || role === 'waiter';
}
function nonemptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}
function validDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}
function validToken(token: unknown): token is string {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);
}
function tokenHash(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * Null is a generic failure: never disclose which credential check failed.
 * Transport MUST enforce cookie/CSRF policies and never log inputs or tokens.
 * Real dependencies and a reviewed configuration are mandatory before integration.
 */
export async function login(input: LoginInput, deps: LoginDependencies, settings: LoginSettings): Promise<LoginSuccess | null> {
  if (!Number.isSafeInteger(settings.sessionTtlMs) || settings.sessionTtlMs < 60_000 || settings.sessionTtlMs > 30 * 24 * 60 * 60_000 ||
      !Number.isSafeInteger(settings.maxSessions) || settings.maxSessions < 1 || settings.maxSessions > 100 || !nonemptyString(deps.dummyPasswordHash)) {
    throw new Error('Invalid authentication configuration');
  }
  if (!input || !nonemptyString(input.cafeId) || !nonemptyString(input.email) || input.email.length > 320 ||
      typeof input.password !== 'string' || input.password.length === 0 || Buffer.byteLength(input.password, 'utf8') > 1024) return null;
  const email = input.email.trim().toLowerCase();
  if (!(await deps.reserveLoginAttempt(input.cafeId, email))) return null;
  const user = await deps.findUser(input.cafeId, email);
  const hash = user && nonemptyString(user.passwordHash) ? user.passwordHash : deps.dummyPasswordHash;
  const passwordOk = await deps.verifyPassword(hash, input.password);
  if (!passwordOk || !user || user.active !== true || !nonemptyString(user.id) || user.cafeId !== input.cafeId ||
      user.email !== email || !validRole(user.role)) return null;
  let mfaVerifiedAt: Date | null = null;
  if (user.role === 'admin') {
    if (user.mfaEnabled !== true || typeof input.mfaCode !== 'string' || !/^\d{6,8}$/.test(input.mfaCode)) return null;
    if (!(await deps.verifyAdminMfa(user, input.mfaCode))) return null;
    mfaVerifiedAt = new Date();
  }
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + settings.sessionTtlMs);
  const accepted = await deps.createSessionIfAllowed({ cafeId: user.cafeId, userId: user.id, tokenHash: tokenHash(token), expiresAt, mfaVerifiedAt, verifiedPasswordHash: user.passwordHash, verifiedRole: user.role }, settings.maxSessions);
  if (!accepted) return null;
  return { token, expiresAt };
}

/** Resolve a bearer secret only against a current, non-revoked, cafe-scoped record. */
export async function resolveSession(cafeId: string, token: unknown, deps: SessionDependencies): Promise<AuthenticatedActor | null> {
  if (!nonemptyString(cafeId) || !validToken(token)) return null;
  const hash = tokenHash(token);
  const session = await deps.findSession(cafeId, hash);
  const now = Date.now();
  if (!session || session.tokenHash !== hash || session.cafeId !== cafeId || session.revokedAt !== null || !validDate(session.expiresAt) ||
      session.expiresAt.getTime() <= now || !session.user || session.user.id !== session.userId ||
      session.user.cafeId !== cafeId || session.user.active !== true || !nonemptyString(session.userId) || !validRole(session.user.role)) return null;
  const verifiedMfa = validDate(session.mfaVerifiedAt) && session.mfaVerifiedAt.getTime() <= now;
  if (session.user.role === 'admin' && (session.user.mfaEnabled !== true || !verifiedMfa)) return null;
  return { userId: session.userId, cafeId, role: session.user.role, active: true, mfaVerified: verifiedMfa };
}

export async function logout(cafeId: string, token: unknown, deps: SessionDependencies): Promise<void> {
  if (!nonemptyString(cafeId) || !validToken(token)) return;
  await deps.revokeSession(cafeId, tokenHash(token));
}
