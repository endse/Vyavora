import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

const MIGRATIONS_DIR = path.resolve(__dirname, '../../drizzle');

export async function runMigrations(connectionUrl: string): Promise<string[]> {
  const client = new Client({ connectionString: connectionUrl });
  await client.connect();

  const applied: string[] = [];
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith('.sql'))
      .sort((a, b) => a.localeCompare(b));

    const existing = await client.query<{ filename: string }>(
      'SELECT filename FROM schema_migrations',
    );
    const appliedSet = new Set(existing.rows.map((r) => r.filename));

    for (const file of files) {
      if (appliedSet.has(file)) {
        continue;
      }

      const fullPath = path.join(MIGRATIONS_DIR, file);
      const sqlContent = fs.readFileSync(fullPath, 'utf8');

      await client.query('BEGIN');
      try {
        await client.query(sqlContent);
        await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
        await client.query('COMMIT');
        applied.push(file);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }
  } finally {
    await client.end();
  }

  return applied;
}

async function main(): Promise<void> {
  const targets = [
    process.env['DATABASE_MIGRATION_URL'],
    process.env['DATABASE_TEST_MIGRATION_URL'],
  ].filter((u): u is string => Boolean(u && u.trim().length > 0));

  if (targets.length === 0) {
    throw new Error('DATABASE_MIGRATION_URL is not set');
  }

  const uniqueTargets = Array.from(new Set(targets));
  for (const url of uniqueTargets) {
    const dbName = new URL(url).pathname.replace(/^\//, '');
    const applied = await runMigrations(url);
    console.log(
      `[db:migrate] ${dbName}: ${applied.length > 0 ? `applied ${applied.join(', ')}` : 'already up to date'}`,
    );
  }
}

if (require.main === module) {
  main().catch((err: unknown) => {
    console.error('[db:migrate] failed:', err);
    process.exit(1);
  });
}
