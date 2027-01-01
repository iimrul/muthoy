import type { ComponentProps, ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { colors } from "@muthoy/constants";

// components/ui/HeaderIconButton.tsx — the square button on the deep-green
// header (founder, 2027-01-01). One shape for every header: home, staff home
// and the inner pages through StandardHeader. Presentation only.

// flex-row: Yoga narrows an absolute child of a column box to the box's width,
// which split the 12 px badge onto two lines over the bell.
export const HEADER_BUTTON_CLASS =
  "relative h-10 w-10 shrink-0 flex-row items-center justify-center rounded-[13px] bg-secure-accent active:opacity-70";

interface HeaderIconButtonProps {
  icon: ComponentProps<typeof Feather>["name"];
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Red count on the corner; nothing when empty. */
  badge?: string | null;
  children?: ReactNode;
}

export function HeaderIconButton({ icon, label, onPress, disabled, badge, children }: HeaderIconButtonProps) {
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
      className={HEADER_BUTTON_CLASS}
    >
      <Feather name={icon} size={18} color={colors.white} />
      {badge ? (
        <View className="absolute -right-2 -top-2 min-w-4 items-center rounded-full bg-error px-1">
          <Text className="font-sans-bold text-[12px] text-white">{badge}</Text>
        </View>
      ) : null}
      {children}
    </Pressable>
  );
}
