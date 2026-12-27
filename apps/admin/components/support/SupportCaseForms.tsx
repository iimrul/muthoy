// The three support forms (redesign 2026-12-14): open a case, change a case,
// add a note. Look only: every form keeps its action (ADMIN_FORM_PATHS), its
// POST method, its field names, its hidden fields and its limits exactly as
// before; lib/adminFormRoute.ts validates them and redirects back with the
// result, which the page shows at the top. The option VALUES are the stored
// keys; only the words a reader sees are plain.

import type { Translate } from '../../i18n/translate';
import { ADMIN_FORM_PATHS } from '../../lib/adminFormPaths';
import {
  supportCategoryOptions,
  supportPriorityOptions,
  supportStatusOptions,
} from '../../lib/adminSupportPresentation';
import Icon from '../ui/Icon';

interface UpdateCaseFormProps {
  caseId: string;
  status: string;
  priority: string;
  assignee: string | null;
  summary: string;
  t: Translate;
}

export function UpdateCaseForm({ caseId, status, priority, assignee, summary, t }: UpdateCaseFormProps) {
  return (
    <form method="post" action={ADMIN_FORM_PATHS.updateSupportCase} className="admin-form">
      <input type="hidden" name="caseId" value={caseId} />
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="admin-field">
          <span>{t('Status')}</span>
          <select name="status" defaultValue={status}>
            {supportStatusOptions(t).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="admin-field">
          <span>{t('Priority')}</span>
          <select name="priority" defaultValue={priority}>
            {supportPriorityOptions(t).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="admin-field">
          <span>{t('Looked after by')}</span>
          <input type="text" name="assignee" defaultValue={assignee ?? ''} maxLength={64} />
          <span className="admin-field-hint">{t('The admin working on it. Leave empty for nobody.')}</span>
        </label>
      </div>
      <label className="admin-field">
        <span>{t('What is the problem?')}</span>
        <input type="text" name="summary" defaultValue={summary} maxLength={2000} required />
        <span className="admin-field-hint">{t('One line that says what the pharmacy needs.')}</span>
      </label>
      <div>
        <button type="submit" className="admin-button" data-variant="primary">
          <Icon name="check" size={18} />
          {t('Save changes')}
        </button>
      </div>
    </form>
  );
}

interface AddNoteFormProps {
  caseId: string;
  requestId: string;
  t: Translate;
}

export function AddNoteForm({ caseId, requestId, t }: AddNoteFormProps) {
  return (
    <form method="post" action={ADMIN_FORM_PATHS.addSupportNote} className="admin-form">
      <input type="hidden" name="requestId" value={requestId} />
      <input type="hidden" name="caseId" value={caseId} />
      <label className="admin-field">
        <span>{t('Add a note')}</span>
        <textarea name="body" rows={3} maxLength={8000} required />
        <span className="admin-field-hint">
          {t('What you did or learned. A saved note cannot be changed later.')}
        </span>
      </label>
      <div>
        <button type="submit" className="admin-button" data-variant="primary">
          <Icon name="message" size={18} />
          {t('Save note')}
        </button>
      </div>
    </form>
  );
}

interface OpenCaseFormProps {
  requestId: string;
  /** A validated pharmacy id from `?shop=`, to fill in the first field. */
  shopId: string;
  t: Translate;
}

export function OpenCaseForm({ requestId, shopId, t }: OpenCaseFormProps) {
  return (
    <form method="post" action={ADMIN_FORM_PATHS.openSupportCase} className="admin-form">
      <input type="hidden" name="requestId" value={requestId} />
      <label className="admin-field">
        <span>{t('Pharmacy id')}</span>
        <input
          type="text"
          name="shopId"
          required
          maxLength={36}
          defaultValue={shopId}
          className="font-mono"
          spellCheck={false}
          autoComplete="off"
        />
        <span className="admin-field-hint">
          {t('Open the pharmacy from the Pharmacies page and copy the id from its address.')}
        </span>
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="admin-field">
          <span>{t('Kind of problem')}</span>
          <select name="category" defaultValue="other">
            {supportCategoryOptions(t).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="admin-field">
          <span>{t('Priority')}</span>
          <select name="priority" defaultValue="normal">
            {supportPriorityOptions(t).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="admin-field">
        <span>{t('What is the problem?')}</span>
        <input type="text" name="summary" required maxLength={2000} />
        <span className="admin-field-hint">{t('One line that says what the pharmacy needs.')}</span>
      </label>
      <div>
        <button type="submit" className="admin-button" data-variant="primary">
          <Icon name="plus" size={18} />
          {t('Open case')}
        </button>
      </div>
    </form>
  );
}
