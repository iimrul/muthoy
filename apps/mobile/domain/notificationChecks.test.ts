import { beforeEach, describe, expect, it, vi } from "vitest";
import { asPaisa } from "@muthoy/types";
import { formatMoney } from "@muthoy/utils";
import { sqlite } from "../db/test/expo-sqlite";
import type {
  NotificationSeverity,
  NotificationType,
} from "../db/notifications";
import { localizeStoredText } from "../i18n/localizedText";
import { expectedCash } from "./cashFormula";

const mocks = vi.hoisted(() => ({
  session: {
    shopId: "shop-1",
    userId: "owner-1",
    role: "owner" as "owner" | "staff",
    principalUserId: "owner-1",
    billingAccountId: "account-1",
  } as {
    shopId: string;
    userId: string;
    role: "owner" | "staff";
    principalUserId?: string;
    billingAccountId?: string;
  } | null,
  authority: vi.fn(async () => ({ status: "confirmed", reason: "claims_match" })),
  activeRole: "owner" as "owner" | "staff" | null,
  activePermissions: {} as Partial<Record<"credit_view" | "inventory_view" | "expiry_manage", boolean>>,
  medicines: [] as {
    medicineId: string;
    name: string;
    totalStock: number;
    threshold: number;
    oversoldStock?: number;
  }[],
  oversold: [] as {
    batchId: string;
    medicineId: string;
    medicineName: string;
    batchNo: string;
    stock: number;
  }[],
  batches: new Map<
    string,
    {
      id: string;
      medicineId: string;
      batchNo: string;
      expiryDate: string | null;
      quantityAvailable: number;
      salePrice: number;
    }[]
  >(),
  rows: [] as {
    id: string;
    shopId: string;
    type: string;
    severity: string;
    title: string;
    body: string;
    refId: string | null;
    resolvedAt: string | null;
  }[],
  scheduled: vi.fn(),
  cancelScheduled: vi.fn(),
  setChannel: vi.fn(),
  getPermissions: vi.fn(async () => ({ granted: true })),
  requestPermissions: vi.fn(async () => ({ granted: true })),
  registerTask: vi.fn(),
  closingHour: 20,
  cashInput: {
    openingCash: 10_000,
    cashSales: 5_000,
    creditCollections: 2_000,
    expenses: 1_000,
    refunds: 500,
    supplierPayments: 250,
    withdrawals: 100,
  },
}));

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-background-task", () => ({
  BackgroundTaskResult: { Success: 1, Failed: 2 },
  registerTaskAsync: mocks.registerTask,
}));
vi.mock("expo-task-manager", () => ({
  isTaskDefined: vi.fn(() => false),
  defineTask: vi.fn(),
  isAvailableAsync: vi.fn(async () => true),
  isTaskRegisteredAsync: vi.fn(async () => false),
}));
vi.mock("expo-notifications", () => ({
  AndroidNotificationPriority: { HIGH: "high" },
  AndroidImportance: { HIGH: 4 },
  SchedulableTriggerInputTypes: { DAILY: "daily" },
  setNotificationHandler: vi.fn(),
  scheduleNotificationAsync: mocks.scheduled,
  cancelScheduledNotificationAsync: mocks.cancelScheduled,
  setNotificationChannelAsync: mocks.setChannel,
  getPermissionsAsync: mocks.getPermissions,
  requestPermissionsAsync: mocks.requestPermissions,
}));
vi.mock("../state/sessionStore", () => ({
  readPersistedSessionSync: () => mocks.session,
}));
vi.mock("../sync/sessionAuthority", () => ({ inspectSessionAuthority: mocks.authority }));
vi.mock("../db/auth", () => ({
  getActiveSessionRole: vi.fn(async () => mocks.activeRole),
  getActiveSessionContext: vi.fn(async () =>
    mocks.activeRole
      ? {
          role: mocks.activeRole,
          permissions: mocks.activePermissions,
          permissionVersion: 0,
        }
      : null,
  ),
}));
vi.mock("../db/cash", () => ({
  getCashSummary: vi.fn(async () => mocks.cashInput),
}));
vi.mock("../db/inventory", () => ({
  listMedicines: vi.fn(async () => mocks.medicines),
  listBatchesForMedicine: vi.fn(
    async (_shopId: string, medicineId: string) =>
      mocks.batches.get(medicineId) ?? [],
  ),
  listOversoldBatches: vi.fn(() => mocks.oversold),
}));
vi.mock("../db/notifications", async () => {
  const actual = await vi.importActual<typeof import("../db/notifications")>(
    "../db/notifications",
  );
  return {
    createNotification: vi.fn(
      async (
        shopId: string,
        type: NotificationType,
        severity: NotificationSeverity,
        title: string,
        body: string,
        refId?: string,
      ) => {
        // Oversell runs on the real module too: its once-per-batch guard has
        // to hold across days, which the in-memory dedup below cannot show.
        if (type === "overdue_credit" || type === "oversell") {
          return actual.createNotification(
            shopId,
            type,
            severity,
            title,
            body,
            refId,
          );
        }
        const existing = mocks.rows.find(
          (row) =>
            row.shopId === shopId &&
            row.type === type &&
            row.refId === (refId ?? null) &&
            row.resolvedAt === null,
        );
        if (existing) {
          Object.assign(existing, { severity, title, body });
          return { created: false };
        }
        mocks.rows.push({
          id: `notification-${mocks.rows.length + 1}`,
          shopId,
          type,
          severity,
          title,
          body,
          refId: refId ?? null,
          resolvedAt: null,
        });
        return { created: true };
      },
    ),
    createDailySummaryNotification: vi.fn(
      async (
        shopId: string,
        _userId: string,
        title: string,
        body: string,
        businessDate: string,
      ) => {
        mocks.rows.push({
          id: `notification-${mocks.rows.length + 1}`,
          shopId,
          type: "daily_summary",
          severity: "info",
          title,
          body,
          refId: businessDate,
          resolvedAt: null,
        });
      },
    ),
    findUnresolvedLowStockAlert: vi.fn(
      async (_shopId: string, medicineId: string) =>
        mocks.rows.find(
          (row) =>
            row.type === "low_stock" &&
            row.refId === medicineId &&
            row.resolvedAt === null,
        ) ?? null,
    ),
    resolveLowStockAlert: vi.fn(async (id: string) => {
      const row = mocks.rows.find((candidate) => candidate.id === id);
      if (row) row.resolvedAt = new Date().toISOString();
    }),
    listUnresolvedOversellAlerts: actual.listUnresolvedOversellAlerts,
    resolveOversellAlert: actual.resolveOversellAlert,
    hasExpiryAlert: vi.fn(async (_shopId: string, batchId: string) =>
      mocks.rows.some((row) => row.type === "expiry" && row.refId === batchId),
    ),
    hasDailySummaryToday: vi.fn(async (_shopId: string, date: string) =>
      mocks.rows.some(
        (row) => row.type === "daily_summary" && row.refId === date,
      ),
    ),
  };
});
vi.mock("../db/settings", () => ({
  getB2Settings: vi.fn(async () => ({
    lowStockDefault: 10,
    expiryNearDays: 30,
    expiryFarDays: 60,
    maxRefundDays: 7,
    creditMaxDays: 7,
    closingHour: mocks.closingHour,
  })),
}));

// Mocks must register before the native module's global task definition runs.
// eslint-disable-next-line import/first
import {
  registerNotificationBackgroundTaskAsync,
  requestNotificationPermissionsAsync,
  runNotificationChecks,
  runOversellAlertCheck,
  syncClosingTimeScheduleAsync,
} from "../native/notifications";

describe("runNotificationChecks", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // 20:30 Asia/Dhaka. Explicit UTC keeps this invariant under a non-Dhaka TZ.
    vi.setSystemTime(new Date("2026-08-12T14:30:00Z"));
    mocks.session = {
      shopId: "shop-1",
      userId: "owner-1",
      role: "owner",
      principalUserId: "owner-1",
      billingAccountId: "account-1",
    };
    mocks.activeRole = "owner";
    mocks.activePermissions = {};
    mocks.medicines = [];
    mocks.oversold = [];
    mocks.batches.clear();
    mocks.rows.length = 0;
    mocks.closingHour = 20;
    mocks.scheduled.mockClear();
    mocks.cancelScheduled.mockClear();
    mocks.setChannel.mockClear();
    mocks.getPermissions.mockClear();
    mocks.requestPermissions.mockClear();
    mocks.registerTask.mockClear();
    sqlite.exec(`
      CREATE TABLE IF NOT EXISTS credits (
        id TEXT PRIMARY KEY NOT NULL,
        shop_id TEXT NOT NULL,
        balance INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        is_deleted INTEGER NOT NULL DEFAULT 0
      );
      DELETE FROM credits;
      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY NOT NULL,
        created_at TEXT NOT NULL DEFAULT (current_timestamp),
        updated_at TEXT NOT NULL DEFAULT (current_timestamp),
        is_dirty INTEGER NOT NULL DEFAULT 1,
        is_deleted INTEGER NOT NULL DEFAULT 0,
        deleted_at TEXT,
        deleted_by TEXT,
        shop_id TEXT NOT NULL,
        type TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'info',
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        is_read INTEGER NOT NULL DEFAULT 0,
        ref_id TEXT,
        resolved_at TEXT
      );
      DELETE FROM notifications;
    `);
  });

  function insertOverdueCredit(): void {
    sqlite.prepare(
      `INSERT INTO credits (id, shop_id, balance, created_at, is_deleted)
       VALUES (?, ?, ?, ?, 0)`,
    ).run("credit-overdue", "shop-1", 10_000, "2026-08-01T04:00:00.000Z");
  }

  function overdueCreditRows(): { refId: string | null }[] {
    return sqlite
      .prepare(
        `SELECT ref_id AS refId FROM notifications
         WHERE shop_id = ? AND type = 'overdue_credit' AND is_deleted = 0`,
      )
      .all("shop-1") as unknown as { refId: string | null }[];
  }

  it("creates the Android channel before checking notification permission", async () => {
    await requestNotificationPermissionsAsync();
    expect(mocks.setChannel).toHaveBeenCalledWith("muthoy-alerts", {
      name: "Muthoy alerts",
      importance: 4,
    });
    expect(mocks.setChannel.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.getPermissions.mock.invocationCallOrder[0]!,
    );
  });

  it("registers the shared task without requesting notification permission", async () => {
    await registerNotificationBackgroundTaskAsync();
    expect(mocks.registerTask).toHaveBeenCalledOnce();
    expect(mocks.registerTask).toHaveBeenCalledWith(
      "com.expo.modules.backgroundtask.processing",
      { minimumInterval: 15 },
    );
  });

  it("creates once while low, silently re-arms on recovery, then fires on a second drop", async () => {
    mocks.medicines = [
      { medicineId: "med-1", name: "Napa", totalStock: 4, threshold: 5 },
    ];
    await runNotificationChecks("shop-1");
    await runNotificationChecks("shop-1");
    expect(mocks.rows.filter((row) => row.type === "low_stock")).toHaveLength(
      1,
    );
    expect(mocks.setChannel.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.scheduled.mock.invocationCallOrder[0]!,
    );

    mocks.medicines[0]!.totalStock = 5;
    await runNotificationChecks("shop-1");
    expect(mocks.rows[0]!.resolvedAt).not.toBeNull();

    mocks.medicines[0]!.totalStock = 4;
    await runNotificationChecks("shop-1");
    expect(mocks.rows.filter((row) => row.type === "low_stock")).toHaveLength(
      2,
    );
  });

  describe("oversell (F13)", () => {
    const OS2 = {
      batchId: "batch-os2",
      medicineId: "med-probe",
      medicineName: "Probe",
      batchNo: "OS2",
      stock: -2,
    };
    const oversellRows = () =>
      sqlite
        .prepare(
          `SELECT severity, title, body, ref_id AS refId, resolved_at AS resolvedAt
             FROM notifications WHERE shop_id = ? AND type = 'oversell'
            ORDER BY rowid`,
        )
        .all("shop-1") as unknown as {
        severity: string;
        title: string;
        body: string;
        refId: string | null;
        resolvedAt: string | null;
      }[];

    beforeEach(() => {
      mocks.medicines = [
        { medicineId: "med-probe", name: "Probe", totalStock: -2, threshold: 5, oversoldStock: -2 },
      ];
      mocks.oversold = [{ ...OS2 }];
    });

    it("alerts the owner once per oversold batch, with no extra low-stock banner", async () => {
      await runNotificationChecks("shop-1");
      await runNotificationChecks("shop-1");
      expect(oversellRows()).toHaveLength(1);
      const [row] = oversellRows();
      expect(row).toMatchObject({ severity: "critical", refId: "batch-os2" });
      expect(localizeStoredText(row!.title, "bn")).toBe("বেশি বিক্রি: Probe");
      expect(localizeStoredText(row!.body, "en")).toContain("Batch OS2: 2 more sold than in stock");
      expect(mocks.rows.filter((r) => r.type === "low_stock")).toHaveLength(0);
      expect(mocks.scheduled).toHaveBeenCalledOnce();
    });

    it("re-arms after the batch is recounted, then alerts on a second oversell", async () => {
      await runNotificationChecks("shop-1");
      mocks.oversold = [];
      await runNotificationChecks("shop-1");
      expect(oversellRows()[0]!.resolvedAt).not.toBeNull();
      mocks.oversold = [{ ...OS2, stock: -1 }];
      await runNotificationChecks("shop-1");
      expect(oversellRows()).toHaveLength(2);
      expect(mocks.scheduled).toHaveBeenCalledTimes(2);
    });

    it("alerts a staff member who may view stock", async () => {
      mocks.session = { shopId: "shop-1", userId: "staff-1", role: "staff" };
      mocks.activeRole = "staff";
      await runNotificationChecks("shop-1");
      expect(oversellRows()).toHaveLength(1);
      expect(mocks.scheduled).toHaveBeenCalledOnce();
    });

    it("creates nothing for a staff member without stock view", async () => {
      mocks.session = { shopId: "shop-1", userId: "staff-1", role: "staff" };
      mocks.activeRole = "staff";
      mocks.activePermissions = { inventory_view: false };
      await runNotificationChecks("shop-1");
      expect(oversellRows()).toHaveLength(0);
      expect(mocks.scheduled).not.toHaveBeenCalled();
    });

    it("runs on its own after a sync lands a late offline sale", async () => {
      await runOversellAlertCheck("shop-1");
      expect(oversellRows()).toHaveLength(1);
      expect(mocks.scheduled).toHaveBeenCalledOnce();
      // A second sync with nothing new does not alert again.
      await runOversellAlertCheck("shop-1");
      expect(mocks.scheduled).toHaveBeenCalledOnce();
    });

    it("does not alert again the next day while the batch is still short", async () => {
      await runNotificationChecks("shop-1");
      vi.setSystemTime(new Date("2026-08-13T14:30:00Z"));
      await runNotificationChecks("shop-1");
      expect(oversellRows()).toHaveLength(1);
      expect(mocks.scheduled).toHaveBeenCalledOnce();
    });
  });

  it("deduplicates expiry alerts and uses the real date for critical severity", async () => {
    mocks.medicines = [
      { medicineId: "med-1", name: "Napa", totalStock: 10, threshold: 5 },
    ];
    mocks.batches.set("med-1", [
      {
        id: "batch-1",
        medicineId: "med-1",
        batchNo: "B1",
        expiryDate: "2026-08-19",
        quantityAvailable: 10,
        salePrice: 1000,
      },
      {
        id: "batch-null",
        medicineId: "med-1",
        batchNo: "B2",
        expiryDate: null,
        quantityAvailable: 10,
        salePrice: 1000,
      },
    ]);
    await runNotificationChecks("shop-1");
    await runNotificationChecks("shop-1");
    const expiryRows = mocks.rows.filter((row) => row.type === "expiry");
    expect(expiryRows).toHaveLength(1);
    expect(expiryRows[0]!.severity).toBe("critical");
    expect(expiryRows[0]!.body).toContain("expires in 7 days");
  });

  // Since migration 53 (founder, 2026-12-27) whoever sells has the medicines and
  // batches on their phone, whatever "View Stock" says. That the data is there is
  // no longer a reason to show it.
  describe("low-stock and expiry banners for a staff member", () => {
    const alerts = (): string[] => mocks.rows.map((row) => row.type).sort();
    const signIn = (role: "owner" | "staff"): void => {
      mocks.session = { shopId: "shop-1", userId: `${role}-1`, role };
      mocks.activeRole = role;
    };

    beforeEach(() => {
      signIn("staff");
      mocks.closingHour = 23; // no cash summary among them
      mocks.medicines = [
        { medicineId: "med-1", name: "Napa", totalStock: 4, threshold: 5 },
      ];
      mocks.batches.set("med-1", [
        {
          id: "batch-1",
          medicineId: "med-1",
          batchNo: "B1",
          expiryDate: "2026-08-19",
          quantityAvailable: 4,
          salePrice: 1000,
        },
      ]);
    });

    it.each([
      { may: "view stock", permissions: {}, expected: ["expiry", "low_stock"] },
      { may: "only sell", permissions: { inventory_view: false }, expected: [] },
      { may: "sell and manage expiry", permissions: { inventory_view: false, expiry_manage: true }, expected: ["expiry"] },
    ])("are $expected when they may $may", async ({ permissions, expected }) => {
      mocks.activePermissions = permissions;
      await runNotificationChecks("shop-1");
      expect(alerts()).toEqual(expected);
      expect(mocks.scheduled).toHaveBeenCalledTimes(expected.length);
    });

    it("are kept for the next person on the same phone who may see them", async () => {
      mocks.activePermissions = { inventory_view: false };
      await runNotificationChecks("shop-1");
      expect(alerts()).toEqual([]);

      signIn("owner");
      await runNotificationChecks("shop-1");
      expect(alerts()).toEqual(["expiry", "low_stock"]);
      expect(mocks.scheduled).toHaveBeenCalledTimes(2);
    });

    it("are not shown to an account that is locked or switched off", async () => {
      mocks.activeRole = null;
      await runNotificationChecks("shop-1");
      expect(alerts()).toEqual([]);
      expect(mocks.scheduled).not.toHaveBeenCalled();
    });

    it("tell the owner of a second drop, also when only a seller was signed in while the stock was back up", async () => {
      mocks.batches.clear();
      signIn("owner");
      await runNotificationChecks("shop-1");
      expect(alerts()).toEqual(["low_stock"]);

      signIn("staff");
      mocks.activePermissions = { inventory_view: false };
      for (const totalStock of [5, 4]) {
        mocks.medicines[0]!.totalStock = totalStock;
        await runNotificationChecks("shop-1");
      }
      expect(alerts()).toEqual(["low_stock"]);

      signIn("owner");
      await runNotificationChecks("shop-1");
      expect(alerts()).toEqual(["low_stock", "low_stock"]);
      expect(mocks.scheduled).toHaveBeenCalledTimes(2);
    });
  });

  it("never creates a cash summary for staff, but creates one owner row per day", async () => {
    mocks.session = { shopId: "shop-1", userId: "staff-1", role: "staff" };
    mocks.activeRole = "staff";
    await runNotificationChecks("shop-1");
    expect(
      mocks.rows.filter((row) => row.type === "daily_summary"),
    ).toHaveLength(0);

    mocks.session = { shopId: "shop-1", userId: "owner-1", role: "owner" };
    mocks.activeRole = "owner";
    await runNotificationChecks("shop-1");
    await runNotificationChecks("shop-1");
    const dailyRows = mocks.rows.filter((row) => row.type === "daily_summary");
    expect(dailyRows).toHaveLength(1);
    expect(mocks.scheduled).not.toHaveBeenCalled();
    expect(localizeStoredText(dailyRows[0]!.body, "en")).toBe(
      `Expected cash in drawer: ${formatMoney(
        expectedCash({
          openingCash: asPaisa(mocks.cashInput.openingCash),
          cashSales: asPaisa(mocks.cashInput.cashSales),
          creditCollections: asPaisa(mocks.cashInput.creditCollections),
          expenses: asPaisa(mocks.cashInput.expenses),
          refunds: asPaisa(mocks.cashInput.refunds),
          supplierPayments: asPaisa(mocks.cashInput.supplierPayments),
          withdrawals: asPaisa(mocks.cashInput.withdrawals),
        }),
      )}`,
    );
  });

  it("does not deliver an overdue-credit banner without credit_view", async () => {
    insertOverdueCredit();
    mocks.session = { shopId: "shop-1", userId: "staff-1", role: "staff" };
    mocks.activeRole = "staff";
    mocks.activePermissions = { credit_view: false };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      await runNotificationChecks("shop-1");
      expect(overdueCreditRows()).toEqual([{ refId: "2026-08-12" }]);
      expect(mocks.scheduled).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalledWith(
        "Overdue-credit notification check failed",
        expect.anything(),
      );
    } finally {
      warn.mockRestore();
    }
  });

  it("delivers and same-day deduplicates overdue credit with credit_view", async () => {
    insertOverdueCredit();
    mocks.session = { shopId: "shop-1", userId: "staff-1", role: "staff" };
    mocks.activeRole = "staff";
    mocks.activePermissions = { credit_view: true };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      await runNotificationChecks("shop-1");
      // SQLite's CURRENT_TIMESTAMP uses the host clock, while Vitest's fake
      // clock drives the Dhaka business date. Align the stored fixture row so
      // the second run directly executes production's same-day dedupe query.
      sqlite
        .prepare(
          `UPDATE notifications SET created_at = ?
           WHERE shop_id = ? AND type = 'overdue_credit'`,
        )
        .run("2026-08-12T14:30:00.000Z", "shop-1");
      await runNotificationChecks("shop-1");

      expect(overdueCreditRows()).toEqual([{ refId: "2026-08-12" }]);
      expect(mocks.scheduled).toHaveBeenCalledOnce();
      expect(mocks.scheduled).toHaveBeenCalledWith(
        expect.objectContaining({
          content: expect.objectContaining({
            data: { route: "/notifications" },
          }),
        }),
      );
      expect(warn).not.toHaveBeenCalledWith(
        "Overdue-credit notification check failed",
        expect.anything(),
      );
    } finally {
      warn.mockRestore();
    }
  });

  it("skips all checks when the persisted session does not match the shop", async () => {
    mocks.session = { shopId: "shop-2", userId: "owner-2", role: "owner" };
    await runNotificationChecks("shop-1");
    expect(mocks.rows).toHaveLength(0);
  });

  // W-5: the closing hour is a configurable shop setting (0..23), not the
  // prototype's hardcoded 20. System time is fixed at 20:30 (beforeEach).
  it("respects a configured closing hour of 0 (fires any time after midnight)", async () => {
    mocks.closingHour = 0;
    await runNotificationChecks("shop-1");
    expect(
      mocks.rows.filter((row) => row.type === "daily_summary"),
    ).toHaveLength(1);
  });

  it("respects a configured closing hour of 20 (fires at or after 20:00)", async () => {
    mocks.closingHour = 20;
    await runNotificationChecks("shop-1");
    expect(
      mocks.rows.filter((row) => row.type === "daily_summary"),
    ).toHaveLength(1);
  });

  it("respects a configured closing hour of 23 (does not fire before 23:00)", async () => {
    mocks.closingHour = 23;
    await runNotificationChecks("shop-1");
    expect(
      mocks.rows.filter((row) => row.type === "daily_summary"),
    ).toHaveLength(0);
  });
});

describe("syncClosingTimeScheduleAsync", () => {
  beforeEach(() => {
    mocks.session = { shopId: "shop-1", userId: "owner-1", role: "owner" };
    mocks.activeRole = "owner";
    mocks.closingHour = 20;
    mocks.scheduled.mockClear();
    mocks.cancelScheduled.mockClear();
    mocks.getPermissions.mockClear();
  });

  it("replaces by stable identifier without cancelling the working schedule first", async () => {
    await syncClosingTimeScheduleAsync("shop-1");
    expect(mocks.cancelScheduled).not.toHaveBeenCalled();
    expect(mocks.scheduled).toHaveBeenCalledWith(
      expect.objectContaining({ identifier: "muthoy-closing-time" }),
    );
  });

  it("schedules at the device wall time representing the next Dhaka close", async () => {
    mocks.closingHour = 23;
    await syncClosingTimeScheduleAsync("shop-1");
    const nextClose = new Date("2026-08-12T17:00:00Z");
    expect(mocks.scheduled).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: "muthoy-closing-time",
        trigger: expect.objectContaining({
          type: "daily",
          hour: nextClose.getHours(),
          minute: nextClose.getMinutes(),
        }),
      }),
    );
  });

  it("updates the stable schedule when closing hour changes", async () => {
    mocks.closingHour = 20;
    await syncClosingTimeScheduleAsync("shop-1");
    mocks.closingHour = 23;
    await syncClosingTimeScheduleAsync("shop-1");
    expect(mocks.scheduled).toHaveBeenCalledTimes(2);
    expect(mocks.scheduled.mock.calls.map(([request]) => request.identifier)).toEqual([
      "muthoy-closing-time",
      "muthoy-closing-time",
    ]);
    expect(mocks.scheduled.mock.calls.map(([request]) => request.trigger.hour)).toEqual([
      new Date("2026-08-12T14:00:00Z").getHours(),
      new Date("2026-08-12T17:00:00Z").getHours(),
    ]);
  });

  it("leaves the existing reminder intact when replacement scheduling fails", async () => {
    mocks.scheduled.mockRejectedValueOnce(new Error("scheduler unavailable"));
    await expect(syncClosingTimeScheduleAsync("shop-1")).resolves.toBeUndefined();
    expect(mocks.cancelScheduled).not.toHaveBeenCalled();
  });

  it("only cancels, never schedules, when OS permission is not granted", async () => {
    mocks.getPermissions.mockResolvedValueOnce({ granted: false });
    await syncClosingTimeScheduleAsync("shop-1");
    expect(mocks.cancelScheduled).toHaveBeenCalled();
    expect(mocks.scheduled).not.toHaveBeenCalled();
  });

  it("only cancels, never schedules, for a non-owner session", async () => {
    mocks.session = { shopId: "shop-1", userId: "staff-1", role: "staff" };
    mocks.activeRole = "staff";
    await syncClosingTimeScheduleAsync("shop-1");
    expect(mocks.cancelScheduled).toHaveBeenCalled();
    expect(mocks.scheduled).not.toHaveBeenCalled();
  });
});
