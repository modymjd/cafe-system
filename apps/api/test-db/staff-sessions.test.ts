import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../../packages/db/generated/client/client.ts';
import { createStaffRepository, type StaffPrismaStore } from '../src/auth/prisma-repository.ts';
import { login, logout, resolveSession } from '../src/auth/session-service.ts';
import { hashPassword, verifyPassword } from '../src/auth/passwords.ts';

test('PostgreSQL: login, atomic session cap, resolution and logout', async () => {
  if (process.env.NODE_ENV === 'production') throw new Error('Integration test cannot run in production');
  process.loadEnvFile('.env');
  const {POSTGRES_USER:user, POSTGRES_PASSWORD:password, POSTGRES_DB:db} = process.env;
  if (user !== 'cafe_dev' || db !== 'cafe_dev' || !password || password === 'CHANGE_ME_LOCAL_DEVELOPMENT_ONLY') throw new Error('Expected local disposable cafe_dev credentials');
  // Deliberately fixed to the local development host and port; never read an arbitrary DATABASE_URL.
  const connectionString = `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@127.0.0.1:5433/${encodeURIComponent(db)}?schema=public`;
  const prisma = new PrismaClient({ adapter:new PrismaPg({connectionString}) });
  const cafeId=randomUUID(),userId=randomUUID(), cafeName='integration-test-'+cafeId;
  const email=`test-${userId}@example.invalid`, testPassword=randomBytes(24).toString('hex');
  let cafeCreated=false, userCreated=false;
  try {
    await prisma.cafe.create({data:{id:cafeId,name:cafeName}});cafeCreated=true;
    await prisma.user.create({data:{id:userId,cafeId,email,displayName:'Integration test',passwordHash:await hashPassword(testPassword),role:'cashier'}});userCreated=true;
    const repository=createStaffRepository(prisma as unknown as StaffPrismaStore);
    const deps={...repository, dummyPasswordHash:await hashPassword(randomBytes(24).toString('hex')), reserveLoginAttempt:async()=>true, verifyPassword, verifyAdminMfa:async()=>false};
    const credentials={cafeId,email,password:testPassword}, settings={sessionTtlMs:60000,maxSessions:1};
    // Both operations finish before cleanup, even if either one throws.
    const attempts=await Promise.allSettled([login(credentials,deps,settings),login(credentials,deps,settings)]);
    assert.ok(attempts.every(result=>result.status==='fulfilled'),'Concurrent login unexpectedly failed');
    const successes=attempts.flatMap(result=>result.status==='fulfilled'&&result.value?[result.value]:[]);
    assert.equal(successes.length,1,'Exactly one concurrent session must be created');
    assert.equal(await prisma.session.count({where:{cafeId,userId,revokedAt:null}}),1);
    assert.equal((await resolveSession(cafeId,successes[0].token,repository))?.userId,userId);
    await logout(cafeId,successes[0].token,repository);
    assert.equal(await resolveSession(cafeId,successes[0].token,repository),null);
  } finally {
    try {
      // Delete only rows created by this test, never truncate or delete unrelated data.
      if (userCreated) { await prisma.session.deleteMany({where:{cafeId,userId}}); await prisma.user.deleteMany({where:{id:userId,cafeId}}); }
      if (cafeCreated) await prisma.cafe.deleteMany({where:{id:cafeId,name:cafeName}});
    } finally { await prisma.$disconnect(); }
  }
});
