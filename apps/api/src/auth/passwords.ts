import * as nodeCrypto from 'node:crypto';
const { randomBytes, timingSafeEqual } = nodeCrypto;
// Node's Argon2 API was added in 24.7; define its interface for older Node type packages.
type Argon2Parameters = { message: Buffer; nonce: Buffer; parallelism: number; tagLength: number; memory: number; passes: number };
const nativeArgon2 = (nodeCrypto as unknown as { argon2?: (algorithm: 'argon2id', params: Argon2Parameters, callback: (error: Error | null, key: Buffer) => void) => void }).argon2;

// OWASP minimum profile; benchmark and review on the target host before production.
// Only this profile is currently accepted. Any future profile upgrade requires
// explicit backwards-compatible verification and rehash migration.
const MEMORY_KIB = 19_456;
const PASSES = 2;
const LANES = 1;
const SALT_BYTES = 16;
const HASH_BYTES = 32;
const PREFIX = '$argon2id$v=19$m=19456,t=2,p=1$';
const PHC = /^\$argon2id\$v=19\$m=19456,t=2,p=1\$([A-Za-z0-9+/]{22})\$([A-Za-z0-9+/]{43})$/;

function validPassword(value: unknown): value is string {
  return typeof value === 'string' && value.isWellFormed() && value.length > 0 && Buffer.byteLength(value, 'utf8') <= 1024;
}
function unpaddedBase64(value: Buffer): string {
  return value.toString('base64').replace(/=+$/, '');
}
function decodeCanonical(value: string, length: number): Buffer | null {
  const decoded = Buffer.from(value, 'base64');
  return decoded.length === length && unpaddedBase64(decoded) === value ? decoded : null;
}
function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (!nativeArgon2) { reject(new Error('Node.js 24.7 or later is required for Argon2id')); return; }
    nativeArgon2('argon2id', { message: Buffer.from(password, 'utf8'), nonce: salt, parallelism: LANES, tagLength: HASH_BYTES, memory: MEMORY_KIB, passes: PASSES }, (error, key) => {
      if (error) reject(error); else resolve(key);
    });
  });
}

/** Creates a salted, interoperable Argon2id PHC hash. Do not log inputs. */
export async function hashPassword(password: string): Promise<string> {
  if (!validPassword(password)) throw new TypeError('Invalid password input');
  const salt = randomBytes(SALT_BYTES);
  const hash = await derive(password, salt);
  return PREFIX + unpaddedBase64(salt) + '$' + unpaddedBase64(hash);
}

/** Strictly bounded profile avoids computing attacker-supplied expensive parameters. */
export async function verifyPassword(encoded: string, password: string): Promise<boolean> {
  if (typeof encoded !== 'string' || !validPassword(password)) return false;
  const match = PHC.exec(encoded);
  if (!match) return false;
  const salt = decodeCanonical(match[1], SALT_BYTES);
  const expected = decodeCanonical(match[2], HASH_BYTES);
  if (!salt || !expected) return false;
  const actual = await derive(password, salt);
  return timingSafeEqual(actual, expected);
}
