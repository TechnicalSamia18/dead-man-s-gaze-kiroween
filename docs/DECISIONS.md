# Decisions

| Date | Decision | Why |
|---|---|---|
| 2026-11-25 | Graveyard horror game with blink + voice control | Memorable demo, strong Frankenstein fit, plays to ASR experience |
| 2026-11-27 | Build in Kiro, not Claude Code | Judges score Kiro usage; write-up needs real evidence |
| 2026-11-27 | Browser-only, no backend | Faster to build, privacy story, static hosting |
| 2026-11-27 | Single builder first, then handover to teammate | Team decision |
| 2026-11-27 | No ESLint; use tsc strict + Prettier | typescript-eslint doesn't support TypeScript 7 yet; not worth the time |
| 2026-11-30 | Continue in Samia's repo (dead-man-s-gaze-kiroween); her events.ts is the contract | Her World lane code depends on it; one official repo for submission |
| 2026-11-30 | Use Web Speech API instead of Vosk | Saves most of a day with 4 days left (cut list item 4) |