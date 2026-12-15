import { View } from "react-native";
import { CARD_SHADOW } from "./DashboardCards";

// components/dashboard/DashboardSkeleton.tsx — the owner home's own shape,
// drawn before its first local read lands (founder 2026-11-21: one tap goes
// straight to the dashboard, never to a "Loading dashboard…" screen). Same
// hero, card and tile geometry as app/(tabs)/dashboard.tsx (UI polish step 6,
// design ক), so the real figures fill in without anything jumping. No number
// is shown: a placeholder figure must never be mistaken for real takings.

interface DashboardSkeletonProps {
  topInset: number;
  /** Read by screen readers instead of the placeholder shapes. */
  label: string;
}

export function DashboardSkeleton({ topInset, label }: DashboardSkeletonProps) {
  return (
    <View
      className="flex-1 bg-canvas"
      accessible
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}
    >
      <View className="rounded-b-[18px] bg-auth-heroEnd px-[20px] pb-[64px]" style={{ paddingTop: topInset + 12 }}>
        <View className="flex-row items-center justify-between">
          <View className="h-[40px] w-[40px] rounded-full bg-white/15" />
          <View className="flex-row items-center gap-[8px]">
            <View className="h-[40px] w-[40px] rounded-full bg-white/15" />
            <View className="h-[44px] w-[44px] rounded-full bg-white/15" />
            <View className="h-[36px] w-[96px] rounded-full bg-white/15" />
          </View>
        </View>
        <View className="mt-[12px] gap-[6px]">
          <View className="h-[30px] w-[180px] rounded-md bg-white/20" />
          <View className="h-[20px] w-[150px] rounded-md bg-white/15" />
        </View>
      </View>
      <View className="mx-[16px] -mt-[44px] h-[152px] rounded-xl border border-auth-fieldBorder bg-white" style={CARD_SHADOW} />
      <View className="mx-[16px] mt-[12px] flex-row gap-[12px]">
        <View className="h-[132px] flex-1 rounded-xl border border-auth-fieldBorder bg-white" />
        <View className="h-[132px] flex-1 rounded-xl border border-auth-fieldBorder bg-white" />
      </View>
    </View>
  );
}
