import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasPermission, PERMISSIONS, type AuthenticatedActor } from '../src/auth/permissions.ts';

const actor = (overrides: Partial<AuthenticatedActor> = {}): AuthenticatedActor => ({
  userId: 'u1', cafeId: 'cafe1', role: 'cashier', active: true, mfaVerified: false, ...overrides,
});

test('admin with verified MFA can use every known permission within own cafe', () => {
  const admin = actor({ role: 'admin', mfaVerified: true });
  for (const permission of PERMISSIONS) assert.equal(hasPermission(admin, 'cafe1', permission), true, permission);
});
test('admin must have verified MFA for the session', () => {
  assert.equal(hasPermission(actor({ role:'admin', mfaVerified:false }), 'cafe1', 'users.manage'), false);
  assert.equal(hasPermission(actor({ role:'admin', mfaVerified:1 as never }), 'cafe1', 'orders.view'), false);
});
test('cashier can use explicitly granted permissions', () => {
  for (const permission of ['orders.view','orders.create_manual','orders.accept','orders.reject','orders.transition','payments.collect_cash','menu.set_availability','receipts.print']) {
    assert.equal(hasPermission(actor(), 'cafe1', permission), true, permission);
  }
});
test('cashier cannot manage admin-only resources', () => {
  for (const permission of ['users.manage','settings.manage','refunds.manage','audit.view','menu.manage','reports.view','reports.export','tables.manage']) {
    assert.equal(hasPermission(actor(), 'cafe1', permission), false, permission);
  }
});
test('waiter receives no permission until waiter workflow is approved', () => {
  for (const permission of PERMISSIONS) assert.equal(hasPermission(actor({role:'waiter'}), 'cafe1', permission), false, permission);
});
test('rejects unknown permissions and roles', () => {
  assert.equal(hasPermission(actor({role:'admin', mfaVerified:true}), 'cafe1', 'users.delete_forever'), false);
  assert.equal(hasPermission(actor({role:'owner' as never}), 'cafe1', 'orders.view'), false);
  assert.equal(hasPermission(actor(), 'cafe1', '__proto__'), false);
  assert.equal(hasPermission(actor(), 'cafe1', null), false);
});
test('rejects suspended, missing and malformed actors', () => {
  assert.equal(hasPermission(null, 'cafe1', 'orders.view'), false);
  assert.equal(hasPermission(undefined, 'cafe1', 'orders.view'), false);
  assert.equal(hasPermission(actor({active:false}), 'cafe1', 'orders.view'), false);
  assert.equal(hasPermission(actor({active:1 as never}), 'cafe1', 'orders.view'), false);
  assert.equal(hasPermission(actor({userId:''}), 'cafe1', 'orders.view'), false);
  assert.equal(hasPermission(actor({cafeId:' '}), ' ', 'orders.view'), false);
});
test('rejects access across cafes even for admins', () => {
  assert.equal(hasPermission(actor({role:'admin',mfaVerified:true}), 'another-cafe', 'users.manage'), false);
  assert.equal(hasPermission(actor(), null, 'orders.view'), false);
  assert.equal(hasPermission(actor(), '', 'orders.view'), false);
});
