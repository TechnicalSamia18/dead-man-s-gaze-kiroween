/**
 * Blink score — src/input/vision/blinkScore.ts
 *
 * Pure: averages MediaPipe's eyeBlinkLeft / eyeBlinkRight blendshape scores into
 * one blink score. Shared by the main-thread detector and the vision worker so
 * both paths produce identical scores. No browser or MediaPipe imports.
 */

/** The fields of a MediaPipe blendshape category this module reads. */
export interface BlendshapeCategory {
  readonly categoryName: string;
  readonly score: number;
}

/**
 * Average of eyeBlinkLeft and eyeBlinkRight; the one present if only one is;
 * 0 if neither is.
 */
export function averageBlinkScore(categories: ReadonlyArray<BlendshapeCategory>): number {
  let left = 0;
  let right = 0;
  let leftFound = false;
  let rightFound = false;

  for (const cat of categories) {
    if (cat.categoryName === 'eyeBlinkLeft') {
      left = cat.score;
      leftFound = true;
    } else if (cat.categoryName === 'eyeBlinkRight') {
      right = cat.score;
      rightFound = true;
    }
    if (leftFound && rightFound) break;
  }

  if (leftFound && rightFound) return (left + right) / 2;
  if (leftFound) return left;
  if (rightFound) return right;
  return 0;
}
