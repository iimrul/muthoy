import { SyncExposureStatus } from "../../components/sync/SyncExposureStatus";
import { SyncStatusDot, syncButtonLabel } from "../../components/sync/SyncStatusDot";
import { useLiveSyncState } from "../../state/liveSyncState";
import { useCallback, useContext, useEffect, useMemo, useState } from "react";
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
import type { Paisa } from "@muthoy/types";
import {
  AlertCard,
  KpiCard,
  SectionHeader,
  type AlertRow,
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
import {
  ALERT_PREVIEW_ROWS,
  formatUnreadBadge,
  greetingKeyForHour,
  greetingName,
  relativeTime,
} from "../../domain/dashboard";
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

// Owner MorningDashboard. Functional parity with the prototype screen of the
// same name; final typography and spacing remain Phase C.
//
// CLAUDE.md rule 1: every figure comes from SQLite through db/ownerDashboard.
// CLAUDE.md rule 4: cash is the fixed formula's result. Founder decision 3 —
//   the card shows the exact expected total plus Details, never a partial
//   "open + sales − expenses" subtitle that would disagree with Cash Summary.
// CLAUDE.md rule 6: money renders through formatMoney in DM Mono; counts use
//   formatNumber in Plus Jakarta Sans.
//
// Founder decision 5: the prototype dashboard has no New Sale button — Sale is
// reached through the bottom navigation shell, so this screen does not
// duplicate it.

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
    (businessDate: string) => {
      const year = Number(businessDate.slice(0, 4));
      const month = Number(businessDate.slice(5, 7));
      const day = Number(businessDate.slice(8, 10));
      return latinDigits(
        new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en-BD", {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric",
        }).format(new Date(year, month - 1, day)),
      );
    },
    [locale],
  );

  const expiryRows: AlertRow[] = useMemo(
    () =>
      (data?.expiry.rows ?? []).map((row) => ({
        key: row.batchId,
        label: row.medicineName,
        value:
          row.daysUntilExpiry < 0
            ? t("expiredAlready")
            : `${formatNumber(row.daysUntilExpiry)} ${t("days")}`,
      })),
    [data?.expiry.rows, formatNumber, t],
  );

  // F13: batches sold below zero lead the Low Stock card in red, ahead of
  // the ordinary low rows; the card's "+N more" and count cover both.
  const stockAlert = useMemo(() => {
    const oversold = data?.oversold ?? { rows: [], total: 0 };
    const low = data?.lowStock ?? { rows: [], total: 0 };
    const rows: AlertRow[] = [
      ...oversold.rows.map((row) => ({
        key: `oversold-${row.batchId}`,
        label: `${t("oversoldLabel")}: ${row.medicineName} #${row.batchNo}`,
        value: formatNumber(row.stock),
        isAlarm: true,
      })),
      ...low.rows.map((row) => ({
        key: row.medicineId,
        label: row.name,
        value: `${formatNumber(row.stock)} / ${formatNumber(row.threshold)}`,
      })),
    ].slice(0, ALERT_PREVIEW_ROWS);
    const total = oversold.total + low.total;
    return { rows, total, moreCount: total - rows.length };
  }, [data?.lowStock, data?.oversold, formatNumber, t]);

  const relativeLabel = useCallback(
    (createdAt: string) => {
      const age = relativeTime(createdAt, new Date());
      if (age.unit === "justNow") return t("justNow");
      if (age.unit === "minutes")
        return `${formatNumber(age.value)} ${t("minsAgo")}`;
      if (age.unit === "hours")
        return `${formatNumber(age.value)} ${t("hoursAgo")}`;
      return `${formatNumber(age.value)} ${t("daysAgo")}`;
    },
    [formatNumber, t],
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

  const greeting = t(greetingKeyForHour(new Date().getHours()));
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

  return (
    <View className="flex-1 bg-canvas">
        {/* Header */}
        <View
          className="flex-row items-center justify-between bg-auth-heroEnd px-4"
          style={{ elevation: 4, paddingTop: topInset, height: 56 + topInset }}
        >
          <View className="flex-row items-center gap-3">
            <Pressable
              onPress={() => setMenuOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={t("menu")}
              className="h-9 w-9 items-center justify-center rounded-full active:bg-white/10"
            >
              <Feather name="menu" size={20} color="#FFFFFF" />
            </Pressable>
            <Text className="font-sans-extrabold text-base text-white">
              MUTHOY
            </Text>
          </View>
          <View className="flex-row items-center gap-1">
            <Pressable
              disabled={isSyncing}
              onPress={() => void handleSync()}
              accessibilityRole="button"
              accessibilityState={{ disabled: isSyncing }}
              accessibilityLabel={`${syncButtonLabel(t, liveSync)}. ${lastSyncedAt ? `${t("lastSynced")} ${formatTime(lastSyncedAt)}` : t("notSyncedYet")}`}
              className="relative h-9 w-9 items-center justify-center rounded-full active:bg-white/10"
            >
              {isSyncing ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Feather name="refresh-cw" size={17} color="#FFFFFF" />
              )}
              <SyncStatusDot state={liveSync} />
            </Pressable>
            <Pressable
              onPress={() => router.push("/notifications")}
              accessibilityRole="button"
              accessibilityLabel={`${t("notifications")} ${unread > 0 ? formatNumber(unread) : ""}`}
              className="relative h-9 w-9 items-center justify-center rounded-full active:bg-white/10"
            >
              <Feather name="bell" size={18} color="#FFFFFF" />
              {unread > 0 ? (
                <View className="absolute right-0 top-0 min-w-4 items-center rounded-full bg-error px-1 py-0.5">
                  <Text className="font-sans-bold text-xs text-white">
                    {formatUnreadBadge(unread, formatNumber)}
                  </Text>
                </View>
              ) : null}
            </Pressable>
            <LanguageToggle onDark />
          </View>
        </View>

      <ScrollView contentContainerClassName="pb-8">
        {/* Hero: greeting + plan badge, date, shop switcher, KPI carousel.
            Prototype MorningDashboard order — the badge sits inline with the
            greeting and the shop pill sits under the date, both inside the
            green hero. */}
        <View className="rounded-b-[18px] bg-auth-heroEnd pb-20 pt-6">
          <View className="mb-6 px-4">
            <View className="flex-row flex-wrap items-center gap-2">
              <Text className="font-sans-bold text-lg text-white">
                {greeting}, {greetingName(data.ownerName, data.shopName)}
              </Text>
              <PlanBadge plan={plan.plan} daysLeft={plan.daysLeft} compact expired={plan.reason === 'paid_expired' || plan.reason === 'verification_stale'} grace={plan.reason === 'paid_grace'} />
            </View>
            <Text className="mt-1 font-sans text-xs text-white/70">
              {dateLabel(data.businessDate)}
            </Text>
            <ShopSwitcher />
          </View>

          {syncFailed ? (
            <Text
              accessibilityRole="alert"
              className="mb-3 px-4 font-sans text-xs text-white"
            >
              {t("syncFailed")}
            </Text>
          ) : null}

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="gap-3 px-4 pb-2"
          >
            <KpiCard
              label={t("todaysSales")}
              value={formatMoney(data.today.totalSales)}
              isLive
              liveLabel={t("live")}
              accessibilityLabel={`${t("todaysSales")} ${formatMoney(data.today.totalSales)}`}
            />

            <KpiCard
              label={t("expectedInDrawer")}
              value={formatMoney(data.cash.expected)}
              onPress={() => router.push("/cash-summary")}
              accessibilityLabel={`${t("expectedInDrawer")} ${formatMoney(data.cash.expected)}`}
              width="wide"
              accessory={
                hasOpeningCash ? (
                  <Text className="font-sans-semibold text-xs text-white/80">
                    {t("details")} ›
                  </Text>
                ) : (
                  <Pressable className="active:opacity-70"
                    onPress={() => {
                      setIsOpeningCashPrompt(false);
                      setOpeningCashOpen(true);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={t("saveOpeningCash")}
                  >
                    <Text className="font-sans-bold text-xs text-white underline">
                      {t("setNow")}
                    </Text>
                  </Pressable>
                )
              }
            />

            <KpiCard
              label={`↩ ${t("yesterdaysSale")}`}
              value={formatMoney(data.yesterday.totalSales)}
              footer={t("tapToView")}
              width="compact"
              highlight
              onPress={() => {
                setPreviousDay(data.yesterday);
                setPreviousDayOpen(true);
              }}
              accessibilityLabel={`${t("yesterdaysSale")} ${formatMoney(data.yesterday.totalSales)}. ${t("tapToView")}`}
            />

            <KpiCard
              label={t("outstandingCredit")}
              value={formatMoney(data.credit.outstanding)}
              footer={`${formatNumber(data.credit.customerCount)} ${t("people")}`}
              width="compact"
              onPress={() => router.push("/credit/credit-sales")}
              accessibilityLabel={`${t("outstandingCredit")} ${formatMoney(data.credit.outstanding)}`}
            />

            <KpiCard
              label={t("supplierPayable")}
              value={formatMoney(data.supplierPayable.payable)}
              footer={`${formatNumber(data.supplierPayable.supplierCount)} ${t("suppliers")}`}
              width="compact"
              onPress={() => router.push("/suppliers/list")}
              accessibilityLabel={`${t("supplierPayable")} ${formatMoney(data.supplierPayable.payable)}`}
            />
          </ScrollView>
        </View>

        {/* Alerts — the trial/plan banner leads this block. Prototype order is
            hero → banner → alert cards; it lives INSIDE this container because
            the container's -mt-16 pull would otherwise draw the alert cards
            straight over a banner rendered as an earlier sibling. */}
        <View className="-mt-16 gap-3 px-4 pb-6">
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
              className="font-sans text-xs text-error"
            >
              {error}
            </Text>
          ) : null}

          <AlertCard
            tone="danger"
            title={t("expiryAlert")}
            rows={expiryRows}
            moreCount={data.expiry.moreCount}
            formatCount={formatNumber}
            moreLabel={t("andMore")}
            emptyLabel={t("noExpiryAlerts")}
            actionLabel={t("viewDetails")}
            onPress={() => router.push("/inventory/expiry")}
          />

          <AlertCard
            tone="warning"
            title={t("lowStockAlert")}
            rows={stockAlert.rows}
            moreCount={stockAlert.moreCount}
            formatCount={formatNumber}
            moreLabel={t("andMore")}
            emptyLabel={t("stockIsGood")}
            actionLabel={
              stockAlert.total > 0
                ? `${t("viewList")} (${formatNumber(stockAlert.total)})`
                : t("viewList")
            }
            onPress={() => router.push("/inventory")}
          />

          <AlertCard
            tone="neutral"
            title={
              data.credit.customerCount > 0
                ? `${formatNumber(data.credit.customerCount)} ${t("peopleHaveCredit")}`
                : t("noCredit")
            }
            subtitle={
              data.credit.customerCount > 0
                ? formatMoney(data.credit.outstanding)
                : undefined
            }
            rows={
              data.credit.overdueCount > 0
                ? [
                    {
                      key: "overdue",
                      label: t("overdue"),
                      value: formatNumber(data.credit.overdueCount),
                    },
                  ]
                : []
            }
            moreCount={0}
            formatCount={formatNumber}
            moreLabel={t("andMore")}
            emptyLabel={
              data.credit.customerCount > 0
                ? t("noOverdueCredit")
                : t("allPaymentsComplete")
            }
            actionLabel={t("viewDetails")}
            onPress={() => router.push("/credit/credit-sales")}
          />

          <AlertCard
            tone="positive"
            title={t("salesHistory")}
            subtitle={t("salesHistoryHint")}
            rows={[]}
            moreCount={0}
            formatCount={formatNumber}
            moreLabel={t("andMore")}
            emptyLabel={t("salesHistoryHint")}
            actionLabel={t("viewAll")}
            onPress={() => router.push("/reports/sales-history")}
          />

          {canCompleteDay ? (
            <View className="flex-row items-center gap-4 rounded-2xl border-2 border-warning bg-[#FFF4E6] p-4 shadow-sm">
              <View className="flex-1 gap-1">
                <Text className="font-sans-bold text-sm text-warning">
                  {t("readyToClose")}
                </Text>
                <Text className="font-sans text-xs text-midGray">
                  {t("closeDayHint")}
                </Text>
                <Text className="font-mono text-sm text-richBlack">
                  {formatMoney(data.today.totalSales)} ·{" "}
                  {formatNumber(data.today.transactionCount)}{" "}
                  {t("transactions")}
                </Text>
              </View>
              <Pressable
                onPress={() => router.push("/end-of-day")}
                accessibilityRole="button"
                accessibilityLabel={t("completeDay")}
                className="items-center rounded-xl bg-auth-heroEnd px-5 py-3 active:opacity-70"
              >
                <Text className="font-sans-bold text-white">
                  {t("completeDay")}
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>

        {/* Today's active staff */}
        <View className="gap-3 px-4 pb-6">
          <SectionHeader
            title={t("staffSalesToday")}
            actionLabel={t("viewAll")}
            onPressAction={() => router.push("/staff/management")}
          />
          {data.activeStaff.length ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerClassName="gap-3 pr-4"
            >
              {data.activeStaff.map((member) => (
                <Pressable
                  key={member.userId}
                  onPress={() => router.push("/staff/management")}
                  accessibilityRole="button"
                  accessibilityLabel={`${member.name} ${formatMoney(member.sales)}`}
                  className="min-w-36 gap-1 rounded-2xl border border-[#E5E7EB] bg-white p-3 shadow-sm active:opacity-70"
                >
                  <View className="mb-1 flex-row items-center gap-2">
                    <View className="h-9 w-9 items-center justify-center rounded-full bg-[#D1FAE5]">
                      <Text className="font-sans-bold text-xs text-auth-heroEnd">
                        {member.name
                          .split(/\s+/)
                          .filter(Boolean)
                          .slice(0, 2)
                          .map((part) => part[0])
                          .join("")
                          .toUpperCase()}
                      </Text>
                    </View>
                    <Text
                      numberOfLines={1}
                      className="flex-1 font-sans-semibold text-xs text-richBlack"
                    >
                      {member.name}
                    </Text>
                  </View>
                  <Text className="font-mono text-base text-brand-green">
                    {formatMoney(member.sales)}
                  </Text>
                  <Text className="font-sans text-xs text-midGray">
                    {formatNumber(member.transactionCount)} {t("bills")}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : (
            <View className="rounded-2xl bg-white p-5">
              <Text className="text-center font-sans text-sm text-midGray">
                {t("noStaffSales")}
              </Text>
            </View>
          )}
        </View>

        {/* Recent activity */}
        <View className="gap-3 px-4 pb-8">
          <SectionHeader
            title={t("recentActivity")}
            actionLabel={t("viewAll")}
            onPressAction={() => router.push("/reports/sales-history")}
          />
          {data.recentActivity.length ? (
            <View className="gap-3">
              {data.recentActivity.map((line) => (
                <View
                  key={line.id}
                  className="flex-row items-center justify-between gap-3 rounded-xl bg-white p-3 shadow-sm"
                >
                  <View className="flex-1 gap-0.5">
                    <Text
                      numberOfLines={1}
                      className="font-sans-bold text-sm text-richBlack"
                    >
                      {line.medicineName}
                    </Text>
                    <Text className="font-sans text-xs text-midGray">
                      {t("quantity")}: {formatNumber(line.quantity)} {line.unit}
                    </Text>
                  </View>
                  <Text className="font-sans text-xs text-midGray">
                    {relativeLabel(line.createdAt)}
                  </Text>
                </View>
              ))}
            </View>
          ) : (
            <View className="rounded-2xl bg-white p-8">
              <Text className="text-center font-sans text-sm text-midGray">
                {t("noRecentActivity")}
              </Text>
            </View>
          )}
        </View>
      </ScrollView>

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
