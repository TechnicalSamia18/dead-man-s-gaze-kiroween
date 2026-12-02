/**
 * src/ui/howToPlayNav.ts
 * Pure navigation for the how-to-play guide: what a key does, and which
 * section that leaves you on. No DOM.
 */

export type GuideAction = 'next' | 'prev' | 'first' | 'last' | 'close' | 'none';

/** What a KeyboardEvent.key does inside the guide. */
export function guideAction(key: string): GuideAction {
  switch (key) {
    case 'ArrowRight':
    case 'PageDown':
      return 'next';
    case 'ArrowLeft':
    case 'PageUp':
      return 'prev';
    case 'Home':
      return 'first';
    case 'End':
      return 'last';
    case 'Escape':
    case 'h':
    case 'H':
      return 'close';
    default:
      return 'none';
  }
}

/** The section index after `action`, kept within [0, count − 1]. */
export function nextIndex(index: number, action: GuideAction, count: number): number {
  if (count <= 0) return 0;
  const last = count - 1;
  const clamp = (i: number): number => Math.max(0, Math.min(last, i));
  switch (action) {
    case 'next':
      return clamp(index + 1);
    case 'prev':
      return clamp(index - 1);
    case 'first':
      return 0;
    case 'last':
      return last;
    case 'close':
    case 'none':
      return clamp(index);
  }
}
