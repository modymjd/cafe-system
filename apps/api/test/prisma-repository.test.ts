import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStaffRepository, type StaffPrismaStore } from '../src/auth/prisma-repository.ts';
import type { NewSession } from '../src/auth/session-service.ts';

function fixture() {
  const row = {id:'user-1',cafe_id:'cafe-1',password_hash:'old-hash',role:'cashier',active:true,mfa_enabled:false};
  let sessionCount=0;
  let capturedCreate: unknown = null, capturedQuery: string = '', capturedArgs: unknown[] = [], capturedRevoke: unknown = null;
  let chain=Promise.resolve();
  const tx = {
    $queryRaw: async <T>(parts:TemplateStringsArray,...args:unknown[]):Promise<T> => {capturedQuery=parts.join('?');capturedArgs=args;return [row] as T;},
    session: {
      count: async () => sessionCount,
      create: async (args:unknown) => {capturedCreate=args;sessionCount++;return {};},
    },
  };
  const db: StaffPrismaStore = {
    user:{findUnique:async()=>null},
    session:{findFirst:async()=>null,updateMany:async(args)=>{capturedRevoke=args;return {}; }},
    $transaction: async <T>(fn:(value:typeof tx)=>Promise<T>):Promise<T> => {
      // Fake serializes transactions. This does not substitute for real PostgreSQL concurrency tests.
      const prior=chain;let release!:()=>void;chain=new Promise<void>(resolve=>{release=resolve;});await prior;try{return await fn(tx);}finally{release();}
    },
  };
  return { row, repo:createStaffRepository(db), get created(){return capturedCreate;}, get query(){return capturedQuery;},get args(){return capturedArgs;},get revoked(){return capturedRevoke;},set count(value:number){sessionCount=value;} };
}
const input:NewSession={cafeId:'cafe-1',userId:'user-1',tokenHash:'hash',expiresAt:new Date(Date.now()+60000),mfaVerifiedAt:null,verifiedPasswordHash:'old-hash',verifiedRole:'cashier'};

test('locks user row using parameters and saves no verification hash',async()=>{
  const f=fixture();assert.equal(await f.repo.createSessionIfAllowed(input,2),true);
  assert.match(f.query,/FOR UPDATE/);assert.deepEqual(f.args,['user-1','cafe-1']);
  const data=(f.created as {data:Record<string,unknown>}).data;assert.equal(data.tokenHash,'hash');assert.equal('verifiedPasswordHash' in data,false);
});
test('rejects when existing active sessions reach cap',async()=>{const f=fixture();f.count=2;assert.equal(await f.repo.createSessionIfAllowed(input,2),false);assert.equal(f.created,null);});
test('rechecks account status, password and role after verification',async()=>{
  const f=fixture();f.row.active=false;assert.equal(await f.repo.createSessionIfAllowed(input,2),false);
  f.row.active=true;f.row.password_hash='new-hash';assert.equal(await f.repo.createSessionIfAllowed(input,2),false);
  f.row.password_hash='old-hash';f.row.role='admin';assert.equal(await f.repo.createSessionIfAllowed(input,2),false);
});
test('admin session requires MFA and current enabled setting',async()=>{
  const f=fixture();f.row.role='admin';const admin={...input,verifiedRole:'admin' as const,mfaVerifiedAt:new Date()};
  assert.equal(await f.repo.createSessionIfAllowed(admin,2),false);f.row.mfa_enabled=true;
  assert.equal(await f.repo.createSessionIfAllowed({...admin,mfaVerifiedAt:null},2),false);
  assert.equal(await f.repo.createSessionIfAllowed(admin,2),true);
});
test('serialized fake transactions allow only one session at cap',async()=>{
  const f=fixture();const result=await Promise.all([f.repo.createSessionIfAllowed(input,1),f.repo.createSessionIfAllowed({...input,tokenHash:'hash2'},1)]);
  assert.deepEqual(result,[true,false]);
});
test('logout update is scoped to cafe, hash and non-revoked sessions',async()=>{
  const f=fixture();await f.repo.revokeSession('cafe-1','hash');const args=f.revoked as {where:Record<string,unknown>,data:{revokedAt:Date}};
  assert.deepEqual(args.where,{cafeId:'cafe-1',tokenHash:'hash',revokedAt:null});assert.ok(args.data.revokedAt instanceof Date);
});
test('rejects invalid caps before starting a transaction',async()=>{const f=fixture();assert.equal(await f.repo.createSessionIfAllowed(input,0),false);assert.equal(f.query,'');});
