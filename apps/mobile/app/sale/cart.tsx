import { memo, useContext, useEffect, useState } from "react";
import { FlatList, Pressable, View } from "react-native";
import { Text } from "../../components/ui/Text";
import { router } from "expo-router";
import Feather from "@expo/vector-icons/Feather";
import { colors } from "@muthoy/constants";
import type { Paisa } from "@muthoy/types";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { DosageFormTag } from "../../components/medicine/DosageFormBadge";
import {
  EXPIRY_TONE_CLASS,
  QuantityStepper,
  SaleStepHeader,
  expiryNote,
} from "../../components/sale/SaleParts";
import { EmptyState } from "../../components/ui/EmptyState";
import { getActiveBatchForMedicine } from "../../db/sales";
import { applyDiscount } from "../../domain/discounts";
import type { CatalogKey } from "../../i18n/catalog";
import { fillTemplate } from "../../i18n/display";
import type { FormatterLocale } from "../../i18n/formatters";
import { useCartStore, type CartLine } from "../../state/cartStore";
import { EMPTY_CHECKOUT_SNAPSHOT, holdCurrentSale } from "../../state/holdCurrentSale";
import { useI18n } from "../../state/localeStore";
import { useSessionStore } from "../../state/sessionStore";

/** Shown while a quantity is being typed: one tap for the usual strip counts. */
const QUICK_QUANTITIES = [1, 5, 10, 20] as const;

export default function CartScreen() {
  const { t, locale, formatNumber, formatMoney } = useI18n();
  const bottomInset = useContext(SafeAreaInsetsContext)?.bottom ?? 0;
  const session = useSessionStore((state) => state.session);
  const items = useCartStore((state) => state.items);
  const updateQuantity = useCartStore((state) => state.updateQuantity);
  const removeItem = useCartStore((state) => state.removeItem);
  const updateQuote = useCartStore((state) => state.updateQuote);
  const clearCart = useCartStore((state) => state.clear);
  const resumedDraftId = useCartStore((state) => state.resumedDraftId);
  const total = useCartStore((state) => state.total());
  const [holding, setHolding] = useState(false);
  const medicineIds = items
    .map((item) => item.medicineId)
    .sort()
    .join("|");
  useEffect(() => {
    if (!session) return;
    let current = true;
    void Promise.all(
      items.map(async (item) => {
        const batch = await getActiveBatchForMedicine(
          session.shopId,
          item.medicineId,
        );
        if (current && batch)
          updateQuote(item.medicineId, {
            batchId: batch.id,
            unitPrice: batch.salePrice,
            availableQuantity: batch.quantityAvailable,
            expiryDate: batch.expiryDate,
          });
      }),
    );
    return () => {
      current = false;
    };
    // Refresh when cart membership changes; quote writes do not retrigger it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [medicineIds, session?.shopId, updateQuote]);

  const pieces = items.reduce((sum, item) => sum + item.quantity, 0);
  const subtitle = items.length
    ? `${fillTemplate(t(items.length === 1 ? "cartLinesOne" : "cartLinesMany"), { count: formatNumber(items.length) })} · ${fillTemplate(t(pieces === 1 ? "cartPiecesOne" : "cartPiecesMany"), { count: formatNumber(pieces) })}`
    : undefined;

  // The same hold the payment screen runs (state/holdCurrentSale.ts), before
  // any payment detail exists, so the snapshot is the empty one.
  const hold = async () => {
    if (!session || holding) return;
    setHolding(true);
    try {
      await holdCurrentSale({
        session,
        items,
        checkoutSnapshot: EMPTY_CHECKOUT_SNAPSHOT,
        clearCart,
        t,
      });
    } finally {
      setHolding(false);
    }
  };

  return (
    <View className="flex-1 bg-canvas">
      <SaleStepHeader title={t("cartTitle")} subtitle={subtitle} onBack={() => router.back()} />
      <FlatList
        data={items}
        keyExtractor={(item) => item.medicineId}
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="flex-grow px-[16px] pb-[16px] pt-[16px]"
        ListEmptyComponent={
          <EmptyState
            icon="shopping-bag"
            title={t("cartEmptyTitle")}
            message={t("cartEmptyMessage")}
            actionLabel={t("findMedicinesLabel")}
            onAction={() => router.dismissTo("/sale")}
          />
        }
        renderItem={({ item, index }) => (
          // Store actions are passed as-is (stable), so a +/− re-renders only
          // the row whose line changed, never every row in the cart.
          <CartRow
            item={item}
            isFirst={index === 0}
            isLast={index === items.length - 1}
            t={t}
            locale={locale}
            formatNumber={formatNumber}
            formatMoney={formatMoney}
            onQuantityChange={updateQuantity}
            onRemove={removeItem}
          />
        )}
        ListFooterComponent={
          items.length > 0 ? (
            <View className="mt-[12px] gap-[8px]">
              <Pressable
                onPress={() => router.dismissTo("/sale")}
                accessibilityRole="button"
                accessibilityLabel={t("addMoreMedicinesLabel")}
                className="h-[48px] flex-row items-center justify-center gap-[8px] rounded-xl border border-dashed border-auth-placeholder active:opacity-70"
              >
                <Feather name="plus" size={18} color={colors.authHeroEnd} />
                <Text className="font-sans-semibold text-[16px] text-auth-heroEnd">
                  {t("addMoreMedicinesLabel")}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => router.push("/sale/held")}
                accessibilityRole="button"
                accessibilityLabel={t("viewHeldSalesLabel")}
                hitSlop={8}
                className="items-center py-[8px] active:opacity-70"
              >
                <Text className="font-sans text-[14px] text-midGray">{t("viewHeldSalesLabel")}</Text>
              </Pressable>
            </View>
          ) : null
        }
      />
      {items.length > 0 ? (
        // Fixed to the foot of the screen; the tab bar is hidden on this step
        // (components/navigation/AppNavigationShell.tsx).
        <View
          className="gap-[12px] border-t border-auth-fieldBorder bg-white px-[16px] pt-[14px]"
          style={{ paddingBottom: 14 + bottomInset }}
        >
          <View className="flex-row items-baseline justify-between">
            <Text className="font-sans text-[16px] text-auth-label">{t("totalLabel")}</Text>
            <Text className="font-mono-medium text-[26px] text-richBlack">{formatMoney(total)}</Text>
          </View>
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
              onPress={() => router.push("/sale/checkout")}
              accessibilityRole="button"
              accessibilityLabel={t("proceedToCheckoutLabel")}
              className="h-[56px] flex-1 items-center justify-center rounded-xl bg-brand-green active:opacity-70"
            >
              <Text className="font-sans-bold text-[19px] text-white">{t("proceedToCheckoutLabel")}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const CartRow = memo(function CartRow({
  item,
  isFirst,
  isLast,
  t,
  locale,
  formatNumber,
  formatMoney,
  onQuantityChange,
  onRemove,
}: {
  item: CartLine;
  isFirst: boolean;
  isLast: boolean;
  t: (key: CatalogKey) => string;
  locale: FormatterLocale;
  formatNumber: (value: number) => string;
  formatMoney: (value: Paisa) => string;
  onQuantityChange: (medicineId: string, quantity: number) => void;
  onRemove: (medicineId: string) => void;
}) {
  const [isTyping, setIsTyping] = useState(false);
  const setQuantity = (quantity: number) => onQuantityChange(item.medicineId, quantity);
  const lineTotal = applyDiscount(
    item.unitPrice,
    item.quantity,
    item.discount,
  ).lineTotal;
  const maximum = item.availableQuantity ?? Number.MAX_SAFE_INTEGER;
  const expiry = expiryNote(item.expiryDate, { t, locale, formatNumber });
  // The rows draw one card between them: outer edges in the card border, a
  // light rule between rows.
  const edges = `${isFirst ? "rounded-t-xl border-t border-t-auth-fieldBorder" : "border-t border-t-auth-neutralFill"} ${isLast ? "rounded-b-xl border-b border-b-auth-fieldBorder" : ""}`;
  return (
    <View className={`gap-[10px] border-x border-auth-fieldBorder bg-white px-[16px] py-[14px] ${edges}`}>
      <View className="flex-row gap-[12px]">
        <View className="min-w-0 flex-1 gap-[2px]">
          <Text className="font-sans-semibold text-[16px] text-richBlack">{item.medicineName}</Text>
          <View className="flex-row flex-wrap items-center gap-[6px]">
            {/* Tablet vs capsule of the same name, told apart at a glance. */}
            <DosageFormTag type={item.dosageForm} strength={item.strength} />
            <View className="flex-row items-baseline">
              <Text className="font-mono text-[13px] text-gray-600">{formatMoney(item.unitPrice)}</Text>
              <Text className="font-sans text-[13px] text-gray-600"> {t("perPieceLabel")}</Text>
            </View>
          </View>
          {expiry ? (
            <Text className={`text-[13px] ${EXPIRY_TONE_CLASS[expiry.tone]}`}>{expiry.text}</Text>
          ) : null}
        </View>
        <View className="items-end gap-[8px]">
          <QuantityStepper
            name={item.medicineName}
            quantity={item.quantity}
            maximum={maximum}
            onChange={setQuantity}
            onRemove={() => onRemove(item.medicineId)}
            onFocus={() => setIsTyping(true)}
            onBlur={() => setIsTyping(false)}
          />
          <Text className="font-mono-medium text-[16px] text-richBlack">{formatMoney(lineTotal)}</Text>
        </View>
      </View>
      {isTyping ? (
        <View className="flex-row gap-[8px]">
          {QUICK_QUANTITIES.map((quantity) => {
            const isChosen = item.quantity === quantity;
            return (
              <Pressable
                key={quantity}
                disabled={quantity > maximum}
                onPress={() => setQuantity(quantity)}
                accessibilityRole="button"
                accessibilityLabel={`Set ${item.medicineName} quantity to ${quantity}`}
                className={`h-[40px] flex-1 items-center justify-center rounded-[10px] ${isChosen ? "border border-brand-green bg-brand-softGreen" : "bg-auth-neutralFill"} active:opacity-70 disabled:opacity-30`}
              >
                <Text className={`font-sans-semibold text-[15px] ${isChosen ? "text-brand-deepGreen" : "text-auth-label"}`}>
                  {formatNumber(quantity)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {item.quantity > maximum ? (
        <View className="flex-row items-start gap-[8px] rounded-lg bg-errorBg p-[8px]">
          <Feather name="alert-triangle" size={14} color={colors.error} />
          <Text className="flex-1 font-sans text-[13px] text-error">
            {t("insufficientStockAvailableLabel")} {formatNumber(maximum)}
          </Text>
        </View>
      ) : null}
    </View>
  );
});
