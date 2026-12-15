import { useCallback, useState } from "react";
import { listSaleDrafts } from "../db/saleDrafts";
import { getDeviceId } from "../native/deviceId";
import { useFocusRefresh } from "../navigation/useFocusRefresh";

// state/useHeldSaleCount.ts — how many sales are on hold in this shop, for the
// staff home's "হোল্ডে রাখা" tile and the Sale list's "হোল্ড N" button
// (UI polish step 5, founder-approved 2026-12-15).
//
// Read-only: the same SQLite rows app/sale/held.tsx lists, through the same
// db/saleDrafts.ts query and its saleEntry permission check. Only open ones
// count (draft or held); a cancelled or completed draft is history. Read again
// each time the screen comes into focus, one task after the focus like every
// other kept screen (navigation/useFocusRefresh.ts).

const OPEN_STATUSES: ReadonlySet<string> = new Set(["draft", "held"]);

/**
 * The open held sales, or null while unknown: before the first read, when the
 * person may not sell (`enabled` false), or when the read failed. A screen
 * shows no number for null rather than a zero that may be wrong.
 */
export function useHeldSaleCount(
  shopId: string | undefined,
  userId: string | undefined,
  enabled: boolean,
): number | null {
  const [count, setCount] = useState<number | null>(null);
  const refresh = useCallback(() => {
    if (!enabled || !shopId || !userId) {
      setCount(null);
      return;
    }
    listSaleDrafts(shopId, userId, getDeviceId())
      .then((rows) => setCount(rows.filter((row) => OPEN_STATUSES.has(row.status)).length))
      .catch(() => setCount(null));
  }, [enabled, shopId, userId]);
  useFocusRefresh(refresh);
  return count;
}
