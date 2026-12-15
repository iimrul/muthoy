import { SyncExposureStatus } from "../../components/sync/SyncExposureStatus";
import { SyncStatusDot, syncButtonLabel } from "../../components/sync/SyncStatusDot";
import { useLiveSyncState } from "../../state/liveSyncState";
import { useCallback, useContext, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { Text } from "../../components/ui/Text";
import { router, useFocusEffect } from "expo-router";
import { useFocusRefresh } from "../../navigation/useFocusRefresh";
import Feather from "@expo/vector-icons/Feather";
import { formatMoney } from "@muthoy/utils";
import { colors } from "@muthoy/constants";
import type { Paisa } from "@muthoy/types";
import {
  AttentionRow,
  CARD_SHADOW,
  FigureTile,
  HeroStatusStrip,
  SectionTitle,
  TintedIcon,
  type Tint,
} from "../../components/dashboard/DashboardCards";
import { OpeningCashModal } from "../../components/cash/OpeningCashModal";
import { PreviousDaySummaryModal } from "../../components/cash/PreviousDaySummaryModal";
import { AccessDenied } from "../../components/ui/AccessDenied";
import { DashboardLoadState } from "../../components/staff/DashboardLoadState";
import { DashboardSkeleton } from "../../components/dashboard/DashboardSkeleton";
import { LanguageToggle } from "../../components/ui/LanguageToggle";
import { PlanBadge } from "../../components/ui/PlanBadge";
import { TrialBanner } from "../../components/ui/TrialBanner";
import { ShopSwitcher } from "../../components/ui/ShopSwitcher";
import {
  currentBusinessDate,
  hasCashDrawerForDate,
  setOpeningCash,
} from "../../db/cash";
import {
  getDaySummary,
  getOwnerDashboard,
  type DaySummary,
  type OwnerDashboardData,
} from "../../db/ownerDashboard";
import { formatUnreadBadge } from "../../domain/dashboard";
import { completePendingAuthTimingStage } from "../../dev/authTiming";
import { OWNER_QUICK_LINKS } from "../../navigation/routes";
import {
  checkDayRollover,
  markBusinessDateSeen,
} from "../../state/businessDayStore";
import { useI18n } from "../../state/localeStore";
import { captureSessionFor } from "../../state/sessionGuard";
import { useSessionStore } from "../../state/sessionStore";
import { switchActiveShop } from "../../state/switchShop";
import { usePlan } from "../../state/usePlan";
import { LogoutConfirmSheet } from "../../components/auth/LogoutConfirmSheet";
import { endShiftToPinPad } from "../../navigation/endShift";
import { useMultiShopAccess } from "../../state/useMultiShopAccess";
import { useUnreadCount } from "../../state/useUnreadCount";
import {
  getLastSuccessfulSyncAt,
  subscribeToSyncCompletion,
  triggerSyncNow,
} from "../../sync";
import { hasNetworkConnection } from "../../sync/connectivity";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { latinDigits } from "../../i18n/formatters";
import type { CatalogKey } from "../../i18n/catalog";
import { fillTemplate } from "../../i18n/display";

// Owner home (MorningDashboard). UI polish step 6, the canvas design ক the
// founder chose on 2026-12-15: the five figures in view at once with no
// side-swiping, one "নজর দিন" card for expiry, stock and overdue credit, each
// staff member's sales today, and the day-end row in plain words.
//
// CLAUDE.md rule 1: every figure comes from SQLite through db/ownerDashboard.
// CLAUDE.md rule 4: cash is the fixed formula's result. Founder decision 3 —
//   the drawer row shows the exact expected total and opens Cash Summary,
//   never a partial "open + sales − expenses" subtitle that would disagree.
// CLAUDE.md rule 6: money renders through formatMoney in DM Mono; counts use
//   formatNumber in Plus Jakarta Sans.
//
// Founder decision 5: the prototype dashboard has no New Sale button — Sale is
// reached through the bottom navigation shell, so this screen does not
// duplicate it.

// The canvas's tinted icons, in the token pairs the staff home uses.
const TINT = {
  credit: { background: colors.warningBg, ink: colors.warning },
  supplier: { background: colors.accentBg, ink: colors.authOwnerAccent },
  oversold: { background: colors.errorBg, ink: colors.error },
  expiry: { background: colors.warningBg, ink: colors.warning },
  lowStock: { background: colors.errorBg, ink: colors.error },
  overdue: { background: colors.infoBg, ink: colors.info },
  dayEnd: { background: colors.softGreen, ink: colors.authHeroEnd },
} as const satisfies Record<string, Tint>;

const LIVE_DOT = { backgroundColor: colors.liveDot } as const;

/** The avatar letter: the first character of the name, as the canvas draws it. */
function initialOf(name: string): string {
  return Array.from(name.trim())[0]?.toUpperCase() ?? "?";
}

export default function MorningDashboardScreen() {
  // D11. The language toggle, menu, sync and bell all sit in this header, and
  // without a top inset the first ~24-45px of it renders UNDER the system
  // status bar — taps there are swallowed by system UI, so the controls look
  // present and simply do not respond. StandardHeader already solved this with
  // `safeAreaTop`; these hand-rolled headers never adopted it.
  //
  // Read through the CONTEXT rather than useSafeAreaInsets(), the same way
  // components/auth/AuthShell.tsx does: a screen rendered outside the provider
  // (the H-10 gate, before the navigator exists) then degrades to zero instead
  // of throwing.
  const topInset = useContext(SafeAreaInsetsContext)?.top ?? 0;
  const session = useSessionStore((state) => state.session);
  const { t, locale, formatNumber, formatTime } = useI18n();
  const unread = useUnreadCount(session?.shopId, session?.userId);
  const plan = usePlan();
  const multiShop = useMultiShopAccess();

  const [data, setData] = useState<OwnerDashboardData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [menuOpen, setMenuOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [syncFailed, setSyncFailed] = useState(false);

  const [openingCashOpen, setOpeningCashOpen] = useState(false);
  const [isOpeningCashPrompt, setIsOpeningCashPrompt] = useState(false);
  const [previousDay, setPreviousDay] = useState<DaySummary | null>(null);
  const [previousDayOpen, setPreviousDayOpen] = useState(false);
  const [openCashAfterPreviousDay, setOpenCashAfterPreviousDay] =
    useState(false);
  const [returningToPrimaryShop, setReturningToPrimaryShop] = useState(false);
  const [returnToPrimaryError, setReturnToPrimaryError] = useState<
    string | null
  >(null);

  useEffect(
    () => completePendingAuthTimingStage("navigation_render_completion"),
    [],
  );

  // One composite read per focus. Every branch is caught: an unhandled
  // rejection here used to leave a blank screen with no retry.
  const reload = useCallback(async () => {
    if (!session || session.role !== "owner") return;
    const guard = captureSessionFor(session);
    try {
      const next = await getOwnerDashboard(session.shopId, session.userId);
      guard?.ifLive(() => {
        setData(next);
        setError(null);
      });
    } catch (caught) {
      guard?.ifLive(() =>
        setError(
          caught instanceof Error ? caught.message : t("dashboardLoadFailed"),
        ),
      );
    } finally {
      guard?.ifLive(() => setIsLoading(false));
    }
  }, [session, t]);

  useFocusRefresh(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  // Pull/apply completion is the refresh boundary for both manual and
  // background sync. Failed/offline/skipped cycles never publish this event.
  useEffect(() => {
    if (!session || session.role !== "owner") return;
    let mounted = true;
    const persisted = getLastSuccessfulSyncAt(session.shopId);
    setLastSyncedAt(persisted ? new Date(persisted) : null);
    const unsubscribe = subscribeToSyncCompletion(
      session.shopId,
      async (completedAt) => {
        if (!mounted) return;
        const guard = captureSessionFor(session);
        if (!guard || guard.isStale()) return;
        setLastSyncedAt(new Date(completedAt));
        setSyncFailed(false);
        await reload();
      },
    );
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [reload, session]);

  const openPreviousDay = useCallback(
    async (businessDate: string): Promise<boolean> => {
      if (!session || session.role !== "owner") return false;
      const guard = captureSessionFor(session);
      try {
        const summary = await getDaySummary(
          session.shopId,
          session.userId,
          businessDate,
        );
        if (!guard || guard.isStale()) return false;
        setPreviousDay(summary);
        setPreviousDayOpen(true);
        return true;
      } catch {
        // A summary sheet is not worth blocking the dashboard for; the same
        // figures are already on the Yesterday card.
        guard?.ifLive(() => setPreviousDayOpen(false));
        return false;
      }
    },
    [session],
  );

  // Day rollover: on the first open of a new business date, summarise the day
  // that ended and ask for today's opening cash. Device-local memory only —
  // see state/businessDayStore.ts.
  useFocusEffect(
    useCallback(() => {
      if (!session || session.role !== "owner") return;
      const businessDate = currentBusinessDate();
      const rollover = checkDayRollover(session.shopId, businessDate);
      if (!rollover.isFirstRun && rollover.previousBusinessDate === null) {
        return;
      }
      markBusinessDateSeen(session.shopId, businessDate);
      const guard = captureSessionFor(session);
      void (async () => {
        try {
          const exists = await hasCashDrawerForDate(
            session.shopId,
            businessDate,
          );
          if (!guard || guard.isStale()) return;
          if (rollover.previousBusinessDate) {
            setOpenCashAfterPreviousDay(!exists);
            const opened = await openPreviousDay(rollover.previousBusinessDate);
            if (opened || exists || guard.isStale()) return;
            // If yesterday's optional summary cannot load, do not lose the
            // required opening-cash prompt behind it.
            setOpenCashAfterPreviousDay(false);
            setIsOpeningCashPrompt(true);
            setOpeningCashOpen(true);
            return;
          }
          setOpenCashAfterPreviousDay(false);
          if (exists) return;
          setIsOpeningCashPrompt(true);
          setOpeningCashOpen(true);
        } catch (caught: unknown) {
          guard?.ifLive(() =>
            setError(
              caught instanceof Error
                ? caught.message
                : t("dashboardLoadFailed"),
            ),
          );
        }
      })();
    }, [openPreviousDay, session, t]),
  );

  const handleClosePreviousDay = useCallback(() => {
    setPreviousDayOpen(false);
    if (!openCashAfterPreviousDay || !session || session.role !== "owner")
      return;
    setOpenCashAfterPreviousDay(false);
    setIsOpeningCashPrompt(true);
    setOpeningCashOpen(true);
  }, [openCashAfterPreviousDay, session]);

  // The header button's blinking dot: yellow = waiting, red = cannot send.
  const liveSync = useLiveSyncState(session?.shopId);

  const handleSync = useCallback(async () => {
    if (!session) return;
    setIsSyncing(true);
    setSyncFailed(false);
    try {
      const result = await triggerSyncNow(session.shopId);
      if (result.status !== "completed") setSyncFailed(true);
    } catch {
      setSyncFailed(true);
    } finally {
      setIsSyncing(false);
    }
  }, [session]);

  const handleSaveOpeningCash = useCallback(
    async (openingCash: Paisa) => {
      if (!session) return;
      // Pinned at action start: opening cash is money stamped with an actor
      // id, and db/cash.ts re-checks the same guard inside its transaction.
      const guard = captureSessionFor(session);
      if (!guard) return;
      await setOpeningCash({
        shopId: session.shopId,
        staffId: session.userId,
        isStillActive: guard.isStillActive,
        businessDate: currentBusinessDate(),
        openingCash,
      });
      void triggerSyncNow(session.shopId);
      if (guard.isStale()) return;
      await reload();
    },
    [reload, session],
  );

  // Free/expired owners lose ordinary multi-shop switching, but must never be
  // stranded on a secondary shop the plan no longer covers — this reuses the
  // same primary-shop exception switchActiveShop/requireShopSwitchAccess
  // already grant, instead of opening the locked Multi-Shop screen.
  const handleReturnToPrimaryShop = useCallback(async () => {
    if (!multiShop.primaryShopId) return;
    setReturningToPrimaryShop(true);
    setReturnToPrimaryError(null);
    try {
      await switchActiveShop(multiShop.primaryShopId, await hasNetworkConnection());
      router.replace("/dashboard");
    } catch {
      setReturnToPrimaryError(t("dashboardLoadFailed"));
    } finally {
      setReturningToPrimaryShop(false);
    }
  }, [multiShop.primaryShopId, t]);

  // One confirmation for every way out of a shift (LogoutConfirmSheet); the
  // menu closes first so the sheet is not stacked on top of it.
  const handleLogout = useCallback(() => {
    setMenuOpen(false);
    setLogoutOpen(true);
  }, []);

  const dateLabel = useCallback(
    (businessDate: string, includeYear = true) => {
      const year = Number(businessDate.slice(0, 4));
      const month = Number(businessDate.slice(5, 7));
      const day = Number(businessDate.slice(8, 10));
      return latinDigits(
        new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en-BD", {
          weekday: "long",
          month: "long",
          day: "numeric",
          ...(includeYear ? { year: "numeric" as const } : {}),
        }).format(new Date(year, month - 1, day)),
      );
    },
    [locale],
  );

  if (!session) {
    return (
      <DashboardLoadState
        loading
        message={t("sessionLoading")}
        retryLabel={t("retry")}
        onRetry={() => router.replace("/")}
      />
    );
  }
  // A non-owner arriving here by a stale deep link gets an explanation and a
  // way out, never the blank screen the previous `return null` produced.
  if (session.role !== "owner") {
    return <AccessDenied homeHref="/staff-home" />;
  }
  if (!data) {
    // No "Loading dashboard…" screen (founder 2026-11-21): the dashboard's own
    // shape is drawn at once and the first local read fills it in.
    if (error && !isLoading) {
      return (
        <DashboardLoadState
          loading={false}
          message={`${t("dashboardLoadFailed")} ${error}`}
          retryLabel={t("retry")}
          onRetry={() => void reload()}
        />
      );
    }
    return <DashboardSkeleton topInset={topInset} label={t("dashboardLoading")} />;
  }

  const hasOpeningCash = data.hasCashDrawer;
  const canCompleteDay = data.today.totalSales > 0 && !data.today.isClosed;
  const bn = locale === "bn";
  // Recovery only — never a substitute for Multi-Shop management. Shown
  // exclusively when the plan no longer covers the shop the owner is
  // currently viewing, and disappears the instant they are back on the
  // account's primary shop.
  const showReturnToPrimaryShop =
    !multiShop.loading &&
    !multiShop.entitled &&
    Boolean(multiShop.primaryShopId) &&
    multiShop.primaryShopId !== session.shopId;
  const shopTitle = data.shopName?.trim() || data.ownerName;
  const hasOversold = data.oversold.total > 0;
  const countLabel = (count: number, one: CatalogKey, many: CatalogKey) =>
    fillTemplate(t(count === 1 ? one : many), { count: formatNumber(count) });
  const syncLabel = `${syncButtonLabel(t, liveSync)}. ${lastSyncedAt ? `${t("lastSynced")} ${formatTime(lastSyncedAt)}` : t("notSyncedYet")}`;
  const notificationsLabel =
    unread > 0 ? `${t("notifications")} ${formatNumber(unread)}` : t("notifications");
  const openYesterday = () => {
    setPreviousDay(data.yesterday);
    setPreviousDayOpen(true);
  };
  const openOpeningCash = () => {
    setIsOpeningCashPrompt(false);
    setOpeningCashOpen(true);
  };

  return (
    <View className="flex-1 bg-canvas">
      <ScrollView contentContainerClassName="pb-[24px]">
        {/* Hero (canvas design ক): the shop's name, today's date and the plan.
            The menu and the sync button stay, smaller, on a row of their own
            above the name, so a long shop name keeps the full width. */}
        <View
          className="rounded-b-[18px] bg-auth-heroEnd px-[20px] pb-[64px]"
          style={{ paddingTop: topInset + 12 }}
        >
          <View className="flex-row items-center justify-between">
            <Pressable
              onPress={() => setMenuOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={t("menu")}
              hitSlop={4}
              className="h-[40px] w-[40px] items-center justify-center rounded-full bg-white/15 active:opacity-70"
            >
              <Feather name="menu" size={20} color={colors.white} />
            </Pressable>
            <View className="flex-row items-center gap-[8px]">
              <Pressable
                disabled={isSyncing}
                onPress={() => void handleSync()}
                accessibilityRole="button"
                accessibilityState={{ disabled: isSyncing }}
                accessibilityLabel={syncLabel}
                hitSlop={4}
                className="relative h-[40px] w-[40px] items-center justify-center rounded-full bg-white/15 active:opacity-70"
              >
                {isSyncing ? (
                  <ActivityIndicator size="small" color={colors.white} />
                ) : (
                  <Feather name="refresh-cw" size={18} color={colors.white} />
                )}
                <SyncStatusDot state={liveSync} />
              </Pressable>
              <Pressable
                onPress={() => router.push("/notifications")}
                accessibilityRole="button"
                accessibilityLabel={notificationsLabel}
                className="h-[44px] w-[44px] items-center justify-center rounded-full bg-white/15 active:opacity-70"
              >
                <Feather name="bell" size={22} color={colors.white} />
                {unread > 0 ? (
                  <View className="absolute right-[3px] top-[3px] h-[18px] min-w-[18px] items-center justify-center rounded-full bg-error px-[4px]">
                    <Text className="font-sans-bold text-xs text-white">
                      {formatUnreadBadge(unread, formatNumber)}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
              <LanguageToggle onDark />
            </View>
          </View>

          <View className="mt-[12px] gap-[4px]">
            {/* For an owner with more than one shop the name opens the switcher. */}
            <ShopSwitcher>
              <Text
                accessibilityRole="header"
                numberOfLines={1}
                className="shrink font-sans-bold text-[24px] text-white"
              >
                {shopTitle}
              </Text>
            </ShopSwitcher>
            <View className="flex-row flex-wrap items-center gap-x-[8px] gap-y-[4px]">
              <Text className="font-sans text-[15px] text-auth-ringEnd">
                {dateLabel(data.businessDate, false)}
              </Text>
              <PlanBadge plan={plan.plan} daysLeft={plan.daysLeft} compact expired={plan.reason === 'paid_expired' || plan.reason === 'verification_stale'} grace={plan.reason === 'paid_grace'} />
            </View>
          </View>

          {syncFailed ? (
            <Text
              accessibilityRole="alert"
              className="mt-[8px] font-sans text-[14px] text-white"
            >
              {t("syncFailed")}
            </Text>
          ) : null}
        </View>

        {/* Today, lifted over the hero: sales, yesterday and the drawer. With
            the two tiles below, all five figures are in view at once.
            CLAUDE.md rule 4: the drawer figure is the fixed formula's result. */}
        <View
          className="mx-[16px] -mt-[44px] rounded-xl border border-auth-fieldBorder bg-white p-[16px]"
          style={CARD_SHADOW}
        >
          <View className="flex-row items-center justify-between gap-[12px]">
            <Text className="shrink font-sans text-[15px] text-auth-label">
              {t("todaysSales")}
            </Text>
            <View className="flex-row items-center gap-[6px] rounded-full bg-brand-softGreen px-[10px] py-[2px]">
              <View className="h-[7px] w-[7px] rounded-full" style={LIVE_DOT} />
              <Text className="font-sans-semibold text-[13px] text-auth-heroEnd">
                {t("live")}
              </Text>
            </View>
          </View>
          <Text
            accessibilityLabel={`${t("todaysSales")} ${formatMoney(data.today.totalSales)}`}
            numberOfLines={1}
            adjustsFontSizeToFit
            className="mt-[4px] font-mono-medium text-[30px] text-richBlack"
          >
            {formatMoney(data.today.totalSales)}
          </Text>
          <Pressable
            onPress={openYesterday}
            accessibilityRole="button"
            accessibilityLabel={`${t("yesterdaysSale")} ${formatMoney(data.yesterday.totalSales)}. ${t("tapToView")}`}
            hitSlop={8}
            className="flex-row items-center gap-[6px] self-start active:opacity-70"
          >
            <Text className="font-sans text-[14px] text-midGray">{t("yesterday")}</Text>
            <Text className="font-mono text-[14px] text-midGray">
              {formatMoney(data.yesterday.totalSales)}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => router.push("/cash-summary")}
            accessibilityRole="button"
            accessibilityLabel={`${t("expectedInDrawer")} ${formatMoney(data.cash.expected)}`}
            className="mt-[12px] flex-row items-center justify-between gap-[12px] border-t border-auth-neutralFill pt-[12px] active:opacity-70"
          >
            <Text className="shrink font-sans text-[15px] text-auth-label">
              {t("expectedInDrawer")}
            </Text>
            <Text className="font-mono-medium text-[18px] text-richBlack">
              {formatMoney(data.cash.expected)}
            </Text>
          </Pressable>
          {/* CLAUDE.md rule 5: today's opening cash is the owner's own entry. */}
          {hasOpeningCash ? null : (
            <Pressable
              onPress={openOpeningCash}
              accessibilityRole="button"
              accessibilityLabel={t("setOpeningCashLink")}
              hitSlop={8}
              className="mt-[8px] self-start active:opacity-70"
            >
              <Text className="font-sans-semibold text-[14px] text-auth-heroEnd">
                {t("setOpeningCashLink")}
              </Text>
            </Pressable>
          )}
        </View>

        {/* The trial/plan banner and the sync warnings lead, as before; then
            the customers' credit and what the shop owes its suppliers. */}
        <View className="mx-[16px] mt-[12px] gap-[12px]">
          <TrialBanner plan={plan} />
          <SyncExposureStatus key={session.shopId + ":" + session.userId} session={session} />
          {showReturnToPrimaryShop ? (
            <View className="items-center gap-2 rounded-2xl border border-[#FDE68A] bg-[#FEF3C7] p-4">
              <Feather name="corner-up-left" size={20} color="#92400E" />
              <Text className="text-center font-sans-bold text-sm text-[#92400E]">
                {bn ? "আপনি একটি সেকেন্ডারি দোকানে আছেন" : "You're on a secondary shop"}
              </Text>
              <Text className="text-center font-sans text-xs text-[#92400E]">
                {bn
                  ? "আপনার বর্তমান প্ল্যান একাধিক দোকান সমর্থন করে না। প্রধান দোকানে ফিরে যান।"
                  : "Your current plan doesn't cover multiple shops. Return to your primary shop."}
              </Text>
              {returnToPrimaryError ? (
                <Text className="text-center font-sans text-xs text-error">
                  {returnToPrimaryError}
                </Text>
              ) : null}
              <Pressable
                disabled={returningToPrimaryShop}
                onPress={() => void handleReturnToPrimaryShop()}
                accessibilityRole="button"
                accessibilityState={{ disabled: returningToPrimaryShop }}
                accessibilityLabel={
                  bn ? "প্রধান দোকানে ফিরে যান" : "Return to primary shop"
                }
                className="mt-1 items-center rounded-xl bg-[#92400E] px-4 py-2 active:opacity-70"
              >
                {returningToPrimaryShop ? (
                  <ActivityIndicator color="white" size="small" />
                ) : (
                  <Text className="font-sans-bold text-xs text-white">
                    {bn ? "প্রধান দোকানে ফিরে যান" : "Return to primary shop"}
                  </Text>
                )}
              </Pressable>
            </View>
          ) : null}
          {error ? (
            <Text
              accessibilityRole="alert"
              className="font-sans text-[14px] text-error"
            >
              {error}
            </Text>
          ) : null}
          <View className="flex-row gap-[12px]">
            <FigureTile
              icon="users"
              tint={TINT.credit}
              label={t("outstandingCredit")}
              value={formatMoney(data.credit.outstanding)}
              caption={countLabel(data.credit.customerCount, "customerCountOne", "customerCountMany")}
              onPress={() => router.push("/credit/credit-sales")}
            />
            <FigureTile
              icon="truck"
              tint={TINT.supplier}
              label={t("supplierPayable")}
              value={formatMoney(data.supplierPayable.payable)}
              caption={countLabel(data.supplierPayable.supplierCount, "supplierCountOne", "supplierCountMany")}
              onPress={() => router.push("/suppliers/list")}
            />
          </View>
        </View>

        {/* "নজর দিন": expiry, stock and overdue credit in one place. F13:
            stock sold below zero leads it, in red, whenever there is any. The
            expiry count is batches inside the shop's own expiry window. */}
        <SectionTitle title={t("needsAttentionTitle")} />
        <View className="mx-[16px] overflow-hidden rounded-xl border border-auth-fieldBorder bg-white">
          {hasOversold ? (
            <AttentionRow
              icon="alert-triangle"
              tint={TINT.oversold}
              title={t("oversoldTitle")}
              detail={countLabel(data.oversold.total, "batchCountOne", "batchCountMany")}
              isAlarm
              hasDivider={false}
              onPress={() => router.push("/inventory")}
            />
          ) : null}
          <AttentionRow
            icon="calendar"
            tint={TINT.expiry}
            title={t("expiringSoonTitle")}
            detail={
              data.expiry.total > 0
                ? countLabel(data.expiry.total, "batchCountOne", "batchCountMany")
                : t("noExpiryAlerts")
            }
            hasDivider={hasOversold}
            onPress={() => router.push("/inventory/expiry")}
          />
          <AttentionRow
            icon="package"
            tint={TINT.lowStock}
            title={t("lowStockTitle")}
            detail={
              data.lowStock.total > 0
                ? countLabel(data.lowStock.total, "medicineCountOne", "medicineCountMany")
                : t("stockIsGood")
            }
            hasDivider
            onPress={() => router.push("/inventory")}
          />
          <AttentionRow
            icon="clock"
            tint={TINT.overdue}
            title={t("creditOverdueTitle")}
            detail={
              data.credit.overdueCount > 0
                ? countLabel(data.credit.overdueCount, "customerCountOne", "customerCountMany")
                : t("noOverdueCredit")
            }
            hasDivider
            onPress={() => router.push("/credit/credit-sales")}
          />
        </View>

        {/* What each member of staff sold today. */}
        <SectionTitle
          title={t("staffSalesToday")}
          action={{ label: t("viewAll"), onPress: () => router.push("/staff/management") }}
        />
        <View className="mx-[16px] overflow-hidden rounded-xl border border-auth-fieldBorder bg-white">
          {data.activeStaff.length ? (
            data.activeStaff.map((member, position) => (
              <Pressable
                key={member.userId}
                onPress={() => router.push("/staff/management")}
                accessibilityRole="button"
                accessibilityLabel={`${member.name} ${formatMoney(member.sales)}`}
                className={`flex-row items-center gap-[12px] px-[16px] py-[12px] active:opacity-70 ${position > 0 ? "border-t border-auth-neutralFill" : ""}`}
              >
                <View className="h-[36px] w-[36px] items-center justify-center rounded-full bg-brand-softGreen">
                  <Text className="font-sans-bold text-[15px] text-auth-heroEnd">
                    {initialOf(member.name)}
                  </Text>
                </View>
                <View className="min-w-0 flex-1">
                  <Text numberOfLines={1} className="font-sans-semibold text-[15px] text-richBlack">
                    {member.name}
                  </Text>
                  <Text className="font-sans text-[13px] text-midGray">
                    {countLabel(member.transactionCount, "billCountOne", "billCountMany")}
                  </Text>
                </View>
                <Text className="font-mono-medium text-[16px] text-richBlack">
                  {formatMoney(member.sales)}
                </Text>
              </Pressable>
            ))
          ) : (
            <Text className="px-[16px] py-[20px] text-center font-sans text-[14px] text-midGray">
              {t("noStaffSales")}
            </Text>
          )}
        </View>

        {/* The day-end row in plain words, once there is a day to close. */}
        {canCompleteDay ? (
          <Pressable
            onPress={() => router.push("/end-of-day")}
            accessibilityRole="button"
            accessibilityLabel={t("completeDay")}
            accessibilityHint={t("completeDayHint")}
            className="mx-[16px] mt-[16px] flex-row items-center gap-[12px] rounded-xl border border-auth-fieldBorder bg-white px-[16px] py-[14px] active:opacity-70"
          >
            <TintedIcon icon="check-circle" tint={TINT.dayEnd} />
            <View className="min-w-0 flex-1">
              <Text className="font-sans-semibold text-[16px] text-richBlack">
                {t("completeDay")}
              </Text>
              <Text className="font-sans text-[13px] text-midGray">
                {t("completeDayHint")}
              </Text>
            </View>
            <Feather name="chevron-right" size={18} color={colors.midGray} />
          </Pressable>
        ) : null}
      </ScrollView>
      <HeroStatusStrip height={topInset} />

      {/* Quick links */}
      <Modal
        visible={menuOpen}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setMenuOpen(false)}
      >
        <Pressable
          onPress={() => setMenuOpen(false)}
          className="flex-1 bg-black/30"
          style={{ paddingTop: topInset }}
        >
          <View
            pointerEvents="none"
            className="absolute left-0 right-0 top-0 bg-white"
            style={{ height: topInset }}
          />
          <Pressable className="h-full w-4/5 bg-white p-5">
            <Text className="mb-4 font-sans-bold text-xl text-brand-green">
              {t("quickAccess")}
            </Text>
            <ScrollView>
              {OWNER_QUICK_LINKS.map((link) => (
                <Pressable
                  key={String(link.href)}
                  onPress={() => {
                    setMenuOpen(false);
                    router.push(link.href);
                  }}
                  accessibilityRole="button"
                  className="border-b border-brand-softGreen py-3 active:opacity-70"
                >
                  <Text className="font-sans-semibold text-richBlack">
                    {t(link.labelKey)}
                  </Text>
                </Pressable>
              ))}
              <Pressable
                onPress={handleLogout}
                accessibilityRole="button"
                className="mt-4 rounded-xl bg-error p-4 active:opacity-70"
              >
                <Text className="text-center font-sans-bold text-white">
                  {t("logout")}
                </Text>
              </Pressable>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <OpeningCashModal
        visible={openingCashOpen}
        onClose={() => {
          setOpeningCashOpen(false);
          setIsOpeningCashPrompt(false);
        }}
        onSubmit={handleSaveOpeningCash}
        isDismissable={!isOpeningCashPrompt}
      />

      <PreviousDaySummaryModal
        visible={previousDayOpen}
        onClose={handleClosePreviousDay}
        summary={previousDay}
        dateLabel={dateLabel(
          previousDay?.businessDate ?? data.yesterday.businessDate,
        )}
      />

      <LogoutConfirmSheet
        visible={logoutOpen}
        onCancel={() => setLogoutOpen(false)}
        onConfirm={() => {
          setLogoutOpen(false);
          endShiftToPinPad();
        }}
      />
    </View>
  );
}
