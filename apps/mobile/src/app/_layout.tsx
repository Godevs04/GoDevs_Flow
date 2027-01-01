import { FiraCode_500Medium } from '@expo-google-fonts/fira-code';
import { FiraSans_400Regular, FiraSans_500Medium, FiraSans_600SemiBold } from '@expo-google-fonts/fira-sans';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '@/api/hooks';
import { useServer } from '@/api/wake';
import { useRealtime } from '@/api/realtime';
import { loadOrder } from '@/features/orders/draft';
import { loadPendingOrder } from '@/features/orders/submit';
import { loadDraft } from '@/features/receiving/draft';
import { loadPendingReceipt } from '@/features/receiving/submit';
import { loadCart } from '@/features/sales/cart';
import { loadPending } from '@/features/sales/submit';
import { lock, restore, useAppClosed, useSession } from '@/session/store';
import { Opening } from '@/ui/opening';
import { ServerNotice } from '@/ui/server-notice';
import { ToastHost } from '@/ui/sheet';
import { color, font } from '@/ui/theme';

void SplashScreen.preventAutoHideAsync();
const LOCK_AFTER = 5 * 60_000;

export default function RootLayout() {
  const [fonts, fontError] = useFonts({ FiraSans_400Regular, FiraSans_500Medium, FiraSans_600SemiBold, FiraCode_500Medium });
  const status = useSession((s) => s.status);
  // A server that has to start first takes too long for a splash screen without words.
  const slow = useServer((s) => s.state === 'starting');
  const still = useStill();
  const ready = (fonts || !!fontError) && (status !== 'restoring' || slow) && still !== null;
  // Plays once each time the app starts, never on coming back to it.
  const [opening, setOpening] = useState(true);
  const drawn = useCallback(() => void SplashScreen.hideAsync(), []);
  const opened = useCallback(() => { drawn(); setOpening(false); }, [drawn]);
  useEffect(() => { void restore(); }, []);
  // Once the app has been shown, keep the tree mounted: only the very first restore waits behind the splash screen.
  const [shown, setShown] = useState(false);
  if (ready && !shown) setShown(true);
  if (!shown) return null;
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style={opening ? 'light' : 'dark'} />
        <Root bar={opening ? 'light' : 'dark'} />
        {opening ? <Opening still={still === true} onDrawn={drawn} onEnd={opened} /> : null}
        <ServerNotice />
        <ToastHost />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

/** `bar`: the colour of the clock and battery. On an iPhone the screens decide it, not `StatusBar`. */
function Root({ bar }: { bar: 'light' | 'dark' }) {
  const status = useSession((s) => s.status);
  const lockOn = useSession((s) => s.biometric);
  const org = useSession((s) => s.session?.organization.id);
  const inside = status === 'signed-in';
  const closed = useAppClosed();
  const away = useRef<number | null>(null);
  const cover = useCover(inside && lockOn);
  useRealtime();
  useEffect(() => { if (inside) { loadCart(); loadPending(); loadDraft(); loadPendingReceipt(); loadOrder(); loadPendingOrder(); } }, [inside, org]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'background') away.current = Date.now();
      else if (st === 'active') {
        if (away.current && Date.now() - away.current > LOCK_AFTER) lock();
        away.current = null;
      }
    });
    return () => sub.remove();
  }, []);
  return (
    <View style={s.fill}>
      <Stack screenOptions={{ statusBarStyle: bar, headerTintColor: color.brand, headerTitleStyle: { fontFamily: font.semibold, color: color.ink }, headerStyle: { backgroundColor: color.surface }, headerBackButtonDisplayMode: 'minimal', contentStyle: { backgroundColor: color.canvas } }}>
        <Stack.Protected guard={status === 'signed-out'}><Stack.Screen name="sign-in" options={{ headerShown: false, animation: 'fade' }} /></Stack.Protected>
        <Stack.Protected guard={status === 'locked' || status === 'restore-failed' || status === 'restoring'}><Stack.Screen name="unlock" options={{ headerShown: false, animation: 'fade' }} /></Stack.Protected>
        <Stack.Protected guard={inside && closed}><Stack.Screen name="not-included" options={{ headerShown: false, animation: 'fade' }} /></Stack.Protected>
        <Stack.Protected guard={inside}><Stack.Screen name="delete-account" options={{ title: 'Delete account' }} /></Stack.Protected>
        <Stack.Protected guard={inside && !closed}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Home' }} />
          <Stack.Screen name="plan" options={{ title: 'Plan and use' }} />
          <Stack.Screen name="about-business" options={{ title: 'About your business' }} />
          <Stack.Screen name="moving-in" options={{ title: 'Moving in' }} />
          <Stack.Screen name="help/index" options={{ title: 'Help & support' }} />
          <Stack.Screen name="help/[id]" options={{ title: 'Request' }} />
          <Stack.Screen name="help/new" options={{ title: 'New request' }} />
          <Stack.Screen name="help/chat" options={{ title: 'Chat with support' }} />
          <Stack.Screen name="help/call" options={{ title: 'Book a call' }} />
          <Stack.Screen name="sales/index" options={{ title: 'Sales' }} />
          <Stack.Screen name="sales/[id]" options={{ title: 'Invoice' }} />
          <Stack.Screen name="sales/return/[id]" options={{ title: 'Return items' }} />
          <Stack.Screen name="sales/exchange/[id]" options={{ title: 'Exchange items' }} />
          <Stack.Screen name="sales-orders/index" options={{ title: 'Sales orders' }} />
          <Stack.Screen name="sales-orders/[id]" options={{ title: 'Sales order' }} />
          <Stack.Screen name="sales-orders/new" options={{ title: 'New sales order' }} />
          <Stack.Screen name="price-lists/index" options={{ title: 'Price lists' }} />
          <Stack.Screen name="price-lists/[id]" options={{ title: 'Price list' }} />
          <Stack.Screen name="dealers" options={{ title: 'Dealer classes' }} />
          <Stack.Screen name="back-orders" options={{ title: 'Back orders' }} />
          <Stack.Screen name="warranty" options={{ title: 'Warranty lookup' }} />
          <Stack.Screen name="supplier-claims/index" options={{ title: 'Supplier claims' }} />
          <Stack.Screen name="supplier-claims/new" options={{ title: 'New claim' }} />
          <Stack.Screen name="supplier-claims/[id]" options={{ title: 'Claim' }} />
          <Stack.Screen name="pos/index" options={{ title: 'New sale' }} />
          <Stack.Screen name="pos/checkout" options={{ title: 'Checkout' }} />
          <Stack.Screen name="products/index" options={{ title: 'Products' }} />
          <Stack.Screen name="products/[id]" options={{ title: 'Item' }} />
          <Stack.Screen name="products/new" options={{ title: 'New item' }} />
          <Stack.Screen name="products/edit/[id]" options={{ title: 'Edit item' }} />
          <Stack.Screen name="products/variants/[id]" options={{ title: 'Add variants' }} />
          <Stack.Screen name="stock/index" options={{ title: 'Stock' }} />
          <Stack.Screen name="stock/movements" options={{ title: 'Stock movements' }} />
          <Stack.Screen name="stock/expiring" options={{ title: 'Batches and expiry' }} />
          <Stack.Screen name="stock/quarantine" options={{ title: 'Quarantine' }} />
          <Stack.Screen name="stock/transfers" options={{ title: 'Transfers' }} />
          <Stack.Screen name="stock/transfer-new" options={{ title: 'New transfer' }} />
          <Stack.Screen name="stock/adjust" options={{ title: 'Adjust stock' }} />
          <Stack.Screen name="purchase-orders/index" options={{ title: 'Purchase orders' }} />
          <Stack.Screen name="purchase-orders/[id]" options={{ title: 'Purchase order' }} />
          <Stack.Screen name="purchase-orders/edit" options={{ title: 'New order' }} />
          <Stack.Screen name="purchases/index" options={{ title: 'Goods received' }} />
          <Stack.Screen name="purchases/[id]" options={{ title: 'Goods receipt' }} />
          <Stack.Screen name="receiving/index" options={{ title: 'Receive goods' }} />
          <Stack.Screen name="receiving/items" options={{ title: 'Items received' }} />
          <Stack.Screen name="receiving/review" options={{ title: 'Check and save' }} />
          <Stack.Screen name="suppliers/index" options={{ title: 'Suppliers' }} />
          <Stack.Screen name="suppliers/[id]" options={{ title: 'Supplier' }} />
          <Stack.Screen name="customers/index" options={{ title: 'Customers' }} />
          <Stack.Screen name="customers/[id]" options={{ title: 'Customer' }} />
          <Stack.Screen name="customers/new" options={{ title: 'New customer' }} />
          <Stack.Screen name="expenses/index" options={{ title: 'Expenses' }} />
          <Stack.Screen name="expenses/new" options={{ title: 'Record expense' }} />
          <Stack.Screen name="money" options={{ title: 'Money' }} />
          <Stack.Screen name="gst-credit/index" options={{ title: 'GST on purchases' }} />
          <Stack.Screen name="gst-credit/[id]" options={{ title: 'GST of a purchase' }} />
          <Stack.Screen name="shift/index" options={{ title: 'Cash shift' }} />
          <Stack.Screen name="shift/[id]" options={{ title: 'Shift' }} />
          <Stack.Screen name="finance" options={{ title: 'Financial summary' }} />
          <Stack.Screen name="reports/index" options={{ title: 'Reports' }} />
          <Stack.Screen name="reports/[key]" options={{ title: 'Report' }} />
          <Stack.Screen name="employees/index" options={{ title: 'Employees' }} />
          <Stack.Screen name="employees/[id]" options={{ title: 'Employee' }} />
          <Stack.Screen name="attendance" options={{ title: 'Attendance' }} />
          <Stack.Screen name="leave/index" options={{ title: 'Leave' }} />
          <Stack.Screen name="leave/new" options={{ title: 'Request leave' }} />
          <Stack.Screen name="holidays" options={{ title: 'Holidays' }} />
          <Stack.Screen name="claims" options={{ title: 'Expense claims' }} />
          <Stack.Screen name="documents" options={{ title: 'Documents' }} />
        </Stack.Protected>
        <Stack.Screen name="+not-found" options={{ title: 'Not found' }} />
      </Stack>
      {cover ? <View style={s.cover} /> : null}
    </View>
  );
}

/** Whether the phone is set to less motion; null until it has answered. No answer counts as less motion. */
function useStill() {
  const [still, setStill] = useState<boolean | null>(null);
  useEffect(() => { AccessibilityInfo.isReduceMotionEnabled().then(setStill, () => setStill(true)); }, []);
  return still;
}

/** With app lock on, business figures are hidden from the app switcher. */
function useCover(enabled: boolean) {
  const [state, setState] = useState(AppState.currentState);
  useEffect(() => {
    const sub = AppState.addEventListener('change', setState);
    return () => sub.remove();
  }, []);
  return enabled && state !== 'active';
}

const s = StyleSheet.create({ fill: { flex: 1 }, cover: { ...StyleSheet.absoluteFill, backgroundColor: color.rail } });
