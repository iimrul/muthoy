// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { createElement, type ReactNode } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

interface StubProps {
  children?: ReactNode;
  onPress?: () => void;
  visible?: boolean;
  accessibilityLabel?: string;
}

const route = vi.hoisted(() => ({ pathname: "/dashboard" }));
const signedIn = vi.hoisted(() => ({ role: "owner" as "owner" | "manager" | "staff" }));

const animated = vi.hoisted(() => ({
  loop: vi.fn((animation: unknown) => ({
    animation,
    start: vi.fn(),
    stop: vi.fn(),
  })),
  sequence: vi.fn((steps: unknown[]) => steps),
  timing: vi.fn((_value: unknown, config: unknown) => config),
  interpolations: [] as number[][],
}));

// The on-screen keyboard, driven by hand: the bar hides while it is up.
const keyboard = vi.hoisted(() => {
  const listeners = new Map<string, Set<() => void>>();
  return {
    listeners,
    addListener: (event: string, listener: () => void) => {
      const set = listeners.get(event) ?? new Set<() => void>();
      set.add(listener);
      listeners.set(event, set);
      return { remove: () => set.delete(listener) };
    },
    emit: (event: string) => listeners.get(event)?.forEach((listener) => listener()),
  };
});

vi.mock("react-native", () => {
  class Value {
    interpolate(config: { outputRange: number[] }) {
      animated.interpolations.push(config.outputRange);
      return 1;
    }
  }
  return {
    Keyboard: { addListener: keyboard.addListener },
    View: ({ children, testID, style }: StubProps & {
      testID?: string;
      style?: { paddingBottom?: number; backgroundColor?: string; height?: number };
    }) =>
      createElement(
        "div",
        {
          "data-testid": testID,
          "data-padding-bottom": style?.paddingBottom,
          "data-background": style?.backgroundColor,
          "data-height": style?.height,
        },
        children,
      ),
    Text: ({ children }: StubProps) => createElement("span", null, children),
    Pressable: ({ children, onPress, accessibilityLabel }: StubProps) =>
      createElement(
        "button",
        { onClick: onPress, "aria-label": accessibilityLabel },
        children,
      ),
    Modal: ({ children, visible }: StubProps) =>
      visible ? createElement("div", null, children) : null,
    StatusBar: { setBarStyle: vi.fn() },
    Alert: { alert: vi.fn() },
    BackHandler: { addEventListener: vi.fn(() => ({ remove: vi.fn() })) },
    Animated: {
      Value,
      View: ({ children }: StubProps) => createElement("div", null, children),
      loop: animated.loop,
      sequence: animated.sequence,
      timing: animated.timing,
    },
    Easing: { ease: "ease", inOut: (value: unknown) => value },
  };
});

vi.mock("@expo/vector-icons/Feather", () => ({
  default: ({ name }: { name: string }) =>
    createElement("span", { "data-testid": `feather-${name}` }),
}));
vi.mock("@expo/vector-icons/MaterialCommunityIcons", () => ({
  default: ({ name }: { name: string }) =>
    createElement("span", { "data-testid": `material-${name}` }),
}));

const routerMock = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), navigate: vi.fn(), dismissTo: vi.fn() }));
vi.mock("expo-router", () => ({
  router: routerMock,
  usePathname: () => route.pathname,
}));
vi.mock("../domain/permissions", () => ({ resolvePermission: () => true }));
// The relink banner ends the shift through navigation/endShift.ts, which
// reaches the sync engine. Its ordering is proven in
// components/auth/DeviceRelinkBanner.test.tsx; this suite is about the shell.
vi.mock("../navigation/endShift", () => ({
  endShiftForDeviceRelink: vi.fn(),
  endShiftToPinPad: vi.fn(),
}));
vi.mock("../navigation/routes", () => ({
  authenticatedHome: () => "/dashboard",
  visibleMoreRoutes: () => [
    { key: "reports", href: "/reports", labelKey: "reports" },
  ],
}));
vi.mock("../state/localeStore", () => ({
  useI18n: () => ({
    t: (key: string) =>
      ({
        home: "Home",
        sale: "Sale",
        scan: "Scan",
        inventory: "Inventory",
        more: "More",
      })[key] ?? key,
  }),
}));
vi.mock("../state/sessionStore", () => ({
  useSessionStore: (selector: (state: unknown) => unknown) =>
    selector({
      session: {
        shopId: "shop-1",
        userId: "owner-1",
        role: signedIn.role,
        permissions: undefined,
      },
    }),
}));

const { StatusBar: awaitedStatusBar } = await import("react-native");
const { AppNavigationShell, BAR_HIDDEN_ROUTES, MORE_ICONS, SCAN_BUTTON_RISE, TAB_BAR_CLEARANCE, TAB_BAR_HEIGHT } = await import(
  "../components/navigation/AppNavigationShell"
);
const { act } = await import("@testing-library/react");

describe("the bottom bar never covers a screen (founder, 2026-11-27)", () => {
  it("ends every screen above the bar and the Scan button's rise", () => {
    render(createElement(AppNavigationShell, null, createElement("main", null, "content")));
    const area = screen.getByTestId("tab-bar-clearance");
    expect(area.textContent).toContain("content");
    expect(Number(area.getAttribute("data-padding-bottom"))).toBe(TAB_BAR_CLEARANCE);
    // The bar is 70 dp; the still Scan circle of UI polish step 3 rises 18 dp
    // above it and nothing reaches further, so the screens stop there.
    expect([TAB_BAR_HEIGHT, SCAN_BUTTON_RISE]).toEqual([70, 18]);
    expect(TAB_BAR_CLEARANCE).toBe(TAB_BAR_HEIGHT + SCAN_BUTTON_RISE);
    expect(Number(screen.getByTestId("bottom-tab-bar").getAttribute("data-height"))).toBe(TAB_BAR_HEIGHT);
  });

  it("draws the Scan button still: no pulsing ring reaches over a screen", () => {
    // The ring that pulsed around it washed 4 dp over a screen's last row on
    // the founder's phone (2026-12-07); design ক (2026-12-15) drops it.
    render(createElement(AppNavigationShell, null, createElement("main", null, "content")));
    expect(animated.loop).not.toHaveBeenCalled();
    expect(animated.interpolations).toEqual([]);
  });

  it("hides the bar while the keyboard is up and gives its space back", () => {
    render(createElement(AppNavigationShell, null, createElement("main", null, "content")));
    act(() => keyboard.emit("keyboardDidShow"));
    expect(screen.queryByTestId("bottom-tab-bar")).toBeNull();
    expect(Number(screen.getByTestId("tab-bar-clearance").getAttribute("data-padding-bottom"))).toBe(0);
    act(() => keyboard.emit("keyboardDidHide"));
    expect(screen.getByTestId("bottom-tab-bar")).toBeTruthy();
    expect(Number(screen.getByTestId("tab-bar-clearance").getAttribute("data-padding-bottom"))).toBe(TAB_BAR_CLEARANCE);
  });

  it.each(["/sale/cart", "/sale/checkout"])(
    "hides the bar on %s, whose own fixed button sits at the foot (UI polish step 5)",
    (pathname) => {
      route.pathname = pathname;
      render(createElement(AppNavigationShell, null, createElement("main", null, "content")));
      expect(BAR_HIDDEN_ROUTES.has(pathname)).toBe(true);
      expect(screen.queryByTestId("bottom-tab-bar")).toBeNull();
      expect(Number(screen.getByTestId("tab-bar-clearance").getAttribute("data-padding-bottom"))).toBe(0);
    },
  );

  it("keeps the bar on the Sale list itself", () => {
    route.pathname = "/sale";
    render(createElement(AppNavigationShell, null, createElement("main", null, "content")));
    expect(screen.getByTestId("bottom-tab-bar")).toBeTruthy();
    expect(Number(screen.getByTestId("tab-bar-clearance").getAttribute("data-padding-bottom"))).toBe(TAB_BAR_CLEARANCE);
  });
});

describe("the strip beside the Scan button is the screen's own colour (founder, 2026-12-07)", () => {
  // Unpainted, the strip between a screen and the bar showed the window behind
  // the app: #303030, nearly black, on the founder's phone in dark mode.
  it.each([
    // UI polish step 3: every screen is drawn on the canvas; the scanner is black.
    ["/sale", "(tabs)/sale.tsx", "bg-canvas", "#F5F5F5"],
    ["/dashboard", "(tabs)/dashboard.tsx", "bg-canvas", "#F5F5F5"],
    ["/inventory", "(tabs)/inventory.tsx", "bg-canvas", "#F5F5F5"],
    ["/inventory/edit-batch", "inventory/edit-batch.tsx", "bg-canvas", "#F5F5F5"],
    ["/inventory/edit-medicine", "inventory/edit-medicine.tsx", "bg-canvas", "#F5F5F5"],
    ["/scan", "scan.tsx", "bg-richBlack", "#1A1A1A"],
    ["/credit/credit-sales", "credit/credit-sales.tsx", "bg-canvas", "#F5F5F5"],
  ])("on %s (app/%s draws %s) it is %s", (pathname, file, className, colour) => {
    // The screen really draws that background, so the strip continues it.
    expect(readFileSync(`apps/mobile/app/${file}`, "utf8")).toContain(`className="flex-1 ${className}`);
    route.pathname = pathname;
    render(createElement(AppNavigationShell, null, createElement("main", null, "content")));
    expect(screen.getByTestId("tab-bar-clearance").getAttribute("data-background")).toBe(colour);
  });

  it("on /staff-home for a cashier (the staff home, drawn in colors.canvas from a style) it is #F5F5F5", () => {
    const source = readFileSync("apps/mobile/app/(tabs)/staff-home.tsx", "utf8");
    expect(source).toContain('<View className="flex-1" style={styles.canvas}>');
    expect(source).toContain("canvas: { backgroundColor: colors.canvas },");
    expect(JSON.parse(readFileSync("packages/constants/src/tokens/colors.json", "utf8")).canvas).toBe("#F5F5F5");
    signedIn.role = "staff";
    route.pathname = "/staff-home";
    render(createElement(AppNavigationShell, null, createElement("main", null, "content")));
    expect(screen.getByTestId("tab-bar-clearance").getAttribute("data-background")).toBe("#F5F5F5");
  });

  it("on /staff-home for a manager (the manager dashboard, also on the canvas) it is #F5F5F5", () => {
    // The same route shows a manager a different screen (review of 5661541).
    expect(readFileSync("apps/mobile/app/(tabs)/staff-home.tsx", "utf8")).toContain(
      'if (session.role === "manager") return <ManagerDashboard />;',
    );
    expect(readFileSync("apps/mobile/components/staff/ManagerDashboard.tsx", "utf8")).toContain(
      '<View className="flex-1 bg-canvas">',
    );
    signedIn.role = "manager";
    route.pathname = "/staff-home";
    render(createElement(AppNavigationShell, null, createElement("main", null, "content")));
    expect(screen.getByTestId("tab-bar-clearance").getAttribute("data-background")).toBe("#F5F5F5");
  });
});

describe("every More entry has its own icon (founder, 2026-11-27)", () => {
  it("covers every More route and repeats no icon", async () => {
    const { MORE_ROUTES } = await vi.importActual<typeof import("../navigation/routes")>("../navigation/routes");
    for (const route of MORE_ROUTES) expect(MORE_ICONS[route.key], route.key).toBeDefined();
    const icons = MORE_ROUTES.map((route) => MORE_ICONS[route.key]);
    expect(new Set(icons).size).toBe(icons.length);
    expect(MORE_ICONS.credit).not.toBe(MORE_ICONS["multi-shop"]);
  });
});

afterEach(() => {
  cleanup();
  route.pathname = "/dashboard";
  signedIn.role = "owner";
  animated.interpolations.length = 0;
  vi.clearAllMocks();
});

describe("status icons follow the header surface", () => {
  it.each([
    ["/staff-home", "light-content"],
    ["/inventory", "dark-content"],
    ["/dashboard", "light-content"],
    ["/role-select", "light-content"],
  ])("uses %s: %s", (pathname, style) => {
    route.pathname = pathname!;
    render(createElement(AppNavigationShell, null, createElement("main", null, "content")));
    expect(awaitedStatusBar.setBarStyle).toHaveBeenLastCalledWith(style);
  });
});

describe("tab taps reach the KEPT screens", () => {
  // app/(tabs)/_layout.tsx keeps Home/Sale/Inventory mounted; a tab tap must
  // navigate to the kept screen. replace() would tear it down and rebuild it
  // (measured: Home 8.1 s to settle on a Galaxy A04s, dev mode).
  it.each([
    ["Home", "/dashboard"],
    ["Sale", "/sale"],
    ["Inventory", "/inventory"],
  ])("%s navigates to %s", (label, href) => {
    render(createElement(AppNavigationShell, null, createElement("main", null, "content")));
    // The tab's name is its visible text; the click bubbles to its button.
    fireEvent.click(screen.getByText(label));
    expect(routerMock.navigate).toHaveBeenCalledWith(href);
    expect(routerMock.replace).not.toHaveBeenCalled();
  });

  it("Scan opens ON TOP of the tabs from a tab, so the tabs stay mounted and Back returns", () => {
    render(createElement(AppNavigationShell, null, createElement("main", null, "content")));
    fireEvent.click(screen.getByLabelText("Scan"));
    expect(routerMock.push).toHaveBeenCalledWith("/scan");
    expect(routerMock.replace).not.toHaveBeenCalled();
  });
});

describe("from a page above the tabs", () => {
  // expo-router's StackRouter only reuses the CURRENT route on navigate(), so
  // navigating to a tab from a page pushed a second copy of the whole tab
  // group (A04s release build: 233–408 ms per return, and the stack grew).
  it.each([
    ["Home", "/dashboard"],
    ["Sale", "/sale"],
    ["Inventory", "/inventory"],
  ])("%s pops back to the kept tab group", (label, href) => {
    route.pathname = "/reports/sales-history";
    render(createElement(AppNavigationShell, null, createElement("main", null, "content")));
    fireEvent.click(screen.getByText(label));
    expect(routerMock.dismissTo).toHaveBeenCalledWith(href);
    expect(routerMock.navigate).not.toHaveBeenCalled();
    expect(routerMock.push).not.toHaveBeenCalled();
  });

  it("another page swaps the open page instead of stacking a second one", () => {
    route.pathname = "/reports/sales-history";
    render(createElement(AppNavigationShell, null, createElement("main", null, "content")));
    fireEvent.click(screen.getByLabelText("Scan"));
    expect(routerMock.replace).toHaveBeenCalledWith("/scan");
    expect(routerMock.push).not.toHaveBeenCalled();
  });
});

describe("prototype bottom navigation", () => {
  it("uses the prototype stroke icons and a still Scan button", () => {
    render(
      createElement(
        AppNavigationShell,
        null,
        createElement("main", null, "content"),
      ),
    );

    expect(screen.getByTestId("feather-home")).toBeTruthy();
    expect(screen.getByTestId("feather-shopping-bag")).toBeTruthy();
    expect(screen.getByTestId("feather-package")).toBeTruthy();
    expect(screen.getByTestId("material-line-scan")).toBeTruthy();
    expect(screen.getByLabelText("Scan")).toBeTruthy();
    expect(animated.loop).not.toHaveBeenCalled();
    // The dashboard hero has a dark green surface.
    expect(awaitedStatusBar.setBarStyle).toHaveBeenCalledWith("light-content");
  });
});
