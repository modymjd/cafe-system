import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { login, resolveSession, logout, type StaffRecord, type NewSession, type LoginDependencies, type SessionDependencies, type SessionRecord } from '../src/auth/session-service.ts';

function fixture(role: StaffRecord['role'] = 'cashier') {
  let user: StaffRecord | null = {id:'user-1',cafeId:'cafe-1',email:'staff@example.com',passwordHash:'argon2-test-hash',role,active:true,mfaEnabled:role==='admin'};
  let session: SessionRecord | null = null;
  let calls = { reserve:0, verify:0, mfa:0, insert:0, revoke:0, lookup:0 };
  let allowed = true, sessionAllowed = true, mfaOk = true;
  const deps: LoginDependencies = {
    dummyPasswordHash:'argon2-dummy',
    reserveLoginAttempt: async () => { calls.reserve++; return allowed; },
    findUser: async () => user,
    verifyPassword: async (hash, pass) => { calls.verify++; return hash==='argon2-test-hash' && pass==='correct'; },
    verifyAdminMfa: async () => { calls.mfa++; return mfaOk; },
    createSessionIfAllowed: async (data:NewSession) => { calls.insert++; if (!sessionAllowed || !user) return false; session={cafeId:data.cafeId,userId:data.userId,tokenHash:data.tokenHash,expiresAt:data.expiresAt,mfaVerifiedAt:data.mfaVerifiedAt,revokedAt:null,user}; return true; },
  };
  const sessionDeps: SessionDependencies = {
    findSession: async () => { calls.lookup++; return session; },
    revokeSession: async (cafeId, hash) => { calls.revoke++; if (session && session.cafeId===cafeId && session.tokenHash===hash) session.revokedAt=new Date(); },
  };
  return { deps,sessionDeps,calls, get session(){return session;}, set session(value){session=value;}, get user(){return user;}, set user(value){user=value;}, set allowed(value: boolean){allowed=value;}, set sessionAllowed(value: boolean){sessionAllowed=value;}, set mfaOk(value: boolean){mfaOk=value;} };
}
const input={cafeId:'cafe-1',email:'staff@example.com',password:'correct'};
const settings={sessionTtlMs:60_000,maxSessions:2};

test('login creates a random token but persists only its hash', async () => {
  const f=fixture();const a=await login(input,f.deps,settings);assert.ok(a);assert.match(a.token,/^[A-Za-z0-9_-]{43}$/);assert.equal(f.session?.tokenHash,createHash('sha256').update(a.token).digest('hex'));assert.notEqual(f.session?.tokenHash,a.token);
  const b=await login(input,f.deps,settings);assert.ok(b);assert.notEqual(a.token,b.token);
});
test('email lookup is normalized',async()=>{const f=fixture();const out=await login({...input,email:' Staff@Example.COM '},f.deps,settings);assert.ok(out);});
test('unknown user receives dummy password verification and no session',async()=>{const f=fixture();f.user=null;assert.equal(await login(input,f.deps,settings),null);assert.equal(f.calls.verify,1);assert.equal(f.calls.insert,0);});
test('invalid password and inactive account cannot create a session',async()=>{const f=fixture();assert.equal(await login({...input,password:'bad'},f.deps,settings),null);f.user!.active=false;assert.equal(await login(input,f.deps,settings),null);assert.equal(f.calls.insert,0);});
test('limiter rejection fails closed before lookup or session creation',async()=>{const f=fixture();f.allowed=false;assert.equal(await login(input,f.deps,settings),null);assert.equal(f.calls.verify,0);assert.equal(f.calls.insert,0);});
test('user from another cafe or invalid role is rejected',async()=>{const f=fixture();f.user!.cafeId='other';assert.equal(await login(input,f.deps,settings),null);f.user!.cafeId='cafe-1';f.user!.role='owner' as never;assert.equal(await login(input,f.deps,settings),null);});
test('admin cannot log in without enrolled and verified MFA',async()=>{const f=fixture('admin');assert.equal(await login(input,f.deps,settings),null);f.user!.mfaEnabled=false;assert.equal(await login({...input,mfaCode:'123456'},f.deps,settings),null);f.user!.mfaEnabled=true;f.mfaOk=false;assert.equal(await login({...input,mfaCode:'123456'},f.deps,settings),null);assert.equal(f.calls.insert,0);});
test('admin session is created only after MFA verification',async()=>{const f=fixture('admin');assert.ok(await login({...input,mfaCode:'123456'},f.deps,settings));assert.equal(f.calls.mfa,1);assert.ok(f.session?.mfaVerifiedAt instanceof Date);});
test('session device limit is enforced by atomic storage contract',async()=>{const f=fixture();f.sessionAllowed=false;assert.equal(await login(input,f.deps,settings),null);assert.equal(f.session,null);});
test('invalid auth configuration throws, input errors fail closed',async()=>{const f=fixture();await assert.rejects(login(input,f.deps,{...settings,maxSessions:0}));assert.equal(await login({...input,password:''},f.deps,settings),null);assert.equal(await login({...input,password:'a'.repeat(1025)},f.deps,settings),null);});
test('session resolves against the current user and cannot cross cafes',async()=>{const f=fixture();const out=await login(input,f.deps,settings);assert.ok(out);assert.equal((await resolveSession('cafe-1',out.token,f.sessionDeps))?.userId,'user-1');assert.equal(await resolveSession('cafe-2',out.token,f.sessionDeps),null);f.user!.active=false;assert.equal(await resolveSession('cafe-1',out.token,f.sessionDeps),null);});
test('expired or revoked sessions do not resolve',async()=>{const f=fixture();const out=await login(input,f.deps,settings);assert.ok(out);f.session!.expiresAt=new Date(Date.now()-1000);assert.equal(await resolveSession('cafe-1',out.token,f.sessionDeps),null);f.session!.expiresAt=new Date(Date.now()+60000);f.session!.revokedAt=new Date();assert.equal(await resolveSession('cafe-1',out.token,f.sessionDeps),null);});
test('admin sessions without MFA timestamp or with MFA disabled are rejected',async()=>{const f=fixture('admin');const out=await login({...input,mfaCode:'123456'},f.deps,settings);assert.ok(out);f.session!.mfaVerifiedAt=null;assert.equal(await resolveSession('cafe-1',out.token,f.sessionDeps),null);f.session!.mfaVerifiedAt=new Date();f.user!.mfaEnabled=false;assert.equal(await resolveSession('cafe-1',out.token,f.sessionDeps),null);});
test('logout revokes the matching hashed session; malformed tokens are ignored',async()=>{const f=fixture();const out=await login(input,f.deps,settings);assert.ok(out);await logout('cafe-1','bad',f.sessionDeps);assert.equal(f.calls.revoke,0);await logout('cafe-1',out.token,f.sessionDeps);assert.equal(f.calls.revoke,1);assert.equal(await resolveSession('cafe-1',out.token,f.sessionDeps),null);});
test('malformed bearer token is rejected without storage lookup',async()=>{const f=fixture();assert.equal(await resolveSession('cafe-1','bad',f.sessionDeps),null);assert.equal(f.calls.lookup,0);});
test('session lookup must return the matching token hash',async()=>{const f=fixture();const out=await login(input,f.deps,settings);assert.ok(out);f.session!.tokenHash='0'.repeat(64);assert.equal(await resolveSession('cafe-1',out.token,f.sessionDeps),null);});
