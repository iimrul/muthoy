import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { FlatList, Modal, Pressable, ScrollView, View, type ViewStyle } from "react-native";
import { Text } from "../../components/ui/Text";
import { AppTextInput as TextInput } from "../../components/ui/AppTextInput";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import Feather from "@expo/vector-icons/Feather";
import { colors } from "@muthoy/constants";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { LiveStripScanner } from "../../components/scanner/LiveStripScanner";
import { showToast } from "../../components/ui/Toast";
import { EmptyState } from "../../components/ui/EmptyState";
import { SkeletonList, SkeletonRegion } from "../../components/ui/Skeleton";
import { DosageFormTag } from "../../components/medicine/DosageFormBadge";
import {
  EXPIRY_TONE_CLASS,
  LOW_STOCK_LIMIT,
  expiryNote,
} from "../../components/sale/SaleParts";
import {
  listSaleInsights,
  searchMedicinesForSale,
  type MedicineSearchResult,
  type SaleInsightMode,
} from "../../db/sales";
import { getActiveBatchForMedicine } from "../../db/sales";
import {
  searchBarcodeCandidates,
  type BarcodeCandidate,
} from "../../db/inventory";
import { createLatestRequestGuard } from "../../domain/latestRequestGuard";
import { fillTemplate } from "../../i18n/display";
import { useCartStore } from "../../state/cartStore";
import { useI18n } from "../../state/localeStore";
import { useSessionStore } from "../../state/sessionStore";
import { useHeldSaleCount } from "../../state/useHeldSaleCount";
import { usePermission } from "../../state/usePermission";
import { useUnreadCount } from "../../state/useUnreadCount";
import { subscribeToSyncCompletion } from "../../sync";

const FILTER_PILLS = [
  { value: "all", labelKey: "saleFilterAll" },
  { value: "recent", labelKey: "saleFilterRecent" },
  { value: "top", labelKey: "saleFilterTop" },
  { value: "favorites", labelKey: "saleFilterFavorites" },
] as const;

/** Room under the list for the cart bar, so the last row can scroll clear of it. */
const CART_BAR_ROOM = 84;
const LIST_FOOT_ROOM = 16;

const styles = {
  cartBar: {
    elevation: 4,
    shadowColor: colors.richBlack,
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
} as const satisfies Record<string, ViewStyle>;

export default function SaleEntryScreen() {
  const { t, locale, formatNumber, formatMoney } = useI18n();
  const topInset = useContext(SafeAreaInsetsContext)?.top ?? 0;
  const session = useSessionStore((state) => state.session);
  const unreadCount = useUnreadCount(session?.shopId, session?.userId);
  const { isAllowed: canSell } = usePermission("sale_entry");
  const heldCount = useHeldSaleCount(session?.shopId, session?.userId, canSell);
  const addItem = useCartStore((state) => state.addItem);
  const cartItems = useCartStore((state) => state.items);
  const cartTotal = useCartStore((state) => state.total());
  // app/scan.tsx hands a scan over here for correction, carrying the
  // recognised text as a route param, so the manual search opens pre-filled
  // rather than making the user retype what the camera already read.
  const params = useLocalSearchParams<{ q?: string }>();
  const handedOverQuery = typeof params.q === "string" ? params.q.trim() : "";
  const [query, setQuery] = useState(handedOverQuery);
  const [mode, setMode] = useState<SaleInsightMode>("all");
  const [results, setResults] = useState<MedicineSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  // Until the first list lands it shows placeholder rows, not "nothing to sell".
  const [hasLoaded, setHasLoaded] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [scanFeedback, setScanFeedback] = useState<string | null>(null);
  const [isScannerVisible, setIsScannerVisible] = useState(false);
  const [barcodeCandidates, setBarcodeCandidates] = useState<
    BarcodeCandidate[]
  >([]);
  const [searchGuard] = useState(() => createLatestRequestGuard());
  const hasRunHandedOverQuery = useRef(false);
  // The Sale tab is now kept mounted (app/(tabs)/_layout.tsx), so coming back
  // to it must refresh stock and prices — but only AFTER the tab has been
  // shown, so the tap itself is answered at once. The first focus is the mount,
  // which already loads.
  const [refreshNonce, setRefreshNonce] = useState(0);
  const hasFocusedOnce = useRef(false);
  const isFocusedRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      isFocusedRef.current = true;
      if (!hasFocusedOnce.current) {
        hasFocusedOnce.current = true;
        return () => {
          isFocusedRef.current = false;
        };
      }
      const timer = setTimeout(() => setRefreshNonce((value) => value + 1), 0);
      return () => {
        isFocusedRef.current = false;
        clearTimeout(timer);
      };
    }, []),
  );

  // Another phone's sale or restock arrives by sync while this list is open:
  // reload it, the same event the dashboard listens to. Only while the Sale
  // tab is in front; a hidden tab refreshes on its next focus instead.
  const shopId = session?.shopId;
  useEffect(() => {
    if (!shopId) return undefined;
    return subscribeToSyncCompletion(shopId, () => {
      if (isFocusedRef.current) setRefreshNonce((value) => value + 1);
    });
  }, [shopId]);

  useEffect(() => {
    if (!session || query.trim()) return;
    let current = true;
    const timer = setTimeout(() => {
      setIsSearching(true);
      void listSaleInsights(session.shopId, mode)
        .then((rows) => {
          if (current) setResults(rows);
        })
        .catch(() => {
          if (current) setSearchError(t("medicineInsightsFailedLabel"));
        })
        .finally(() => {
          if (current) {
            setIsSearching(false);
            setHasLoaded(true);
          }
        });
    }, 0);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [mode, query, session, t, refreshNonce]);

  // The typed search (and a query handed over from another screen). Returns
  // both the matches and whether this call is still the most recent one, so a
  // slow search that a newer keystroke overtook never overwrites the results.
  // Scanning no longer goes through here: the live strip scanner matches
  // against the shop's whole inventory in memory (domain/stripMatcher.ts).
  //
  // Declared HERE, above the effects and above the `!session` guard below, and
  // wrapped in useCallback: the handed-over-query effect calls it, and an
  // effect that reaches forward to a function declared later in the body is
  // both a temporal-dead-zone hazard and a lint error
  // (react-hooks/immutability). W2-01 introduced that shape; this is the fix.
  // The session guard moves inside, since the function may now be defined
  // before the component has decided whether it has a session.
  const runSearch = useCallback(
    async (
      value: string,
    ): Promise<{ matches: MedicineSearchResult[]; isLatest: boolean }> => {
      if (!session) return { matches: [], isLatest: true };
      const requestId = searchGuard.start();
      if (!value.trim()) {
        setResults(await listSaleInsights(session.shopId, mode));
        setIsSearching(false);
        return { matches: [], isLatest: searchGuard.isLatest(requestId) };
      }

      setIsSearching(true);
      try {
        const matches = await searchMedicinesForSale(session.shopId, value);
        const isLatest = searchGuard.isLatest(requestId);
        if (isLatest) {
          setResults(matches);
        }
        return { matches, isLatest };
      } catch {
        const isLatest = searchGuard.isLatest(requestId);
        if (isLatest) {
          setResults([]);
          setSearchError(t("medicineSearchFailedRetryLabel"));
        }
        return { matches: [], isLatest };
      } finally {
        if (searchGuard.isLatest(requestId)) {
          setIsSearching(false);
        }
      }
    },
    [mode, searchGuard, session, t],
  );

  useEffect(() => {
    if (!session || !handedOverQuery || hasRunHandedOverQuery.current) return;
    hasRunHandedOverQuery.current = true;
    void runSearch(handedOverQuery);
  }, [handedOverQuery, runSearch, session]);

  // A typed search shown when the tab is left is re-run when it comes back,
  // so its stock and prices are current. Typing itself searches per keystroke.
  useEffect(() => {
    if (refreshNonce === 0 || !query.trim()) return undefined;
    const timer = setTimeout(() => void runSearch(query), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refocus refresh only
  }, [refreshNonce]);

  if (!session) {
    return null;
  }

  const addLineAndReport = (line: Parameters<typeof addItem>[0]): boolean => {
    if (!addItem(line)) {
      setScanFeedback(t("cartQuantityAtStockLimitLabel"));
      return false;
    }
    showToast({ variant: 'card', label: t('addedToCartLabel'), message: line.medicineName });
    return true;
  };

  const handleQueryChange = async (value: string) => {
    setQuery(value);
    setSearchError(null);
    setScanFeedback(null);
    await runSearch(value);
  };

  const addBarcodeCandidate = async (candidate: BarcodeCandidate) => {
    const batch = await getActiveBatchForMedicine(
      session.shopId,
      candidate.medicineId,
    );
    if (!batch || candidate.disabledReason) {
      setScanFeedback(candidate.disabledReason ?? t("noSellableBatchLabel"));
      return;
    }
    addLineAndReport({
      medicineId: candidate.medicineId,
      medicineName: candidate.name,
      batchId: batch.id,
      quantity: 1,
      unitPrice: candidate.effectiveUnitPrice ?? batch.salePrice,
      expiryDate: batch.expiryDate,
      availableQuantity: batch.quantityAvailable,
    });
    setBarcodeCandidates([]);
  };

  const handleBarcode = async (barcode: string) => {
    const matches = await searchBarcodeCandidates(session.shopId, barcode);
    if (!matches.length) return setScanFeedback(t("barcodeNotFoundLabel"));
    const enabled = matches.filter((candidate) => !candidate.disabledReason);
    if (matches.length === 1 && enabled[0])
      await addBarcodeCandidate(enabled[0]);
    else setBarcodeCandidates(matches);
  };

  const handleAddResult = (item: MedicineSearchResult) => {
    addLineAndReport({
      medicineId: item.medicineId,
      medicineName: item.name,
      generic: item.generic,
      manufacturer: item.manufacturer,
      dosageForm: item.type,
      strength: item.strength,
      requiresPrescription: item.requiresPrescription,
      batchId: item.activeBatch.id,
      batchNo: item.activeBatchNo ?? undefined,
      quantity: 1,
      unitPrice: item.activeBatch.salePrice,
      expiryDate: item.activeBatch.expiryDate,
      availableQuantity: item.activeBatch.quantityAvailable,
    });
  };

  const inCart = new Map(cartItems.map((line) => [line.medicineId, line.quantity]));
  const unreadLabel = unreadCount > 9 ? `${formatNumber(9)}+` : formatNumber(unreadCount);
  const cartBarLabel = fillTemplate(
    t(cartItems.length === 1 ? "saleCartBarOne" : "saleCartBarMany"),
    { count: formatNumber(cartItems.length) },
  );

  return (
    <View className="flex-1 bg-canvas">
      <View className="flex-row items-center justify-between gap-[12px] pl-[20px] pr-[16px]" style={{ paddingTop: topInset + 24 }}>
        <Text accessibilityRole="header" numberOfLines={1} className="shrink font-sans-bold text-[24px] text-richBlack">
          {t("sale")}
        </Text>
        <View className="flex-row items-center gap-[8px]">
          <Pressable
            onPress={() => router.push("/sale/held")}
            accessibilityRole="button"
            accessibilityLabel={heldCount ? `${t("heldSalesLabel")} ${formatNumber(heldCount)}` : t("heldSalesLabel")}
            className="h-[44px] flex-row items-center gap-[6px] rounded-full border border-auth-fieldBorder bg-white px-[14px] active:opacity-70"
          >
            <Feather name="pause-circle" size={16} color={colors.authLabel} />
            <Text className="font-sans-semibold text-[14px] text-auth-label">
              {heldCount ? `${t("heldSalesLabel")} ${formatNumber(heldCount)}` : t("heldSalesLabel")}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => router.push("/notifications")}
            accessibilityRole="button"
            accessibilityLabel={fillTemplate(t("headerNotificationsLabel"), { count: formatNumber(unreadCount) })}
            className="h-[44px] w-[44px] items-center justify-center rounded-full border border-auth-fieldBorder bg-white active:opacity-70"
          >
            <Feather name="bell" size={20} color={colors.authLabel} />
            {unreadCount > 0 ? (
              <View className="absolute right-[2px] top-[2px] h-[18px] min-w-[18px] items-center justify-center rounded-full bg-error px-[4px]">
                <Text className="font-sans-bold text-xs text-white">{unreadLabel}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>
      </View>
      <View className="mx-[16px] mt-[14px] h-[52px] flex-row items-center gap-[10px] rounded-xl border border-fieldBorder bg-white pl-[14px] pr-[6px]">
        <Feather name="search" size={20} color={colors.midGray} />
        <TextInput
          value={query}
          onChangeText={handleQueryChange}
          placeholder={t("searchMedicineOrGenericPlaceholder")}
          accessibilityLabel={t("searchMedicineOrGenericPlaceholder")}
          autoCapitalize="none"
          className="h-[50px] min-w-0 flex-1 font-sans text-[16px] text-richBlack"
        />
        <Pressable
          onPress={() => setIsScannerVisible(true)}
          accessibilityRole="button"
          accessibilityLabel={t("scanMedicineStripLabel")}
          className="h-[40px] w-[40px] items-center justify-center rounded-[10px] bg-brand-softGreen active:opacity-70"
        >
          <Feather name="camera" size={20} color={colors.authHeroEnd} />
        </Pressable>
      </View>
      {!query.trim() ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          className="mt-[12px] shrink-0 grow-0"
          contentContainerClassName="gap-[8px] px-[16px]"
        >
          {FILTER_PILLS.map((pill) => {
            const active = mode === pill.value;
            return (
              <Pressable
                key={pill.value}
                onPress={() => setMode(pill.value)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                className={`h-[36px] items-center justify-center rounded-full ${
                  active ? "bg-auth-heroEnd px-[16px]" : "border border-auth-fieldBorder bg-white px-[14px]"
                } active:opacity-70`}
              >
                <Text
                  className={`font-sans-semibold text-[14px] ${
                    active ? "text-white" : "text-auth-label"
                  }`}
                >
                  {t(pill.labelKey)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
      {searchError ? (
        <Text className="mx-[20px] mt-[10px] font-sans text-[14px] text-error">
          {searchError}
        </Text>
      ) : null}
      {scanFeedback ? (
        <Text className="mx-[20px] mt-[10px] font-sans text-[14px] text-brand-deepGreen">
          {scanFeedback}
        </Text>
      ) : null}
      <FlatList
        data={results}
        keyExtractor={(item) => item.medicineId}
        className="flex-1"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="flex-grow px-[16px] pt-[12px]"
        ListEmptyComponent={
          !hasLoaded && !query.trim() ? (
            <SkeletonRegion>
              <SkeletonList rows={5} />
            </SkeletonRegion>
          ) : (
          <EmptyState
            icon="package"
            title={
              isSearching
                ? t("searchingTitle")
                : query.trim()
                  ? t("noMedicinesFoundTitle")
                  : t("noSellableMedicinesTitle")
            }
            message={
              isSearching
                ? t("searchingMessage")
                : query.trim()
                  ? t("noMedicinesFoundMessage")
                  : t("noSellableMedicinesMessage")
            }
          />
          )
        }
        ListFooterComponent={
          <View style={{ paddingBottom: cartItems.length > 0 ? CART_BAR_ROOM : LIST_FOOT_ROOM }}>
            {query.trim() && results.length === 50 ? (
              <View className="mt-[12px] rounded-xl bg-warningBg p-[12px]">
                <Text className="text-center font-sans-semibold text-[14px] text-auth-warningInk">
                  {t("moreThanFiftyResultsLabel")}
                </Text>
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item, index }) => {
          const stock = item.activeBatch.quantityAvailable;
          const quantityInCart = inCart.get(item.medicineId) ?? 0;
          const expiry = expiryNote(item.activeBatch.expiryDate, { t, locale, formatNumber });
          const isPromoted = item.promotionBps > 0;
          const stockText =
            stock === 0
              ? t("outOfStockLabel")
              : fillTemplate(t(stock <= LOW_STOCK_LIMIT ? "saleRowLowStock" : "saleRowStock"), {
                  count: formatNumber(stock),
                });
          // The rows draw one card between them: outer edges in the card
          // border, a light rule between rows.
          const edges = `${index === 0 ? "rounded-t-xl border-t border-t-auth-fieldBorder" : "border-t border-t-auth-neutralFill"} ${index === results.length - 1 ? "rounded-b-xl border-b border-b-auth-fieldBorder" : ""}`;
          return (
            <Pressable
              onPress={() => handleAddResult(item)}
              accessibilityRole="button"
              accessibilityLabel={`Add ${item.name} to cart`}
              accessibilityHint={
                quantityInCart > 0
                  ? fillTemplate(t("inCartQuantityLabel"), { name: item.name, count: formatNumber(quantityInCart) })
                  : undefined
              }
              className={`flex-row gap-[12px] border-x border-auth-fieldBorder bg-white py-[12px] pl-[16px] pr-[14px] active:bg-auth-neutralFill ${edges}`}
            >
              <View className="min-w-0 flex-1 gap-[2px]">
                <View className="flex-row flex-wrap items-center gap-[6px]">
                  <Text numberOfLines={1} className="shrink font-sans-semibold text-[16px] text-richBlack">
                    {item.name}
                  </Text>
                  {/* Tablet vs capsule of the same name, told apart at a glance. */}
                  <DosageFormTag type={item.type} strength={item.strength} />
                </View>
                {item.generic || item.manufacturer ? (
                  <Text numberOfLines={1} className="font-sans text-[13px] text-midGray">
                    {[item.generic, item.manufacturer].filter(Boolean).join(" · ")}
                  </Text>
                ) : null}
                <View className="flex-row flex-wrap items-center">
                  <Text
                    className={`text-[13px] ${stock <= LOW_STOCK_LIMIT ? "font-sans-semibold text-error" : "font-sans text-gray-600"}`}
                  >
                    {stockText}
                  </Text>
                  {expiry ? (
                    <>
                      <Text className="font-sans text-[13px] text-auth-placeholder"> · </Text>
                      <Text className={`text-[13px] ${EXPIRY_TONE_CLASS[expiry.tone]}`}>{expiry.text}</Text>
                    </>
                  ) : null}
                </View>
              </View>
              <View className="items-end gap-[6px]">
                <View className="flex-row items-baseline gap-[6px]">
                  {isPromoted ? (
                    <Text className="font-mono text-[13px] text-midGray line-through">
                      {formatMoney(item.originalUnitPrice)}
                    </Text>
                  ) : null}
                  <Text className={`font-mono-medium text-[16px] ${isPromoted ? "text-brand-green" : "text-richBlack"}`}>
                    {formatMoney(item.activeBatch.salePrice)}
                  </Text>
                </View>
                {quantityInCart > 0 ? (
                  <View className="h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-brand-green px-[6px]">
                    <Text className="font-sans-bold text-[17px] text-white">{formatNumber(quantityInCart)}</Text>
                  </View>
                ) : (
                  <View className={`h-[44px] w-[44px] items-center justify-center rounded-xl ${stock === 0 ? "bg-auth-neutralFill" : "bg-brand-softGreen"}`}>
                    <Feather name="plus" size={20} color={stock === 0 ? colors.authPlaceholder : colors.authHeroEnd} />
                  </View>
                )}
              </View>
            </Pressable>
          );
        }}
      />
      {cartItems.length > 0 ? (
        <Pressable
          onPress={() => router.push("/sale/cart")}
          accessibilityRole="button"
          accessibilityLabel={`${cartBarLabel}, ${formatMoney(cartTotal)}. ${t("viewCartAction")}`}
          className="absolute bottom-[12px] left-[16px] right-[16px] h-[60px] flex-row items-center justify-between rounded-xl bg-auth-heroEnd px-[16px] active:opacity-70"
          style={styles.cartBar}
        >
          <View>
            <Text className="font-sans text-[13px] text-auth-ringEnd">{cartBarLabel}</Text>
            <Text className="font-mono-medium text-[18px] text-white">{formatMoney(cartTotal)}</Text>
          </View>
          <View className="flex-row items-center gap-[4px]">
            <Text className="font-sans-bold text-[16px] text-white">{t("viewCartAction")}</Text>
            <Feather name="chevron-right" size={20} color={colors.white} />
          </View>
        </Pressable>
      ) : null}
      {/* The same live scanner app/scan.tsx renders (founder decision
          2026-11-20): a confident strip adds one unit with an Undo window. */}
      <LiveStripScanner
        visible={isScannerVisible}
        shopId={session.shopId}
        userId={session.userId}
        onClose={() => setIsScannerVisible(false)}
        onDone={() => {
          // Closed first: the scanner is a native modal and would otherwise
          // stay on top of the cart screen pushed below it.
          setIsScannerVisible(false);
          router.push("/sale/cart");
        }}
        onBarcodeRecognized={handleBarcode}
      />
      <Modal
        visible={barcodeCandidates.length > 0}
        transparent
        animationType="fade"
        onRequestClose={() => setBarcodeCandidates([])}
      >
        <View className="flex-1 justify-end bg-black/40">
          <View className="gap-3 rounded-t-2xl bg-white p-5">
            <Text className="font-sans-bold text-lg">
              {t("chooseMedicineLabel")}
            </Text>
            {barcodeCandidates.map((candidate) => (
              <Pressable
                key={candidate.medicineId}
                disabled={Boolean(candidate.disabledReason)}
                onPress={() => void addBarcodeCandidate(candidate)}
                className="rounded-lg border border-midGray p-4 disabled:opacity-40 active:opacity-70"
              >
                <Text>{candidate.name}</Text>
                <Text className="text-xs text-midGray">
                  {candidate.disabledReason ??
                    `${formatNumber(candidate.sellableStock)} · ${candidate.effectiveUnitPrice ? formatMoney(candidate.effectiveUnitPrice) : "—"}`}
                </Text>
              </Pressable>
            ))}
            <Pressable
              onPress={() => setBarcodeCandidates([])}
              className="items-center p-3 active:opacity-70"
            >
              <Text>{t("cancelLabel")}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}
