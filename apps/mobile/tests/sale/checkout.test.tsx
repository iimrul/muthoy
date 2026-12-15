// @vitest-environment jsdom
//
// The ATTRIBUTION half of the device handover (Volume 0 Days 5/11). The
// session layer is covered by state/switchUser.test.tsx and the SQLite writes
// by db/user-switch.sqlite.test.ts; neither can prove the thing that actually
// decides a sale's staff_id, which is WHICH id this screen hands to
// createSaleTransaction after the phone changes hands.
//
// React Native's primitives are replaced with minimal DOM stubs, the same
// approach components/scanner/MedicineTextScanner.test.tsx uses — this repo
// has no jest-expo/@testing-library/react-native harness, and what is under
// test here is handler wiring across a session change, not native rendering.

import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const BATCH_ID = '3f1c8a90-0000-4000-8000-000000000005';
const MEDICINE_ID = '3f1c8a90-0000-4000-8000-000000000004';
const SHOP_ID = '3f1c8a90-0000-4000-8000-000000000001';

const mmkv = vi.hoisted(() => {
  const stores = new Map<string, Map<string, string>>();
  return {
    stores,
    createMMKV: ({ id }: { id: string }) => {
      const store = stores.get(id) ?? new Map<string, string>();
      stores.set(id, store);
      return {
        set: (key: string, value: string) => void store.set(key, value),
        getString: (key: string) => store.get(key),
        remove: (key: string) => void store.delete(key),
      };
    },
  };
});

vi.mock('react-native-mmkv', () => ({ createMMKV: mmkv.createMMKV }));

interface StubProps {
  children?: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  value?: string;
  onChangeText?: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
}

vi.mock('react-native', () => ({
  Alert: { alert: vi.fn() },
  View: ({ children }: StubProps) => createElement('div', null, children),
  Text: ({ children }: StubProps) => createElement('span', null, children),
  ScrollView: ({ children }: StubProps) => createElement('div', null, children),
  Pressable: ({ children, onPress, accessibilityLabel, disabled }: StubProps) =>
    createElement('button', { onClick: onPress, 'aria-label': accessibilityLabel, disabled }, children),
  TextInput: ({ value, onChangeText, accessibilityLabel, placeholder }: StubProps) =>
    createElement('input', {
      value: value ?? '',
      'aria-label': accessibilityLabel ?? placeholder,
      placeholder,
      onChange: (event: { target: { value: string } }) => onChangeText?.(event.target.value),
    }),
}));

const routerMock = vi.hoisted(() => ({ replace: vi.fn(), back: vi.fn(), dismissTo: vi.fn() }));
vi.mock('expo-router', () => ({ router: routerMock }));

vi.mock('../../components/ui/StandardHeader', () => ({
  StandardHeader: ({ title }: { title: string }) => createElement('h1', null, title),
}));
vi.mock('../../components/scanner/MedicineTextScanner', () => ({
  MedicineTextScanner: () => null,
}));

const deps = vi.hoisted(() => ({
  listCustomers: vi.fn(),
  listBatchesForMedicine: vi.fn(),
  createSaleTransaction: vi.fn(),
  getActiveBatchForMedicine: vi.fn(),
  searchMedicinesForSale: vi.fn(),
  holdSaleDraft: vi.fn(),
  cancelSaleDraft: vi.fn(),
  createCancelledSaleDraft: vi.fn(),
  runNotificationChecks: vi.fn(),
  triggerSyncNow: vi.fn(),
  stopSyncEngine: vi.fn(),
}));

vi.mock('../../db/customers', () => ({ listCustomers: deps.listCustomers }));
vi.mock('../../db/inventory', () => ({ listBatchesForMedicine: deps.listBatchesForMedicine }));
vi.mock('../../db/sales', () => ({
  createSaleTransaction: deps.createSaleTransaction,
  getActiveBatchForMedicine: deps.getActiveBatchForMedicine,
  searchMedicinesForSale: deps.searchMedicinesForSale,
  SaleQuoteChangedError: class SaleQuoteChangedError extends Error {
    constructor(
      readonly refreshedTotal: number,
      readonly refreshedAllocation: {
        batchId: string;
        quantity: number;
        unitPrice: number;
      }[] = [],
    ) { super('Quote changed'); }
  },
}));
vi.mock('../../db/saleDrafts', () => ({
  holdSaleDraft: deps.holdSaleDraft,
  cancelSaleDraft: deps.cancelSaleDraft,
  createCancelledSaleDraft: deps.createCancelledSaleDraft,
}));
vi.mock('../../native/notifications', () => ({ runNotificationChecks: deps.runNotificationChecks }));
// The confirmation beep (item 5, 2026-11-27): once per SAVED sale, never on a
// commit that did not happen.
const sound = vi.hoisted(() => ({ playSaleBeep: vi.fn() }));
vi.mock('../../native/scanSound', () => ({ playSaleBeep: sound.playSaleBeep, playScanBeep: vi.fn() }));
// state/switchUser.ts imports stopSyncEngine from this same module, so the
// real switch below runs against the mock rather than the native engine.
vi.mock('../../sync', () => ({
  triggerSyncNow: deps.triggerSyncNow,
  stopSyncEngine: deps.stopSyncEngine,
}));

// Only FEFO's allocation is stubbed — InsufficientStockError stays the
// genuine class the screen catches.
vi.mock('../../domain/fefo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../domain/fefo')>()),
  deduct: () => [{ batchId: BATCH_ID, quantityDeducted: 1 }],
}));

const { DayClosedError, StaleSessionError } = await import('../../db/errors');
const { catalog } = await import('../../i18n/catalog');
const { useLocaleStore } = await import('../../state/localeStore');
const { useSessionStore } = await import('../../state/sessionStore');
type Session = import('../../state/sessionStore').Session;
const { useCartStore } = await import('../../state/cartStore');
const { switchUser } = await import('../../state/switchUser');
const { asPaisa } = await import('@muthoy/types');
const { SaleQuoteChangedError } = await import('../../db/sales');
const CheckoutScreen = (await import('../../app/sale/checkout')).default;

const OWNER: Session = { shopId: SHOP_ID, userId: '3f1c8a90-0000-4000-8000-000000000002', role: 'owner' };
const STAFF: Session = { shopId: SHOP_ID, userId: '3f1c8a90-0000-4000-8000-000000000003', role: 'staff' };

function fillCart(): void {
  useCartStore.getState().addItem({
    medicineId: MEDICINE_ID,
    medicineName: 'Napa',
    batchId: BATCH_ID,
    quantity: 1,
    unitPrice: asPaisa(1000),
  });
}

/** Enters enough cash and presses Confirm sale. */
async function confirmCashSale(): Promise<void> {
  fireEvent.change(screen.getByLabelText('Amount tendered (৳)'), { target: { value: '100' } });
  await act(async () => {
    fireEvent.click(screen.getByLabelText('Confirm sale'));
  });
}

function staffIdOfLastSale(): string {
  return deps.createSaleTransaction.mock.calls.at(-1)?.[0]?.staffId as string;
}

beforeEach(() => {
  vi.clearAllMocks();
  mmkv.stores.forEach((store) => store.clear());
  // Checkout's copy is locale-driven (state/localeStore.ts defaults to
  // "bn"); this suite is about session-handover attribution, not i18n, so
  // it pins English to keep querying the same stable label strings it
  // always has rather than asserting on Bangla translations.
  useLocaleStore.getState().setLocale('en');
  useSessionStore.setState({ session: null });
  useCartStore.setState({ items: [] });
  deps.listCustomers.mockResolvedValue([]);
  deps.listBatchesForMedicine.mockResolvedValue([]);
  deps.runNotificationChecks.mockResolvedValue(undefined);
  deps.createSaleTransaction.mockResolvedValue({
    saleId: '3f1c8a90-0000-4000-8000-00000000000a',
    invoiceNo: 'INV-1',
    total: asPaisa(1000),
    change: asPaisa(9000),
  });
  deps.getActiveBatchForMedicine.mockResolvedValue({
    id: BATCH_ID,
    medicineId: MEDICINE_ID,
    quantityAvailable: 10,
    salePrice: asPaisa(1000),
    expiryDate: null,
  });
  deps.searchMedicinesForSale.mockResolvedValue([]);
  deps.holdSaleDraft.mockResolvedValue({ draftId: 'draft-current' });
  deps.cancelSaleDraft.mockResolvedValue(undefined);
  deps.createCancelledSaleDraft.mockResolvedValue({ draftId: 'draft-current' });
});

afterEach(() => {
  cleanup();
});

describe('checkout attributes a sale to whoever is logged in at commit time', () => {
  it('stamps the Owner id before the handover and the Staff id after it', async () => {
    useSessionStore.getState().login(OWNER);
    fillCart();
    render(createElement(CheckoutScreen));

    await confirmCashSale();
    expect(staffIdOfLastSale()).toBe(OWNER.userId);
    expect(sound.playSaleBeep).toHaveBeenCalledTimes(1);

    // The real handover: cart cleared, session ended, sync stopped.
    act(() => switchUser());
    act(() => useSessionStore.getState().login(STAFF));
    act(() => fillCart());

    await confirmCashSale();
    expect(staffIdOfLastSale()).toBe(STAFF.userId);
    expect(deps.createSaleTransaction).toHaveBeenCalledTimes(2);
  });

  it('stamps the Owner id when the owner takes the phone back from staff', async () => {
    useSessionStore.getState().login(STAFF);
    fillCart();
    render(createElement(CheckoutScreen));

    await confirmCashSale();
    expect(staffIdOfLastSale()).toBe(STAFF.userId);

    act(() => switchUser());
    act(() => useSessionStore.getState().login(OWNER));
    act(() => fillCart());

    await confirmCashSale();
    expect(staffIdOfLastSale()).toBe(OWNER.userId);
  });

  // The screen's handler captured `session` AND `items` at its render. Both
  // survive a switch that lands mid-await, so without the live re-read the
  // outgoing user's already-cleared cart would still commit under their id.
  it('commits nothing and shows no confirmation when the device changes hands mid-await', async () => {
    let releaseCommit: () => void = () => undefined;
    deps.createSaleTransaction.mockImplementationOnce(
      (input: { isStillActive?: () => boolean }) => new Promise((resolve, reject) => {
        releaseCommit = () => input.isStillActive?.()
          ? resolve({ saleId: 's1', invoiceNo: 'INV-1', total: asPaisa(1000), change: asPaisa(9000) })
          : reject(new StaleSessionError());
      }),
    );

    useSessionStore.getState().login(OWNER);
    fillCart();
    render(createElement(CheckoutScreen));

    fireEvent.change(screen.getByLabelText('Amount tendered (৳)'), { target: { value: '100' } });
    fireEvent.click(screen.getByLabelText('Confirm sale'));
    await waitFor(() => expect(deps.createSaleTransaction).toHaveBeenCalled());

    act(() => switchUser());
    act(() => useSessionStore.getState().login(STAFF));
    await act(async () => {
      releaseCommit();
    });

    expect(deps.createSaleTransaction).toHaveBeenCalledTimes(1);
    expect(routerMock.replace).not.toHaveBeenCalled();
    expect(deps.triggerSyncNow).not.toHaveBeenCalled();
    expect(sound.playSaleBeep).not.toHaveBeenCalled();
  });

  // The case a userId comparison structurally cannot catch: the id is the
  // same on both sides of two real handovers, and the cart it would commit
  // was cleared in between. Only the session epoch sees this.
  it('refuses a stale checkout when the OWNER hands the phone over and takes it straight back', async () => {
    let releaseCommit: () => void = () => undefined;
    deps.createSaleTransaction.mockImplementationOnce(
      (input: { isStillActive?: () => boolean }) => new Promise((resolve, reject) => {
        releaseCommit = () => input.isStillActive?.()
          ? resolve({ saleId: 's1', invoiceNo: 'INV-1', total: asPaisa(1000), change: asPaisa(9000) })
          : reject(new StaleSessionError());
      }),
    );

    useSessionStore.getState().login(OWNER);
    fillCart();
    render(createElement(CheckoutScreen));

    fireEvent.change(screen.getByLabelText('Amount tendered (৳)'), { target: { value: '100' } });
    fireEvent.click(screen.getByLabelText('Confirm sale'));
    await waitFor(() => expect(deps.createSaleTransaction).toHaveBeenCalled());

    act(() => switchUser());
    act(() => useSessionStore.getState().login(STAFF));
    act(() => switchUser());
    act(() => useSessionStore.getState().login(OWNER));
    expect(useSessionStore.getState().session?.userId).toBe(OWNER.userId);
    expect(useCartStore.getState().items).toEqual([]);

    await act(async () => {
      releaseCommit();
    });

    expect(deps.createSaleTransaction).toHaveBeenCalledTimes(1);
    expect(routerMock.replace).not.toHaveBeenCalled();
    expect(deps.triggerSyncNow).not.toHaveBeenCalled();
    expect(sound.playSaleBeep).not.toHaveBeenCalled();
  });

  // db/sales.ts awaits requirePermission before opening its transaction. The
  // screen's pre-commit check cannot cover that gap, so the guard is handed
  // down and re-evaluated inside the (synchronous) transaction itself.
  it('rejects a switch that lands inside createSaleTransaction, and does not navigate', async () => {
    let releaseCommit: () => void = () => undefined;
    deps.createSaleTransaction.mockImplementationOnce(
      (input: { isStillActive?: () => boolean }) =>
        new Promise((resolve, reject) => {
          releaseCommit = () => {
            // What assertSessionLive does as the transaction's first statement.
            if (input.isStillActive && !input.isStillActive()) {
              reject(new StaleSessionError());
              return;
            }
            resolve({ saleId: 's1', invoiceNo: 'INV-1', total: asPaisa(1000), change: asPaisa(9000) });
          };
        }),
    );

    useSessionStore.getState().login(OWNER);
    fillCart();
    render(createElement(CheckoutScreen));

    await confirmCashSale();
    expect(deps.createSaleTransaction).toHaveBeenCalledTimes(1);

    act(() => switchUser());
    act(() => useSessionStore.getState().login(STAFF));

    await act(async () => {
      releaseCommit();
    });

    expect(routerMock.replace).not.toHaveBeenCalled();
    expect(screen.getByText('The active user changed. This action was not saved.')).toBeTruthy();
  });

  it('passes a liveness callback that reports true while the session holds', async () => {
    useSessionStore.getState().login(OWNER);
    fillCart();
    render(createElement(CheckoutScreen));

    await confirmCashSale();

    const isStillActive = deps.createSaleTransaction.mock.calls[0]?.[0]?.isStillActive as () => boolean;
    expect(isStillActive()).toBe(true);
    act(() => switchUser());
    expect(isStillActive()).toBe(false);
  });

  it('leaves no cart line behind for the incoming user to sell', async () => {
    useSessionStore.getState().login(OWNER);
    fillCart();
    render(createElement(CheckoutScreen));

    act(() => switchUser());
    act(() => useSessionStore.getState().login(STAFF));

    expect(useCartStore.getState().items).toEqual([]);
    await confirmCashSale();

    // An empty cart is refused outright: nothing of the owner's survives.
    expect(deps.createSaleTransaction).not.toHaveBeenCalled();
  });
});

describe('checkout remediation', () => {
  it.each(['en', 'bn'] as const)('explains a closed day in %s and retains the unsold cart', async (locale) => {
    useLocaleStore.getState().setLocale(locale);
    deps.createSaleTransaction.mockRejectedValueOnce(new DayClosedError('2026-11-10'));
    useSessionStore.getState().login(OWNER);
    fillCart();
    render(createElement(CheckoutScreen));
    await waitFor(() => expect(deps.getActiveBatchForMedicine).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText(catalog[locale].amountTenderedLabel), {
      target: { value: '100' },
    });
    fireEvent.click(screen.getByLabelText(catalog[locale].confirmSaleLabel));

    expect(await screen.findByText(catalog[locale].dayClosedErrorLabel)).toBeTruthy();
    expect(screen.queryByText(catalog[locale].checkoutFailedUnchangedLabel)).toBeNull();
    expect(useCartStore.getState().items).toHaveLength(1);
    expect(useCartStore.getState().items[0]?.quantity).toBe(1);
    expect(deps.createSaleTransaction).toHaveBeenCalledTimes(1);
    expect(routerMock.replace).not.toHaveBeenCalled();
    expect(deps.triggerSyncNow).not.toHaveBeenCalled();
    expect(sound.playSaleBeep).not.toHaveBeenCalled();
  });

  it('requires stale-quote reconfirmation again after any cart edit', async () => {
    deps.createSaleTransaction
      .mockRejectedValueOnce(new SaleQuoteChangedError(asPaisa(1_100), []))
      .mockResolvedValueOnce({
        saleId: 'sale-2',
        invoiceNo: 'INV-2',
        total: asPaisa(2_000),
        change: asPaisa(8_000),
      });
    useSessionStore.getState().login(OWNER);
    fillCart();
    render(createElement(CheckoutScreen));
    await waitFor(() => expect(deps.getActiveBatchForMedicine).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText('Amount tendered (৳)'), { target: { value: '100' } });
    fireEvent.click(screen.getByLabelText('Confirm sale'));
    await screen.findByLabelText('Confirm refreshed total');

    // Quantities are changed in the cart, one step back (UI polish step 5);
    // any edit there moves the cart's revision.
    act(() => {
      useCartStore.getState().updateQuantity(MEDICINE_ID, 2);
    });
    await screen.findByLabelText('Confirm sale');
    fireEvent.click(screen.getByLabelText('Confirm sale'));
    await waitFor(() => expect(deps.createSaleTransaction).toHaveBeenCalledTimes(2));
    expect(deps.createSaleTransaction.mock.calls[1]?.[0]?.confirmedQuote).toBeUndefined();
  });

  it('binds reconfirmation to the exact refreshed quote', async () => {
    const allocation = [{
      batchId: 'batch-1',
      quantity: 1,
      unitPrice: asPaisa(1_100),
    }];
    deps.createSaleTransaction
      .mockRejectedValueOnce(new SaleQuoteChangedError(asPaisa(1_100), allocation))
      .mockResolvedValueOnce({
        saleId: 'sale-2',
        invoiceNo: 'INV-2',
        total: asPaisa(1_100),
        change: asPaisa(8_900),
      });
    useSessionStore.getState().login(OWNER);
    fillCart();
    render(createElement(CheckoutScreen));
    await waitFor(() => expect(deps.getActiveBatchForMedicine).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText('Amount tendered (৳)'), { target: { value: '100' } });
    fireEvent.click(screen.getByLabelText('Confirm sale'));
    fireEvent.click(await screen.findByLabelText('Confirm refreshed total'));

    await waitFor(() => expect(deps.createSaleTransaction).toHaveBeenCalledTimes(2));
    expect(deps.createSaleTransaction.mock.calls[1]?.[0]?.confirmedQuote).toEqual({
      total: asPaisa(1_100),
      allocation,
    });
  });

  it('holds the complete checkout snapshot', async () => {
    useSessionStore.getState().login(OWNER);
    fillCart();
    render(createElement(CheckoutScreen));

    fireEvent.click(screen.getByText('Credit'));
    fireEvent.click(screen.getByText('New customer'));
    fireEvent.change(screen.getByLabelText('Customer name'), { target: { value: 'Rahim' } });
    fireEvent.change(screen.getByLabelText('Phone (optional)'), { target: { value: '01700000000' } });
    // The prescription fields open from their own row (UI polish step 5).
    fireEvent.click(screen.getByLabelText('Prescription'));
    fireEvent.change(screen.getByLabelText('Prescription number'), { target: { value: 'RX-10' } });
    fireEvent.change(screen.getByLabelText('Patient name'), { target: { value: 'Karim' } });
    fireEvent.change(screen.getByLabelText('Prescriber name'), { target: { value: 'Dr A' } });
    fireEvent.click(screen.getByLabelText('Hold'));

    await waitFor(() => expect(deps.holdSaleDraft).toHaveBeenCalled());
    expect(deps.holdSaleDraft.mock.calls[0]?.[0]?.checkoutSnapshot).toMatchObject({
      paymentType: 'credit',
      newCustomer: true,
      customerName: 'Rahim',
      customerPhone: '01700000000',
      prescriptionNo: 'RX-10',
      patientName: 'Karim',
      prescriberName: 'Dr A',
      imageUri: null,
    });
  });

  it('durably creates and cancels a current draft before clearing the cart', async () => {
    useSessionStore.getState().login(OWNER);
    fillCart();
    render(createElement(CheckoutScreen));

    fireEvent.click(screen.getByLabelText('Cancel sale'));
    await waitFor(() => expect(deps.createCancelledSaleDraft).toHaveBeenCalled());
    expect(useCartStore.getState().items).toEqual([]);
  });
});

// UI polish step 5 (founder-approved canvas, 2026-12-15): the payment screen
// leads with the total; the lines fold under it, cash has "exact" and the
// first notes that cover the total, and the change is shown as "give back".
describe('the payment screen layout', () => {
  it('folds the lines under the total until they are asked for', async () => {
    useSessionStore.getState().login(OWNER);
    fillCart();
    render(createElement(CheckoutScreen));
    await waitFor(() => expect(deps.getActiveBatchForMedicine).toHaveBeenCalled());

    expect(screen.queryByText('Napa')).toBeNull();
    fireEvent.click(screen.getByLabelText('Show medicines'));
    expect(screen.getByText('Napa')).toBeTruthy();
    // Read-only: the canvas keeps − / + to the cart.
    expect(screen.queryByLabelText('Increase Napa quantity')).toBeNull();
    expect(screen.queryByLabelText('Napa quantity')).toBeNull();
    fireEvent.click(screen.getByLabelText('Hide medicines'));
    expect(screen.queryByText('Napa')).toBeNull();
  });

  it('opens the lines by itself when one is over its stock', async () => {
    useSessionStore.getState().login(OWNER);
    useCartStore.getState().addItem({
      medicineId: MEDICINE_ID,
      medicineName: 'Napa',
      batchId: BATCH_ID,
      quantity: 12,
      unitPrice: asPaisa(1000),
    });
    render(createElement(CheckoutScreen));

    // The live quote reports 10 in stock, so the line over it is shown.
    expect(await screen.findByLabelText('Hide medicines')).toBeTruthy();
    expect(screen.getByText('Napa')).toBeTruthy();
    expect(screen.getByLabelText('Insufficient Stock')).toHaveProperty('disabled', true);
  });

  it('"Exact" fills the total and the change to give back is shown', async () => {
    useSessionStore.getState().login(OWNER);
    fillCart();
    render(createElement(CheckoutScreen));

    expect(screen.queryByText('Give change')).toBeNull();
    fireEvent.click(screen.getByLabelText('Exact'));
    expect(screen.getByLabelText('Amount tendered (৳)')).toHaveProperty('value', '10');
    expect(screen.getByText('Give change')).toBeTruthy();
  });

  it('offers the first three amounts that cover the total, as the canvas does', async () => {
    useSessionStore.getState().login(OWNER);
    fillCart();
    useCartStore.getState().updateQuantity(MEDICINE_ID, 3);
    render(createElement(CheckoutScreen));

    // ৳30 due: ৳10 and ৳20 cannot pay it; ৳200 is not offered (canvas:
    // ৳65.40 → ৳100, ৳500, ৳1,000).
    expect(screen.queryByText('৳20')).toBeNull();
    for (const note of ['৳50', '৳100', '৳500']) expect(screen.getByText(note)).toBeTruthy();
    expect(screen.queryByText('৳200')).toBeNull();
    expect(screen.queryByText('৳1,000')).toBeNull();
    fireEvent.click(screen.getByText('৳100'));
    expect(screen.getByLabelText('Amount tendered (৳)')).toHaveProperty('value', '100');
  });

  it('keeps the discount behind its own row, and a discount shows the breakdown', async () => {
    useSessionStore.getState().login(OWNER);
    fillCart();
    render(createElement(CheckoutScreen));

    expect(screen.getByText('None')).toBeTruthy();
    expect(screen.queryByText('Subtotal')).toBeNull();
    fireEvent.click(screen.getByLabelText('Discount'));
    fireEvent.click(screen.getByLabelText('Amount'));
    fireEvent.change(screen.getByLabelText('Checkout discount'), { target: { value: '2' } });
    expect(screen.getByText('Subtotal')).toBeTruthy();
  });
});
