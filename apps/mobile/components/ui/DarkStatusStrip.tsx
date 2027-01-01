import { useContext } from "react";
import { View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";

// components/ui/DarkStatusStrip.tsx — the header's green behind the phone's
// clock, for a light view that stands in for a page with the dark header
// (access denied, the premium lock, a missing record). The route decides the
// icon colour (components/navigation/statusBarRoutes.ts), so they are white
// there too and need a dark surface.
export function DarkStatusStrip() {
  const topInset = useContext(SafeAreaInsetsContext)?.top ?? 0;
  return (
    <View
      testID="dark-status-strip"
      pointerEvents="none"
      className="absolute left-0 right-0 top-0 bg-brand-deepGreen"
      style={{ height: topInset }}
    />
  );
}
