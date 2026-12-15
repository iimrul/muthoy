import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import {
  BackHandler,
  Keyboard,
  Modal,
  Pressable,
  StatusBar,
  View,
  type ViewStyle,
} from "react-native";
import { Text } from "../ui/Text";
import { AppAlertHost, appAlert } from "../ui/AppAlert";
import { router, usePathname } from "expo-router";
import Feather from "@expo/vector-icons/Feather";
import { colors } from "@muthoy/constants";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { resolvePermission } from "../../domain/permissions";
import { useI18n } from "../../state/localeStore";
import { useSessionStore } from "../../state/sessionStore";
import { useMultiShopAccess } from "../../state/useMultiShopAccess";
import { authenticatedHome, visibleMoreRoutes } from "../../navigation/routes";
import { DeviceRelinkBanner } from "../auth/DeviceRelinkBanner";

// Every More entry has its OWN icon: a missing key fell back to "grid", so
// Credit Sales and Multi-Shop looked identical (founder, 2026-11-27).
export const MORE_ICONS: Readonly<Record<string, ComponentProps<typeof Feather>["name"]>> = {
  history: "clock", credit: "book-open", expiry: "calendar", cash: "dollar-sign", eod: "sunset",
  report: "bar-chart-2", expense: "credit-card", invoices: "file-text",
  suppliers: "truck", staff: "users", "staff-sales": "trending-up",
  "multi-shop": "grid", devices: "smartphone", "sync-conflicts": "alert-triangle",
};

// The bottom bar and the Scan button rising above it are drawn OVER the
// screens, so the screens' own area stops above both: before, each screen had
// to remember its own bottom padding, and the ones that forgot lost their last
// buttons under the bar (founder, 2026-11-27: the Suppliers "+" button, the
// cart's "held sales" link, checkout's confirm button under the Scan circle).
//
// Both are sized from these numbers, not from NativeWind classes: on a phone
// NativeWind's rem is 14 dp (nativewind/metro's inlineRem), so `h-20` drew a
// 70 dp bar and `-top-7` a 24.5 dp rise while this file assumed 80 and 28
// (measured on the founder's phone, 2026-12-07).
//
// UI polish step 3 (founder, 2026-12-15, design ক): the Scan button is a still
// 56 dp circle rising 18 dp, with no pulsing ring and no glow, so nothing
// reaches past the circle itself and the screens stop 18 dp above the bar.
export const TAB_BAR_HEIGHT = 70;
export const SCAN_BUTTON_RISE = 18;
const SCAN_BUTTON_SIZE = 56;
export const TAB_BAR_CLEARANCE = TAB_BAR_HEIGHT + SCAN_BUTTON_RISE;

const TAB_ACTIVE = colors.authHeroEnd;
const TAB_IDLE = "#4B5563";
const TAB_LOCKED = "#D1D5DB";

// Module scope, so no style object is rebuilt per render.
const styles = {
  scanCircle: {
    width: SCAN_BUTTON_SIZE,
    height: SCAN_BUTTON_SIZE,
    marginTop: -SCAN_BUTTON_RISE,
    borderRadius: SCAN_BUTTON_SIZE / 2,
    backgroundColor: colors.authHeroEnd,
    elevation: 4,
    shadowColor: colors.richBlack,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
  },
  bar: {
    height: TAB_BAR_HEIGHT,
    shadowColor: colors.richBlack,
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 8,
  },
} as const satisfies Record<string, ViewStyle>;

// The strip beside the rising Scan button, between a screen and the bar, is
// painted the screen's own background. Unpainted, it showed the window behind
// the app: #303030, nearly black, on a phone in dark mode (founder,
// 2026-12-07). Every screen is drawn on the canvas since UI polish step 3;
// only the scanner is black.
const SCREEN_BACKGROUNDS: Readonly<Record<string, string>> = {
  "/scan": colors.richBlack,
};

/** The background of the screen at `pathname`, for the strip above the bar. */
export function screenBackground(pathname: string): string {
  return SCREEN_BACKGROUNDS[pathname] ?? colors.canvas;
}

/** True while the on-screen keyboard is up. */
function useKeyboardOpen(): boolean {
  const [isOpen, setIsOpen] = useState(false);
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", () => setIsOpen(true));
    const hidden = Keyboard.addListener("keyboardDidHide", () => setIsOpen(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return isOpen;
}

// The cart and the payment step keep one fixed button at the foot of the
// screen, so the bar steps aside there: one main action within thumb reach,
// not two rows of buttons (UI polish step 5, founder-approved canvas,
// 2026-12-15).
export const BAR_HIDDEN_ROUTES: ReadonlySet<string> = new Set(["/sale/cart", "/sale/checkout"]);

/** The screens kept mounted in app/(tabs)/_layout.tsx — reached by navigate, not replace. */
export const TAB_ROUTES: ReadonlySet<string> = new Set(["/dashboard", "/staff-home", "/sale", "/inventory"]);

export const LIGHT_STATUS_ROUTES: ReadonlySet<string> = new Set([
  "/role-select", "/dashboard", "/staff-home",
]);

function NavButton({
  label,
  icon,
  glyph,
  active,
  locked,
  onPress,
}: {
  label: string;
  icon?: ComponentProps<typeof Feather>["name"];
  glyph?: string;
  active?: boolean;
  locked?: boolean;
  onPress: () => void;
}) {
  const tint = locked ? TAB_LOCKED : active ? TAB_ACTIVE : TAB_IDLE;
  return (
    <Pressable
      onPress={onPress}
      className="relative flex-1 items-center justify-center gap-1 active:opacity-70"
      accessibilityRole="button"
      accessibilityState={{ disabled: locked }}
    >
      <View className="relative">
        {icon ? (
          <Feather name={icon} size={22} strokeWidth={2} color={tint} />
        ) : (
          <Text className="text-lg" style={{ color: tint }}>
            {glyph}
          </Text>
        )}
        {locked ? (
          <Feather
            name="lock"
            size={9}
            strokeWidth={2.5}
            color="#9CA3AF"
            style={{ position: "absolute", right: -8, top: -4 }}
          />
        ) : null}
      </View>
      <Text
        numberOfLines={1}
        className={`px-1 text-[13px] ${active && !locked ? "font-sans-semibold" : "font-sans"}`}
        style={{ color: tint }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function ScanButton({
  label,
  locked,
  onPress,
}: {
  label: string;
  locked: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      className="flex-1 items-center active:opacity-80"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: locked }}
    >
      <View className="items-center justify-center" style={[styles.scanCircle, locked ? { opacity: 0.45 } : null]}>
        <MaterialCommunityIcons name="line-scan" size={26} color={colors.white} />
      </View>
      <Text numberOfLines={1} className="mt-0.5 px-1 font-sans text-[13px]" style={{ color: locked ? TAB_LOCKED : TAB_IDLE }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function AppNavigationShell({ children }: { children: ReactNode }) {
  const session = useSessionStore((state) => state.session);
  const multiShop = useMultiShopAccess();
  const pathname = usePathname();
  const isKeyboardOpen = useKeyboardOpen();
  const isBarHidden = isKeyboardOpen || BAR_HIDDEN_ROUTES.has(pathname);
  useEffect(() => {
    StatusBar?.setBarStyle(LIGHT_STATUS_ROUTES.has(pathname) ? "light-content" : "dark-content");
  }, [pathname]);
  const { t } = useI18n();
  const [moreContext, setMoreContext] = useState<{
    pathname: string;
    userId: string;
  } | null>(null);
  const moreOpen = Boolean(
    moreContext &&
    moreContext.pathname === pathname &&
    moreContext.userId === session?.userId,
  );

  useEffect(() => {
    if (!moreOpen) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        setMoreContext(null);
        return true;
      },
    );
    return () => subscription.remove();
  }, [moreOpen]);

  if (
    !session ||
    pathname === "/" ||
    pathname.startsWith("/role-select") ||
    pathname.startsWith("/register") ||
    pathname.startsWith("/otp-verify") ||
    pathname.startsWith("/pin-setup") ||
    pathname.startsWith("/pin-login") ||
    pathname.startsWith("/forgot-pin") ||
    pathname.startsWith("/device-login")
  ) {
    return <>{children}</>;
  }

  const moreRoutes = visibleMoreRoutes(
    session,
    multiShop.allowed && multiShop.hasMultipleShops,
  );
  const hasMore = moreRoutes.length > 0;
  const home = authenticatedHome(session);
  const canSale = resolvePermission(
    session.role,
    "sale_entry",
    session.permissions,
  );
  const canInventory = resolvePermission(
    session.role,
    "inventory_view",
    session.permissions,
  );
  const canCredit = resolvePermission(
    session.role,
    "credit_view",
    session.permissions,
  );
  const deny = () => appAlert(t("accessDenied"), t("askOwner"));
  // The primary screens are kept mounted in app/(tabs)/_layout.tsx's Tabs
  // navigator; every other screen sits ON TOP of that tab group in the root
  // Stack, at most one page deep:
  // - a tab tap on a tab switches tabs (navigate); on a page above the tabs it
  //   pops back to the kept tab group (dismissTo). navigate() from a page
  //   would PUSH a second copy of the whole tab group (expo-router StackRouter
  //   only reuses the current route), rebuilding every screen: 233–408 ms per
  //   "back to Sale" on the A04s release build, and a stack that never shrinks.
  // - a page (Scan, Credit, More) opens on top of the tabs (push), or swaps
  //   the page already open (replace) — so Android Back always returns to the
  //   tabs instead of leaving the app, and the tabs are never torn down.
  const isOnTab = TAB_ROUTES.has(pathname);
  const go = (href: Parameters<typeof router.replace>[0], allowed = true) => {
    if (!allowed) return deny();
    if (typeof href === "string" && TAB_ROUTES.has(href)) {
      return isOnTab ? router.navigate(href) : router.dismissTo(href);
    }
    return isOnTab ? router.push(href) : router.replace(href);
  };
  const openMoreRoute = (href: Parameters<typeof router.push>[0]) => {
    // Dispatch the navigation FIRST, then close the sheet. Deferring it behind
    // InteractionManager made it depend on the scan button's infinite
    // Animated.loop draining (the pulse is gone since UI polish step 3), and
    // closing the Modal first put a native
    // dismissal between the press and the navigation. Both were ordering
    // workarounds for a bug that was really NavigationBoundary unmounting the
    // Stack; the navigation itself is synchronous and needs neither.
    if (isOnTab) router.push(href);
    else router.replace(href);
    setMoreContext(null);
  };

  return (
    <View className="flex-1">
      {/* The screens end above the bar and the Scan button's rise, so
          nothing a screen draws is ever under them; the strip left beside
          the Scan button is painted the screen's own colour. With the keyboard up the
          bar is hidden (below) and the space is given back: otherwise the bar
          rides on top of the keyboard and covers the very field being typed in.
          The cart and the payment step hide it too (BAR_HIDDEN_ROUTES). */}
      <View
        testID="tab-bar-clearance"
        style={{
          flex: 1,
          paddingBottom: isBarHidden ? 0 : TAB_BAR_CLEARANCE,
          backgroundColor: screenBackground(pathname),
        }}
      >
        {children}
      </View>
      {/* A2.3: only renders when sync refused this installation as unbound. */}
      <DeviceRelinkBanner />
      {/* The one branded confirm/notice dialog every screen raises (appAlert). */}
      {/* Keyed by person: a switch of user remounts it, emptying its queue. */}
      <AppAlertHost key={`${session.shopId}:${session.userId}`} />
      <Modal
        visible={moreOpen}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setMoreContext(null)}
      >
        <Pressable
          onPress={() => setMoreContext(null)}
          className="flex-1 bg-black/25"
        >
          <View
            pointerEvents="none"
            className="absolute left-0 right-0 top-0 bg-white"
            style={{ height: StatusBar?.currentHeight ?? 0 }}
          />
          <View className="absolute bottom-20 right-3 w-72 rounded-2xl bg-white p-4">
            <Text className="mb-3 font-sans-semibold text-xs text-midGray">
              {t("moreOptions")}
            </Text>
            <View className="flex-row flex-wrap">
              {moreRoutes.map((item) => (
                <Pressable
                  key={item.key}
                  onPress={() => openMoreRoute(item.href)}
                  accessibilityRole="button"
                  accessibilityLabel={t(item.labelKey)}
                  className="w-1/3 items-center gap-1 p-2 active:opacity-70"
                >
                  <View className="h-11 w-11 items-center justify-center rounded-xl bg-brand-softGreen">
                    <Feather name={MORE_ICONS[item.key] ?? "grid"} size={21} color={colors.deepGreen} />
                  </View>
                  <Text
                    numberOfLines={3}
                    className="text-center font-sans text-xs text-richBlack"
                  >
                    {t(item.labelKey)}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        </Pressable>
      </Modal>
      {isBarHidden ? null : (
      <View
        testID="bottom-tab-bar"
        className="absolute bottom-0 left-0 right-0 flex-row border-t border-[#E5E7EB] bg-white"
        style={styles.bar}
      >
        <NavButton
          label={t("home")}
          icon="home"
          active={pathname === home}
          onPress={() => go(home)}
        />
        <NavButton
          label={t("sale")}
          icon="shopping-bag"
          active={pathname.startsWith("/sale")}
          locked={!canSale}
          onPress={() => go("/sale", canSale)}
        />
        <ScanButton
          label={t("scan")}
          locked={!canSale}
          onPress={() => go("/scan" as never, canSale)}
        />
        <NavButton
          label={t("inventory")}
          icon="package"
          active={pathname.startsWith("/inventory")}
          locked={!canInventory}
          onPress={() => go("/inventory", canInventory)}
        />
        {hasMore ? (
          <NavButton
            label={t("more")}
            glyph="•••"
            active={
              moreOpen ||
              moreRoutes.some((item) => pathname.startsWith(String(item.href)))
            }
            onPress={() =>
              setMoreContext(
                moreOpen ? null : { pathname, userId: session.userId },
              )
            }
          />
        ) : (
          <NavButton
            label={t("credit")}
            icon="credit-card"
            active={pathname.startsWith("/credit")}
            locked={!canCredit}
            onPress={() => go("/credit/credit-sales", canCredit)}
          />
        )}
      </View>
      )}
    </View>
  );
}
