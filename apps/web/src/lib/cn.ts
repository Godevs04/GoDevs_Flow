import clsx, { type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// Teach tailwind-merge about the custom theme scales so e.g. `text-2xs` and `text-ink` are not confused.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['2xs'],
      color: ['canvas', 'panel', 'sunken', 'line', 'line-strong', 'ink', 'ink-2', 'ink-3', 'brand', 'brand-strong', 'brand-soft', 'accent', 'accent-soft', 'violet', 'night', 'solid', 'positive', 'positive-soft', 'warning', 'warning-soft', 'danger', 'danger-soft', 'info', 'info-soft'],
      radius: ['control', 'panel'],
    },
  },
});

/** clsx + tailwind-merge: later classes (from callers) override component defaults. */
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
