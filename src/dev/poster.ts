/**
 * src/dev/poster.ts — dev only (?poster)
 * Stages the key-art shot for the Devpost title image: the real scene, ghouls
 * placed for composition, a low camera looking slightly up, and the title
 * over the sky. Capture it at 1800×1200 (3:2).
 */

import type { GhoulState } from '../game/ghoulAI';
import type { GameState } from '../game/stateMachine';
import { getCamera } from '../render/graveyardScene';

/** Hand-placed ghouls: a loose crescent closing in out of the fog. */
const CAST: ReadonlyArray<readonly [GhoulState['archetype'], number, number]> = [
  // archetype, angle (rad), distance (m)
  ['WEEPING_STONE', -0.24, 7.2], // golem, left
  ['WEEPING_STONE', 0.34, 8.4], // stalker, right
  ['WEEPING_STONE', 0.02, 4.4], // golem, dead centre, closest — staring at you
  ['WEEPING_STONE', -0.55, 10.5], // stalker, far left
  ['HOLLOW_DECOY', 0.62, 12], // golem, far right
  ['WEEPING_STONE', -0.05, 15], // golem, deep in the fog on the path
];

export function posterState(state: GameState): GameState {
  const ghouls: GhoulState[] = CAST.map(([archetype, angle, distance], i) => ({
    id: `poster_${i + 1}`,
    archetype,
    distance,
    angleFromPlayer: angle,
    isSignalBearer: false,
    stunnedUntil: 0,
    silenced: false,
    silencedUntil: 0,
  }));
  return { ...state, ghouls, headYaw: 0 };
}

/** Low camera, tilted up so the moon and chapel crown the frame. Call every frame. */
export function posterCamera(): void {
  const cam = getCamera();
  if (cam === null) return;
  cam.position.y = 1.25;
  cam.rotation.x = 0.07;
}

export function showPosterTitle(): void {
  const font = document.createElement('link');
  font.rel = 'stylesheet';
  font.href =
    'https://fonts.googleapis.com/css2?family=Cinzel+Decorative:wght@700;900&family=Cormorant+Garamond:ital,wght@1,500&display=swap';
  document.head.appendChild(font);

  const el = document.createElement('div');
  el.className = 'poster';
  el.innerHTML = `
    <div class="poster-title">Dead Man's Gaze</div>
    <div class="poster-rule"></div>
    <div class="poster-tag">They only move when you blink.</div>
    <div class="poster-foot">A horror game played with your eyes &amp; voice</div>
  `;
  document.body.appendChild(el);

  const style = document.createElement('style');
  style.textContent = `
    #hud { display: none; }
    .poster { position: fixed; inset: 0; pointer-events: none; z-index: 50;
      display: flex; flex-direction: column; align-items: center; padding-top: 6.5vh;
      background:
        linear-gradient(to bottom, rgba(0,0,0,0.55) 0%, transparent 34%),
        linear-gradient(to top, rgba(0,0,0,0.75) 0%, transparent 22%),
        radial-gradient(ellipse at 50% 55%, transparent 45%, rgba(0,0,0,0.6) 100%); }
    .poster-title { font-family: 'Cinzel Decorative', Georgia, serif; font-weight: 900;
      font-size: 7.4vw; letter-spacing: 0.05em; color: #ece6d6; line-height: 1;
      text-shadow: 0 0 2px rgba(0,0,0,0.9), 0 0 30px rgba(110,231,183,0.35), 0 4px 24px rgba(0,0,0,0.95); }
    .poster-rule { width: 30vw; height: 1px; margin: 2.2vh 0 1.6vh;
      background: linear-gradient(to right, transparent, rgba(244,63,94,0.9), transparent); }
    .poster-tag { font-family: 'Cormorant Garamond', Georgia, serif; font-style: italic; font-weight: 500;
      font-size: 2.5vw; color: #d6cfc2; letter-spacing: 0.06em; text-shadow: 0 2px 14px #000; }
    .poster-foot { position: absolute; bottom: 4.2vh; font-family: 'Cormorant Garamond', Georgia, serif;
      font-size: 1.35vw; letter-spacing: 0.32em; text-transform: uppercase; color: rgba(214,207,194,0.75); }
  `;
  document.head.appendChild(style);
}
