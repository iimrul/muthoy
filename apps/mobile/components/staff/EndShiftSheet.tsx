import { useContext, useMemo, useState } from "react";
import { Animated, Modal, PanResponder, Pressable, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { Text } from "../ui/Text";
import { fillTemplate } from "../../i18n/display";
import { useI18n } from "../../state/localeStore";

// components/staff/EndShiftSheet.tsx — "শিফট শেষ করবেন?", once (UI polish
// step 5, founder-approved 2026-12-15). One sheet replaces the summary sheet
// plus the second confirmation the cashier used to pass through: the shift's
// figures are the context, and the red button ends the shift.
//
// Presentation only: it reports the decision and the caller runs
// navigation/endShift.ts. Dismissed by "ফিরে যান", the backdrop, Android Back,
// or dragging the sheet down by its handle. Mounted only while open, so the
// staff home pays nothing for it.

/** How far (dp) or how fast (dp/ms) a drag must go to close the sheet. */
const CLOSE_DISTANCE = 80;
const CLOSE_VELOCITY = 0.8;
const SHEET_BOTTOM_PADDING = 28;

export interface EndShiftSheetProps {
  visible: boolean;
  actorName: string | null | undefined;
  /** The shift's start, already formatted for the reader's language. */
  shiftStartLabel: string;
  salesValue: string;
  countValue: string;
  averageValue: string;
  onClose: () => void;
  onConfirm: () => void;
}

function SheetFigure({ label, value, isMoney, hasDivider }: { label: string; value: string; isMoney: boolean; hasDivider: boolean }) {
  return (
    <View className={`flex-1 gap-1 px-3 ${hasDivider ? "border-l border-auth-fieldBorder" : ""}`}>
      <Text numberOfLines={1} className="font-sans text-sm text-midGray">
        {label}
      </Text>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        className={isMoney ? "font-mono-medium text-[17px] text-richBlack" : "font-sans-bold text-[18px] text-richBlack"}
      >
        {value}
      </Text>
    </View>
  );
}

function EndShiftSheetBody({
  actorName,
  shiftStartLabel,
  salesValue,
  countValue,
  averageValue,
  onClose,
  onConfirm,
}: Omit<EndShiftSheetProps, "visible">) {
  const { t } = useI18n();
  const bottomInset = useContext(SafeAreaInsetsContext)?.bottom ?? 0;
  const [drag] = useState(() => new Animated.Value(0));
  const responder = useMemo(
    () =>
      PanResponder.create({
        // Only a downward drag claims the touch, so the buttons still tap.
        onMoveShouldSetPanResponder: (_event, gesture) =>
          gesture.dy > 6 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
        onPanResponderMove: (_event, gesture) => drag.setValue(Math.max(0, gesture.dy)),
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dy > CLOSE_DISTANCE || gesture.vy > CLOSE_VELOCITY) {
            onClose();
            return;
          }
          Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start();
        },
        onPanResponderTerminate: () => {
          Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start();
        },
      }),
    [drag, onClose],
  );

  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View className="flex-1 justify-end bg-gray-900/55">
        <Pressable onPress={onClose} accessible={false} className="absolute inset-0" />
        <Animated.View
          {...responder.panHandlers}
          className="rounded-t-[32px] bg-white px-5 pt-3"
          style={{ paddingBottom: SHEET_BOTTOM_PADDING + bottomInset, transform: [{ translateY: drag }] }}
        >
          <View className="h-[5px] w-10 self-center rounded-full bg-fieldBorder" />
          <Text accessibilityRole="header" className="mt-[18px] font-sans-bold text-[22px] text-richBlack">
            {t("endShiftQuestion")}
          </Text>
          <Text className="mt-1 font-sans text-sm text-midGray">
            {fillTemplate(t("endShiftSince"), { name: actorName ?? "", time: shiftStartLabel })}
          </Text>
          <View className="mt-4 flex-row rounded-xl border border-auth-fieldBorder px-1 py-3.5">
            <SheetFigure label={t("sales")} value={salesValue} isMoney hasDivider={false} />
            <SheetFigure label={t("billsLabel")} value={countValue} isMoney={false} hasDivider />
            <SheetFigure label={t("averageBill")} value={averageValue} isMoney hasDivider />
          </View>
          <Text className="mt-3.5 font-sans text-sm text-midGray">{t("endShiftNote")}</Text>
          <View className="mt-5 flex-row gap-3">
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={t("goBack")}
              className="h-14 flex-1 items-center justify-center rounded-xl bg-auth-neutralFill active:opacity-70"
            >
              <Text className="font-sans-semibold text-[17px] text-richBlack">{t("goBack")}</Text>
            </Pressable>
            <Pressable
              onPress={onConfirm}
              accessibilityRole="button"
              accessibilityLabel={t("endShift")}
              className="h-14 flex-1 items-center justify-center rounded-xl bg-error active:opacity-70"
            >
              <Text className="font-sans-bold text-[17px] text-white">{t("endShift")}</Text>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

export function EndShiftSheet({ visible, ...props }: EndShiftSheetProps) {
  if (!visible) return null;
  return <EndShiftSheetBody {...props} />;
}
