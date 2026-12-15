-- Migration 50 (founder 2026-12-15, "এডমিন ক্রেডেনশিয়াল এবং এক্সেস ঠিক করা উচিত"):
-- admin sign-in accounts made in the panel.
--
-- Until now every admin sign-in lived in the server environment (ADMIN_ACCOUNTS
-- and ADMIN_ROLES), so giving a new person access meant editing the server's
-- secrets and restarting the panel. This table lets the panel hold that person
-- instead. apps/admin/lib/adminAccountStore.ts is the ONLY module that reads or
-- writes it; who may call that module is the panel's own authorization.
--
-- What a row can never be, by constraint rather than by convention:
--   - a super_admin. The role check admits billing, support and read_only only.
--     super_admin stays in the server environment on purpose, so the panel
--     cannot make the one role that can make accounts.
--   - a password. A row holds a salt (32 lower-case hex characters) and a
--     derived hash (64 lower-case hex characters), the shape the server
--     environment's accounts already use; plain text cannot pass either check.
--   - removed. There is no DELETE privilege: an account is disabled
--     (is_active = false) and stays as the record of who had access.
--
-- THE PRIVILEGE PATTERN is migration 35's for admin_role_assignments
-- (20261023000000_e4_batch3_admin_platform.sql): everything is revoked from
-- every role, service_role included (the hosted default gives it TRUNCATE,
-- REFERENCES, TRIGGER and MAINTAIN on a new table), then service_role gets
-- SELECT, INSERT and a COLUMN-LEVEL update. username, created_by and created_at
-- are outside the update list: an account cannot be renamed into another
-- person, and who made it, and when, cannot be rewritten. RLS is on with no
-- policy, so anon and authenticated reach nothing; the panel's service_role key
-- is the only reader.
--
-- created_by names the acting admin. Only a server-environment super_admin can
-- add an account, so it always holds a server-environment name, and its check
-- is that environment's rule rather than this table's username pattern:
-- 1 to 64 characters with no whitespace, in any case (isAdminUsername in
-- packages/validation/src/adminUsername.ts, the shape lib/adminAudit.ts
-- records). The username pattern would refuse a super_admin called 'Founder'.
-- No foreign key: that admin has no row anywhere, so there is nothing to
-- reference and CLAUDE.md rule 2's onDelete policy has nothing to apply to.
-- No trigger: as on admin_role_assignments, the store writes updated_at on
-- every write. Plain create table, not if-not-exists: a second apply fails
-- loudly instead of skipping a table whose shape it never checked.
--
-- Rollback class A: one table and its privileges; no function, trigger, policy
-- or data write. Way back: drop table public.admin_accounts. Once accounts
-- exist that removes their sign-ins (they fail closed; the server-environment
-- admins are untouched), while the audit trail of who made them stays in
-- admin_audit_log.
--
-- DEV first; PROD with the founder's approval of this step (CLAUDE.md 16).

begin;

create table public.admin_accounts (
  username text primary key
    constraint admin_accounts_username_check
      check (username ~ '^[a-z][a-z0-9._-]{2,31}$'),
  display_name text null
    constraint admin_accounts_display_name_check
      check (display_name is null or char_length(btrim(display_name)) between 1 and 80),
  role text not null
    constraint admin_accounts_role_check
      check (role in ('billing', 'support', 'read_only')),
  password_salt text not null
    constraint admin_accounts_password_salt_check
      check (password_salt ~ '^[0-9a-f]{32}$'),
  password_hash text not null
    constraint admin_accounts_password_hash_check
      check (password_hash ~ '^[0-9a-f]{64}$'),
  is_active boolean not null default true,
  must_change_password boolean not null default true,
  sessions_revoked_at timestamptz null,
  password_changed_at timestamptz null,
  last_sign_in_at timestamptz null,
  -- The acting super_admin's server-environment name: 1 to 64 characters, no
  -- whitespace, any case (see the header). Not the username pattern.
  created_by text not null
    constraint admin_accounts_created_by_check
      check (created_by ~ '^\S{1,64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.admin_accounts enable row level security;

revoke all on table public.admin_accounts from public, anon, authenticated, service_role;
grant select, insert on table public.admin_accounts to service_role;
grant update (display_name, role, password_salt, password_hash, is_active,
              must_change_password, sessions_revoked_at, password_changed_at,
              last_sign_in_at, updated_at)
  on table public.admin_accounts to service_role;

comment on table public.admin_accounts is
  'Admin panel sign-in accounts made in the panel: billing, support or read_only only (super_admin stays in the server environment), a salt and derived hash in place of a password, and disabled rather than removed.';

commit;
