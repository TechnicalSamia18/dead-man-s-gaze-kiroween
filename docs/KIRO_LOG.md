# Kiro log

Evidence for the write-up. Add an entry every session. Save screenshots in docs/screenshots/.

Write-up sections to cover: surfaces (IDE/CLI/Web/Crew), custom agents, hooks, specs vs vibe coding,
steering, MCP, property-based testing, powers.

## 2026-11-27
- Surface: Kiro IDE
- Feature used: steering (product, tech, structure, event-contract, horror-tone, performance)
- What happened: added six workspace steering files. Four load always; horror-tone and
  performance load only for matching files (fileMatch) to save context. event-contract.md pulls
  in src/input/events.ts and src/config/spells.ts via `#[[file:]]`. Kiro only detected the
  steering files and MCP servers after a window reload.
- Screenshot: ![Steering files and MCP servers in Kiro](screenshots/2026-11-27-steering-mcp.png)
- What it changed / lesson: referencing the contract files from steering should stop Kiro
  inventing event types; verify in Phase 1.

## 2026-11-30
- Surface: Kiro IDE
- Feature used: steering
- What happened: Moved to the team repo. Two steering files (horror-tone,
  performance) showed "1 problem" in the Kiro panel because fileMatchPattern
  was a comma-separated string, so Kiro wasn't loading them. Switched to list
  syntax. Rewrote boundaries.md for two lanes, since the original told Kiro
  the vision and voice folders were off-limits.
- Lesson: check the steering panel for warnings; a broken steering file fails
  silently and Kiro just works without that guidance.

## 2026-11-30 (spec)
- Feature used: spec-driven development
- What happened: Generated the vision-input spec from docs/spec-briefs/vision-input.md.
  Before approving, asked Kiro for three changes: move the HEAD_YAW test to the task
  that implements it, add default thresholds for before calibration, and require two
  BLINKs before a DOUBLE_BLINK.
- Screenshots: screenshots/2026-11-30-vision-requirements.png, -design.png, -tasks.png
- Lesson: reviewing the spec caught gaps that would have become bugs later.