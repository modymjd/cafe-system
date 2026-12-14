import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateExclusiveBill } from '../src/billing.ts';

test('matches the specified dine-in example in piasters', () => {
  assert.deepEqual(calculateExclusiveBill({subtotalPiasters: 18500, serviceBasisPoints: 1200, taxBasisPoints: 1400, orderType: 'dine_in'}), {subtotalPiasters:18500, servicePiasters:2220, taxPiasters:2901, totalPiasters:23621});
});
test('takeaway does not charge service', () => {
  assert.deepEqual(calculateExclusiveBill({subtotalPiasters:10000, serviceBasisPoints:1200, taxBasisPoints:1400, orderType:'takeaway'}), {subtotalPiasters:10000, servicePiasters:0, taxPiasters:1400, totalPiasters:11400});
});
test('rounds a half piaster up', () => {
  const b = calculateExclusiveBill({subtotalPiasters:5, serviceBasisPoints:1000, taxBasisPoints:0, orderType:'dine_in'});
  assert.equal(b.servicePiasters, 1);
});
test('rejects fractions, negative values and invalid rates', () => {
  const base = {subtotalPiasters:100, serviceBasisPoints:1200, taxBasisPoints:1400, orderType:'dine_in' as const};
  for (const patch of [{subtotalPiasters:1.5}, {subtotalPiasters:-1}, {taxBasisPoints:10001}, {serviceBasisPoints:NaN}, {subtotalPiasters:Number.MAX_SAFE_INTEGER+1}]) assert.throws(() => calculateExclusiveBill({...base, ...patch}));
});
test('rejects invalid order type even at runtime', () => {
  assert.throws(() => calculateExclusiveBill({subtotalPiasters:100, serviceBasisPoints:0, taxBasisPoints:0, orderType:'invalid' as never}));
});
test('rejects integer overflow of final total', () => {
  assert.throws(() => calculateExclusiveBill({subtotalPiasters:Number.MAX_SAFE_INTEGER, serviceBasisPoints:10000, taxBasisPoints:10000, orderType:'dine_in'}));
});
