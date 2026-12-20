# Court / bench live layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use `- [ ]`.

**Goal:** Court-five + bench live screen with substitution, score-sheet foul boxes, period table and timeouts.
**Architecture:** Pure helpers in `src/domain/court.ts`; two DB writers in `src/db/db.ts`; LiveInput re-laid out.
**Tech Stack:** React 18, Dexie 4, Vitest, Playwright.
**Spec:** docs/superpowers/specs/2026-12-20-court-bench-design.md

## Global Constraints
- Fits 1180×820 with 15 players per side; touch targets ≥48px.
- Legacy games (no onCourt/timeouts) must open; backup version stays 1.
- Code/commits in English.

## Review Focus
1. Legacy game without `onCourt` → first five on court, others bench.
2. Bench tap then tapping the other team's court player → cancels sub, selects that player normally.
3. Player added mid-game appears on bench, not court.
4. FT pending shooter on bench (fouled player picked from bench) → FT still linkable? (court only selectable; ruling: fouled-player list shows all players, FT pending shooter is preselected only if on court).
5. Timeout toggle across OT segments after OT removed (segments beyond periodCount hidden, data kept).

### Task 1: Domain + DB
Files: `src/domain/types.ts`, `src/domain/court.ts` (new), `src/db/db.ts`, `src/db/backup.ts`, tests `tests/domain/court.test.ts`, `tests/db/db.test.ts`.
Produces:
- `Game.onCourt?: {home:string[];away:string[]}`, `Game.timeouts?: {home:number[];away:number[]}`
- `onCourtIds(game, side): string[]` (default first 5 ids)
- `foulMarks(events, side, playerId): {code:'P'|'T'|'U'|'D'; ft:number; type:FoulType}[]` in createdAt order; ft = linked FT count for shooting fouls.
- `timeoutSegments(periodCount): {label:string; max:number}[]` → 前半2, 後半3, OT1.. each 1.
- `substitute(gameId, side, inId, outId: string|null)`; `toggleTimeout(gameId, side, segment, filled:boolean)` (add if !filled, remove if filled; clamp 0..max).
- backup: onCourt/timeouts, when present, must be objects with home/away arrays.
- [ ] tests first (RED), implement, GREEN, commit.

### Task 2: LiveInput layout and behavior
Files: `src/ui/screens/LiveInput.tsx`, `tests/ui/court.test.tsx` (new), adjust existing UI tests if layout names change.
Tests: 6 players → #6 on bench not selectable for plays; bench tap + court tap swaps (DB onCourt); foul boxes show `P₂` after shooting foul + 2 linked FT; bench shows ① after foul; timeout box toggles DB; period table shows per-period points.
- [ ] RED, implement, GREEN, commit.

### Task 3: CSS + e2e
Files: `src/ui/styles.css`, `e2e/flow.spec.ts`, `e2e/helpers.ts`.
15-player fit test: court + bench buttons, all play buttons, timeouts in view; screenshot `test-results/live-15.png` checked visually.
- [ ] implement, `npm run e2e -- --trace off` 2 passed, commit.
