import { useCallback, useContext, useEffect, useState } from "react";
import { Pressable, ScrollView, View, type ViewStyle } from "react-native";
import { Text } from "../../components/ui/Text";
import { router } from "expo-router";
import { useFocusRefresh } from "../../navigation/useFocusRefresh";
import { formatMoney } from "@muthoy/utils";
import Feather from "@expo/vector-icons/Feather";
import { colors } from "@muthoy/constants";
import { LanguageToggle } from "../../components/ui/LanguageToggle";
import { AccessDenied } from "../../components/ui/AccessDenied";
import { DashboardLoadState } from "../../components/staff/DashboardLoadState";
import { EndShiftSheet } from "../../components/staff/EndShiftSheet";
import { ManagerDashboard } from "../../components/staff/ManagerDashboard";
import {
  getStaffDashboard,
  type StaffDashboardData,
} from "../../db/staffDashboard";
import {
  markRuntimeDiagnosticStep,
  runtimeDiagnosticError,
  sessionDiagnosticContext,
} from "../../dev/runtimeDiagnostics";
import { resolvePermission, type Permission } from "../../domain/permissions";
import type { CatalogKey } from "../../i18n/catalog";
import { fillTemplate, salePaymentTypeLabel } from "../../i18n/display";
import { captureSessionFor } from "../../state/sessionGuard";
import { useI18n } from "../../state/localeStore";
import { useSessionStore } from "../../state/sessionStore";
import { endShiftToPinPad } from "../../navigation/endShift";
import { useHeldSaleCount } from "../../state/useHeldSaleCount";
import { useUnreadCount } from "../../state/useUnreadCount";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";

const FIGURE_PENDING = "—";

type FeatherIcon = keyof typeof Feather.glyphMap;
interface Tint {
  background: string;
  ink: string;
}

/**
 * Everything else a cashier MAY be granted, in the order a till uses them.
 * The stock list and the sales history have their own way in above (the stock
 * tile and the "সব দেখুন" link), so they are listed here only when those are
 * not shown. The tints are the prototype StaffHome's Quick Access palette.
 */
const STAFF_TOOLS = [
  { key: "history", labelKey: "salesHistory", icon: "clock", permission: "sale_history", href: "/reports/sales-history", tint: { background: colors.softGreen, ink: colors.authHeroEnd } },
  { key: "credit", labelKey: "credit", icon: "users", permission: "credit_view", href: "/credit/credit-sales", tint: { background: colors.infoBg, ink: colors.info } },
  { key: "inventory", labelKey: "inventory", icon: "package", permission: "inventory_view", href: "/inventory", tint: { background: colors.warningBg, ink: colors.warning } },
  { key: "expiry", labelKey: "expiry", icon: "calendar", permission: "expiry_manage", href: "/inventory/expiry", tint: { background: colors.errorBg, ink: colors.error } },
  { key: "cash", labelKey: "cashDrawer", icon: "credit-card", permission: "cash_drawer", href: "/cash-summary", tint: { background: colors.softGreen, ink: colors.brandGreen } },
  { key: "eod", labelKey: "endOfDay", icon: "moon", permission: "cash_drawer", href: "/end-of-day", tint: { background: colors.authNeutralFill, ink: colors.richBlack } },
  { key: "report", labelKey: "report", icon: "bar-chart-2", permission: "reports", href: "/reports/report", tint: { background: colors.accentBg, ink: colors.authOwnerAccent } },
  { key: "staff", labelKey: "staff", icon: "user-check", permission: "staff_manage", href: "/staff/management", tint: { background: colors.softGreen, ink: colors.deepGreen } },
] as const satisfies readonly {
  key: string;
  labelKey: CatalogKey;
  icon: FeatherIcon;
  permission: Permission;
  href: string;
  tint: Tint;
}[];

const HELD_TINT: Tint = { background: colors.softGreen, ink: colors.authHeroEnd };
const STOCK_TINT: Tint = { background: colors.warningBg, ink: colors.warning };

// Module-scope, so no style object is rebuilt per render. Small neutral
// shadows only, never a coloured glow (UI polish steps 3 and 5).
const styles = {
  canvas: { backgroundColor: colors.canvas },
  card: {
    elevation: 1,
    shadowColor: colors.richBlack,
    shadowOpacity: 0.05,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
  },
  newSale: {
    elevation: 1,
    shadowColor: colors.richBlack,
    shadowOpacity: 0.08,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
  },
} as const satisfies Record<string, ViewStyle>;

/** One figure in the white card over the hero. Money is DM Mono (rule 6). */
function SummaryFigure({ label, value, isMoney, hasDivider }: { label: string; value: string; isMoney: boolean; hasDivider: boolean }) {
  return (
    <View className={`flex-1 gap-[4px] px-[12px] ${hasDivider ? "border-l border-auth-fieldBorder" : ""}`}>
      <Text numberOfLines={1} className="font-sans text-[14px] text-midGray">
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

function ShortcutTile({ title, hint, icon, tint, onPress }: { title: string; hint: string; icon: FeatherIcon; tint: Tint; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={hint ? `${title}, ${hint}` : title}
      className="min-w-0 flex-1 flex-row items-center gap-[12px] rounded-xl border border-auth-fieldBorder bg-white p-[14px] active:opacity-70"
    >
      <View className="h-[40px] w-[40px] items-center justify-center rounded-[10px]" style={{ backgroundColor: tint.background }}>
        <Feather name={icon} size={20} color={tint.ink} />
      </View>
      <View className="min-w-0 flex-1">
        <Text numberOfLines={1} className="font-sans-semibold text-[15px] text-richBlack">
          {title}
        </Text>
        {hint ? (
          <Text numberOfLines={1} className="font-sans text-[13px] text-midGray">
            {hint}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

function SectionTitle({ title, action }: { title: string; action?: { label: string; onPress: () => void } }) {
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

export default function StaffHomeScreen() {
  // D11. Same status-bar overlap as the owner dashboard: the language toggle
  // and bell sit in this green header, and without a top inset the top band of
  // it is under system UI and swallows taps. Read through the context so a
  // screen rendered outside the provider degrades to zero (AuthShell precedent).
  const topInset = useContext(SafeAreaInsetsContext)?.top ?? 0;
  const session = useSessionStore((state) => state.session);
  const { t, formatNumber, formatTime } = useI18n();
  const [data, setData] = useState<StaffDashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [endShiftOpen, setEndShiftOpen] = useState(false);
  const unread = useUnreadCount(session?.shopId, session?.userId);
  const canSell =
    session?.role === "staff" &&
    resolvePermission(session.role, "sale_entry", session.permissions);
  // Read-only count of this cashier's own held bills, for the tile below.
  const heldCount = useHeldSaleCount(session?.shopId, session?.userId, canSell);
  const closeEndShift = useCallback(() => setEndShiftOpen(false), []);

  useEffect(() => {
    markRuntimeDiagnosticStep(
      "staff_home_mounted",
      sessionDiagnosticContext(session, "/staff-home"),
    );
  }, [session]);

  useEffect(() => {
    if (session?.role === "staff") {
      markRuntimeDiagnosticStep(
        "staff_home_cashier_branch_selected",
        sessionDiagnosticContext(session, "/staff-home"),
      );
    } else if (session?.role === "manager") {
      markRuntimeDiagnosticStep(
        "staff_home_manager_branch_selected",
        sessionDiagnosticContext(session, "/staff-home"),
      );
    }
  }, [session]);

  const reload = useCallback(async () => {
    if (!session || session.role !== "staff") return;
    const guard = captureSessionFor(session);
    markRuntimeDiagnosticStep(
      "cashier_dashboard_db_query_started",
      sessionDiagnosticContext(session, "/staff-home"),
    );
    try {
      const next = await getStaffDashboard(session.shopId, session.userId);
      guard?.ifLive(() => {
        markRuntimeDiagnosticStep(
          "cashier_dashboard_db_query_completed",
          sessionDiagnosticContext(session, "/staff-home"),
        );
        setData(next);
        setError(null);
      });
    } catch (cause) {
      guard?.ifLive(() => {
        runtimeDiagnosticError(
          cause,
          sessionDiagnosticContext(session, "/staff-home"),
        );
        setError(
          cause instanceof Error ? cause.message : "Dashboard failed to load",
        );
      });
    }
  }, [session]);
  useFocusRefresh(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  useEffect(() => {
    if (session?.role === "staff" && data) {
      markRuntimeDiagnosticStep(
        "cashier_permissions_resolved",
        sessionDiagnosticContext(session, "/staff-home"),
      );
    }
  }, [data, session]);

  useEffect(() => {
    if (session?.role === "staff" && data) {
      markRuntimeDiagnosticStep(
        "cashier_render_completed",
        sessionDiagnosticContext(session, "/staff-home"),
      );
    }
  }, [data, session]);

  if (!session)
    return (
      <DashboardLoadState
        loading
        message={t("sessionLoading")}
        retryLabel={t("retry")}
        onRetry={() => router.replace("/")}
      />
    );
  if (session.role === "manager") return <ManagerDashboard />;
  if (session.role !== "staff") return <AccessDenied homeHref="/dashboard" />;
  if (error && !data)
    return (
      <DashboardLoadState
        loading={false}
        message={`${t("dashboardLoadFailed")} ${error}`}
        retryLabel={t("retry")}
        onRetry={() => void reload()}
      />
    );

  // No full-screen loader (founder 2026-11-21): the shift screen renders at
  // once and its figures read "—" for the moment before the first local read
  // lands — never a zero that looks like a real takings figure.
  const salesValue = data ? formatMoney(data.sales) : FIGURE_PENDING;
  const countValue = data ? formatNumber(data.transactionCount) : FIGURE_PENDING;
  const averageValue = data ? formatMoney(data.averageBill) : FIGURE_PENDING;
  const can = (permission: Parameters<typeof resolvePermission>[1]) =>
    resolvePermission(session.role, permission, session.permissions);
  const shiftStart = session.startedAt ?? new Date().toISOString();
  const hour = new Date().getHours();
  const greetingKey =
    hour < 12
      ? "goodMorning"
      : hour < 17
        ? "goodAfternoon"
        : hour < 20
          ? "goodEvening"
          : "goodNight";
  // Founder 2026-11-21: a cashier sees exactly what the owner granted — no
  // locked tiles, no "ask the owner" teasers. Every way in below is filtered
  // by the same resolvePermission the route gates use.
  const canSeeStock = can("inventory_view");
  const canSeeHistory = can("sale_history");
  const tools = STAFF_TOOLS.filter(
    (tool) =>
      can(tool.permission) &&
      !(tool.key === "inventory" && canSeeStock) &&
      !(tool.key === "history" && canSeeHistory),
  );
  const unreadLabel = unread > 0 ? (unread > 9 ? "9+" : formatNumber(unread)) : null;
  const heldHint =
    heldCount === null
      ? ""
      : fillTemplate(t(heldCount === 1 ? "billCountOne" : "billCountMany"), {
          count: formatNumber(heldCount),
        });
  // One step (founder 2026-12-15): the sheet shows the shift's figures and
  // its red button ends the shift. No second confirmation after it.
  const finish = () => {
    setEndShiftOpen(false);
    endShiftToPinPad();
  };

  return (
    <View className="flex-1" style={styles.canvas}>
      <ScrollView contentContainerClassName="pb-[24px]">
        {/* Brand hero — the owner dashboard's green, rounded at the foot. */}
        <View className="rounded-b-[18px] bg-auth-heroEnd px-[20px] pb-[64px]" style={{ paddingTop: topInset + 24 }}>
          <View className="flex-row items-start justify-between gap-[12px]">
            <View className="min-w-0 flex-1 gap-[4px]">
              <Text accessibilityRole="header" numberOfLines={1} className="font-sans-bold text-[24px] text-white">
                {t(greetingKey)}{data?.actorName ? `, ${data.actorName}` : ""}
              </Text>
              <Text numberOfLines={1} className="font-sans text-[15px] text-auth-ringEnd">
                {t("cashier")} · {t("shiftStarted")} {formatTime(shiftStart)}
              </Text>
            </View>
            <View className="flex-row items-center gap-[8px]">
              <Pressable
                onPress={() => router.push("/notifications")}
                accessibilityRole="button"
                accessibilityLabel={`${t("notifications")}${unreadLabel ? ` ${unreadLabel}` : ""}`}
                className="h-[44px] w-[44px] items-center justify-center rounded-full bg-white/15 active:opacity-70"
              >
                <Feather name="bell" size={22} color={colors.white} />
                {unreadLabel ? (
                  <View className="absolute right-[3px] top-[3px] h-[18px] min-w-[18px] items-center justify-center rounded-full bg-error px-[4px]">
                    <Text className="font-sans-bold text-xs text-white">{unreadLabel}</Text>
                  </View>
                ) : null}
              </Pressable>
              <LanguageToggle onDark />
            </View>
          </View>
        </View>

        {/* Today's figures, lifted over the hero exactly as the owner's cards are. */}
        <View className="mx-[16px] -mt-[44px] flex-row rounded-xl border border-auth-fieldBorder bg-white px-[4px] py-[16px]" style={styles.card}>
          <SummaryFigure label={t("todaysSales")} value={salesValue} isMoney hasDivider={false} />
          <SummaryFigure label={t("billsLabel")} value={countValue} isMoney={false} hasDivider />
          <SummaryFigure label={t("averageBill")} value={averageValue} isMoney hasDivider />
        </View>

        {error ? <Text className="mx-[20px] mt-[12px] font-sans text-[14px] text-error">{error}</Text> : null}

        {canSell ? (
          <Pressable
            onPress={() => router.push("/sale")}
            accessibilityRole="button"
            accessibilityLabel={t("newSale")}
            className="mx-[16px] mt-[16px] h-[64px] flex-row items-center justify-center gap-[10px] rounded-xl bg-brand-green active:opacity-70"
            style={styles.newSale}
          >
            <Feather name="shopping-bag" size={24} color={colors.white} />
            <Text className="font-sans-bold text-[20px] text-white">{t("newSale")}</Text>
          </Pressable>
        ) : null}

        {canSell || canSeeStock ? (
          <View className="mx-[16px] mt-[12px] flex-row gap-[12px]">
            {canSell ? (
              <ShortcutTile
                title={t("staffHeldTileTitle")}
                hint={heldHint}
                icon="pause-circle"
                tint={HELD_TINT}
                onPress={() => router.push("/sale/held")}
              />
            ) : null}
            {canSeeStock ? (
              <ShortcutTile
                title={t("viewStock")}
                hint={t("staffStockTileHint")}
                icon="package"
                tint={STOCK_TINT}
                onPress={() => router.push("/inventory")}
              />
            ) : null}
          </View>
        ) : null}

        <SectionTitle
          title={t("todaysBills")}
          action={canSeeHistory ? { label: t("viewAll"), onPress: () => router.push("/reports/sales-history") } : undefined}
        />
        <View className="mx-[16px] overflow-hidden rounded-xl border border-auth-fieldBorder bg-white">
          {data?.recent.length ? (
            data.recent.map((item, position) => (
              <View
                key={item.id}
                className={`flex-row items-center justify-between gap-[12px] px-[16px] py-[12px] ${position > 0 ? "border-t border-auth-neutralFill" : ""}`}
              >
                <View className="min-w-0 flex-1 gap-[2px]">
                  <Text className="font-mono-medium text-[16px] text-richBlack">{formatMoney(item.total)}</Text>
                  <Text numberOfLines={1} className="font-sans text-[13px] text-midGray">
                    {formatTime(item.createdAt)} · {item.medicineNames}
                  </Text>
                </View>
                <View className={`rounded-full px-[10px] py-[3px] ${item.paymentType === "credit" ? "bg-warningBg" : "bg-auth-neutralFill"}`}>
                  <Text className={`font-sans-semibold text-[13px] ${item.paymentType === "credit" ? "text-auth-warningInk" : "text-auth-label"}`}>
                    {salePaymentTypeLabel(item.paymentType, t)}
                  </Text>
                </View>
              </View>
            ))
          ) : data ? (
            <View className="items-center gap-[8px] px-[24px] py-[24px]">
              <Feather name="file-text" size={28} color={colors.fieldBorder} />
              <Text className="text-center font-sans text-[14px] text-midGray">{t("firstSale")}</Text>
            </View>
          ) : null}
        </View>

        {tools.length ? (
          <>
            <SectionTitle title={t("quickAccess")} />
            <View className="mx-[16px] overflow-hidden rounded-xl border border-auth-fieldBorder bg-white">
              {tools.map((tool, position) => (
                <Pressable
                  key={tool.key}
                  onPress={() => router.push(tool.href as never)}
                  accessibilityRole="button"
                  accessibilityLabel={t(tool.labelKey)}
                  className={`flex-row items-center gap-[12px] px-[16px] py-[12px] active:opacity-70 ${position > 0 ? "border-t border-auth-neutralFill" : ""}`}
                >
                  <View className="h-[36px] w-[36px] items-center justify-center rounded-lg" style={{ backgroundColor: tool.tint.background }}>
                    <Feather name={tool.icon} size={18} color={tool.tint.ink} />
                  </View>
                  <Text numberOfLines={1} className="flex-1 font-sans-semibold text-[15px] text-richBlack">
                    {t(tool.labelKey)}
                  </Text>
                  <Feather name="chevron-right" size={18} color={colors.authPlaceholder} />
                </Pressable>
              ))}
            </View>
          </>
        ) : null}

        <Pressable
          onPress={() => setEndShiftOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={t("endShift")}
          className="mx-[16px] mt-[20px] h-[52px] flex-row items-center justify-center gap-[10px] rounded-xl bg-error active:opacity-70"
        >
          <Feather name="log-out" size={20} color={colors.white} />
          <Text className="font-sans-bold text-[17px] text-white">{t("endShift")}</Text>
        </Pressable>
      </ScrollView>
      <EndShiftSheet
        visible={endShiftOpen}
        actorName={data?.actorName}
        shiftStartLabel={formatTime(shiftStart)}
        salesValue={salesValue}
        countValue={countValue}
        averageValue={averageValue}
        onClose={closeEndShift}
        onConfirm={finish}
      />
    </View>
  );
}
