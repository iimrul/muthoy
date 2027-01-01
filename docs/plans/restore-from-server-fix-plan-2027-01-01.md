# "Restore from server" cannot be finished: what was seen, and a plan to put it right

Date: 2027-01-01. Status: **approved by the founder the same day ("১ এবং ৩ করো শুধু") and built: PR #54, not
merged yet.** What was built, what differs from this plan and how it went on the emulator: see "Built" at the
end. The sections before it stand as they were when he said yes.

The founder asked on 2026-12-31 for the fault to be made to happen on a DEV emulator. That was done first,
without changing product code.

## Who meets it

A phone that has lost the key of its own database. The app then says "লোকাল ডাটাবেস লক হয়ে আছে" and offers
"সার্ভার থেকে ফিরিয়ে আনুন". It is rare (the phone's key store was reset, or the key's file was damaged). A new
phone, a reinstall and an ordinary start do not come this way.

## What was seen

Emulator (Android API 37, x86_64), the DEV app with the JavaScript of `main` `fb882ad`, DEV server, a made-up
test shop with two medicines. The key stored on the emulator was spoilt on purpose, then the restore was used as
an owner would use it.

| Try | Code | Outcome |
|---|---|---|
| 1 | as it is | The app dies 32 s after the PIN. No message; the phone's home screen shows |
| 2 | as it is, started again | The same restore screen, the same death, 15 s after the PIN |
| 3 | first change, in a copy of the bundle | No death. Then "নিরাপদে ফিরিয়ে আনা শেষ হয়নি" |
| 4 | both changes, in a copy of the bundle, from the state of try 1 | Finished about 30 s after the PIN: the shop opens with its medicines and stock, the locked copy is gone, sync runs |

No data was lost in any try: the locked database stays where it is until a restore is finished, and the shop's
records on the server are only read. But no restore could be finished with the code as it is, so the only way out today is to
uninstall, install and sign in. What the phone had not yet sent to the server is lost with that.

## Two causes

**1. The close.** `closeDatabaseForRecovery()` (`db/client.ts`) closes the restored database with
expo-sqlite's default: it first walks over every statement of the connection and finalizes it, also those which
SQLite's search index (FTS5) keeps for itself. When the last statement that uses the index goes, the index lets
its own ones go a second time, still inside that walk. The phone's memory guard stops the app: `Scudo ERROR: invalid chunk
state when deallocating`, in `NativeDatabaseBinding::sqlite3_finalize_all_statement()`, called from the last
step before the files are swapped. The same walk is already switched off for the short-lived connections of the encryption step
(`MIGRATION_OPEN_OPTIONS` in `db/encryptionEnvironment.ts`), after it had hung on a phone in 2026-09.

**2. The guard.** `recoverDatabaseFromServer()` (`sync/databaseRecovery.ts`) asks its session guard right after
`activateHydratedDevice()`. The last thing that function does is the app's own `login()`, which moves the
session on. The guard is then stale every time, `StaleSessionError` is thrown, and
`completeDatabaseKeyRecovery()` is never reached. Nobody saw it because the app died before that line, and the
test replaces `activateHydratedDevice` with a stand-in that does not log in.

## The change

1. **`db/ownStatements.ts`** (new, small): `keepStatements(connection)` gives a thin client with `prepareSync`
   that remembers every statement it hands out, and `letGo()` that finalizes them. Nothing of expo-sqlite is
   patched.
2. **`db/encryptionEnvironment.ts`**: `openKeyedDatabase()` takes open options. **`db/client.ts`**: only the
   restore opens with the walk switched off and hands drizzle the thin client; `closeDatabaseForRecovery()` lets
   the statements go and then closes. The live connection of an ordinary start is opened as today.
3. **`sync/databaseRecovery.ts`**: once our own login has happened, the key recovery is completed without asking
   the old guard. Every question before the login stays.

## Tests, first

- `sync/databaseRecovery.test.ts`: the stand-in of the activation really logs in (moves the session). Red today:
  the key recovery is not completed. Also: a real change of user before our login still stops everything.
- `db/database-recovery.test.ts`: every statement that drizzle prepared on the restore's connection is let go
  before the close, the close comes once, a statement that was let go already does not stop the others, the
  connection is opened with the walk switched off, and an ordinary start is opened as before.
- On the emulator, with the built change: a lost key, a restore, the shop opens, the app is started again and
  opens as usual. Three times. Then once with an unsent sale on the locked database, to see what the
  owner is told about it.

## Not touched

The server, sync rules, money, stock, the database's structure, the ordinary start, the search index.
A reload inside a development build closes every database with the same walk; that is a developer's matter and
stays as it is (stop and start the app instead).

## Cost

About 60 lines and the tests: two to three hours with two reviews, CI and the emulator. It reaches phones with
the next app build. The production app in use today has the same two faults, so a build without this change is
no step back.

## What the founder was asked

Build it as written, for the next app build? His answer on 2027-01-01: yes.

## Built (2027-01-01, PR #54)

| In the plan | As built |
|---|---|
| `db/ownStatements.ts`: remember every statement, let all go before the close | `db/finalizingClient.ts`: let each statement go right after its use. Kept until the close they hold 5 to 32 KB each, by calculation about 700 MB for a shop with 5,000 sales, 12,000 items and 12,000 stock movements |
| `openKeyedDatabase()` takes open options; only the restore opens without the walk | as planned |
| The key recovery is completed without asking the old guard after our own login | as planned |
| Tests in `db/database-recovery.test.ts` | in a new file, `db/recovery-connection.sqlite.test.ts`; the planned file replaces the client |
| On the emulator: three times, then once with an unsent sale | that, and four more: a sale right after the restore, whether a sent sale comes back, the app closed and the internet gone in the middle of a restore |

**On the emulator** (DEV server, made-up shop, the key spoilt on purpose each time): 8 restores out of
8 finished without a crash, two of them at a later try after being cut off on purpose, and the next start opened as
usual. What had
reached the server came back. **What had not reached it was lost, and nothing on the screen says so.**

**Waits for the founder** (both older than this change):

- The marks "received up to here" of the owner's other shops survive a restore, so a switch to such a shop is
  rolled back every time. Proposed: forget all marks when a restore begins.
- The restore screen says that the local database is preserved and not that unsent work is lost. Proposed: one
  more sentence there.

Numbers, rulings and what was not tested: `DECISIONS.md`, "2027-01-01 (evening)".
