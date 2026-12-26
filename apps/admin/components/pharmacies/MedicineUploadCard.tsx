// "Add medicines from a sheet": what the marketing team collected at a pharmacy
// goes into that pharmacy's stock (founder 2026-12-26).
//
// The page draws this only for a role with medicines.upload. That is
// presentation: both routes check the permission again, and both refuse a
// pharmacy that cannot take an upload.

import { DOSAGE_FORMS, formatNumber } from '@muthoy/utils';
import type { Translate } from '../../i18n/translate';
import { MAX_SHEET_BYTES, MAX_SHEET_LINES } from '../../lib/medicineSheetRead';
import { medicineUploadWords } from '../../lib/medicineUploadPresentation';
import type { UploadContext } from '../../lib/medicineUploadStore';
import { MEDICINE_TEMPLATE_PATH } from '../../lib/medicineUploadTypes';
import Callout from '../ui/Callout';
import Card from '../ui/Card';
import Disclosure from '../ui/Disclosure';
import Icon from '../ui/Icon';
import MedicineUploadTool from './MedicineUploadTool';

/** Where the button at the top of the page jumps to. */
export const MEDICINE_UPLOAD_ANCHOR = 'add-medicines';

interface MedicineUploadCardProps {
  shop: { id: string; name: string };
  /** Null when the pharmacy's medicines could not be read. */
  context: UploadContext | null;
  t: Translate;
}

function Steps({ shopId, t }: { shopId: string; t: Translate }) {
  return (
    <ol className="admin-steps" role="list">
      <li>
        <p className="font-semibold">{t('Download this pharmacy’s sheet')}</p>
        <p>{t('The pharmacy’s name is in its last column. Leave it there: it keeps the sheet from going into another pharmacy.')}</p>
        {/* No `download` here: the answer is a file only when all is well, and a
            refusal must be readable instead of being saved as one. */}
        <a href={MEDICINE_TEMPLATE_PATH + '?shop=' + shopId} className="admin-button mt-3" data-variant="secondary">
          <Icon name="download" />
          {t('Download the sheet')}
        </a>
      </li>
      <li>
        <p className="font-semibold">{t('Fill it in at the pharmacy')}</p>
        <p>{t('One line for each medicine and batch. Count single pieces, not strips or boxes. Both prices are for one piece. The expiry date may stay blank.')}</p>
      </li>
      <li>
        <p className="font-semibold">{t('Save it as CSV and upload it')}</p>
        <p>{t('In Excel: File, Save As, “CSV UTF-8”. In Google Sheets: File, Download, “Comma Separated Values (.csv)”.')}</p>
      </li>
    </ol>
  );
}

function HowItIsRead({ t }: { t: Translate }) {
  return (
    <Disclosure summary={t('How the sheet is read')}>
      <ul className="list-disc space-y-1 pl-5">
        <li>{t('Columns may be in any order, with names in English or Bangla. A column with an unknown name is not read.')}</li>
        <li>{t('A strength column is added to the name, the way the app keeps it. A column about a box or a strip, such as Price/Box, is not read.')}</li>
        <li>{t('The same name, generic, company and kind is the same medicine. One the pharmacy already has keeps its own unit, alert level and barcode, and gets the new batches.')}</li>
        <li>{t('Two lines with the same batch, date and prices are counted together. With another date or price, the second gets a number such as B1-2.')}</li>
        <li>{t('Kinds: {kinds}. Short forms such as Tab and Cap are read too.', { kinds: DOSAGE_FORMS.join(', ') })}</li>
        <li>{t('A blank unit means piece. A blank alert level means the pharmacy’s own level.')}</li>
        <li>{t('Total lines, and lines that name no medicine, are left out. One sheet holds up to {lines} lines.', { lines: formatNumber(MAX_SHEET_LINES) })}</li>
      </ul>
    </Disclosure>
  );
}

function CardBody({ shop, context, t }: MedicineUploadCardProps) {
  if (context === null) {
    return <Callout tone="attention">{t('This pharmacy’s medicines could not be read. Load the page again.')}</Callout>;
  }
  const words = medicineUploadWords(t, shop.name);
  if (context.refusal !== null) return <Callout tone="attention">{words.refusals[context.refusal]}</Callout>;
  return (
    <div className="grid min-w-0 gap-5">
      <Steps shopId={shop.id} t={t} />
      <Callout tone="attention" title={t('There is no undo. Check the pharmacy’s name before you upload.')}>
        {context.medicineCount === 0 ? null : t('This pharmacy already has {count} medicines. A batch it already has stays as it is. Before you upload, ask the owner to open the app with internet, so that nothing is added twice.', { count: formatNumber(context.medicineCount) })}
      </Callout>
      <MedicineUploadTool
        shopId={shop.id}
        isFirstSheet={!context.checkedBefore}
        maxBytes={MAX_SHEET_BYTES}
        words={words}
      />
      <HowItIsRead t={t} />
    </div>
  );
}

export default function MedicineUploadCard(props: MedicineUploadCardProps) {
  const { t } = props;
  return (
    <Card
      id={MEDICINE_UPLOAD_ANCHOR}
      icon="plus"
      title={t('Add medicines from a sheet')}
      description={t('The list goes straight into this pharmacy’s stock. The owner does not have to press anything.')}
    >
      <CardBody {...props} />
    </Card>
  );
}
