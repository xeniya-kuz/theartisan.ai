// eslint-disable-next-line @typescript-eslint/no-var-requires,@typescript-eslint/no-require-imports
const BetterSqlite3 = require("better-sqlite3") as any;

declare global {
  // eslint-disable-next-line no-var
  var __cpgDb: any | undefined;
}

function getDbPath(): string {
  const p = process.env.CPG_DB_PATH;
  if (!p) {
    throw new Error(
      "Missing CPG_DB_PATH env var. Mount your SQLite DB and set CPG_DB_PATH=/path/to/cpg.sqlite",
    );
  }
  return p;
}

export function getDb(): any {
  if (globalThis.__cpgDb) return globalThis.__cpgDb;

  const db = new BetterSqlite3(getDbPath(), {
    readonly: true,
    fileMustExist: true,
  });

  // SQLite tuning for read-heavy workloads.
  // NOTE: DB is mounted read-only in Docker, so avoid WAL/journal changes.
  db.pragma("query_only = ON");
  db.pragma("temp_store = MEMORY");
  db.pragma("cache_size = -20000"); // ~20MB

  globalThis.__cpgDb = db;
  return db;
}

