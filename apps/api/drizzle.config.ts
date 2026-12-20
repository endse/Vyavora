import path from 'node:path';
import dotenv from 'dotenv';
import { defineConfig } from 'drizzle-kit';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const migrationUrl =
  process.env['DATABASE_MIGRATION_URL'] ??
  'postgresql://vyavora_migrator:vyavora_migrator_dev_pass@localhost:5432/vyavora';

export default defineConfig({
  schema: './src/database/schema/index.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: migrationUrl,
  },
  strict: true,
  verbose: true,
});
