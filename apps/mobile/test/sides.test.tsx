import { render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useServer } from '@/api/wake';
import { Screen } from '@/ui/screen';
import { ServerNotice, STARTING } from '@/ui/server-notice';
import { toast, ToastHost, useToast } from '@/ui/sheet';
import { useSidePadding, useSides } from '@/ui/sides';

const at = (width: number, height: number, left: number, right: number) => ({ frame: { x: 0, y: 0, width, height }, insets: { top: 0, bottom: 21, left, right } });
const FOLDED = at(466, 678, 0, 84);

/** The styles of everything around a text, from the text outwards. */
function around(text: string) {
  const out: Record<string, unknown>[] = [];
  for (let n = screen.getByText(text).parent; n; n = n.parent) out.push(StyleSheet.flatten([n.props.contentContainerStyle, n.props.style]) as Record<string, unknown> ?? {});
  return out;
}

function Probe() {
  const m = useSides(16), p = useSidePadding();
  return <Text>{[m.left, m.right, p.paddingLeft, p.paddingRight].join(' ')}</Text>;
}

test.each([
  ['an iPhone Duo folded, with the strip at the right', FOLDED, '16 100 0 84'],
  ['an iPhone Duo beside another app, with the strip at the left', at(469, 669, 84, 0), '100 16 84 0'],
  ['an iPhone Duo opened and upright, or any other phone upright', at(402, 874, 0, 0), '16 16 0 0'],
  ['another iPhone on its side, laid out as before', at(874, 402, 62, 62), '16 16 0 0'],
])('room at the sides: %s', async (_name, metrics, expected) => {
  await render(<SafeAreaProvider initialMetrics={metrics}><Probe /></SafeAreaProvider>);
  expect(screen.getByText(expected)).toBeTruthy();
});

test('a screen, its footer, the server notice and a toast stay out of the strip of a folded iPhone Duo', async () => {
  useServer.setState({ state: 'starting' });
  toast('Item added');
  await render(<SafeAreaProvider initialMetrics={FOLDED}><Screen footer={<Text>Footer</Text>}><Text>Content</Text></Screen><ServerNotice /><ToastHost /></SafeAreaProvider>);
  for (const t of ['Content', 'Footer']) expect(around(t)).toContainEqual(expect.objectContaining({ paddingLeft: 16, paddingRight: 100 }));
  for (const t of [STARTING, 'Item added']) expect(around(t)).toContainEqual(expect.objectContaining({ position: 'absolute', left: 16, right: 100 }));
  useServer.setState(useServer.getInitialState());
  useToast.setState({ toast: null });
});
