import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../src/auth/passwords.ts';

// Independently generated with Python cryptography's Argon2id implementation.
const vector = '$argon2id$v=19$m=19456,t=2,p=1$AAECAwQFBgcICQoLDA0ODw$VTKvIPPTY2NWszFdyvn8uzUm8IOJTbSkl4iv9GR0BlY';

test('verifies an independent Argon2id PHC vector',async()=>{
  assert.equal(await verifyPassword(vector,'Test only password 123'),true);
  assert.equal(await verifyPassword(vector,'wrong password'),false);
});
test('hash and verify work; wrong passwords fail',async()=>{
  const value=await hashPassword('test-password-123');
  assert.match(value,/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  assert.equal(await verifyPassword(value,'test-password-123'),true);
  assert.equal(await verifyPassword(value,'not-the-password'),false);
});
test('salts are random so the same password gives different hashes',async()=>{
  const first=await hashPassword('same-password');
  const second=await hashPassword('same-password');
  assert.notEqual(first,second);
  assert.equal(await verifyPassword(first,'same-password'),true);
  assert.equal(await verifyPassword(second,'same-password'),true);
});
test('supports valid Unicode without silent normalization',async()=>{
  const encoded=await hashPassword('كلمة سر اختبار');
  assert.equal(await verifyPassword(encoded,'كلمة سر اختبار'),true);
  assert.equal(await verifyPassword(encoded,'كلمة سر مختلفة'),false);
});
test('rejects invalid encodings and unapproved expensive parameters',async()=>{
  for(const value of ['',vector.replace('m=19456','m=999999999'),vector.replace('argon2id','argon2i'),vector+'=',vector.replace('v=19','v=16'),vector.replace('AAECAwQFBgcICQoLDA0ODw','AAECAwQFBgcICQoLDA0ODx')]) {
    assert.equal(await verifyPassword(value,'Test only password 123'),false);
  }
});
test('rejects empty, excessively long, and malformed Unicode passwords',async()=>{
  await assert.rejects(hashPassword(''));
  await assert.rejects(hashPassword('x'.repeat(1025)));
  await assert.rejects(hashPassword('\ud800'));
  assert.equal(await verifyPassword(vector,''),false);
  assert.equal(await verifyPassword(vector,'x'.repeat(1025)),false);
  assert.equal(await verifyPassword(vector,'\ud800'),false);
});
