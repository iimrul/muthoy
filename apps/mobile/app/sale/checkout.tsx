import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "../../components/ui/Text";
import { appAlert } from "../../components/ui/AppAlert";
import { AppTextInput as TextInput } from "../../components/ui/AppTextInput";
import { router } from "expo-router";
import Feather from "@expo/vector-icons/Feather";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { colors } from "@muthoy/constants";
import { asPaisa, subtractPaisa, type Paisa } from "@muthoy/types";
import { parseTakaTextToPaisa } from "@muthoy/utils";
import { checkoutCustomerSchema } from "@muthoy/validation";
import { MedicineTextScanner } from "../../components/scanner/MedicineTextScanner";
import { PrescriptionLinesReview } from "../../components/sale/PrescriptionLinesReview";
import { CheckoutLineRow, DisclosureRow, SaleStepHeader } from "../../components/sale/SaleParts";
import { listCustomers, type CustomerListItem } from "../../db/customers";
import { DayClosedError, StaleSessionError } from "../../db/errors";
import {
  createSaleTransaction,
  getActiveBatchForMedicine,
  searchMedicinesForSale,
  SaleQuoteChangedError,
} from "../../db/sales";
import {
  cancelSaleDraft,
  createCancelledSaleDraft,
} from "../../db/saleDrafts";
import {
  DiscountFields,
  type CheckoutDiscountType,
} from "../../components/sale/DiscountFields";
import { applyDiscount } from "../../domain/discounts";
import { paisaToTakaText } from "../../domain/export";
import {
  buildPrescriptionLines,
  type PrescriptionLine,
} from "../../domain/prescriptionLines";
import { createLatestRequestGuard } from "../../domain/latestRequestGuard";
import {
  checkoutDiscountAmount,
  type CheckoutDiscount,
} from "../../domain/pricing";
import type { SalePaymentRequest } from "../../domain/salePayment";
import { getDeviceId } from "../../native/deviceId";
import { runNotificationChecks } from "../../native/notifications";
import { playSaleBeep } from "../../native/scanSound";
import { useCartStore } from "../../state/cartStore";
import type { CheckoutSnapshot } from "../../domain/checkoutSnapshot";
import { fillTemplate } from "../../i18n/display";
import { useI18n } from "../../state/localeStore";
import { holdCurrentSale } from "../../state/holdCurrentSale";
import { captureSessionFor } from "../../state/sessionGuard";
import { useSessionStore } from "../../state/sessionStore";
import { usePermission } from "../../state/usePermission";
import { triggerSyncNow } from "../../sync";
import { getTaxSettings, type TaxSettings } from "../../db/settings";
import { extractInclusiveTax } from "../../domain/tax";

type PaymentType = "cash" | "credit" | "split";
// The shared control owns this shape now; aliased rather than re-declared so
// the two cannot drift apart (Phase C Pass 1).
type DiscountType = CheckoutDiscountType;

// Bangladesh notes. The payment screen offers "exact" and the first few notes
// that cover the total, not every note (founder-approved canvas, 2026-12-15).
const BD_NOTES = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
const QUICK_NOTE_COUNT = 3;
const FIELD_CLASS =
  "h-[48px] rounded-xl border border-fieldBorder bg-white px-[14px] font-sans text-[16px]";

function percentBasisPoints(
  text: string,
  invalidMessage: string,
  maximumMessage: string,
): number {
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) throw new Error(invalidMessage);
  const value =
    Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  if (value > 10_000) throw new Error(maximumMessage);
  return value;
}

export default function CheckoutScreen() {
  const { t, formatNumber, formatMoney } = useI18n();
  const session = useSessionStore((state) => state.session);
  const { isAllowed: canDiscount } = usePermission("sale_discount");
  const items = useCartStore((state) => state.items);
  const subtotal = useCartStore((state) => state.total());
  const clearCart = useCartStore((state) => state.clear);
  const addItem = useCartStore((state) => state.addItem);
  const updateQuantity = useCartStore((state) => state.updateQuantity);
  const removeItem = useCartStore((state) => state.removeItem);
  const updateQuote = useCartStore((state) => state.updateQuote);
  const cartRevision = useCartStore((state) => state.revision);
  const heldSnapshot = useCartStore((state) => state.checkoutSnapshot);
  const resumedDraftId = useCartStore((state) => state.resumedDraftId);
  const resumedDraftDeviceId = useCartStore(
    (state) => state.resumedDraftDeviceId,
  );
  const [paymentType, setPaymentType] = useState<PaymentType>(
    heldSnapshot?.paymentType ?? "cash",
  );
  const [cashText, setCashText] = useState(heldSnapshot?.cashText ?? "");
  const [discountType, setDiscountType] = useState<DiscountType>(
    heldSnapshot?.discountType ?? "none",
  );
  const [discountText, setDiscountText] = useState(
    heldSnapshot?.discountText ?? "",
  );
  const [customers, setCustomers] = useState<CustomerListItem[]>([]);
  const [customerQuery, setCustomerQuery] = useState("");
  const [customerId, setCustomerId] = useState<string | null>(
    heldSnapshot?.customerId ?? null,
  );
  const [newCustomer, setNewCustomer] = useState(
    heldSnapshot?.newCustomer ?? false,
  );
  const [customerName, setCustomerName] = useState(
    heldSnapshot?.customerName ?? "",
  );
  const [customerPhone, setCustomerPhone] = useState(
    heldSnapshot?.customerPhone ?? "",
  );
  const [prescriptionNo, setPrescriptionNo] = useState(
    heldSnapshot?.prescriptionNo ?? "",
  );
  const [patientName, setPatientName] = useState(
    heldSnapshot?.patientName ?? "",
  );
  const [prescriberName, setPrescriberName] = useState(
    heldSnapshot?.prescriberName ?? "",
  );
  const [imageUri, setImageUri] = useState<string | null>(
    heldSnapshot?.imageUri ?? null,
  );
  const [scannerVisible, setScannerVisible] = useState(false);
  // W2-01 section 6.2.4. Recognised prescription text, matched against this
  // shop's stock. State only — never persisted, and never written to the
  // sale: the attachment is the record, this list is a working aid.
  const [prescriptionLines, setPrescriptionLines] = useState<
    PrescriptionLine[]
  >([]);
  const [prescriptionNotice, setPrescriptionNotice] = useState<string | null>(
    null,
  );
  const [prescriptionGuard] = useState(() => createLatestRequestGuard());
  const [refreshedTotal, setRefreshedTotal] = useState<Paisa | null>(null);
  const [refreshedAllocation, setRefreshedAllocation] = useState<
    { batchId: string; quantity: number; unitPrice: Paisa }[] | null
  >(null);
  const [confirmedQuoteRevision, setConfirmedQuoteRevision] = useState<
    number | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [holding, setHolding] = useState(false);
  const [taxSettings, setTaxSettings] = useState<TaxSettings>({ rateBp: 0, label: "VAT" });
  const bottomInset = useContext(SafeAreaInsetsContext)?.bottom ?? 0;
  const [showLines, setShowLines] = useState(false);
  // A held sale reopens with what it carried in view: its discount and
  // prescription sections start open instead of hiding filled-in fields.
  const [isDiscountOpen, setIsDiscountOpen] = useState(() =>
    Boolean(heldSnapshot && heldSnapshot.discountType !== "none"),
  );
  const [isPrescriptionOpen, setIsPrescriptionOpen] = useState(() =>
    Boolean(
      heldSnapshot?.prescriptionNo.trim() ||
        heldSnapshot?.patientName.trim() ||
        heldSnapshot?.prescriberName.trim() ||
        heldSnapshot?.imageUri ||
        items.some((item) => item.requiresPrescription),
    ),
  );
  const customerRequest = useRef(0);
  const medicineIds = items.map((item) => item.medicineId).sort().join("|");
  const quoteConfirmed =
    refreshedTotal !== null && confirmedQuoteRevision === cartRevision;

  const loadCustomers = useCallback(
    async (query?: string) => {
      if (!session) return;
      const request = ++customerRequest.current;
      try {
        const rows = await listCustomers(session.shopId, query);
        if (request === customerRequest.current) setCustomers(rows);
      } catch {
        if (request === customerRequest.current)
          setError(t("customerSearchFailedLabel"));
      }
    },
    [session, t],
  );

  useEffect(() => {
    if (!session || !medicineIds) return;
    let current = true;
    const refresh = async () => {
      await Promise.all(
        useCartStore.getState().items.map(async (item) => {
          const batch = await getActiveBatchForMedicine(
            session.shopId,
            item.medicineId,
          );
          if (!current) return;
          updateQuote(item.medicineId, batch
            ? {
                batchId: batch.id,
                unitPrice: batch.salePrice,
                availableQuantity: batch.quantityAvailable,
                expiryDate: batch.expiryDate,
              }
            : {
                batchId: item.batchId,
                unitPrice: item.unitPrice,
                availableQuantity: 0,
                expiryDate: item.expiryDate ?? null,
              });
        }),
      );
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 5_000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [medicineIds, session, updateQuote]);

  useEffect(() => {
    if (!session || !heldSnapshot || heldSnapshot.paymentType === "cash")
      return;
    const timer = setTimeout(() => void loadCustomers(), 0);
    return () => clearTimeout(timer);
  }, [heldSnapshot, loadCustomers, session]);
  useEffect(() => {
    if (!session) return;
    let current = true;
    void getTaxSettings(session.shopId).then((settings) => {
      if (current) setTaxSettings(settings);
    }).catch(() => undefined);
    return () => { current = false; };
  }, [session]);
  if (!session) return null;

  let discount: CheckoutDiscount | undefined;
  let discountError: string | null = null;
  try {
    if (canDiscount && discountType === "amount" && discountText.trim())
      discount = { type: "amount", amount: parseTakaTextToPaisa(discountText) };
    if (canDiscount && discountType === "percentage" && discountText.trim())
      discount = {
        type: "percentage",
        basisPoints: percentBasisPoints(
          discountText,
          t("invalidDiscountPercentLabel"),
          t("discountMaximumLabel"),
        ),
      };
  } catch (caught) {
    discountError =
      discountType === "percentage" && caught instanceof Error
        ? caught.message
        : t("invalidDiscountLabel");
  }
  const discountAmount = discount
    ? checkoutDiscountAmount(subtotal, discount)
    : asPaisa(0);
  const total = quoteConfirmed && refreshedTotal !== null
    ? refreshedTotal
    : asPaisa(subtotal - discountAmount);
  const displayedTax = extractInclusiveTax(total, taxSettings.rateBp);
  // UI-level pre-check only, using the same availableQuantity Cart's own
  // live quote-refresh effect already keeps current — createSaleTransaction
  // (db/sales.ts) remains the sole authoritative stock/FEFO validation at
  // submit time; this only stops an obviously-doomed submit early and
  // matches the prototype's own Confirm-button disable behavior.
  const hasStockIssue = items.some(
    (item) => item.quantity > (item.availableQuantity ?? Number.MAX_SAFE_INTEGER),
  );

  const choosePayment = (type: PaymentType) => {
    setPaymentType(type);
    setError(null);
    if (type !== "cash") void loadCustomers();
  };
  const customerFields = () => {
    if (paymentType === "cash") return {};
    if (!newCustomer) {
      if (!customerId)
        throw new Error(t("selectOrCreateCustomerLabel"));
      return { customerId };
    }
    const parsed = checkoutCustomerSchema.safeParse({
      name: customerName,
      phone: customerPhone,
    });
    if (!parsed.success)
      throw new Error(
        t("invalidCustomerDetailsLabel"),
      );
    return { newCustomer: parsed.data };
  };
  const payment = (): SalePaymentRequest => {
    if (total === 0) return { type: "free" };
    if (paymentType === "credit") return { type: "credit" };
    const amount = parseTakaTextToPaisa(cashText);
    return paymentType === "split"
      ? { type: "split", cashApplied: amount }
      : { type: "cash", tendered: amount };
  };

  const confirm = async () => {
    const guard = captureSessionFor(session);
    if (!guard) return;
    setError(null);
    if (!items.length) return setError(t("cartEmptyErrorLabel"));
    if (discountError) return setError(discountError);
    try {
      const selectedPayment = payment();
      const customer = customerFields();
      setSubmitting(true);
      const result = await createSaleTransaction({
        shopId: session.shopId,
        staffId: session.userId,
        isStillActive: guard.isStillActive,
        payment: selectedPayment,
        ...customer,
        discount,
        quotedTotal: total,
        confirmedQuote:
          quoteConfirmed && refreshedTotal !== null && refreshedAllocation
            ? { total: refreshedTotal, allocation: refreshedAllocation }
            : undefined,
        // medicineId: the quote is compared as the customer sees it, so FEFO
        // drawing the same units from a second batch at the same price no
        // longer forces a re-confirm (db/sales.ts customerQuoteDiffers).
        quotedAllocation: items.map((item) => ({
          batchId: item.batchId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          medicineId: item.medicineId,
        })),
        prescription: {
          prescriptionNo: prescriptionNo.trim() || undefined,
          patientName: patientName.trim() || undefined,
          prescriberName: prescriberName.trim() || undefined,
        },
        prescriptionImageUri: imageUri ?? undefined,
        draftId: resumedDraftId ?? undefined,
        currentDeviceId: resumedDraftId
          ? (resumedDraftDeviceId ?? undefined)
          : undefined,
        lines: items.map((item) => ({
          medicineId: item.medicineId,
          quantity: item.quantity,
        })),
      });
      clearCart();
      // The prototype's confirmation beep: the sale is saved, the cashier can
      // look up from the screen (fire-and-forget, silent on silent mode).
      playSaleBeep();
      void triggerSyncNow(session.shopId);
      void runNotificationChecks(session.shopId).catch(() => undefined);
      if (!guard.isStale())
        router.replace({
          pathname: "./confirmation",
          params: {
            invoiceNo: result.invoiceNo,
            total: String(result.total),
            paymentType: selectedPayment.type,
            change: String(result.change),
          },
        });
    } catch (caught) {
      if (caught instanceof SaleQuoteChangedError) {
        setRefreshedTotal(caught.refreshedTotal);
        setRefreshedAllocation(caught.refreshedAllocation);
        setConfirmedQuoteRevision(cartRevision);
        setError(t("quoteChangedReviewLabel"));
      } else if (caught instanceof DayClosedError) {
        setError(t("dayClosedErrorLabel"));
      } else if (caught instanceof StaleSessionError) {
        setError(t("activeUserChangedNotSavedLabel"));
      } else
        setError(t("checkoutFailedUnchangedLabel"));
    } finally {
      setSubmitting(false);
    }
  };

  // Hold is shared with the cart (state/holdCurrentSale.ts): the same
  // db/saleDrafts.ts write as before, carrying this screen's snapshot.
  const hold = async () => {
    if (!items.length) return;
    const checkoutSnapshot: CheckoutSnapshot = {
      paymentType,
      cashText,
      discountType,
      discountText,
      customerId,
      newCustomer,
      customerName,
      customerPhone,
      prescriptionNo,
      patientName,
      prescriberName,
      imageUri,
    };
    setHolding(true);
    try {
      await holdCurrentSale({ session, items, checkoutSnapshot, clearCart, t });
    } finally {
      setHolding(false);
    }
  };
  const cancelCurrent = async () => {
    if (!session) return;
    const guard = captureSessionFor(session);
    if (!guard) return;
    try {
      if (resumedDraftId && resumedDraftDeviceId) {
        await cancelSaleDraft(
          session.shopId,
          session.userId,
          resumedDraftId,
          resumedDraftDeviceId,
          guard.isStillActive,
        );
        triggerSyncNow(session.shopId);
      } else if (items.length) {
        await createCancelledSaleDraft({
          shopId: session.shopId,
          actorUserId: session.userId,
          originDeviceId: getDeviceId(),
          isStillActive: guard.isStillActive,
          items: items.map((item) => ({
            medicineId: item.medicineId,
            quantity: item.quantity,
          })),
          checkoutSnapshot: {
            paymentType,
            cashText,
            discountType,
            discountText,
            customerId,
            newCustomer,
            customerName,
            customerPhone,
            prescriptionNo,
            patientName,
            prescriberName,
            imageUri,
          },
          prescriptionImageUri: imageUri ?? undefined,
          prescription: { prescriptionNo, patientName, prescriberName },
        });
        triggerSyncNow(session.shopId);
      }
      if (guard.isStale()) return;
      clearCart();
      router.dismissTo("/sale");
    } catch {
      if (!guard.isStale())
        appAlert(
          t("couldNotCancelSaleLabel"),
          t("tryAgainLabel"),
        );
    }
  };

  let change: Paisa | null = null;
  let remainingCredit: Paisa | null = null;
  try {
    const cash = parseTakaTextToPaisa(cashText);
    if (paymentType === "cash" && cash >= total)
      change = subtractPaisa(cash, total);
    if (paymentType === "split" && cash < total)
      remainingCredit = asPaisa(total - cash);
  } catch {
    /* validate on submit */
  }
  // The image has already gone back to setImageUri by the time this runs, so
  // an unreadable prescription costs nothing: the capture stays attached, the
  // sale stays completable, and this is a notice rather than an error.
  const handlePrescriptionRecognition = async (recognizedText: string | null) => {
    const requestId = prescriptionGuard.start();
    if (!session || !recognizedText?.trim()) {
      setPrescriptionLines([]);
      setPrescriptionNotice(t("prescriptionUnreadableNotice"));
      return;
    }
    // A prescription is a multi-item list, the same shape as an invoice, so
    // domain/prescriptionLines.ts drives it through the extractor
    // purchase-create.tsx already uses and the sale scan's exact-match rule.
    const matched = await buildPrescriptionLines(recognizedText, (name) =>
      searchMedicinesForSale(session.shopId, name),
    );
    // A second capture while this one was matching wins; this one is dropped.
    if (!prescriptionGuard.isLatest(requestId)) return;
    setPrescriptionLines(matched);
    setPrescriptionNotice(
      matched.length === 0 ? t("prescriptionUnreadableNotice") : null,
    );
  };

  // Founder-approved (plan section 6.2.4 left it open): a confirmed line goes
  // through the cart store's own addItem — same stock ceiling the Sale screen
  // uses — and then resets the quote, so the total is recomputed and the sale
  // has to be reconfirmed before it commits. No second write path.
  const addPrescriptionLine = (line: PrescriptionLine) => {
    if (!line.match) return;
    const added = addItem({
      medicineId: line.match.medicineId,
      medicineName: line.match.name,
      batchId: line.match.batchId,
      batchNo: line.match.batchNo ?? undefined,
      quantity: 1,
      unitPrice: line.match.unitPrice,
      expiryDate: line.match.expiryDate,
      availableQuantity: line.match.availableQuantity,
    });
    if (!added) {
      setError(t("cartQuantityAtStockLimitLabel"));
      return;
    }
    setError(null);
    resetQuote();
    setPrescriptionLines((current) =>
      current.map((row) => (row.id === line.id ? { ...row, isAdded: true } : row)),
    );
  };

  const resetQuote = () => {
    setRefreshedTotal(null);
    setRefreshedAllocation(null);
    setConfirmedQuoteRevision(null);
  };

  const pieces = items.reduce((sum, item) => sum + item.quantity, 0);
  const subtitle = items.length
    ? `${fillTemplate(t(items.length === 1 ? "cartLinesOne" : "cartLinesMany"), { count: formatNumber(items.length) })} · ${fillTemplate(t(pieces === 1 ? "cartPiecesOne" : "cartPiecesMany"), { count: formatNumber(pieces) })}`
    : undefined;
  // A line over its stock is the one thing that blocks the sale here, so the
  // list opens by itself to show which line it is.
  const linesOpen = showLines || hasStockIssue;
  // "250", not "250.00": the field shows what a cashier would type.
  const exactCashText = paisaToTakaText(total).replace(/\.00$/, "");
  let enteredCash: Paisa | null = null;
  try {
    enteredCash = cashText.trim() ? parseTakaTextToPaisa(cashText) : null;
  } catch {
    enteredCash = null;
  }
  const quickNotes = BD_NOTES.filter((note) => note * 100 >= total).slice(0, QUICK_NOTE_COUNT);
  const needsPrescription = items.some((item) => item.requiresPrescription);
  const hasPrescription = Boolean(
    prescriptionNo.trim() || patientName.trim() || prescriberName.trim() || imageUri,
  );

  return (
    <View className="flex-1 bg-canvas">
      <SaleStepHeader title={t("checkoutTitle")} subtitle={subtitle} onBack={() => router.back()} />
      <ScrollView
        contentContainerClassName="gap-[12px] px-[16px] pb-[24px] pt-[16px]"
        keyboardShouldPersistTaps="handled"
      >
        <View className="rounded-xl border border-auth-fieldBorder bg-white p-[16px]">
          <View className="flex-row items-end justify-between gap-[12px]">
            <View className="min-w-0 flex-1">
              <Text className="font-sans text-[14px] text-midGray">{t("totalLabel")}</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit className="font-mono-medium text-[34px] text-richBlack">
                {formatMoney(total)}
              </Text>
            </View>
            <Pressable
              onPress={() => setShowLines((open) => !open)}
              accessibilityRole="button"
              accessibilityLabel={linesOpen ? t("hideMedicinesLabel") : t("showMedicinesLabel")}
              accessibilityState={{ expanded: linesOpen }}
              hitSlop={8}
              className="flex-row items-center gap-[4px] py-[8px] active:opacity-70"
            >
              <Text className="font-sans-semibold text-[14px] text-auth-heroEnd">
                {linesOpen ? t("hideMedicinesLabel") : t("showMedicinesLabel")}
              </Text>
              <Feather name={linesOpen ? "chevron-up" : "chevron-down"} size={18} color={colors.authHeroEnd} />
            </Pressable>
          </View>
          {discountAmount > 0 || displayedTax > 0 ? (
            <View className="mt-[10px] gap-[4px] border-t border-auth-neutralFill pt-[10px]">
              <View className="flex-row justify-between">
                <Text className="font-sans text-[14px] text-midGray">{t("subtotalLabel")}</Text>
                <Text className="font-mono text-[14px] text-richBlack">{formatMoney(subtotal)}</Text>
              </View>
              {discountAmount > 0 ? (
                <View className="flex-row justify-between">
                  <Text className="font-sans text-[14px] text-error">{t("discountLabel")}</Text>
                  <Text className="font-mono text-[14px] text-error">-{formatMoney(discountAmount)}</Text>
                </View>
              ) : null}
              {displayedTax > 0 ? (
                <View className="flex-row justify-between">
                  <Text className="font-sans text-[14px] text-midGray">
                    {taxSettings.label} ({taxSettings.rateBp / 100}% {t("taxVat")})
                  </Text>
                  <Text className="font-mono text-[14px] text-midGray">{formatMoney(displayedTax)}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
          {linesOpen ? (
            <View className="mt-[12px] border-t border-auth-neutralFill">
              {items.map((item, index) => (
                <CheckoutLineRow
                  key={item.medicineId}
                  item={item}
                  lineTotal={applyDiscount(item.unitPrice, item.quantity, item.discount).lineTotal}
                  isFirst={index === 0}
                  t={t}
                  formatNumber={formatNumber}
                  formatMoney={formatMoney}
                  onQuantityChange={(quantity) => {
                    resetQuote();
                    updateQuantity(item.medicineId, quantity);
                  }}
                  onRemove={() => {
                    resetQuote();
                    removeItem(item.medicineId);
                  }}
                />
              ))}
            </View>
          ) : null}
        </View>
        <View className="flex-row gap-[4px] rounded-xl border border-auth-fieldBorder bg-white p-[4px]">
          {(["cash", "credit", "split"] as const).map((type) => {
            const isActive = paymentType === type;
            return (
              <Pressable
                key={type}
                onPress={() => choosePayment(type)}
                accessibilityRole="button"
                accessibilityState={{ selected: isActive }}
                className={`h-[44px] flex-1 items-center justify-center rounded-[9px] ${isActive ? "bg-auth-heroEnd" : "bg-white"} active:opacity-70`}
              >
                <Text className={`text-[16px] ${isActive ? "font-sans-bold text-white" : "font-sans-semibold text-auth-label"}`}>
                  {type === "cash"
                    ? t("cashLabel")
                    : type === "credit"
                      ? t("creditLabel")
                      : t("splitLabel")}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {paymentType !== "credit" ? (
          <View className="gap-[12px] rounded-xl border border-auth-fieldBorder bg-white p-[16px]">
            <Text className="font-sans-semibold text-[15px] text-auth-label">
              {paymentType === "split" ? t("cashPartLabel") : t("cashGivenLabel")}
            </Text>
            <View className="h-[56px] flex-row items-center gap-[8px] rounded-xl border-2 border-brand-green bg-white px-[14px]">
              <Text className="font-mono text-[22px] text-gray-600">৳</Text>
              <TextInput
                value={cashText}
                onChangeText={setCashText}
                keyboardType="decimal-pad"
                accessibilityLabel={
                  paymentType === "split" ? t("cashAmountLabel") : t("amountTenderedLabel")
                }
                className="h-[52px] min-w-0 flex-1 font-mono-medium text-[24px]"
              />
            </View>
            <View className="flex-row flex-wrap gap-[8px]">
              <Pressable
                onPress={() => setCashText(exactCashText)}
                accessibilityRole="button"
                accessibilityLabel={t("exactAmountLabel")}
                className={`h-[40px] items-center justify-center rounded-[10px] px-[14px] ${enteredCash === total ? "border border-brand-green bg-brand-softGreen" : "bg-auth-neutralFill"} active:opacity-70`}
              >
                <Text className={`font-sans-semibold text-[15px] ${enteredCash === total ? "text-brand-deepGreen" : "text-auth-label"}`}>
                  {t("exactAmountLabel")}
                </Text>
              </Pressable>
              {quickNotes.map((note) => {
                const isChosen = enteredCash === note * 100;
                return (
                  <Pressable
                    key={note}
                    onPress={() => setCashText(String(note))}
                    accessibilityRole="button"
                    className={`h-[40px] items-center justify-center rounded-[10px] px-[14px] ${isChosen ? "border border-brand-green bg-brand-softGreen" : "bg-auth-neutralFill"} active:opacity-70`}
                  >
                    <Text className={`font-mono-medium text-[15px] ${isChosen ? "text-brand-deepGreen" : "text-auth-label"}`}>
                      ৳{formatNumber(note)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {paymentType === "split" ? (
              <View className="flex-row items-center justify-between rounded-[10px] bg-warningBg px-[14px] py-[12px]">
                <Text className="font-sans-semibold text-[16px] text-auth-warningInk">{t("remainingCreditLabel")}</Text>
                <Text className="font-mono-medium text-[22px] text-auth-warningInk">
                  {remainingCredit === null ? "—" : formatMoney(remainingCredit)}
                </Text>
              </View>
            ) : change !== null ? (
              <View className="flex-row items-center justify-between rounded-[10px] bg-brand-softGreen px-[14px] py-[12px]">
                <Text className="font-sans-semibold text-[16px] text-brand-deepGreen">{t("giveChangeLabel")}</Text>
                <Text className="font-mono-medium text-[26px] text-brand-deepGreen">{formatMoney(change)}</Text>
              </View>
            ) : null}
          </View>
        ) : null}
        {paymentType !== "cash" ? (
          <View className="gap-[12px] rounded-xl border border-auth-fieldBorder bg-white p-[16px]">
            <View className="flex-row gap-[8px]">
              <Pressable
                onPress={() => setNewCustomer(false)}
                accessibilityRole="button"
                accessibilityState={{ selected: !newCustomer }}
                className={`h-[44px] flex-1 items-center justify-center rounded-[10px] border ${!newCustomer ? "border-brand-green bg-brand-softGreen" : "border-fieldBorder bg-white"} active:opacity-70`}
              >
                <Text className={`font-sans-semibold text-[15px] ${!newCustomer ? "text-brand-deepGreen" : "text-auth-label"}`}>
                  {t("existingLabel")}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setNewCustomer(true)}
                accessibilityRole="button"
                accessibilityState={{ selected: newCustomer }}
                className={`h-[44px] flex-1 items-center justify-center rounded-[10px] border ${newCustomer ? "border-brand-green bg-brand-softGreen" : "border-fieldBorder bg-white"} active:opacity-70`}
              >
                <Text className={`font-sans-semibold text-[15px] ${newCustomer ? "text-brand-deepGreen" : "text-auth-label"}`}>
                  {t("newCustomerLabel")}
                </Text>
              </Pressable>
            </View>
            {newCustomer ? (
              <>
                <TextInput
                  value={customerName}
                  onChangeText={setCustomerName}
                  placeholder={t("customerNamePlaceholder")}
                  className={FIELD_CLASS}
                />
                <TextInput
                  value={customerPhone}
                  onChangeText={setCustomerPhone}
                  placeholder={t("customerPhonePlaceholder")}
                  keyboardType="phone-pad"
                  className={FIELD_CLASS}
                />
              </>
            ) : (
              <>
                <TextInput
                  value={customerQuery}
                  onChangeText={(value) => {
                    setCustomerQuery(value);
                    setCustomerId(null);
                    void loadCustomers(value);
                  }}
                  placeholder={t("searchCustomersPlaceholder")}
                  className={FIELD_CLASS}
                />
                {customers.map((row) => (
                  <Pressable
                    key={row.id}
                    onPress={() => setCustomerId(row.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: customerId === row.id }}
                    className={`rounded-xl border px-[14px] py-[10px] ${customerId === row.id ? "border-brand-green bg-brand-softGreen" : "border-fieldBorder bg-white"} active:opacity-70`}
                  >
                    <Text className="font-sans-semibold text-[15px] text-richBlack">{row.name}</Text>
                    <Text className="font-sans text-[13px] text-midGray">{row.phone}</Text>
                  </Pressable>
                ))}
              </>
            )}
          </View>
        ) : null}
        <View className="overflow-hidden rounded-xl border border-auth-fieldBorder bg-white">
          {canDiscount ? (
            <>
              <DisclosureRow
                icon="tag"
                title={t("discountLabel")}
                value={discountAmount > 0 ? `-${formatMoney(discountAmount)}` : t("noDiscountValue")}
                isValueMoney={discountAmount > 0}
                isOpen={isDiscountOpen}
                hasDivider={false}
                onPress={() => setIsDiscountOpen((open) => !open)}
              />
              {isDiscountOpen ? (
                <View className="px-[16px] pb-[16px]">
                  <DiscountFields
                    type={discountType}
                    text={discountText}
                    onChange={(next) => {
                      setDiscountType(next.type);
                      setDiscountText(next.text);
                      // Unchanged: ANY discount edit invalidates the stale quote. The
                      // single callback exists so this stays one call, not two that
                      // can drift apart.
                      resetQuote();
                    }}
                    errorMessage={discountError}
                  />
                </View>
              ) : null}
            </>
          ) : null}
          <DisclosureRow
            icon="paperclip"
            title={t("prescriptionLabel")}
            value={hasPrescription ? t("addedValue") : t("optionalValue")}
            isValueMoney={false}
            isOpen={isPrescriptionOpen}
            hasDivider={canDiscount}
            onPress={() => setIsPrescriptionOpen((open) => !open)}
          />
          {isPrescriptionOpen ? (
            <View className="gap-[12px] px-[16px] pb-[16px]">
              {needsPrescription ? (
                <View className="flex-row items-start gap-[8px] rounded-[10px] bg-warningBg p-[12px]">
                  <Feather name="alert-triangle" size={16} color={colors.authWarningInk} />
                  <Text className="flex-1 font-sans text-[13px] text-auth-warningInk">
                    {t("prescriptionMedicineWarningLabel")}
                  </Text>
                </View>
              ) : null}
              <TextInput
                value={prescriptionNo}
                onChangeText={setPrescriptionNo}
                placeholder={t("prescriptionNumberPlaceholder")}
                className={FIELD_CLASS}
              />
              <TextInput
                value={patientName}
                onChangeText={setPatientName}
                placeholder={t("patientNamePlaceholder")}
                className={FIELD_CLASS}
              />
              <TextInput
                value={prescriberName}
                onChangeText={setPrescriberName}
                placeholder={t("prescriberNamePlaceholder")}
                className={FIELD_CLASS}
              />
              <Pressable
                onPress={() => setScannerVisible(true)}
                accessibilityRole="button"
                className="h-[48px] flex-row items-center justify-center gap-[8px] rounded-xl border border-brand-green bg-white active:opacity-70"
              >
                <Feather name="camera" size={18} color={colors.brandGreen} />
                <Text className="font-sans-semibold text-[15px] text-brand-green">
                  {imageUri
                    ? t("retakePrescriptionImageLabel")
                    : t("attachPrescriptionImageLabel")}
                </Text>
              </Pressable>
              {imageUri ? (
                <Text className="font-sans text-[13px] text-midGray">
                  {t("imageCapturedHint")}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
        <PrescriptionLinesReview
          lines={prescriptionLines}
          notice={prescriptionNotice}
          onAdd={addPrescriptionLine}
          // push, not replace: the cart and this screen stay on the stack, so
          // correcting one line does not discard a half-filled checkout.
          onSearch={(line) =>
            router.push({ pathname: "/sale", params: { q: line.rawText } })
          }
          onDismiss={() => {
            setPrescriptionLines([]);
            setPrescriptionNotice(null);
          }}
        />
        {/* Kept, but small and out of the thumb's way (founder 2026-12-15). */}
        <Pressable
          onPress={() => void cancelCurrent()}
          accessibilityRole="button"
          accessibilityLabel={t("cancelSaleLabel")}
          hitSlop={8}
          className="items-center self-center px-[12px] py-[8px] active:opacity-70"
        >
          <Text className="font-sans-semibold text-[15px] text-error">{t("cancelSaleLabel")}</Text>
        </Pressable>
      </ScrollView>
      {/* Fixed to the foot of the screen; the tab bar is hidden on this step
          (components/navigation/AppNavigationShell.tsx). */}
      <View
        className="gap-[10px] border-t border-auth-fieldBorder bg-white px-[16px] pt-[14px]"
        style={{ paddingBottom: 14 + bottomInset }}
      >
        {error ? <Text className="font-sans text-[14px] text-error">{error}</Text> : null}
        <View className="flex-row gap-[12px]">
          {!resumedDraftId ? (
            <Pressable
              onPress={() => void hold()}
              disabled={holding}
              accessibilityRole="button"
              accessibilityLabel={t("holdSaleLabel")}
              className="h-[56px] w-[116px] flex-row items-center justify-center gap-[8px] rounded-xl border border-fieldBorder bg-white px-[8px] active:opacity-70 disabled:opacity-50"
            >
              <Feather name="pause-circle" size={18} color={colors.authLabel} />
              <Text numberOfLines={1} adjustsFontSizeToFit className="font-sans-semibold text-[16px] text-auth-label">
                {holding ? t("holdingSaleLabel") : t("holdSaleLabel")}
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={confirm}
            disabled={submitting || hasStockIssue}
            accessibilityRole="button"
            accessibilityLabel={
              hasStockIssue
                ? t("insufficientStockLabel")
                : quoteConfirmed
                  ? t("confirmRefreshedTotalLabel")
                  : t("confirmSaleLabel")
            }
            className="h-[56px] flex-1 items-center justify-center rounded-xl bg-brand-green px-[8px] active:opacity-70 disabled:opacity-50"
          >
            <Text numberOfLines={1} adjustsFontSizeToFit className="font-sans-bold text-[19px] text-white">
              {hasStockIssue
                ? t("insufficientStockLabel")
                : submitting
                  ? t("savingSaleLabel")
                  : quoteConfirmed
                    ? t("confirmRefreshedTotalLabel")
                    : t("confirmSaleLabel")}
            </Text>
          </Pressable>
        </View>
      </View>
      <MedicineTextScanner
        visible={scannerVisible}
        mode="prefill"
        captureOnly
        onClose={() => setScannerVisible(false)}
        onTextRecognized={() => undefined}
        onImageCaptured={setImageUri}
        onCaptureRecognition={(text) => void handlePrescriptionRecognition(text)}
      />
    </View>
  );
}
