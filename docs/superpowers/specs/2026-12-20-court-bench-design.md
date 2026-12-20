# Court / bench live layout — design

## Intent
Rebuild the live input screen after the user's hand-drawn mockup (2026-12-20): only the five players on
court get large buttons, the bench sits below, and fouls read like a score sheet. Goal: fewer mis-taps and
foul trouble visible at a glance while entering both teams alone.

## Layout (iPad landscape, must fit 1180×820 with 15 players per side)
```
 自チーム  69   [Q1 Q2 Q3 Q4 OT]   65  相手
 T.O ☒☒|☒□□     period score table    T.O ☒□|□□□
 #1 ...  [P][P₂][ ][ ][ ]  [2P○][2P×]  #10 ... [T][ ][ ][ ][ ]
 ... (5 court rows)         [3P○][3P×]  ...
                            [FT○][FT×] / OREB DREB / AST STL / BLK TO / PF
 ベンチ: #6 ② #7 #8 ① チーム ＋選手        ベンチ: #15 #16 不明 ＋背番号
```
- Top bar (period switch, undo, MIN, play list, finish) stays.
- Center column: period score table (both teams, per period + total), FT banner / ＋1, play buttons in 2 columns.

## Court / bench and substitution
- `Game.onCourt?: { home: string[]; away: string[] }`. Absent (legacy or new game) ⇒ first five players of
  each side are on court. Players added mid-game go to the bench.
- Substitution: tap a bench player (highlighted, hint `交代: #6 → ?`), then tap a court player of the same
  side ⇒ the two swap. Tapping the same bench player again cancels. If that side has fewer than 5 on court,
  tapping a bench player moves them straight onto the court.
- Bench players cannot be selected for plays. TEAM/不明 and add-player buttons live in the bench area.
- Ruling: a substitution is not a stat event; it is undone by swapping back (no entry in undo/play list).
  Reason: MIN stays manual, so a sub has no stat effect; keeping it out of the event stream keeps stats and
  backups unchanged. Cost if wrong: user expects 取り消し to undo a swap.

## Foul boxes (court players)
Five boxes right of each court player, filled in foul order with:
P = personal; P with subscript n = shooting foul with n linked free throws (and-one ⇒ P₁; 0 linked ⇒ plain
P); T technical; U unsportsmanlike; D disqualifying. Box color follows foul color. More than 5 fouls ⇒
extra marks still shown. Whole box row turns red when pf≥5 or T+U≥2 or D≥1. Replaces the old T/U/D badges.
Bench players show only the foul count as a circled number (nothing when 0).

## Timeouts
`Game.timeouts?: { home: number[]; away: number[] }` — used count per segment: index 0 前半 (max 2),
1 後半 (max 3), 2+ each OT (max 1). Segments shown up to the current periodCount. Tapping an empty box
adds one in that segment, tapping a filled box removes one. Display only; no enforcement.

## Non-goals
No game clock, no auto MIN, no lineup stats (+/−), no image/share changes.
