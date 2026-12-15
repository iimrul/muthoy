'use client';

// Migration 50 (founder 2026-12-15) — the two places the panel shows a
// one-time password: adding an admin, and making a new password for one.
//
// WHY THIS RUNS IN THE BROWSER. The password is made on the server and must be
// shown exactly once, to the admin who asked. A native form post would have to
// carry it through a redirect, an address or a cookie. So this asks the two
// POST routes (lib/adminAccountRoutes.ts) for JSON and keeps the answer in this
// component's memory only: no storage, no cookie, no address, no log. "Done"
// forgets it and loads the page again.
//
// IT DECIDES NOTHING. The route checks the Origin, the session and
// admins.write, validates every field and records the action. Every word
// arrives already translated, as a prop. This file imports only React and the
// icon, never lib/, i18n/ or a server module.

import { useState, type FormEvent } from 'react';
import Icon from '../ui/Icon';

/** The words of the password box and of every refusal, translated on the server. */
export interface OneTimePasswordWords {
  /** Contains `{name}`, replaced here with the account's username. */
  passwordFor: string;
  warning: string;
  copy: string;
  copied: string;
  copyFailed: string;
  done: string;
  /** Said when the account changed but the security history could not record it. */
  unrecorded: string;
  working: string;
  /** A route's refusal code -> its sentence. `failed` is the fallback. */
  problems: Readonly<Record<string, string>>;
}

export interface AddAdminAccountFields {
  username: string;
  usernameHint: string;
  displayName: string;
  displayNameHint: string;
  role: string;
  submit: string;
}

export interface AccountRoleChoice {
  value: string;
  label: string;
  /** One plain line: what this role can do. */
  duty: string;
}

interface Shown {
  username: string;
  password: string;
  auditRecorded: boolean;
}

type Answer = { ok: true; shown: Shown } | { ok: false; code: string };

/** The page to load after "Done", so the list shows the change. */
const ADMINS_PAGE = '/admins';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** One POST, read as JSON. Any answer that is not a clean success is a code. */
async function ask(path: string, body: Readonly<Record<string, string>>): Promise<Answer> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    return { ok: false, code: 'unreachable' };
  }
  const parsed: unknown = await response.json().catch(() => null);
  if (response.status === 401) return { ok: false, code: 'signed_out' };
  if (
    response.ok
    && isRecord(parsed)
    && parsed.ok === true
    && typeof parsed.username === 'string'
    && typeof parsed.oneTimePassword === 'string'
  ) {
    return {
      ok: true,
      shown: { username: parsed.username, password: parsed.oneTimePassword, auditRecorded: parsed.auditRecorded === true },
    };
  }
  if (isRecord(parsed) && typeof parsed.code === 'string') return { ok: false, code: parsed.code };
  // The middleware's own refusal of an account that must choose its password first.
  if (isRecord(parsed) && typeof parsed.error === 'string') return { ok: false, code: parsed.error };
  return { ok: false, code: 'failed' };
}

function problemSentence(words: OneTimePasswordWords, code: string): string {
  return Object.hasOwn(words.problems, code) ? words.problems[code] ?? '' : words.problems.failed ?? '';
}

function Problem({ text }: { text: string | null }) {
  if (text === null) return null;
  return (
    <div className="admin-callout" data-tone="problem" role="alert">
      <Icon name="alert" />
      <div className="admin-callout-body">
        <div className="admin-callout-text">{text}</div>
      </div>
    </div>
  );
}

/** The password, once. Copy puts it on the clipboard; nothing else keeps it. */
function OneTimePasswordBox({ shown, words }: { shown: Shown; words: OneTimePasswordWords }) {
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');

  const copyPassword = (): void => {
    if (typeof navigator === 'undefined' || navigator.clipboard === undefined) {
      setCopy('failed');
      return;
    }
    navigator.clipboard.writeText(shown.password).then(
      () => setCopy('copied'),
      () => setCopy('failed'),
    );
  };

  return (
    <div className="admin-callout" data-tone="attention" role="status" data-one-time-password="">
      <Icon name="key" />
      <div className="admin-callout-body">
        <p className="admin-callout-title">{words.passwordFor.replace('{name}', shown.username)}</p>
        <div className="admin-callout-text">
          <p className="m-0 select-all break-words text-xl font-semibold tracking-wider text-richBlack">
            {shown.password}
          </p>
          <p className="m-0 mt-2">{words.warning}</p>
          {shown.auditRecorded ? null : <p className="m-0 mt-2 font-semibold">{words.unrecorded}</p>}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" className="admin-button" data-variant="primary" onClick={copyPassword}>
              <Icon name="check" />
              {copy === 'copied' ? words.copied : words.copy}
            </button>
            <button
              type="button"
              className="admin-button"
              data-variant="secondary"
              onClick={() => window.location.assign(ADMINS_PAGE)}
            >
              {words.done}
            </button>
          </div>
          {copy === 'failed' ? <p className="m-0 mt-2" role="alert">{words.copyFailed}</p> : null}
        </div>
      </div>
    </div>
  );
}

interface AddAdminAccountFormProps {
  /** POST /api/admin/accounts/create. */
  path: string;
  roles: readonly AccountRoleChoice[];
  fields: AddAdminAccountFields;
  words: OneTimePasswordWords;
}

/** "Add an admin": a name, an optional display name and a role. The password is the server's. */
export function AddAdminAccountForm({ path, roles, fields, words }: AddAdminAccountFormProps) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const text = (name: string): string => {
      const value = data.get(name);
      return typeof value === 'string' ? value : '';
    };
    setBusy(true);
    setProblem(null);
    const answer = await ask(path, {
      username: text('username').trim(),
      displayName: text('displayName'),
      role: text('role'),
    });
    setBusy(false);
    if (answer.ok) {
      form.reset();
      setShown(answer.shown);
    } else {
      setProblem(problemSentence(words, answer.code));
    }
  };

  if (shown !== null) return <OneTimePasswordBox shown={shown} words={words} />;

  return (
    // method and action keep a browser without JavaScript off the address bar:
    // the route then refuses a body that is not JSON, and nothing changes.
    <form
      method="post"
      action={path}
      className="admin-form"
      onSubmit={(event) => {
        void submit(event);
      }}
    >
      <Problem text={problem} />
      <label className="admin-field">
        <span>{fields.username}</span>
        <input
          name="username"
          type="text"
          required
          minLength={3}
          maxLength={32}
          pattern={'[a-z][a-z0-9._\\-]{2,31}'}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
        />
        <span className="admin-field-hint">{fields.usernameHint}</span>
      </label>
      <label className="admin-field">
        <span>{fields.displayName}</span>
        <input name="displayName" type="text" maxLength={80} autoComplete="off" />
        <span className="admin-field-hint">{fields.displayNameHint}</span>
      </label>
      <fieldset className="admin-field m-0 min-w-0 border-0 p-0">
        <legend className="mb-1.5">{fields.role}</legend>
        <div className="grid gap-2">
          {roles.map((role) => (
            <label key={role.value} className="flex items-start gap-2 font-normal">
              {/* Nothing is chosen in advance: the role is a decision, made on purpose. */}
              <input type="radio" name="role" value={role.value} required className="mt-1" />
              <span>
                <span className="block font-semibold">{role.label}</span>
                <span className="admin-field-hint block">{role.duty}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <button type="submit" className="admin-button" data-variant="primary" disabled={busy} aria-busy={busy}>
          <Icon name="plus" />
          {busy ? words.working : fields.submit}
        </button>
      </div>
    </form>
  );
}

interface ResetAdminAccountPasswordProps {
  /** POST /api/admin/accounts/reset-password. */
  path: string;
  username: string;
  /** The second, deliberate click: drawn inside the page's ConfirmStep. */
  confirm: string;
  words: OneTimePasswordWords;
}

/** A new one-time password for one account. The server also ends its sessions. */
export function ResetAdminAccountPassword({ path, username, confirm, words }: ResetAdminAccountPasswordProps) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);

  const reset = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const answer = await ask(path, { username });
    setBusy(false);
    if (answer.ok) setShown(answer.shown);
    else setProblem(problemSentence(words, answer.code));
  };

  if (shown !== null) return <OneTimePasswordBox shown={shown} words={words} />;

  return (
    <div className="grid gap-3">
      <Problem text={problem} />
      <div>
        <button
          type="button"
          className="admin-button"
          data-variant="danger"
          disabled={busy}
          aria-busy={busy}
          onClick={() => {
            void reset();
          }}
        >
          <Icon name="key" />
          {busy ? words.working : confirm}
        </button>
      </div>
    </div>
  );
}
