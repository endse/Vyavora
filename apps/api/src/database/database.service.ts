import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import type { SQL } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type QueryResult, type QueryResultRow } from 'pg';
import * as schema from './schema';

export type DbSchema = typeof schema;
export type DbClient = NodePgDatabase<DbSchema>;
export type DbTransaction = Parameters<Parameters<DbClient['transaction']>[0]>[0];

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly pool: Pool;
  public readonly db: DbClient;

  constructor() {
    const connectionString =
      process.env['DATABASE_URL'] ??
      'postgresql://vyavora_app:vyavora_app_dev_pass@localhost:5432/vyavora';

    this.pool = new Pool({
      connectionString,
      max: Number(process.env['DB_POOL_MAX'] ?? 15),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });

    // Without these, one lost connection (say, the database restarts) would stop the whole server.
    // The request using it fails; the pool opens a new connection for the next one.
    const lost = (error: Error) => this.logger.warn(`Database connection lost: ${error.message}`);
    this.pool.on('error', lost);
    this.pool.on('connect', (client) => client.on('error', lost));

    this.db = drizzle(this.pool, { schema });
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  /**
   * Executes callback inside a transaction with transaction-local tenant context
   * (`app.current_business_id`) enforced by PostgreSQL FORCE ROW LEVEL SECURITY.
   */
  async withTenant<T>(businessId: string, fn: (tx: DbTransaction) => Promise<T>): Promise<T> {
    if (!UUID_REGEX.test(businessId)) {
      throw new Error(`Invalid businessId UUID for tenant context: ${businessId}`);
    }

    return this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.current_business_id', ${businessId}, true)`);
      return fn(tx);
    });
  }

  /**
   * Executes callback inside a transaction without setting a tenant GUC.
   * Only global tables (users, permissions, sessions) or scoped SECURITY DEFINER
   * functions are accessible under vyavora_app.
   */
  async withSystemTx<T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => fn(tx));
  }

  async queryRaw<T extends QueryResultRow = Record<string, unknown>>(
    query: SQL,
  ): Promise<QueryResult<T>> {
    return this.db.execute(query) as unknown as Promise<QueryResult<T>>;
  }

  async ping(): Promise<boolean> {
    try {
      const result = await this.pool.query<{ ok: number }>('SELECT 1 AS ok');
      return result.rows[0]?.ok === 1;
    } catch {
      return false;
    }
  }
}
