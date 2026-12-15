import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import type { Env } from '../../src/types/env';

class MockD1PreparedStatement {
  private params: unknown[] = [];

  constructor(private readonly db: Database.Database, private readonly sql: string) {}

  bind(...values: unknown[]): MockD1PreparedStatement {
    this.params = values;
    return this;
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const stmt = this.db.prepare(this.sql);
    const row = stmt.get(...this.params) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (colName) return (row[colName] as T) ?? null;
    return row as T;
  }

  async all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }> {
    const stmt = this.db.prepare(this.sql);
    const results = stmt.all(...this.params) as T[];
    return { results, success: true };
  }

  async run(): Promise<{ success: boolean; meta: { changes: number } }> {
    const stmt = this.db.prepare(this.sql);
    const info = stmt.run(...this.params);
    return { success: true, meta: { changes: info.changes } };
  }

  executeSync() {
    const stmt = this.db.prepare(this.sql);
    const info = stmt.run(...this.params);
    return { success: true, meta: { changes: info.changes } };
  }
}

class MockD1Database {
  constructor(public readonly sqlite: Database.Database) {}

  prepare(sql: string): MockD1PreparedStatement {
    return new MockD1PreparedStatement(this.sqlite, sql);
  }

  async batch(statements: MockD1PreparedStatement[]): Promise<unknown[]> {
    const tx = this.sqlite.transaction((stmts: MockD1PreparedStatement[]) => {
      return stmts.map((s) => s.executeSync());
    });
    return tx(statements);
  }
}

class MockR2Bucket {
  private objects = new Map<string, { body: Uint8Array; httpMetadata?: { contentType?: string } }>();

  async put(
    key: string,
    value: ArrayBuffer | Uint8Array | string,
    options?: { httpMetadata?: { contentType?: string } }
  ) {
    const bytes =
      typeof value === 'string'
        ? new TextEncoder().encode(value)
        : value instanceof Uint8Array
        ? value
        : new Uint8Array(value);
    this.objects.set(key, { body: bytes, httpMetadata: options?.httpMetadata });
    return { key };
  }

  async get(key: string) {
    const obj = this.objects.get(key);
    if (!obj) return null;
    return {
      key,
      body: obj.body,
      httpMetadata: obj.httpMetadata,
    };
  }

  async delete(key: string) {
    this.objects.delete(key);
  }
}

export function createTestEnv(): { env: Env; sqlite: Database.Database; r2: MockR2Bucket } {
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');

  const migrationsDir = path.resolve(__dirname, '../../migrations');
  const files = ['0001_initial.sql', '0002_indexes.sql', '0003_additional_features.sql'];
  for (const f of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, f), 'utf-8');
    sqlite.exec(sql);
  }

  const d1 = new MockD1Database(sqlite) as unknown as D1Database;
  const r2 = new MockR2Bucket();

  const env: Env = {
    DB: d1,
    PHOTOS: r2 as unknown as R2Bucket,
    SESSION_SIGNING_SECRET: 'test-session-signing-secret-32-bytes-minimum',
    ENCRYPTION_MASTER_KEY: 'test-encryption-master-key-32-bytes-minimum',
    ALLOWED_ORIGINS: 'http://localhost:8080',
    ENVIRONMENT: 'test',
  };

  return { env, sqlite, r2 };
}
