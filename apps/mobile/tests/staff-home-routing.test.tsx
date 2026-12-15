// @vitest-environment jsdom

import { createElement, useEffect, type ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface StubProps {
  children?: ReactNode;
  onPress?: () => void;
  accessibilityRole?: string;
}

vi.mock("react-native", () => ({
  View: ({ children }: StubProps) => createElement("div", null, children),
  Text: ({ children, accessibilityRole }: StubProps) =>
    createElement("span", { role: accessibilityRole }, children),
  ScrollView: ({ children }: StubProps) => createElement("div", null, children),
  Pressable: ({ children, onPress }: StubProps) =>
    createElement("button", { onClick: onPress }, children),
  Modal: ({ children, visible }: StubProps & { visible?: boolean }) =>
    visible ? createElement("div", null, children) : null,
  ActivityIndicator: () => createElement("span", { role: "progressbar" }),
  Alert: { alert: vi.fn() },
}));

const deps = vi.hoisted(() => ({
  session: null as null | {
    shopId: string;
    userId: string;
    role: "staff" | "manager";
    permissions: Record<string, boolean>;
  },
  getStaffDashboard: vi.fn(),
  replace: vi.fn(),
  heldCount: 2 as number | null,
  endShiftToPinPad: vi.fn(),
}));

vi.mock("expo-router", () => ({
  router: { replace: deps.replace, push: vi.fn() },
  useFocusEffect: (callback: () => void) => useEffect(callback, [callback]),
}));
vi.mock("@muthoy/constants", () => ({ colors: { brandGreen: "green" } }));
vi.mock("@muthoy/utils", () => ({ formatMoney: (value: number) => String(value) }));
vi.mock("@muthoy/types", () => ({ ZERO_PAISA: 0 }));
vi.mock("../components/ui/LanguageToggle", () => ({ LanguageToggle: () => null }));
// UI polish step 5: one sheet ends the shift. Its drag and layout are native,
// so it is a stand-in here that reports the two decisions it can make; what
// is under test is what the screen does with each.
vi.mock("../components/staff/EndShiftSheet", () => ({
  EndShiftSheet: ({ visible, onClose, onConfirm }: { visible: boolean; onClose: () => void; onConfirm: () => void }) =>
    visible
      ? createElement(
          "div",
          null,
          createElement("button", { onClick: onClose }, "SHEET_BACK"),
          createElement("button", { onClick: onConfirm }, "SHEET_END"),
        )
      : null,
}));
vi.mock("../navigation/endShift", () => ({ endShiftToPinPad: deps.endShiftToPinPad }));
vi.mock("../state/useHeldSaleCount", () => ({ useHeldSaleCount: () => deps.heldCount }));
vi.mock("../components/ui/AccessDenied", () => ({
  AccessDenied: () => createElement("span", null, "ACCESS_DENIED"),
}));
vi.mock("../components/staff/ManagerDashboard", () => ({
  ManagerDashboard: () => createElement("span", null, "MANAGER_DASHBOARD"),
}));
vi.mock("../db/staffDashboard", () => ({
  getStaffDashboard: deps.getStaffDashboard,
}));
vi.mock("../dev/runtimeDiagnostics", () => ({
  markRuntimeDiagnosticStep: vi.fn(),
  runtimeDiagnosticError: vi.fn(),
  sessionDiagnosticContext: vi.fn(() => ({})),
}));
// The REAL permission rules: the cashier screen must show exactly what the
// owner granted, so the rule itself is part of what is under test.
vi.mock("../state/sessionGuard", () => ({
  captureSessionFor: () => ({ ifLive: (callback: () => void) => callback() }),
}));
vi.mock("../state/localeStore", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    formatNumber: (value: number) => String(value),
    formatTime: (value: string) => value,
  }),
}));
vi.mock("../state/sessionStore", () => ({
  useSessionStore: (selector: (state: { session: typeof deps.session }) => unknown) =>
    selector({ session: deps.session }),
}));
vi.mock("../state/switchUser", () => ({ switchUser: vi.fn() }));
vi.mock("../state/useUnreadCount", () => ({ useUnreadCount: () => 0 }));

const { default: StaffHomeScreen } = await import("../app/(tabs)/staff-home");

beforeEach(() => {
  deps.replace.mockReset();
  deps.endShiftToPinPad.mockReset();
  deps.heldCount = 2;
  deps.getStaffDashboard.mockReset().mockResolvedValue({
    actorName: "Cashier",
    sales: 0,
    transactionCount: 0,
    averageBill: 0,
    recent: [],
  });
});

afterEach(cleanup);

describe("StaffHome role branch", () => {
  it("renders the cashier StaffHome and never the Manager dashboard", async () => {
    deps.session = {
      shopId: "shop-1",
      userId: "staff-1",
      role: "staff",
      permissions: {},
    };
    render(createElement(StaffHomeScreen));

    // No loading screen (founder 2026-11-21): the cashier screen is there at
    // once, its figures pending ("—", never a fake zero) until the read lands.
    expect(screen.queryByText("dashboardLoading")).toBeNull();
    expect(screen.getByText("newSale")).toBeTruthy();
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.queryAllByText("—")).toHaveLength(0));
    expect(screen.queryByText("MANAGER_DASHBOARD")).toBeNull();
  });

  it("shows a cashier exactly the tools the owner granted, and no locked tiles", async () => {
    // Founder 2026-11-21: nothing beyond the grant is shown — not even as a
    // locked "ask the owner" tile.
    deps.session = {
      shopId: "shop-1",
      userId: "staff-1",
      role: "staff",
      permissions: { credit_view: true, cash_drawer: false, reports: false },
    };
    render(createElement(StaffHomeScreen));

    expect(screen.getByText("credit")).toBeTruthy();
    expect(screen.queryByText("cashDrawer")).toBeNull();
    expect(screen.queryByText("endOfDay")).toBeNull();
    expect(screen.queryByText("report")).toBeNull();
    expect(screen.queryByText(/🔒/)).toBeNull();
    await waitFor(() => expect(screen.queryAllByText("—")).toHaveLength(0));
  });

  it("shows the cash drawer and end of day once the owner grants the drawer", async () => {
    deps.session = {
      shopId: "shop-1",
      userId: "staff-1",
      role: "staff",
      permissions: { cash_drawer: true },
    };
    render(createElement(StaffHomeScreen));

    expect(screen.getByText("cashDrawer")).toBeTruthy();
    expect(screen.getByText("endOfDay")).toBeTruthy();
    expect(screen.getByText("quickAccess")).toBeTruthy();
    await waitFor(() => expect(screen.queryAllByText("—")).toHaveLength(0));
  });

  it("branches Manager to ManagerDashboard and never renders cashier StaffHome", () => {
    deps.session = {
      shopId: "shop-1",
      userId: "manager-1",
      role: "manager",
      permissions: {},
    };
    render(createElement(StaffHomeScreen));

    expect(screen.getByText("MANAGER_DASHBOARD")).toBeTruthy();
    expect(screen.queryByText("newSale")).toBeNull();
    expect(deps.getStaffDashboard).not.toHaveBeenCalled();
  });

  it("renders an explicit retryable error instead of a blank cashier screen", async () => {
    deps.session = {
      shopId: "shop-1",
      userId: "staff-1",
      role: "staff",
      permissions: {},
    };
    deps.getStaffDashboard.mockRejectedValueOnce(new Error("db failed"));
    render(createElement(StaffHomeScreen));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "dashboardLoadFailed db failed",
    );
    expect(screen.getByText("retry")).toBeTruthy();
  });
});

describe("StaffHome, UI polish step 5 (founder-approved canvas, 2026-12-15)", () => {
  beforeEach(() => {
    deps.session = {
      shopId: "shop-1",
      userId: "staff-1",
      role: "staff",
      permissions: {},
    };
  });

  it("shows the cashier's held bills on a tile of their own", async () => {
    render(createElement(StaffHomeScreen));

    expect(screen.getByText("staffHeldTileTitle")).toBeTruthy();
    expect(screen.getByText("billCountMany")).toBeTruthy();
    await waitFor(() => expect(screen.queryAllByText("—")).toHaveLength(0));
  });

  it("ends the shift in one step: the sheet's red button goes to the PIN pad, Back does not", async () => {
    render(createElement(StaffHomeScreen));
    await waitFor(() => expect(screen.queryAllByText("—")).toHaveLength(0));

    fireEvent.click(screen.getByText("endShift"));
    fireEvent.click(screen.getByText("SHEET_BACK"));
    expect(screen.queryByText("SHEET_END")).toBeNull();
    expect(deps.endShiftToPinPad).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("endShift"));
    fireEvent.click(screen.getByText("SHEET_END"));
    expect(deps.endShiftToPinPad).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("SHEET_END")).toBeNull();
  });
});
