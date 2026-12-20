import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';
import { runMigrations } from './migrate';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

async function resetDatabase(connectionUrl: string): Promise<void> {
  const parsed = new URL(connectionUrl);
  const dbName = parsed.pathname.replace(/^\//, '');

  if (process.env['NODE_ENV'] === 'production') {
    throw new Error('Refusing to reset database in production');
  }
  if (!dbName.includes('vyavora')) {
    throw new Error(`Refusing to reset unexpected database: ${dbName}`);
  }

  const client = new Client({ connectionString: connectionUrl });
  await client.connect();
  try {
    await client.query(`
      DROP SCHEMA public CASCADE;
      CREATE SCHEMA public;
      GRANT USAGE ON SCHEMA public TO vyavora_app;
      ALTER DEFAULT PRIVILEGES FOR ROLE vyavora_migrator IN SCHEMA public
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vyavora_app;
      ALTER DEFAULT PRIVILEGES FOR ROLE vyavora_migrator IN SCHEMA public
        GRANT USAGE, SELECT ON SEQUENCES TO vyavora_app;
      ALTER DEFAULT PRIVILEGES FOR ROLE vyavora_migrator IN SCHEMA public
        GRANT EXECUTE ON FUNCTIONS TO vyavora_app;
    `);
  } finally {
    await client.end();
  }

  const applied = await runMigrations(connectionUrl);
  console.log(`[db:reset] ${dbName}: recreated schema and applied ${applied.join(', ')}`);
}

async function main(): Promise<void> {
  const url = process.env['DATABASE_TEST_MIGRATION_URL'] ?? process.env['DATABASE_MIGRATION_URL'];
  if (!url) {
    throw new Error('DATABASE_TEST_MIGRATION_URL or DATABASE_MIGRATION_URL is required');
  }
  await resetDatabase(url);
}

if (require.main === module) {
  main().catch((err: unknown) => {
    console.error('[db:reset] failed:', err);
    process.exit(1);
  });
}
