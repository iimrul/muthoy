// sync/heldSaleRequeue.ts — migration 47 (founder 2026-12-01, "১ অনুমোদন").
//
// Resumed held sales that the server refused before migration 47 go out once
// more, once per shop on this install, and only from a build whose backend has
// the fix (config/serverFeatures.ts). On PROD the switch stays off until PROD
// has migration 47, so the one chance is not spent on a server that would
// refuse again.

import { createMMKV } from "react-native-mmkv";
import { serverHasHeldSaleCompletionFix } from "../config/serverFeatures";
import { requeueRefusedHeldSaleCompletions } from "../db/sync-helpers";

const storage = createMMKV({ id: "muthoy-held-sale-requeue" });
const doneKey = (shopId: string) => `v1:${shopId}`;

/** Re-queues the refused completions for this shop, once. Returns the rows re-queued. */
export function requeueHeldSaleCompletionsOnce(shopId: string): number {
  if (!serverHasHeldSaleCompletionFix()) return 0;
  if (storage.getString(doneKey(shopId)) === "done") return 0;
  const rows = requeueRefusedHeldSaleCompletions(shopId);
  storage.set(doneKey(shopId), "done");
  return rows;
}
