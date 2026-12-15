// @vitest-environment jsdom

import { createElement, useEffect, type ReactNode } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SHOP_ID = "8d000000-0000-4000-8000-000000000001";
const OWNER_ID = "8d000000-0000-4000-8000-000000000002";
const TODAY = "2026-08-23";
const YESTERDAY = "2026-08-22";

const mmkv = vi.hoisted(() => {
  const stores = new Map<string, Map<string, string>>();
  return {
    stores,
    createMMKV: ({ id }: { id: string }) => {
      const store = stores.get(id) ?? new Map<string, string>();
      stores.set(id, store);
      return {
        set: (key: string, value: string) => void store.set(key, value),
        getString: (key: string) => store.get(key),
        remove: (key: string) => void store.delete(key),
      };
    },
  };
});
vi.mock("react-native-mmkv", () => ({ createMMKV: mmkv.createMMKV }));

interface StubProps {
  children?: ReactNode;
  onPress?: () => void;
  visible?: boolean;
  accessibilityLabel?: string;
  disabled?: boolean;
}
vi.mock("react-native", () => ({
  View: ({ children }: StubProps) => createElement("div", null, children),
  Text: ({ children }: StubProps) => createElement("span", null, children),
  ScrollView: ({ children }: StubProps) => createElement("div", null, children),
  Pressable: ({ children, onPress, accessibilityLabel, disabled }: StubProps) =>
    createElement(
      "button",
      { onClick: onPress, "aria-label": accessibilityLabel, disabled },
      children,
    ),
  Modal: ({ children, visible }: StubProps) =>
    visible ? createElement("div", null, children) : null,
  ActivityIndicator: () => createElement("span", null, "spinner"),
  Alert: { alert: vi.fn() },
}));

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("expo-router", () => ({
  router,
  useFocusEffect: (callback: () => void | (() => void)) =>
    useEffect(callback, [callback]),
}));

// The home's own cards render for real; only the first-paint skeleton is a
// marker, so a test can tell the frame from the loaded screen.
vi.mock("../components/dashboard/DashboardSkeleton", () => ({
  DashboardSkeleton: () =>
    createElement("div", { "data-testid": "dashboard-skeleton" }),
}));
vi.mock("../components/ui/AccessDenied", () => ({
  AccessDenied: () => createElement("div", null, "denied"),
}));
vi.mock("../components/staff/DashboardLoadState", () => ({
  DashboardLoadState: () => createElement("div", null, "loading"),
}));
vi.mock("../components/ui/LanguageToggle", () => ({
  LanguageToggle: () => null,
}));
vi.mock("../components/cash/OpeningCashModal", () => ({
  OpeningCashModal: ({
    visible,
    onClose,
  }: {
    visible: boolean;
    onClose: () => void;
  }) =>
    visible
      ? createElement(
          "div",
          { "data-testid": "opening-cash" },
          "Opening Cash",
          createElement("button", { onClick: onClose }, "Close Opening"),
        )
      : null,
}));
vi.mock("../components/cash/PreviousDaySummaryModal", () => ({
  PreviousDaySummaryModal: ({
    visible,
    onClose,
  }: {
    visible: boolean;
    onClose: () => void;
  }) =>
    visible
      ? createElement(
          "div",
          { "data-testid": "previous-day" },
          "Previous Day",
          createElement("button", { onClick: onClose }, "Close Previous"),
        )
      : null,
}));
vi.mock("../state/useUnreadCount", () => ({ useUnreadCount: () => 0 }));
vi.mock("../state/usePlan", () => ({
  usePlan: () => ({ plan: "free", effectiveTier: "free", status: "active", reason: "free", loading: false, refresh: vi.fn() }),
}));
vi.mock("../components/ui/PlanBadge", () => ({ PlanBadge: () => null }));
vi.mock("../components/ui/TrialBanner", () => ({ TrialBanner: () => null }));
// The switcher wraps the home's title, the shop's name (UI polish step 6).
vi.mock("../components/ui/ShopSwitcher", () => ({
  ShopSwitcher: ({ children }: { children?: ReactNode }) =>
    createElement("div", null, children),
}));
const multiShopAccess = vi.hoisted(() => ({
  entitled: true,
  primaryShopId: null as string | null,
  liveShopCount: 0,
  allowed: true,
  hasMultipleShops: false,
  loading: false,
}));
vi.mock("../state/useMultiShopAccess", () => ({
  useMultiShopAccess: () => multiShopAccess,
}));
vi.mock("../state/switchShop", () => ({ switchActiveShop: vi.fn() }));
vi.mock("../sync/connectivity", () => ({
  hasNetworkConnection: vi.fn(async () => true),
}));
vi.mock("../dev/authTiming", () => ({
  completePendingAuthTimingStage: vi.fn(),
}));

const deps = vi.hoisted(() => ({
  currentBusinessDate: vi.fn(),
  hasCashDrawerForDate: vi.fn(),
  setOpeningCash: vi.fn(),
  getOwnerDashboard: vi.fn(),
  getDaySummary: vi.fn(),
  triggerSyncNow: vi.fn(),
  subscribeToSyncCompletion: vi.fn(() => vi.fn()),
  getLastSuccessfulSyncAt: vi.fn(() => null),
  stopSyncEngine: vi.fn(),
}));
vi.mock("../db/cash", () => ({
  currentBusinessDate: deps.currentBusinessDate,
  hasCashDrawerForDate: deps.hasCashDrawerForDate,
  setOpeningCash: deps.setOpeningCash,
}));
vi.mock("../db/ownerDashboard", () => ({
  getOwnerDashboard: deps.getOwnerDashboard,
  getDaySummary: deps.getDaySummary,
}));
vi.mock("../sync", () => ({
  triggerSyncNow: deps.triggerSyncNow,
  subscribeToSyncCompletion: deps.subscribeToSyncCompletion,
  getLastSuccessfulSyncAt: deps.getLastSuccessfulSyncAt,
  stopSyncEngine: deps.stopSyncEngine,
}));

const { asPaisa } = await import("@muthoy/types");
const { markBusinessDateSeen } = await import("../state/businessDayStore");
const { useLocaleStore } = await import("../state/localeStore");
const { useSessionStore } = await import("../state/sessionStore");
const { switchActiveShop } = await import("../state/switchShop");
const Dashboard = (await import("../app/(tabs)/dashboard")).default;

const DAY_SUMMARY = {
  businessDate: YESTERDAY,
  totalSales: asPaisa(0),
  cashSales: asPaisa(0),
  creditSales: asPaisa(0),
  transactionCount: 0,
  averageSale: asPaisa(0),
  topItems: [],
  trend: null,
};

const DASHBOARD_DATA = {
  businessDate: TODAY,
  ownerName: "Owner",
  shopName: "Shop",
  hasCashDrawer: false,
  today: { totalSales: asPaisa(0), transactionCount: 0, isClosed: false },
  yesterday: DAY_SUMMARY,
  cash: { expected: asPaisa(0) },
  credit: { outstanding: asPaisa(0), customerCount: 0, overdueCount: 0 },
  supplierPayable: { payable: asPaisa(0), supplierCount: 0 },
  expiry: { rows: [], moreCount: 0, total: 0 },
  lowStock: { rows: [], moreCount: 0, total: 0 },
  oversold: { rows: [], moreCount: 0, total: 0 },
  activeStaff: [],
  recentActivity: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  mmkv.stores.forEach((store) => store.clear());
  useLocaleStore.getState().setLocale("en");
  useSessionStore.setState({ session: null, epoch: 0 });
  deps.currentBusinessDate.mockReturnValue(TODAY);
  deps.hasCashDrawerForDate.mockResolvedValue(false);
  deps.getOwnerDashboard.mockResolvedValue(DASHBOARD_DATA);
  deps.getDaySummary.mockResolvedValue(DAY_SUMMARY);
  multiShopAccess.entitled = true;
  multiShopAccess.primaryShopId = null;
  multiShopAccess.liveShopCount = 0;
  multiShopAccess.allowed = true;
  multiShopAccess.hasMultipleShops = false;
  multiShopAccess.loading = false;
});

afterEach(cleanup);

describe("dashboard day rollover modal sequence", () => {
  it("shows previous day first, then opening cash after close, exactly once", async () => {
    markBusinessDateSeen(SHOP_ID, YESTERDAY);
    useSessionStore
      .getState()
      .login({ shopId: SHOP_ID, userId: OWNER_ID, role: "owner" });

    const first = render(createElement(Dashboard));
    await waitFor(() =>
      expect(screen.getByTestId("previous-day")).toBeTruthy(),
    );
    expect(screen.queryByTestId("opening-cash")).toBeNull();

    fireEvent.click(screen.getByText("Close Previous"));
    await waitFor(() =>
      expect(screen.getByTestId("opening-cash")).toBeTruthy(),
    );
    expect(screen.queryByTestId("previous-day")).toBeNull();
    expect(deps.getDaySummary).toHaveBeenCalledTimes(1);
    expect(deps.hasCashDrawerForDate).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("Close Opening"));
    expect(screen.queryByTestId("opening-cash")).toBeNull();
    first.unmount();

    render(createElement(Dashboard));
    await act(async () => undefined);
    expect(screen.queryByTestId("previous-day")).toBeNull();
    expect(screen.queryByTestId("opening-cash")).toBeNull();
    expect(deps.getDaySummary).toHaveBeenCalledTimes(1);
    expect(deps.hasCashDrawerForDate).toHaveBeenCalledTimes(1);
  });
});

describe("dashboard first open", () => {
  it("draws the dashboard frame at once — no loading screen — and fills it when the read lands", async () => {
    let finish: (data: typeof DASHBOARD_DATA) => void = () => undefined;
    deps.getOwnerDashboard.mockImplementation(
      () => new Promise<typeof DASHBOARD_DATA>((resolve) => (finish = resolve)),
    );
    useSessionStore.getState().login({ shopId: SHOP_ID, userId: OWNER_ID, role: "owner" });

    render(createElement(Dashboard));
    expect(screen.getByTestId("dashboard-skeleton")).toBeTruthy();
    expect(screen.queryByText("Loading dashboard…")).toBeNull();
    expect(screen.queryByText("Shop")).toBeNull();

    await waitFor(() => expect(deps.getOwnerDashboard).toHaveBeenCalled());
    await act(async () => finish(DASHBOARD_DATA));
    await waitFor(() => expect(screen.getByText("Shop")).toBeTruthy());
    expect(screen.queryByTestId("dashboard-skeleton")).toBeNull();
  });
});

describe("dashboard downgrade recovery: return to primary shop", () => {
  const login = () =>
    useSessionStore
      .getState()
      .login({ shopId: SHOP_ID, userId: OWNER_ID, role: "owner" });

  it("stays hidden while entitled, or while already on the primary shop", async () => {
    login();
    multiShopAccess.entitled = true;
    multiShopAccess.primaryShopId = "some-other-shop";
    render(createElement(Dashboard));
    await waitFor(() => expect(screen.getByText("Shop")).toBeTruthy());
    expect(screen.queryByText("Return to primary shop")).toBeNull();

    cleanup();
    multiShopAccess.entitled = false;
    multiShopAccess.primaryShopId = SHOP_ID;
    render(createElement(Dashboard));
    await waitFor(() => expect(screen.getByText("Shop")).toBeTruthy());
    expect(screen.queryByText("Return to primary shop")).toBeNull();
  });

  it("shows only the recovery action, never the full Multi-Shop switcher, for a stranded Free owner", async () => {
    login();
    multiShopAccess.entitled = false;
    multiShopAccess.primaryShopId = "primary-shop-id";
    render(createElement(Dashboard));

    await waitFor(() =>
      expect(screen.getByText("Return to primary shop")).toBeTruthy(),
    );
    expect(screen.getByText(/doesn't cover multiple shops/)).toBeTruthy();
  });

  it("switches to the primary shop through the existing safe exception, then the control disappears", async () => {
    login();
    multiShopAccess.entitled = false;
    multiShopAccess.primaryShopId = "primary-shop-id";
    vi.mocked(switchActiveShop).mockResolvedValue(undefined);
    render(createElement(Dashboard));
    await waitFor(() =>
      expect(screen.getByText("Return to primary shop")).toBeTruthy(),
    );

    fireEvent.click(screen.getByText("Return to primary shop"));
    await waitFor(() =>
      expect(switchActiveShop).toHaveBeenCalledWith("primary-shop-id", true),
    );
    expect(router.replace).toHaveBeenCalledWith("/dashboard");

    // The switch landed the owner back on the primary shop: re-render with
    // that reflected and the control is gone.
    multiShopAccess.primaryShopId = SHOP_ID;
    cleanup();
    render(createElement(Dashboard));
    await waitFor(() => expect(screen.getByText("Shop")).toBeTruthy());
    expect(screen.queryByText("Return to primary shop")).toBeNull();
  });

  it("surfaces an error and keeps the control when the switch fails", async () => {
    login();
    multiShopAccess.entitled = false;
    multiShopAccess.primaryShopId = "primary-shop-id";
    vi.mocked(switchActiveShop).mockRejectedValue(new Error("offline"));
    render(createElement(Dashboard));
    await waitFor(() =>
      expect(screen.getByText("Return to primary shop")).toBeTruthy(),
    );

    fireEvent.click(screen.getByText("Return to primary shop"));
    await waitFor(() => expect(switchActiveShop).toHaveBeenCalled());
    expect(screen.getByText("Return to primary shop")).toBeTruthy();
  });
});

describe("owner home layout (UI polish step 6, design ক)", () => {
  const FULL_DATA = {
    ...DASHBOARD_DATA,
    hasCashDrawer: true,
    today: { totalSales: asPaisa(1245000), transactionCount: 15, isClosed: false },
    yesterday: { ...DAY_SUMMARY, totalSales: asPaisa(1098000) },
    cash: { expected: asPaisa(820000) },
    credit: { outstanding: asPaisa(320000), customerCount: 7, overdueCount: 2 },
    supplierPayable: { payable: asPaisa(1500000), supplierCount: 3 },
    expiry: { rows: [], moreCount: 0, total: 12 },
    lowStock: { rows: [], moreCount: 0, total: 8 },
    activeStaff: [
      { userId: "staff-1", name: "John", sales: asPaisa(725000), transactionCount: 9 },
      { userId: "staff-2", name: "Rina", sales: asPaisa(520000), transactionCount: 1 },
    ],
  };

  // Today is already seen, so no rollover sheet opens over the home.
  const openHome = async (data: typeof FULL_DATA = FULL_DATA) => {
    deps.getOwnerDashboard.mockResolvedValue(data);
    markBusinessDateSeen(SHOP_ID, TODAY);
    useSessionStore
      .getState()
      .login({ shopId: SHOP_ID, userId: OWNER_ID, role: "owner" });
    render(createElement(Dashboard));
    await waitFor(() => expect(screen.getByText("Shop")).toBeTruthy());
  };
  const buttonLabels = () =>
    screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"));

  it("shows all five figures at once: today, yesterday, the drawer, credit and supplier payable", async () => {
    await openHome();

    for (const money of ["৳12,450.00", "৳10,980.00", "৳8,200.00", "৳3,200.00", "৳15,000.00"]) {
      expect(screen.getByText(money)).toBeTruthy();
    }
    expect(screen.getByText("7 customers")).toBeTruthy();
    expect(screen.getByText("3 suppliers")).toBeTruthy();
    expect(screen.queryByTestId("previous-day")).toBeNull();
    expect(screen.queryByTestId("opening-cash")).toBeNull();
  });

  it("opens yesterday's summary, the drawer and the two lists from their figures", async () => {
    await openHome();

    fireEvent.click(screen.getByText("৳10,980.00"));
    expect(screen.getByTestId("previous-day")).toBeTruthy();
    fireEvent.click(screen.getByText("Expected In Drawer"));
    expect(router.push).toHaveBeenCalledWith("/cash-summary");
    fireEvent.click(screen.getByText("Outstanding Credit"));
    expect(router.push).toHaveBeenCalledWith("/credit/credit-sales");
    fireEvent.click(screen.getByText("Supplier Payable"));
    expect(router.push).toHaveBeenCalledWith("/suppliers/list");
  });

  it("puts expiry, low stock and overdue credit in one card, each with its count", async () => {
    await openHome();

    expect(screen.getByText("Needs attention")).toBeTruthy();
    expect(buttonLabels()).toEqual(
      expect.arrayContaining([
        "Expired or expiring soon, 12 batches",
        "Low stock, 8 medicines",
        "Credit past due, 2 customers",
      ]),
    );
    expect(screen.queryByText("Sold beyond stock")).toBeNull();

    fireEvent.click(screen.getByText("Expired or expiring soon"));
    expect(router.push).toHaveBeenCalledWith("/inventory/expiry");
    fireEvent.click(screen.getByText("Low stock"));
    expect(router.push).toHaveBeenCalledWith("/inventory");
  });

  it("leads the card with stock sold below zero whenever there is any (F13)", async () => {
    await openHome({ ...FULL_DATA, oversold: { rows: [], moreCount: 0, total: 1 } });

    const labels = buttonLabels();
    const oversold = labels.indexOf("Sold beyond stock, 1 batch");
    expect(oversold).toBeGreaterThanOrEqual(0);
    expect(oversold).toBeLessThan(labels.indexOf("Expired or expiring soon, 12 batches"));
  });

  it("says so plainly when nothing needs attention", async () => {
    await openHome(DASHBOARD_DATA);

    expect(screen.getByText("No expiry alerts")).toBeTruthy();
    expect(screen.getByText("Stock is good")).toBeTruthy();
    expect(screen.getByText("No overdue credit")).toBeTruthy();
    expect(screen.getByText("No staff sales yet")).toBeTruthy();
  });

  it("shows what each member of staff sold today", async () => {
    await openHome();

    expect(screen.getByText("John")).toBeTruthy();
    expect(screen.getByText("J")).toBeTruthy();
    expect(screen.getByText("9 bills")).toBeTruthy();
    expect(screen.getByText("৳7,250.00")).toBeTruthy();
    expect(screen.getByText("1 bill")).toBeTruthy();
  });

  it("offers the day-end row only on an open day with sales", async () => {
    await openHome();
    fireEvent.click(screen.getByText("Complete Day"));
    expect(router.push).toHaveBeenCalledWith("/end-of-day");

    cleanup();
    await openHome({ ...FULL_DATA, today: { ...FULL_DATA.today, isClosed: true } });
    expect(screen.queryByText("Complete Day")).toBeNull();
  });

  it("lets the owner enter today's opening cash from the card until the drawer is open", async () => {
    await openHome({ ...FULL_DATA, hasCashDrawer: false });
    expect(screen.queryByTestId("opening-cash")).toBeNull();

    fireEvent.click(screen.getByText("Enter opening cash"));
    expect(screen.getByTestId("opening-cash")).toBeTruthy();

    cleanup();
    await openHome();
    expect(screen.queryByText("Enter opening cash")).toBeNull();
  });
});
