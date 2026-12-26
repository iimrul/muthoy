import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import MedicineUploadCard from '../components/pharmacies/MedicineUploadCard';
import { collectMissingTranslations, createTranslator, ENGLISH, type Translate } from '../i18n/translate';
import { type UploadContext } from './medicineUploadStore';
import { MEDICINE_TEMPLATE_PATH, UPLOAD_REFUSALS } from './medicineUploadTypes';

const SHOP = { id: '7f3a19c2-1111-4222-8333-444455556666', name: 'TEST-Rahim Pharmacy' };
const TEMPLATE_LINK = 'href="' + MEDICINE_TEMPLATE_PATH + '?shop=' + SHOP.id + '"';
const context = (over: Partial<UploadContext> = {}): UploadContext => ({
  shopName: SHOP.name, refusal: null, checkedBefore: false, medicineCount: 0, medicines: [], ...over,
});
const card = (of: UploadContext | null, t: Translate = ENGLISH): string =>
  renderToStaticMarkup(createElement(MedicineUploadCard, { shop: SHOP, context: of, t }));

describe('MedicineUploadCard', () => {
  it('leads from the pharmacy’s own sheet to the upload', () => {
    const html = card(context());

    expect(html).toContain('id="add-medicines"');
    expect(html.match(/<li><p/g)).toHaveLength(3);
    expect(html).toContain(TEMPLATE_LINK);
    expect(html).toContain('type="file"');
    expect(html).toContain('This is the first sheet for this pharmacy.');
    expect(html).toContain('There is no undo.');
    expect(html).toContain('One sheet holds up to 5,000 lines.');
    expect(html).toContain('Kinds: tablet, capsule, syrup');
  });

  it('says why the last column has to stay, and what becomes of a strength or a box column', () => {
    const html = card(context());

    expect(html).toContain('The pharmacy’s name is in its last column. Leave it there: it keeps the sheet from going into another pharmacy.');
    expect(html).toContain('A strength column is added to the name, the way the app keeps it.');
    expect(html).toContain('A column about a box or a strip, such as Price/Box, is not read.');
  });

  it('says what happens to the medicines a pharmacy already has, and only then', () => {
    expect(card(context({ medicineCount: 1234 }))).toContain('This pharmacy already has 1,234 medicines.');
    expect(card(context())).not.toContain('This pharmacy already has');
  });

  it('knows a pharmacy that a sheet was uploaded for before', () => {
    expect(card(context({ checkedBefore: true }))).toContain('so this one goes in even with mistakes');
  });

  it.each(UPLOAD_REFUSALS)('offers nothing to a pharmacy that cannot take medicines (%s), and says why', (refusal) => {
    const html = card(context({ refusal }));

    expect(html).toContain('added');
    expect(html).not.toContain(TEMPLATE_LINK);
    expect(html).not.toContain('type="file"');
  });

  it('offers nothing when the pharmacy could not be read, instead of guessing that it is empty', () => {
    const html = card(null);

    expect(html).toContain('This pharmacy’s medicines could not be read. Load the page again.');
    expect(html).not.toContain('type="file"');
  });

  it('has every word in Bengali', () => {
    const { missing } = collectMissingTranslations(() => {
      const t = createTranslator('bn');
      [context({ medicineCount: 3 }), context({ checkedBefore: true }), null].forEach((of) => card(of, t));
      UPLOAD_REFUSALS.forEach((refusal) => card(context({ refusal }), t));
    });

    expect(missing).toEqual([]);
  });
});
