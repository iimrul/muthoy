import { Pressable, View, type ViewStyle } from "react-native";
import { Text } from "../ui/Text";
import Feather from "@expo/vector-icons/Feather";
import { colors } from "@muthoy/constants";

// The pieces the two home screens share (UI polish steps 5 and 6, design ক,
// founder 2026-12-15). Presentational only: no DB, no session, no navigation
// decisions. The screens own all three and pass the results in.
//
// CLAUDE.md rule 6: money arrives already formatted by formatMoney and is drawn
// in `font-mono-medium` (DM Mono); every other number is Plus Jakarta Sans.
// Nothing here hardcodes a font string.

export type FeatherIcon = keyof typeof Feather.glyphMap;

/** A tinted icon square: a light background with its darker ink. */
export interface Tint {
  background: string;
  ink: string;
}

/** A small neutral shadow, never a coloured glow (UI polish step 3). */
export const CARD_SHADOW = {
  elevation: 1,
  shadowColor: colors.richBlack,
  shadowOpacity: 0.05,
  shadowRadius: 2,
  shadowOffset: { width: 0, height: 1 },
} as const satisfies ViewStyle;

export function TintedIcon({ icon, tint, isSmall = false }: { icon: FeatherIcon; tint: Tint; isSmall?: boolean }) {
  return (
    <View
      className={`${isSmall ? "h-[36px] w-[36px]" : "h-[40px] w-[40px]"} items-center justify-center rounded-[10px]`}
      style={{ backgroundColor: tint.background }}
    >
      <Feather name={icon} size={isSmall ? 18 : 20} color={tint.ink} />
    </View>
  );
}

export function SectionTitle({ title, action }: { title: string; action?: { label: string; onPress: () => void } }) {
  return (
    <View className="mx-[20px] mb-[8px] mt-[24px] flex-row items-baseline justify-between">
      <Text accessibilityRole="header" className="font-sans-semibold text-[17px] text-richBlack">
        {title}
      </Text>
      {action ? (
        <Pressable onPress={action.onPress} accessibilityRole="button" accessibilityLabel={action.label} hitSlop={12} className="active:opacity-70">
          <Text className="font-sans-semibold text-[14px] text-auth-heroEnd">{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

interface FigureTileProps {
  icon: FeatherIcon;
  tint: Tint;
  label: string;
  /** Already formatted by formatMoney. */
  value: string;
  caption: string;
  onPress: () => void;
}

/** One of the owner home's two side-by-side figures (credit, supplier payable). */
export function FigureTile({ icon, tint, label, value, caption, onPress }: FigureTileProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label} ${value}, ${caption}`}
      className="min-w-0 flex-1 gap-[6px] rounded-xl border border-auth-fieldBorder bg-white p-[14px] active:opacity-70"
    >
      <TintedIcon icon={icon} tint={tint} isSmall />
      <Text numberOfLines={2} className="font-sans text-[14px] text-auth-label">
        {label}
      </Text>
      <Text numberOfLines={1} adjustsFontSizeToFit className="font-mono-medium text-[18px] text-richBlack">
        {value}
      </Text>
      <Text numberOfLines={1} className="font-sans text-[13px] text-midGray">
        {caption}
      </Text>
    </Pressable>
  );
}

interface AttentionRowProps {
  icon: FeatherIcon;
  tint: Tint;
  title: string;
  detail: string;
  /** F13: stock sold below zero is a problem, not a reminder; it reads red. */
  isAlarm?: boolean;
  hasDivider: boolean;
  onPress: () => void;
}

/** One line of the owner home's "নজর দিন" card. */
export function AttentionRow({ icon, tint, title, detail, isAlarm = false, hasDivider, onPress }: AttentionRowProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${detail}`}
      className={`flex-row items-center gap-[12px] px-[16px] py-[12px] active:opacity-70 ${hasDivider ? "border-t border-auth-neutralFill" : ""}`}
    >
      <TintedIcon icon={icon} tint={tint} />
      <View className="min-w-0 flex-1">
        <Text numberOfLines={2} className={`font-sans-semibold text-[15px] ${isAlarm ? "text-error" : "text-richBlack"}`}>
          {title}
        </Text>
        <Text numberOfLines={1} className="font-sans text-[13px] text-midGray">
          {detail}
        </Text>
      </View>
      <Feather name="chevron-right" size={18} color={colors.midGray} />
    </Pressable>
  );
}

/**
 * Keeps the status bar on the hero's green once the hero scrolls away. Its
 * icons are white on both home screens (AppNavigationShell's
 * LIGHT_STATUS_ROUTES), and white on a white card cannot be read.
 */
export function HeroStatusStrip({ height }: { height: number }) {
  return <View pointerEvents="none" className="absolute left-0 right-0 top-0 bg-auth-heroEnd" style={{ height }} />;
}
