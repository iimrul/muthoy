// The message templates on /settings, each shown as a PHONE PREVIEW: the text a
// pharmacy owner would receive, with example values in place of `{date}` and
// `{tier}`. The examples are fixed, made up and labelled as examples
// (TEMPLATE_SAMPLES in lib/adminControlPresentation.ts); no pharmacy's data is
// used. The message itself stays in its own language (English) and is marked so.
//
// READ-ONLY, WITH THE REASON, as before: no admin notification dispatcher exists
// anywhere in the product, so this text is stored and shown but never sent.
// lib/adminSettings.ts's own reason sentence is kept word for word under
// "Technical details", beside the raw template text.

import type { Translate } from '../../i18n/translate';
import { templatePreview, templateWords } from '../../lib/adminControlPresentation';
import type { NotificationTemplateView } from '../../lib/adminSettings';
import Callout from '../ui/Callout';
import Card from '../ui/Card';
import Disclosure from '../ui/Disclosure';
import Icon from '../ui/Icon';

interface TemplatePreviewsProps {
  templates: readonly NotificationTemplateView[];
  fineLang: string | undefined;
  t: Translate;
}

function PhonePreview({ template, t }: { template: NotificationTemplateView; t: Translate }) {
  return (
    <figure className="m-0 mx-auto w-full max-w-[17rem] rounded-[2rem] border-[6px] border-black/10 bg-offWhite p-3 shadow-sm">
      <figcaption className="sr-only">{t('Phone preview of this message')}</figcaption>
      <div className="mx-auto mb-3 h-1.5 w-16 rounded-full bg-black/10" aria-hidden="true" />
      <div className="flex items-center gap-2 border-b border-black/10 pb-2">
        <span className="admin-avatar" aria-hidden="true">
          <Icon name="message" size={18} />
        </span>
        <span className="text-sm font-semibold text-richBlack">Muthoy</span>
      </div>
      <p className="m-0 mt-3 rounded-2xl rounded-tl-sm bg-white p-3 text-sm leading-relaxed text-richBlack shadow-sm" lang="en">
        {templatePreview(template.text).map((part, index) =>
          part.isSample ? (
            <mark key={index} className="rounded bg-warningBg px-0.5 text-richBlack">
              {part.text}
            </mark>
          ) : (
            <span key={index}>{part.text}</span>
          ),
        )}
      </p>
    </figure>
  );
}

export default function TemplatePreviews({ templates, fineLang, t }: TemplatePreviewsProps) {
  return (
    <Card
      id="templates"
      icon="message"
      title={t('Messages to pharmacy owners')}
      description={t('What an owner would read on their phone.')}
    >
      <Callout tone="info" title={t('These messages are not sent yet.')}>
        {t('Muthoy has no way to send them yet, so they cannot be changed here.')}
      </Callout>
      <ul className="m-0 mt-5 grid list-none gap-6 p-0 md:grid-cols-2 xl:grid-cols-3">
        {templates.map((template) => {
          const words = templateWords(template.key, t);
          return (
            <li key={template.key} className="min-w-0">
              <p className="m-0 text-sm font-semibold text-richBlack">{words.name}</p>
              <p className="m-0 mb-3 text-sm text-midGray">{words.when}</p>
              <PhonePreview template={template} t={t} />
            </li>
          );
        })}
      </ul>
      <p className="m-0 mt-4 flex items-center gap-2 text-sm text-midGray">
        <mark className="rounded bg-warningBg px-1.5 text-richBlack">{t('Example')}</mark>
        {t('Highlighted words are made-up examples.')}
      </p>
      <div className="mt-4">
        <Disclosure summary={t('Technical details')}>
          <ul className="m-0 list-none space-y-3 p-0">
            {templates.map((template) => (
              <li key={template.key} className="text-sm">
                <p className="m-0 font-semibold" lang={fineLang}>{template.key}</p>
                <p className="m-0" lang={fineLang}>{template.text}</p>
                <p className="m-0 text-midGray" lang={fineLang}>{template.reason}</p>
              </li>
            ))}
          </ul>
        </Disclosure>
      </div>
    </Card>
  );
}
