import type { LoginDependencies, NewSession, SessionDependencies, SessionRecord, StaffRecord } from './session-service.ts';

/* Minimal Prisma client interface: do not pass browser-provided objects as this store. */
type UserLookup = Pick<StaffRecord, 'id' | 'cafeId' | 'email' | 'passwordHash' | 'role' | 'active' | 'mfaEnabled'>;
type LockedUser = { id: string; cafe_id: string; password_hash: string; role: string; active: boolean; mfa_enabled: boolean };
interface SessionDelegate {
  count(args: { where: { cafeId: string; userId: string; revokedAt: null; expiresAt: { gt: Date } } }): Promise<number>;
  create(args: { data: { cafeId: string; userId: string; tokenHash: string; expiresAt: Date; mfaVerifiedAt: Date | null } }): Promise<unknown>;
}
interface Transaction {
  $queryRaw<T>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T>;
  session: SessionDelegate;
}
export interface StaffPrismaStore {
  user: { findUnique(args: { where: { cafeId_email: { cafeId: string; email: string } }; select: { id: true; cafeId: true; email: true; passwordHash: true; role: true; active: true; mfaEnabled: true } }): Promise<UserLookup | null> };
  session: {
    findFirst(args: { where: { cafeId: string; tokenHash: string }; select: { cafeId: true; userId: true; tokenHash: true; expiresAt: true; revokedAt: true; mfaVerifiedAt: true; user: { select: { id: true; cafeId: true; role: true; active: true; mfaEnabled: true } } } }): Promise<SessionRecord | null>;
    updateMany(args: { where: { cafeId: string; tokenHash: string; revokedAt: null }; data: { revokedAt: Date } }): Promise<unknown>;
  };
  $transaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T>;
}

/**
 * Database operations only. Production use also requires real limiter, MFA,
 * credential verification, secure transport, audited configuration and tests.
 * All session writers MUST take the same user-row lock before checking the cap.
 */
export function createStaffRepository(db: StaffPrismaStore): Pick<LoginDependencies, 'findUser' | 'createSessionIfAllowed'> & SessionDependencies {
  return {
    findUser(cafeId, normalizedEmail) {
      return db.user.findUnique({ where: { cafeId_email: { cafeId, email: normalizedEmail } }, select: { id:true, cafeId:true, email:true, passwordHash:true, role:true, active:true, mfaEnabled:true } });
    },
    async createSessionIfAllowed(input: NewSession, maxSessions: number) {
      if (!Number.isSafeInteger(maxSessions) || maxSessions < 1 || maxSessions > 100) return false;
      return db.$transaction(async (tx) => {
        // Values are Prisma-bound parameters, not interpolated SQL.
        const rows = await tx.$queryRaw<LockedUser[]>`SELECT id, cafe_id, password_hash, role::text AS role, active, mfa_enabled FROM users WHERE id = ${input.userId}::uuid AND cafe_id = ${input.cafeId}::uuid FOR UPDATE`;
        const user = rows[0];
        if (rows.length !== 1 || !user || user.active !== true || user.password_hash !== input.verifiedPasswordHash || user.role !== input.verifiedRole) return false;
        if (user.role === 'admin' && (user.mfa_enabled !== true || !(input.mfaVerifiedAt instanceof Date) || !Number.isFinite(input.mfaVerifiedAt.getTime()))) return false;
        const now = new Date();
        const count = await tx.session.count({ where: { cafeId: input.cafeId, userId: input.userId, revokedAt: null, expiresAt: { gt: now } } });
        if (count >= maxSessions) return false;
        await tx.session.create({ data: { cafeId: input.cafeId, userId: input.userId, tokenHash: input.tokenHash, expiresAt: input.expiresAt, mfaVerifiedAt: input.mfaVerifiedAt } });
        return true;
      });
    },
    findSession(cafeId, tokenHash) {
      return db.session.findFirst({ where: { cafeId, tokenHash }, select: { cafeId:true, userId:true, tokenHash:true, expiresAt:true, revokedAt:true, mfaVerifiedAt:true, user: { select: { id:true, cafeId:true, role:true, active:true, mfaEnabled:true } } } });
    },
    async revokeSession(cafeId, tokenHash) {
      await db.session.updateMany({ where: { cafeId, tokenHash, revokedAt:null }, data: { revokedAt:new Date() } });
    },
  };
}
