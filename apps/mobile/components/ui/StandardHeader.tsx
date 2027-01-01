import { useContext, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { colors } from "@muthoy/constants";
import { HeaderIconButton } from "./HeaderIconButton";
import { LanguageToggle } from "./LanguageToggle";
import { fillTemplate } from "../../i18n/display";
import { useI18n } from "../../state/localeStore";
import { useLiveSyncState } from "../../state/liveSyncState";
import { useSessionStore } from "../../state/sessionStore";
import { formatUnreadBadge } from "../../domain/dashboard";
import { SyncStatusDot, syncButtonLabel } from "../sync/SyncStatusDot";

// StandardHeader — Volume 4 NAVIGATION: "standardized header component
// (deep green since 2027-01-01, back chevron, title on the left, language toggle)
// applied to every screen except MorningDashboard and Registration."
// Presentation only (DEVELOPMENT_RULES.md).
//
// Icons use @expo/vector-icons' Feather set (already an app dependency) —
// the closest stroke-icon match to the prototype's lucide-react icons
// without adding a new native dependency, replacing the bell/chevron/sync
// glyph characters this shipped with.

export interface StandardHeaderProps {
  title: string;
  /** Omit on a screen with no back target (e.g. a tab root). */
  onBackPress?: () => void;
  onBellPress?: () => void;
  unreadCount?: number;
  onSyncPress?: () => void;
  syncing?: boolean;
  /** Optional screen-specific status/action placed before LanguageToggle. */
  rightAccessory?: ReactNode;
  /**
   * Auth parity, additive: 'auth' is the prototype's auth-screen header (deep
   * green chevron and title, second line, auth-style toggle). The default is
   * unchanged for every existing screen.
   */
  tone?: "default" | "auth";
  /** Second line under the title. Auth tone only. */
  subtitle?: string;
  /** Pads for the status bar, for a screen drawn edge-to-edge with no other inset. */
  safeAreaTop?: boolean;
}

function AuthToneHeader({
  title,
  subtitle,
  onBackPress,
  rightAccessory,
  safeAreaTop,
}: Pick<
  StandardHeaderProps,
  "title" | "subtitle" | "onBackPress" | "rightAccessory" | "safeAreaTop"
>) {
  const { t, locale } = useI18n();
  const insets = useContext(SafeAreaInsetsContext);
  const topInset = safeAreaTop ? (insets?.top ?? 0) : 0;
  const face = locale === "bn" ? "font-bangla" : "font-sans";
  return (
    <View
      className="flex-row items-center gap-3 bg-brand-softGreen/90 px-4 pb-3"
      style={{ paddingTop: topInset + 16 }}
    >
      {onBackPress ? (
        <Pressable
          onPress={onBackPress}
          accessibilityRole="button"
          accessibilityLabel={t("goBack")}
          hitSlop={8}
          className="h-9 w-9 items-center justify-center rounded-full active:bg-white/70"
        >
          <Feather name="chevron-left" size={20} color={colors.deepGreen} />
        </Pressable>
      ) : (
        <View className="h-9 w-9" />
      )}
      <View className="flex-1 items-center">
        <Text
          accessibilityRole="header"
          className={`${face} text-center text-[15px] text-brand-deepGreen`}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            className={`${face} mt-0.5 text-center text-[12px] text-brand-deepGreen/70`}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View className="flex-row items-center gap-1">
        {rightAccessory}
        <LanguageToggle tone="auth" />
      </View>
    </View>
  );
}

export function StandardHeader({
  title,
  onBackPress,
  onBellPress,
  unreadCount = 0,
  onSyncPress,
  syncing = false,
  rightAccessory,
  tone = "default",
  subtitle,
  safeAreaTop = tone === "default",
}: StandardHeaderProps) {
  const { t, locale, formatNumber } = useI18n();
  const insets = useContext(SafeAreaInsetsContext);
  const topInset = safeAreaTop ? (insets?.top ?? 0) : 0;
  // Only a header that HAS a sync button watches the queue.
  const shopId = useSessionStore((state) => state.session?.shopId);
  const syncState = useLiveSyncState(onSyncPress && tone !== "auth" ? shopId : null);
  if (tone === "auth") {
    return (
      <AuthToneHeader
        title={title}
        subtitle={subtitle}
        onBackPress={onBackPress}
        rightAccessory={rightAccessory}
        safeAreaTop={safeAreaTop}
      />
    );
  }
  return (
    <View
      className="rounded-b-[24px] bg-brand-deepGreen px-4 pb-4"
      style={{ paddingTop: topInset + 10 }}
    >
      <View className="min-h-10 flex-row items-center gap-3">
        {onBackPress ? (
          <HeaderIconButton icon="chevron-left" label={t("goBack")} onPress={onBackPress} />
        ) : null}
        <Text
          accessibilityRole="header"
          numberOfLines={2}
          className={`${locale === "bn" ? "font-bangla-bold" : "font-sans-bold"} min-w-0 flex-1 text-[18px] leading-6 text-white`}
        >
          {title}
        </Text>
        <View className="shrink-0 flex-row items-center gap-2">
          {onBellPress ? (
            <HeaderIconButton
              icon="bell"
              label={fillTemplate(t("headerNotificationsLabel"), {
                count: formatNumber(unreadCount),
              })}
              onPress={onBellPress}
              badge={unreadCount > 0 ? formatUnreadBadge(unreadCount, formatNumber) : null}
            />
          ) : null}
          {onSyncPress ? (
            <HeaderIconButton
              icon="refresh-cw"
              label={syncButtonLabel(t, syncState)}
              onPress={onSyncPress}
              disabled={syncing}
            >
              <SyncStatusDot state={syncState} />
            </HeaderIconButton>
          ) : null}
          {rightAccessory}
          <LanguageToggle tone="header" />
        </View>
      </View>
    </View>
  );
}
