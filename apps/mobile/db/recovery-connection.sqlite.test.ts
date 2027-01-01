// The connection of "Restore from server", on Node's real SQLite.
//
// A restore used to end with the app dying at the close (DEV emulator,
// 2027-01-01): expo-sqlite first walks over all statements of the connection
// and finalizes them, also those FTS5 keeps for itself. The walk can only be
// switched off where nothing else leaves a statement open, and drizzle's expo
// driver never finalizes one. So two things are pinned here: no statement of
// drizzle outlives its query on that connection, and an ordinary start is
// opened as before.
import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/expo-sqlite/driver';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { SQLiteDatabase, SQLiteOpenOptions } from 'expo-sqlite';
import { beforeEach, describe, expect, test, vi } from 'vitest';

/** What expo-sqlite 57 does on Android, statement by statement. */
class PhoneStatement {
  private hasFailed = false;

  constructor(
    private readonly connection: PhoneConnection,
    private readonly statement: StatementSync,
    private readonly returnsRows: boolean,
  ) {}

  executeSync(params: SQLInputValue[] = []) {
    return this.execute(params, false);
  }

  executeForRawResultSync(params: SQLInputValue[] = []) {
    return this.execute(params, true);
  }

  /** sqlite3_finalize() answers with the error of a failed execution, and frees the statement all the same. */
  finalizeSync(): void {
    if (!this.connection.openStatements.delete(this)) {
      throw new Error('finalized twice');
    }
    if (this.hasFailed) {
      throw new Error('finalize repeats the failure');
    }
  }

  private assertOpen(): void {
    if (!this.connection.openStatements.has(this)) {
      throw new Error('read after finalize');
    }
  }

  private execute(params: SQLInputValue[], isRaw: boolean) {
    this.assertOpen();
    this.statement.setReturnArrays(isRaw);
    const written = this.returnsRows ? { changes: 0, lastInsertRowid: 0 } : this.write(params);
    const rows = () => {
      this.assertOpen();
      return this.returnsRows ? this.statement.all(...params) : [];
    };
    return {
      changes: Number(written.changes),
      lastInsertRowId: Number(written.lastInsertRowid),
      getAllSync: () => rows(),
      getFirstSync: () => rows()[0] ?? null,
    };
  }

  private write(params: SQLInputValue[]) {
    try {
      return this.statement.run(...params);
    } catch (error) {
      this.hasFailed = true;
      throw error;
    }
  }
}

class PhoneConnection {
  readonly openStatements = new Set<PhoneStatement>();
  readonly closes: string[] = [];
  private readonly database = new DatabaseSync(':memory:');

  constructor(
    readonly fileName = 'test.db',
    readonly options: SQLiteOpenOptions | undefined = undefined,
  ) {}

  execSync(source: string): void {
    this.database.exec(source);
  }

  getAllSync(source: string, params: Record<string, SQLInputValue> = {}): unknown[] {
    return this.database.prepare(source).all(params);
  }

  getFirstSync(source: string, params: Record<string, SQLInputValue> = {}): unknown {
    return this.database.prepare(source).get(params) ?? null;
  }

  prepareSync(source: string): PhoneStatement {
    const returnsRows = /^\s*(select|pragma|with)\b/i.test(source);
    const statement = new PhoneStatement(this, this.database.prepare(source), returnsRows);
    this.openStatements.add(statement);
    return statement;
  }

  closeSync(): void {
    if (this.options?.finalizeUnusedStatementsBeforeClosing !== false) {
      this.closes.push('walked over every statement');
      this.openStatements.clear();
    }
    if (this.openStatements.size > 0) {
      this.closes.push('refused');
      throw new Error('Error code 5: unable to close due to unfinalized statements');
    }
    this.database.close();
    this.closes.push('closed');
  }
}

const opened = vi.hoisted(() => ({ connections: [] as unknown[], calls: [] as unknown[][] }));

vi.mock('expo-sqlite', () => ({
  openDatabaseSync: (...call: [string, SQLiteOpenOptions | undefined]) => {
    opened.calls.push(call);
    const connection = new PhoneConnection(...call);
    opened.connections.push(connection);
    return connection;
  },
}));
vi.mock('expo-file-system', () => ({
  Directory: class {},
  File: class {},
  FileMode: {},
  Paths: { document: 'document' },
}));
// The package's index also carries a React hook; the driver is the real one.
vi.mock('drizzle-orm/expo-sqlite', () => import('drizzle-orm/expo-sqlite/driver'));
// vitest.config.ts puts a test database behind "./client". Here db/init.ts and
// the backfill it runs get the client that ships.
vi.mock('./client', () => import('./test/production-client-entry'));
vi.mock('./environmentBinding', () => ({
  ensureEnvironmentAllowed: vi.fn(async () => undefined),
  assertEnvironmentAllowed: vi.fn(),
}));
vi.mock('./encryptionMigration', () => ({
  prepareEncryptedDatabase: vi.fn(async () => ({
    keyHex: 'ab'.repeat(32),
    outcome: 'fresh',
    releasePlaintextBackup: false,
  })),
  releaseCompletedRecoveryArtifacts: vi.fn(),
  releaseVerifiedPlaintextBackup: vi.fn(),
}));

const { finalizingClient } = await import('./finalizingClient');

const KEY = 'ab'.repeat(32);
const things = sqliteTable('things', {
  id: integer('id').primaryKey(),
  name: text('name').notNull().unique(),
});
const CREATE_THINGS = 'CREATE TABLE things (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE)';

type ThingsDatabase = ReturnType<typeof drizzle<{ things: typeof things }>>;

/** One of each kind of call the app makes through drizzle, and what each answered. */
function everyKindOfQuery(db: ThingsDatabase): unknown[] {
  return [
    db.insert(things).values({ id: 1, name: 'Napa' }).run(),
    db.insert(things).values({ id: 2, name: 'Seclo' }).run(),
    db.select().from(things).all(),
    db.select().from(things).where(eq(things.id, 2)).get(),
    db.select().from(things).where(eq(things.id, 9)).get(),
    db.select({ name: things.name }).from(things).values(),
    db.update(things).set({ name: 'Napa Extra' }).where(eq(things.id, 1)).run(),
    db.transaction((tx) => {
      tx.delete(things).where(eq(things.id, 2)).run();
      return tx.transaction((inner) => inner.select().from(things).all());
    }),
    db.query.things.findFirst().sync(),
    db.all(sql`select count(*) as n from things`),
    db.get(sql`select name from things`),
    db.run(sql`delete from things`),
  ];
}

describe('no statement of drizzle outlives its query', () => {
  function connect() {
    const connection = new PhoneConnection('test.db', { finalizeUnusedStatementsBeforeClosing: false });
    connection.execSync(CREATE_THINGS);
    return connection;
  }
  const over = (client: unknown) => drizzle(client as SQLiteDatabase, { schema: { things } });

  test('drizzle by itself leaves every statement open, and the connection cannot be closed', () => {
    const connection = connect();
    everyKindOfQuery(over(connection));
    expect(connection.openStatements.size).toBeGreaterThanOrEqual(12);
    expect(() => connection.closeSync()).toThrow('unfinalized statements');
  });

  test('through finalizingClient nothing is open after the queries, and it closes', () => {
    const connection = connect();
    everyKindOfQuery(over(finalizingClient(connection as never)));
    expect(connection.openStatements.size).toBe(0);
    connection.closeSync();
    expect(connection.closes).toEqual(['closed']);
  });

  test('every query answers the same as without it', () => {
    const plain = everyKindOfQuery(over(connect()));
    expect(everyKindOfQuery(over(finalizingClient(connect() as never)))).toEqual(plain);
    expect(plain[2]).toEqual([{ id: 1, name: 'Napa' }, { id: 2, name: 'Seclo' }]);
  });

  test('a prepared query can be executed more than once', () => {
    const connection = connect();
    const db = over(finalizingClient(connection as never));
    db.insert(things).values([{ id: 1, name: 'Napa' }, { id: 2, name: 'Seclo' }]).run();
    const byId = db.select().from(things).where(eq(things.id, sql.placeholder('id'))).prepare();
    expect([byId.get({ id: 2 }), byId.get({ id: 1 })]).toEqual([{ id: 2, name: 'Seclo' }, { id: 1, name: 'Napa' }]);
    expect(connection.openStatements.size).toBe(0);
  });

  test('a failed execution keeps its own error and leaves nothing open', () => {
    const connection = connect();
    const db = over(finalizingClient(connection as never));
    db.insert(things).values({ id: 1, name: 'Napa' }).run();
    expect(() => db.insert(things).values({ id: 2, name: 'Napa' }).run()).toThrow('UNIQUE constraint failed: things.name');
    expect(connection.openStatements.size).toBe(0);
  });

  test('drizzle still asks a connection and a statement only for what finalizingClient answers', () => {
    // A call added by a drizzle upgrade would otherwise show first on the
    // phone of an owner who is restoring a shop.
    const session = readFileSync('apps/mobile/node_modules/drizzle-orm/expo-sqlite/session.js', 'utf8');
    const asked = (of: string) => [...new Set([...session.matchAll(new RegExp(`\\b${of}\\.(\\w+)`, 'g'))].map((match) => match[1]))].sort();
    expect(asked('client')).toEqual(['prepareSync']);
    expect(asked('stmt')).toEqual(['executeForRawResultSync', 'executeSync']);
  });
});

describe('the connection of a restore and the one of an ordinary start', () => {
  beforeEach(() => {
    vi.resetModules();
    opened.connections.length = 0;
    opened.calls.length = 0;
  });

  test('a restore gets a connection of its own without the walk, and closes it once with nothing open', async () => {
    const init = await import('./test/production-init-entry');
    const client = await import('./test/production-client-entry');

    // Every migration, the search-key backfill, and a medicine that the FTS5
    // triggers put into the search index.
    await init.initializeRecoveryDatabase('muthoy.restore.db', KEY);
    client.db.run(sql`insert into shops (id, owner_id, name, phone) values ('shop-1', 'owner-1', 'Shop', '01700000000')`);
    client.db.run(sql`insert into medicines (id, shop_id, name) values ('med-1', 'shop-1', 'Napa')`);
    expect(client.db.all(sql`select name from medicines_fts where medicines_fts match 'napa'`)).toHaveLength(1);
    init.closeDatabaseInitializationForRecovery();

    expect(opened.calls).toEqual([
      ['muthoy.restore.db', { useNewConnection: true, finalizeUnusedStatementsBeforeClosing: false }],
    ]);
    expect((opened.connections[0] as PhoneConnection).closes).toEqual(['closed']);
  }, 30_000);

  test('an ordinary start opens the database with the defaults and gives drizzle the connection itself', async () => {
    const client = await import('./test/production-client-entry');

    await client.ensureDatabaseReady();

    expect(opened.calls.map(([fileName, options]) => [fileName, options])).toEqual([['muthoy.db', undefined]]);
    const { $client } = client.db as unknown as { $client: unknown };
    expect($client).toBe(opened.connections[0]);
  });
});
