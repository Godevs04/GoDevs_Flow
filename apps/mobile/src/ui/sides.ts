import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * On an iPhone Duo the clock, wifi, battery and Back button stand in a strip at one side of the screen. The system
 * reports that strip as a left or right inset of the safe area; opened and upright there is none.
 * Other iPhones on their side have the same inset at both ends. Screens are laid out for that already, so only what one
 * side has more than the other counts. `gutter` is the space the content keeps anyway.
 */
export function useSides(gutter = 0) {
  const { left, right } = useSafeAreaInsets();
  const both = Math.min(left, right);
  return { left: left - both + gutter, right: right - both + gutter };
}

/** The same as padding, for a screen, a list or a bar. */
export function useSidePadding(gutter = 0) {
  const { left, right } = useSides(gutter);
  return { paddingLeft: left, paddingRight: right };
}
