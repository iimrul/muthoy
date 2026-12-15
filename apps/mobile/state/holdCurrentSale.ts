import { router } from "expo-router";
import { appAlert } from "../components/ui/AppAlert";
import { holdSaleDraft } from "../db/saleDrafts";
import type { CheckoutSnapshot } from "../domain/checkoutSnapshot";
import type { CatalogKey } from "../i18n/catalog";
import { getDeviceId } from "../native/deviceId";
import { triggerSyncNow } from "../sync";
import type { CartLine } from "./cartStore";
import { captureSessionFor } from "./sessionGuard";
import type { Session } from "./sessionStore";

// state/holdCurrentSale.ts — puts the current cart on hold. The one path both
// হোল্ড buttons use: the payment screen's, and the cart's (UI polish step 5,
// founder-approved 2026-12-15).
//
// Moved out of app/sale/checkout.tsx unchanged: the same db/saleDrafts.ts
// call with the same arguments, then the cart is emptied, sync is nudged and
// the Sale list comes back. A session that changed hands while the write was
// in flight leaves the new person's screen alone (state/sessionGuard.ts).

/** A sale held from the cart, before any payment detail was entered. */
export const EMPTY_CHECKOUT_SNAPSHOT: CheckoutSnapshot = {
  paymentType: "cash",
  cashText: "",
  discountType: "none",
  discountText: "",
  customerId: null,
  newCustomer: false,
  customerName: "",
  customerPhone: "",
  prescriptionNo: "",
  patientName: "",
  prescriberName: "",
  imageUri: null,
};

export interface HoldCurrentSaleInput {
  session: Session;
  items: readonly CartLine[];
  checkoutSnapshot: CheckoutSnapshot;
  clearCart: () => void;
  t: (key: CatalogKey) => string;
}

export async function holdCurrentSale({
  session,
  items,
  checkoutSnapshot,
  clearCart,
  t,
}: HoldCurrentSaleInput): Promise<void> {
  if (!items.length) return;
  const guard = captureSessionFor(session);
  if (!guard) return;
  try {
    await holdSaleDraft({
      shopId: session.shopId,
      actorUserId: session.userId,
      originDeviceId: getDeviceId(),
      isStillActive: guard.isStillActive,
      items: items.map((item) => ({
        medicineId: item.medicineId,
        quantity: item.quantity,
      })),
      checkoutSnapshot,
      prescriptionImageUri: checkoutSnapshot.imageUri ?? undefined,
      prescription: {
        prescriptionNo: checkoutSnapshot.prescriptionNo,
        patientName: checkoutSnapshot.patientName,
        prescriberName: checkoutSnapshot.prescriberName,
      },
    });
    if (guard.isStale()) return;
    clearCart();
    void triggerSyncNow(session.shopId);
    router.dismissTo("/sale");
  } catch {
    if (!guard.isStale()) appAlert(t("couldNotHoldSaleLabel"), t("tryAgainLabel"));
  }
}
