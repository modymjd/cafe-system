/** Money is integer piasters; rates are integer basis points (10000 = 100%). */
export interface ExclusiveBillInput {
  subtotalPiasters: number;
  serviceBasisPoints: number;
  taxBasisPoints: number;
  orderType: 'dine_in' | 'takeaway';
}
export interface Bill {
  subtotalPiasters: number;
  servicePiasters: number;
  taxPiasters: number;
  totalPiasters: number;
}

function assertWholeNonnegative(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a nonnegative safe integer`);
  }
}
function safeNumber(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Bill exceeds safe integer range');
  return Number(value);
}
/** Round each charge to the nearest piaster, half up. Accountant approval required. */
function rateAmount(amount: bigint, basisPoints: number): bigint {
  return (amount * BigInt(basisPoints) + 5000n) / 10000n;
}
/** Provisional formula for prices EXCLUDING service and tax; not for inclusive prices. */
export function calculateExclusiveBill(input: ExclusiveBillInput): Bill {
  const { subtotalPiasters, serviceBasisPoints, taxBasisPoints, orderType } = input;
  assertWholeNonnegative(subtotalPiasters, 'subtotalPiasters');
  assertWholeNonnegative(serviceBasisPoints, 'serviceBasisPoints');
  assertWholeNonnegative(taxBasisPoints, 'taxBasisPoints');
  if (serviceBasisPoints > 10000 || taxBasisPoints > 10000) throw new RangeError('Rates cannot exceed 100%');
  if (orderType !== 'dine_in' && orderType !== 'takeaway') throw new TypeError('Unsupported order type');
  const subtotal = BigInt(subtotalPiasters);
  const service = orderType === 'dine_in' ? rateAmount(subtotal, serviceBasisPoints) : 0n;
  const tax = rateAmount(subtotal + service, taxBasisPoints);
  return { subtotalPiasters, servicePiasters: safeNumber(service), taxPiasters: safeNumber(tax), totalPiasters: safeNumber(subtotal + service + tax) };
}
