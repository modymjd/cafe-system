import { loadEnvFile } from 'node:process';
import { defineConfig } from 'prisma/config';

// Deliberately restricted to a disposable database bound to localhost.
// A production configuration must be designed separately before deployment.
if (process.env.NODE_ENV === 'production') throw new Error('This Prisma config is for local development only.');
try { loadEnvFile('.env'); } catch { throw new Error('Create the local .env file first; see README.md.'); }
const user = process.env.POSTGRES_USER;
const password = process.env.POSTGRES_PASSWORD;
const db = process.env.POSTGRES_DB;
if (!user || !password || !db || password === 'CHANGE_ME_LOCAL_DEVELOPMENT_ONLY') {
  throw new Error('Set POSTGRES_USER, POSTGRES_DB, and a non-placeholder POSTGRES_PASSWORD in .env.');
}
const url = `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@127.0.0.1:5433/${encodeURIComponent(db)}?schema=public`;
export default defineConfig({
  schema: 'packages/db/prisma/schema.prisma',
  migrations: { path: 'packages/db/prisma/migrations' },
  datasource: { url },
});
