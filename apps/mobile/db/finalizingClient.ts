import type {
  SQLiteBindParams,
  SQLiteDatabase,
  SQLiteExecuteSyncResult,
  SQLiteStatement,
} from 'expo-sqlite';

/**
 * A client for drizzle whose statements do not outlive their query: each
 * execution prepares its statement, reads every row and finalizes it, as
 * expo-sqlite's own `runSync` and `getAllSync` do.
 *
 * drizzle's expo driver never finalizes one. `sqlite3_close()` refuses such a
 * connection, and each statement keeps 5 to 32 KB of native memory (measured
 * on this schema), which a restore of a large shop multiplies by every row it
 * downloads. With this client nothing is left open, so the connection can be
 * closed without expo-sqlite's walk over every statement (client.ts says why
 * the restore needs that).
 *
 * It answers only what drizzle asks for. recovery-connection.sqlite.test.ts
 * reads drizzle's own source, so an upgrade that asks for more turns red there.
 */
export function finalizingClient(connection: SQLiteDatabase): SQLiteDatabase {
  const client = {
    prepareSync: (source: string) => ({
      executeSync: (params: SQLiteBindParams) =>
        runOnce(connection, source, (statement) => statement.executeSync(params)),
      executeForRawResultSync: (params: SQLiteBindParams) =>
        runOnce(connection, source, (statement) => statement.executeForRawResultSync(params)),
    }),
  };
  return client as unknown as SQLiteDatabase;
}

function runOnce(
  connection: SQLiteDatabase,
  source: string,
  execute: (statement: SQLiteStatement) => SQLiteExecuteSyncResult<unknown>,
) {
  const statement = connection.prepareSync(source);
  let answer: ReturnType<typeof readAll>;
  try {
    answer = readAll(execute(statement));
  } catch (error) {
    try {
      statement.finalizeSync();
    } catch {
      // SQLite answers a finalize with the error of the execution before it.
      // The first error is the one to report; the statement is gone either way.
    }
    throw error;
  }
  statement.finalizeSync();
  return answer;
}

/** Reads the rows while the statement still exists; drizzle asks for them afterwards. */
function readAll(result: SQLiteExecuteSyncResult<unknown>) {
  const rows = result.getAllSync();
  return {
    changes: result.changes,
    lastInsertRowId: result.lastInsertRowId,
    getAllSync: () => rows,
    getFirstSync: () => rows[0] ?? null,
  };
}
