---
inclusion: fileMatch
fileMatchPattern: "src/**"
---

# Event Contract — The Single Integration Point

All game input flows through `src/input/events.ts`. Import `eventBus` and use `.on()` / `.emit()`.

## The 8 Events (DO NOT rename or change payload shapes)
| Event | Payload |
|-------|---------|
| `BLINK` | `{ durationMs: number; timestamp: number }` |
| `DOUBLE_BLINK` | `{ timestamp: number }` |
| `LONG_CLOSE` | `{ active: boolean; durationMs: number }` |
| `HEAD_YAW` | `{ angleRad: number }` |
| `SPELL_SPOKEN` | `{ spell: SpellId; confidence: number; volume: number }` |
| `VOLUME` | `{ rms: number; isShouting: boolean }` |
| `CALIBRATION_DONE` | `{ blinkThreshold: number; noiseFloor: number }` |
| `SENSOR_LOST` | `{ sensor: 'camera' \| 'mic'; reason: string }` |

`HEAD_YAW` comes only from the webcam. The keyboard fallback no longer emits it: A/D turn the player's body (`src/ui/movementKeys.ts`), and the webcam head turn is a glance on top of that heading. Keyboard fallback still emits the other seven events.

To read what the microphone heard (every interim and final transcript and how it matched), use `onSpeechHeard(listener)` from `src/input/voice/voiceController.ts`. It returns an unsubscribe function and supports many listeners. It is not part of the event contract and never replaces `SPELL_SPOKEN`.

## Spell IDs (from `src/config/spells.ts`)
`begone` | `ignite` | `silence` | `reveal` | `rest`

Never hardcode spell strings — always import `SpellId` type and `SPELLS` config.
