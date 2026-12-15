import { useContext } from "react";
import { Pressable, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { colors } from "@muthoy/constants";
import type { Paisa } from "@muthoy/types";
import { daysUntilExpiry } from "@muthoy/utils";
import { AppTextInput as TextInput } from "../ui/AppTextInput";
import { Text } from "../ui/Text";
import { parseIsoDate } from "../../domain/calendarMonth";
import type { CatalogKey } from "../../i18n/catalog";
import { fillTemplate } from "../../i18n/display";
import { calendarDateFormatter, type FormatterLocale } from "../../i18n/formatters";
import type { CartLine } from "../../state/cartStore";
import { useI18n } from "../../state/localeStore";

// components/sale/SaleParts.tsx — the pieces the sale list, the cart and the
// payment screen share (UI polish step 5, founder-approved 2026-12-15).
// Presentation only: no reads, no writes, no money arithmetic.

/** An expiry closer than this is called out in amber. */
export const NEAR_EXPIRY_DAYS = 60;
/** Stock at or below this reads "কম স্টক" in red on the sale list. */
export const LOW_STOCK_LIMIT = 20;

export type ExpiryTone = "normal" | "soon" | "expired";

export const EXPIRY_TONE_CLASS: Record<ExpiryTone, string> = {
  normal: "font-sans text-midGray",
  soon: "font-sans-semibold text-amber-700",
  expired: "font-sans-semibold text-error",
};

interface ExpiryWords {
  t: (key: CatalogKey) => string;
  locale: FormatterLocale;
  formatNumber: (value: number) => string;
}

/**
 * "মেয়াদ 30 সেপ্টে 2027", or "মেয়াদ শেষ 31 দিনে" once it is near, or
 * "মেয়াদোত্তীর্ণ". Days are counted on the Dhaka calendar, from the real
 * expiry date, at read time (CLAUDE.md rule 3).
 */
export function expiryNote(
  expiryDate: string | null | undefined,
  { t, locale, formatNumber }: ExpiryWords,
  now: Date = new Date(),
): { text: string; tone: ExpiryTone } | null {
  if (!expiryDate) return null;
  const days = daysUntilExpiry(expiryDate, now);
  if (days !== null && days < 0) return { text: t("expiredLabel"), tone: "expired" };
  if (days === 0) return { text: t("saleRowExpiresToday"), tone: "soon" };
  if (days !== null && days < NEAR_EXPIRY_DAYS) {
    return { text: fillTemplate(t("saleRowExpiresIn"), { days: formatNumber(days) }), tone: "soon" };
  }
  const parsed = parseIsoDate(expiryDate);
  const date = parsed
    ? calendarDateFormatter(locale).format(new Date(Date.UTC(parsed.year, parsed.month, parsed.day)))
    : expiryDate;
  return { text: fillTemplate(t("saleRowExpiry"), { date }), tone: "normal" };
}

/** The cart's and the payment screen's header: back, title, one line under it. */
export function SaleStepHeader({ title, subtitle, onBack }: { title: string; subtitle?: string; onBack: () => void }) {
  const topInset = useContext(SafeAreaInsetsContext)?.top ?? 0;
  const { t } = useI18n();
  return (
    <View className="flex-row items-center gap-[4px] pl-[8px] pr-[16px]" style={{ paddingTop: topInset + 20 }}>
      <Pressable
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel={t("goBack")}
        className="h-[44px] w-[44px] items-center justify-center rounded-full active:opacity-70"
      >
        <Feather name="chevron-left" size={24} color={colors.richBlack} />
      </Pressable>
      <View className="min-w-0 flex-1">
        <Text accessibilityRole="header" numberOfLines={1} className="font-sans-bold text-[22px] text-richBlack">
          {title}
        </Text>
        {subtitle ? (
          <Text numberOfLines={1} className="font-sans text-[14px] text-gray-600">
            {subtitle}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export interface QuantityStepperProps {
  /** The medicine's name, for the screen-reader labels. */
  name: string;
  quantity: number;
  /** The stock ceiling; + stops there. */
  maximum: number;
  onChange: (quantity: number) => void;
  onRemove: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
}

const OVER_STOCK_INK = { color: colors.error };

/**
 * [− | quantity | +] in one bordered box, every part 44 high. At one piece
 * the − becomes a red bin, so removing a line is the same gesture as lowering
 * it, and there is no second bin to aim at.
 */
export function QuantityStepper({ name, quantity, maximum, onChange, onRemove, onFocus, onBlur }: QuantityStepperProps) {
  const isLast = quantity <= 1;
  const isOverStock = quantity > maximum;
  return (
    <View className="flex-row items-center overflow-hidden rounded-xl border border-fieldBorder bg-white">
      {isLast ? (
        <Pressable
          onPress={onRemove}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${name}`}
          className="h-[44px] w-[44px] items-center justify-center active:opacity-70"
        >
          <Feather name="trash-2" size={18} color={colors.error} />
        </Pressable>
      ) : (
        <Pressable
          onPress={() => onChange(Math.max(1, quantity - 1))}
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${name} quantity`}
          className="h-[44px] w-[44px] items-center justify-center active:opacity-70"
        >
          <Feather name="minus" size={18} color={colors.authLabel} />
        </Pressable>
      )}
      <TextInput
        value={String(quantity)}
        onChangeText={(value) => {
          const parsed = Number.parseInt(value, 10);
          if (Number.isInteger(parsed) && parsed > 0) onChange(parsed);
        }}
        onFocus={onFocus}
        onBlur={() => {
          if (quantity < 1) onChange(1);
          onBlur?.();
        }}
        selectTextOnFocus
        keyboardType="number-pad"
        accessibilityLabel={`${name} quantity`}
        className={`h-[44px] min-w-[46px] border-x border-auth-fieldBorder px-[6px] text-center font-sans-semibold text-[17px] ${isOverStock ? "bg-errorBg" : ""}`}
        style={isOverStock ? OVER_STOCK_INK : undefined}
      />
      <Pressable
        onPress={() => onChange(quantity + 1)}
        disabled={quantity >= maximum}
        accessibilityRole="button"
        accessibilityLabel={`Increase ${name} quantity`}
        className="h-[44px] w-[44px] items-center justify-center active:opacity-70 disabled:opacity-30"
      >
        <Feather name="plus" size={18} color={colors.authHeroEnd} />
      </Pressable>
    </View>
  );
}

/** A folded section of the payment screen: discount, prescription. */
export function DisclosureRow({
  icon,
  title,
  value,
  isValueMoney,
  isOpen,
  hasDivider,
  onPress,
}: {
  icon: keyof typeof Feather.glyphMap;
  title: string;
  value: string;
  isValueMoney: boolean;
  isOpen: boolean;
  hasDivider: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ expanded: isOpen }}
      className={`h-[56px] flex-row items-center gap-[12px] px-[16px] active:bg-auth-neutralFill ${hasDivider ? "border-t border-auth-neutralFill" : ""}`}
    >
      <Feather name={icon} size={20} color={colors.authLabel} />
      <Text numberOfLines={1} className="flex-1 font-sans-semibold text-[16px] text-richBlack">
        {title}
      </Text>
      <Text className={`text-[14px] text-midGray ${isValueMoney ? "font-mono" : "font-sans"}`}>{value}</Text>
      <Feather name={isOpen ? "chevron-down" : "chevron-right"} size={18} color={colors.authLabel} />
    </Pressable>
  );
}

export interface CheckoutLineRowProps {
  item: CartLine;
  /** Worked out by the payment screen (domain/discounts.ts applyDiscount). */
  lineTotal: Paisa;
  isFirst: boolean;
  t: (key: CatalogKey) => string;
  formatNumber: (value: number) => string;
  formatMoney: (value: Paisa) => string;
  onQuantityChange: (quantity: number) => void;
  onRemove: () => void;
}

// One editable line of the payment screen. It calls the cart store's own
// updateQuantity/removeItem through its caller, never a second quantity or
// pricing path, so the total above it follows every change.
export function CheckoutLineRow({
  item,
  lineTotal,
  isFirst,
  t,
  formatNumber,
  formatMoney,
  onQuantityChange,
  onRemove,
}: CheckoutLineRowProps) {
  const maximum = item.availableQuantity ?? Number.MAX_SAFE_INTEGER;
  const overStock = item.quantity > maximum;

  return (
    <View className={`gap-[8px] py-[12px] ${isFirst ? "" : "border-t border-auth-neutralFill"}`}>
      <View className="flex-row gap-[12px]">
        <View className="min-w-0 flex-1 gap-[2px]">
          <Text className="font-sans-semibold text-[15px] text-richBlack">{item.medicineName}</Text>
          <View className="flex-row items-baseline">
            <Text className="font-mono text-[13px] text-gray-600">{formatMoney(item.unitPrice)}</Text>
            <Text className="font-sans text-[13px] text-gray-600"> {t("eachLabel")}</Text>
          </View>
        </View>
        <View className="items-end gap-[8px]">
          <QuantityStepper
            name={item.medicineName}
            quantity={item.quantity}
            maximum={maximum}
            onChange={onQuantityChange}
            onRemove={onRemove}
          />
          <Text className="font-mono-medium text-[15px] text-richBlack">{formatMoney(lineTotal)}</Text>
        </View>
      </View>
      {overStock ? (
        <View className="flex-row items-start gap-[8px] rounded-lg bg-errorBg p-[8px]">
          <Feather name="alert-triangle" size={14} color={colors.error} />
          <Text className="flex-1 font-sans text-[13px] text-error">
            {t("insufficientStockAvailableLabel")} {formatNumber(maximum)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
