// W4-08 — a single-field form that posts to one write route. Server
// component: a write that needed JavaScript to be safe would be the wrong
// design anyway. A plain POST answered with a 303 is also what makes the
// confirmation reliable; see lib/adminFormRoute.ts.
//
// 2026-12-08 redesign: the button is the kit's `admin-button`. `variant` and
// `icon` are optional; without them it is the quiet outlined button, because
// most one-click actions sit beside a row and must not shout.

import type { AdminFormPath } from '../lib/adminFormPaths';
import Icon, { type IconName } from './ui/Icon';

interface ActionButtonProps {
  action: AdminFormPath;
  fieldName: string;
  fieldValue: string;
  label: string;
  hint?: string;
  /** `primary` solid green, `danger` solid red. Default: outlined. */
  variant?: 'primary' | 'secondary' | 'danger';
  icon?: IconName;
}

export default function ActionButton({
  action,
  fieldName,
  fieldValue,
  label,
  hint,
  variant = 'secondary',
  icon,
}: ActionButtonProps) {
  return (
    <form method="post" action={action} className="inline-flex max-w-full flex-col items-start gap-1.5">
      <input type="hidden" name={fieldName} value={fieldValue} />
      <button type="submit" className="admin-button" data-variant={variant}>
        {icon === undefined ? null : <Icon name={icon} size={18} />}
        {label}
      </button>
      {hint ? <span className="admin-field-hint">{hint}</span> : null}
    </form>
  );
}
