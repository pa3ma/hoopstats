# Quick entry — design (stage 1)

## Intent
One person enters both teams. Fewer taps and easier-to-read controls, approved from two mockups.
Simulated game (same play mix as the review run): 714 taps today, 419 with everything below.

## Approaches
- **Chosen:** follow-up buttons + one-tap opponent rows + split foul buttons. No gestures to learn.
- Flick input: one motion per play, but needs practice and risks wrong entries mid-game.
- Voice input: unreliable in a noisy gym and offline.

## What changes
1. **Opponent input mode**, a device preference (`localStorage hoopstats.awayInput`, `simple` by default):
   - `simple`: every opponent in one row: ＋2, ＋3, F, foul marks, points, number. No court/bench split;
     the last row is 不明 with ＋背番号.
   - `detail`: the previous court/bench layout. Events are identical, so switching mid-game is safe.
2. **Follow-ups derived from the last event** (so undo and reload keep them):
   made shot → ＋AST for teammates (and ＋1); miss → ＋OREB / ＋DREB; turnover → ＋STL.
   They replace the foul boxes, never block normal input, and end with the next play or ×.
3. **Foul buttons**: 通常 / シュート2本 / シュート3本 / その他. The shooter is tapped on the court, no dialog.
   FT終了 and the maximum of three stay. The foul correction dialog can switch between two and three.
4. **Visibility**: play buttons are never faded for lack of a selection; big jersey numbers; a strip with the
   latest plays (tap to correct); team fouls with 次からFT at four; undo is prominent and away from the periods.

## Limits
More than 12 opponents make the simple rows low; the list scrolls below 32px per row. On screens up to 780px high
the FT keys are shown only while free throws are pending.
