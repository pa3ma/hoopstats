# HoopStats（バスケ試合記録 PWA）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** iPad で1人が両チームの個人スタッツを試合中に入力し、試合後にボックススコア画像を LINE に共有できるオフライン PWA を作る。

**Architecture:** プレーはイベント列として IndexedDB（Dexie）に1タップごとに保存し、表示値はすべて純粋関数 `computeBoxScore` で毎回計算する。UI は React + ハッシュルーティング、DB 読み出しは `useLiveQuery`。画像は Canvas 2D で描いた PNG を Web Share API で共有する。

**Tech Stack:** Vite 6, React 18, TypeScript (strict), Dexie 4 + dexie-react-hooks, vite-plugin-pwa, Vitest + fake-indexeddb + @testing-library/react, Playwright（プリインストール済みの chromium、`--trace off`）

**Spec:** `docs/superpowers/specs/2026-12-20-basketball-stats-design.md`

## Global Constraints

- 端末は iPad 横向き（Playwright 検証は viewport 1180×820）。Safari のホーム画面追加で動く PWA。初回ロード後は完全オフラインで動作
- サーバー・アカウント・外部 API なし。データは IndexedDB のみ
- 入力スタッツは11種類（2P/3P/FT の成否、OREB, DREB, AST, STL, BLK, TO, PF）
- PER は計算しない。タイマー機能は作らない
- 未記録は `null` で表し、表示は全角ではなく「−」（U+2212）
- 4クォーター制、延長は必要なだけ追加（period 5 = OT1, 6 = OT2 …）
- 自チームは1チーム固定。平均は大会ごと（大会なしは「大会なし」として集計）
- 選手名簿は試合作成時に試合へスナップショットする（後から名簿を編集・削除しても過去の試合表示は変わらない）
- UI 文言は日本語。コード・識別子・コミットメッセージは英語
- ソースコード中のコメントは英語

## Review Focus

1. **試合中のリロード・アプリ終了**：iPad Safari はバックグラウンドでページを破棄する。再度開いたら進行中の試合・現在のピリオド・全イベントがそのまま復元されること（→ Task 4 の永続化テスト、Task 10 の E2E）
2. **相手チームが得点とファウルだけ記録された試合**：REB・AST・試投数・%・EFF が 0 や 100% ではなく「−」になること（→ Task 2 のテスト）
3. **共有がキャンセル・非対応**：ユーザーが共有シートを閉じた（AbortError）ときはエラーを出さず、`navigator.canShare({files})` 非対応時は PNG ダウンロードにフォールバックすること（→ Task 6 のテスト）
4. **不正なバックアップファイルの読み込み**：形式違い・壊れた JSON を読み込んでも既存データが一切変わらず、エラーメッセージが出ること（→ Task 5 のテスト）
5. **プレーボタンを選手未選択で押す・連打**：選手未選択なら何も記録しない。記録後は選手選択を解除し、同じ選手への誤った二重記録を防ぐ（→ Task 8 のテスト）

---

## File Structure

```
hoopstats/
  index.html, vite.config.ts, tsconfig.json, package.json, playwright.config.ts
  public/icons/icon-192.png, icon-512.png
  src/
    main.tsx, App.tsx                 # hash router
    domain/types.ts                   # all domain types
    domain/stats.ts                   # computeBoxScore, periodLabel
    domain/averages.ts                # tournamentAverages
    domain/format.ts                  # fmtNum, fmtPct, fmtMadeAtt
    db/db.ts                          # Dexie schema + repository functions
    db/backup.ts                      # exportAll / importAll
    share/layout.ts                   # pure layout model for the image
    share/render.ts                   # canvas drawing -> Blob
    share/share.ts                    # shareImage (Web Share / download)
    ui/screens/Home.tsx, Roster.tsx, GameSetup.tsx, LiveInput.tsx,
               GameResult.tsx, Averages.tsx
    ui/components/MinutesDialog.tsx, EventList.tsx
  tests/ (unit, mirrors src/)   e2e/flow.spec.ts
```

---

### Task 1: プロジェクト雛形と PWA 設定

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx`, `src/App.tsx`, `public/icons/*`, `tests/smoke.test.ts`, `.gitignore`

**Interfaces:**
- Produces: `npm test`（vitest run）、`npm run build`、`npm run preview`、`npm run e2e`（playwright test --trace off）

- [ ] **Step 1:** `git init`。`npm create vite@latest . -- --template react-ts` 相当の構成を作り、依存を追加：`dexie dexie-react-hooks`、dev: `vitest jsdom fake-indexeddb @testing-library/react vite-plugin-pwa @playwright/test`（`@playwright/test` はプリインストールの playwright と同じバージョンに合わせる）
- [ ] **Step 2:** `vite.config.ts` に `base: './'`、VitePWA（`registerType: 'autoUpdate'`、manifest: name `HoopStats`, `display: 'standalone'`, `orientation: 'landscape'`, icons 192/512、workbox `globPatterns: ['**/*.{js,css,html,png,svg}']`）。vitest は `environment: 'jsdom'`、`setupFiles: ['fake-indexeddb/auto']`
- [ ] **Step 3:** `tests/smoke.test.ts`：`expect(1).toBe(1)`。`npm test` → PASS
- [ ] **Step 4:** `npm run build` → `dist/sw.js` と `dist/manifest.webmanifest` が存在すること
- [ ] **Step 5:** Commit `chore: scaffold vite react pwa`

---

### Task 2: ドメイン型とボックススコア計算

**Files:**
- Create: `src/domain/types.ts`, `src/domain/stats.ts`, `src/domain/format.ts`
- Test: `tests/domain/stats.test.ts`, `tests/domain/format.test.ts`

**Interfaces:**
- Produces（`types.ts`）:
```ts
export type Side = 'home' | 'away';
export type EventType = 'FG2_MADE'|'FG2_MISS'|'FG3_MADE'|'FG3_MISS'|'FT_MADE'|'FT_MISS'
  |'OREB'|'DREB'|'AST'|'STL'|'BLK'|'TO'|'PF';
export const TEAM_PLAYER_ID = 'TEAM';           // "チーム/不明"
export interface RosterPlayer { id: string; name: string; number: string; archived: boolean }
export interface GamePlayer { id: string; number: string; name: string }   // snapshot; away name may be ''
export interface Tournament { id: string; name: string; createdAt: number }
export interface Game {
  id: string; tournamentId: string | null; date: string /* YYYY-MM-DD */; opponentName: string;
  home: GamePlayer[]; away: GamePlayer[];
  periodCount: number /* >=4 */; currentPeriod: number;
  minutes: Record<string, number>;   // key `${side}:${playerId}`, cumulative minutes
  status: 'live' | 'final'; createdAt: number;
}
export interface GameEvent { id: string; gameId: string; side: Side; playerId: string;
  type: EventType; period: number; createdAt: number }
export interface StatLine {
  fg2m: number; fg2a: number | null; fg3m: number; fg3a: number | null; ftm: number; fta: number | null;
  fgm: number; fga: number | null;
  oreb: number | null; dreb: number | null; reb: number | null; ast: number | null;
  stl: number | null; blk: number | null; to: number | null; pf: number;
  pts: number; min: number | null;
  fgPct: number | null; fg3Pct: number | null; ftPct: number | null;   // 0..1
  eff: number | null; astTo: number | null; dd: boolean; td: boolean;
}
export interface PlayerLine { player: GamePlayer; stats: StatLine }
export interface TeamBox { players: PlayerLine[]; teamRow: StatLine; totals: StatLine }
export interface BoxScore { home: TeamBox; away: TeamBox;
  periodScores: { home: number[]; away: number[] }; final: { home: number; away: number } }
```
- Produces（`stats.ts`）: `computeBoxScore(game: Game, events: GameEvent[]): BoxScore`、`periodLabel(period: number): string`
- Produces（`format.ts`）: `fmtNum(v: number|null): string`、`fmtPct(v: number|null): string`（`0.5 → "50.0"`）、`fmtMadeAtt(m: number, a: number|null): string`（`"3-7"` / a が null なら `"3-−"`）

**計算ルール（スペック 5.3・6.1 より）:**
- 未記録判定はチーム（side）単位：その試合でその side の誰についても該当種類のイベントが1件も無ければ、その side の当該項目は全員 `null`。**home は常に記録済み扱い**（0 は 0）
- 依存関係：`fg2a` は FG2_MISS が未記録なら null（成功数は常に数える）。`fga` は fg2a か fg3a が null なら null。`reb` は oreb か dreb が null なら null。% は分母 null または 0 なら null。`eff` は依存項目のどれかが null なら null。`astTo` は ast/to が null または to=0 なら null
- `pts`、`pf` は必須項目なので null にならない
- DD/TD：PTS/REB/AST/STL/BLK のうち null でなく 10 以上の数が 2 以上で dd、3 以上で td（td のとき dd も true）
- `min`：`game.minutes[`${side}:${id}`]` が無ければ null
- `teamRow` は `playerId === TEAM_PLAYER_ID` のイベント。`totals` は選手＋teamRow の合計（null 規則は同じ、min は null）
- `periodScores` は長さ `game.periodCount`
- `periodLabel(1..4) = 'Q1'..'Q4'`、`periodLabel(5) = 'OT1'`

- [ ] **Step 1: 失敗するテストを書く**（`tests/domain/stats.test.ts`、`makeGame`/`ev` ヘルパーを用意）
  - `computes points and percentages for home player`：FG2_MADE×2, FG2_MISS×1, FG3_MADE×1, FT_MADE×1, FT_MISS×1 → `pts 8, fg2a 3, fga 4, fgPct 0.75, ftPct 0.5`
  - `away categories never recorded are null, not zero`：away にFG2_MADE と PF だけ → away 選手 `pts 2, pf 1, reb null, ast null, fg2a null, fgPct null, eff null`、home 選手で何も無い人は `reb 0, ast 0`
  - `away category recorded for one player is zero for teammates`：away 選手Aに DREB 1件 → 選手B の `dreb 0`、`oreb null`、`reb null`
  - `eff formula`：home `pts 10, reb 5, ast 3, stl 1, blk 1, fg miss 4, ft miss 1, to 2` → `eff 13`
  - `double double and triple double`：pts 12, reb 10 → dd true td false；+ast 10 → td true
  - `team row and totals include TEAM events`：TEAM に FG3_MADE → `teamRow.pts 3`、`totals.pts` に加算、`final.home` に加算
  - `period scores including overtime`：periodCount 5、period 5 に FT_MADE → `periodScores.home[4] === 1`
  - `minutes null when not entered`、`astTo null when to is 0`
  - `periodLabel(4)==='Q4'`、`periodLabel(6)==='OT2'`
  - format: `fmtNum(null)==='−'`、`fmtPct(0.5)==='50.0'`、`fmtPct(null)==='−'`、`fmtMadeAtt(3,null)==='3-−'`
- [ ] **Step 2:** `npx vitest run tests/domain` → FAIL（未定義）
- [ ] **Step 3:** `types.ts`, `stats.ts`, `format.ts` を実装
- [ ] **Step 4:** `npx vitest run tests/domain` → PASS
- [ ] **Step 5:** Commit `feat: box score computation`

---

### Task 3: 大会別平均

**Files:**
- Create: `src/domain/averages.ts`
- Test: `tests/domain/averages.test.ts`

**Interfaces:**
- Consumes: `computeBoxScore`、型（Task 2）
- Produces:
```ts
export interface AverageRow { playerId: string; number: string; name: string;
  gp: number; ppg: number; rpg: number; apg: number }
export function tournamentAverages(games: Game[], events: GameEvent[]): AverageRow[]
```
  - 呼び出し側が対象大会の試合だけを渡す。home 選手のみ。`gp` は「その選手のイベントが1件以上ある、または minutes に値がある試合」の数。gp=0 の選手は含めない。背番号（数値として）昇順。名前・背番号は最新の試合のスナップショットを使う

- [ ] **Step 1: テスト**
  - `averages over games played only`：2試合、選手Aは両方で 10 点・20 点、選手Bは1試合目のみ 4 点 → A `gp 2, ppg 15`、B `gp 1, ppg 4`
  - `minutes alone counts as played`：イベント無しで minutes 5 → gp 1, ppg 0
  - `player without events or minutes excluded`
- [ ] **Step 2:** FAIL を確認 → **Step 3:** 実装 → **Step 4:** PASS
- [ ] **Step 5:** Commit `feat: tournament averages`

---

### Task 4: IndexedDB リポジトリ

**Files:**
- Create: `src/db/db.ts`
- Test: `tests/db/db.test.ts`

**Interfaces:**
- Consumes: 型（Task 2）
- Produces（`db.ts`）:
```ts
export const db: Dexie & { roster: Table<RosterPlayer,string>; tournaments: Table<Tournament,string>;
  games: Table<Game,string>; events: Table<GameEvent,string> };
// schema v1: roster 'id', tournaments 'id,createdAt', games 'id,tournamentId,createdAt', events 'id,gameId,[gameId+createdAt]'
export function newId(): string                          // crypto.randomUUID()
export async function addRosterPlayer(name: string, number: string): Promise<RosterPlayer>
export async function updateRosterPlayer(p: RosterPlayer): Promise<void>
export async function createTournament(name: string): Promise<Tournament>
export async function createGame(input: { tournamentId: string|null; date: string; opponentName: string;
  home: GamePlayer[]; away: GamePlayer[] }): Promise<Game>     // periodCount 4, currentPeriod 1, status 'live'
export async function recordEvent(gameId: string, side: Side, playerId: string, type: EventType): Promise<GameEvent>  // period = game.currentPeriod
export async function undoLastEvent(gameId: string): Promise<GameEvent | undefined>
export async function deleteEvent(id: string): Promise<void>
export async function updateEvent(id: string, patch: Partial<Pick<GameEvent,'side'|'playerId'|'type'|'period'>>): Promise<void>
export async function setPeriod(gameId: string, period: number): Promise<void>   // period > periodCount なら periodCount = period（延長追加）
export async function setMinutes(gameId: string, key: string, minutes: number | null): Promise<void>  // null で削除
export async function addAwayPlayer(gameId: string, number: string, name?: string): Promise<GamePlayer>
export async function finishGame(gameId: string): Promise<void>
export async function getGameEvents(gameId: string): Promise<GameEvent[]>  // createdAt 昇順
```
  - `minutes` の妥当性：0 以上の整数、上限 `40 + 5 * (periodCount - 4)`。範囲外は `RangeError` を投げる
  - 各関数は単一トランザクションで即時保存（Review Focus 1）

- [ ] **Step 1: テスト**（各テスト前に `db.delete(); db.open()`）
  - `recordEvent uses current period and persists`：setPeriod 2 → recordEvent → 新しい Dexie インスタンスで読み直しても period 2 のイベントがある
  - `undoLastEvent removes only the newest event`
  - `setPeriod 5 extends periodCount for overtime`
  - `setMinutes rejects out of range`：periodCount 4 で 41 → RangeError、40 は OK、null で key が消える
  - `game keeps roster snapshot after roster edit`：createGame 後に updateRosterPlayer で名前変更 → game.home の名前は変わらない
- [ ] **Step 2:** FAIL → **Step 3:** 実装 → **Step 4:** PASS
- [ ] **Step 5:** Commit `feat: indexeddb repository`

---

### Task 5: バックアップの書き出し・読み込み

**Files:**
- Create: `src/db/backup.ts`
- Test: `tests/db/backup.test.ts`

**Interfaces:**
- Consumes: `db`（Task 4）
- Produces:
```ts
export interface BackupFile { app: 'hoopstats'; version: 1; exportedAt: string;
  roster: RosterPlayer[]; tournaments: Tournament[]; games: Game[]; events: GameEvent[] }
export async function exportAll(): Promise<BackupFile>
export function backupFileName(d: Date): string            // 'hoopstats-backup-YYYYMMDD-HHmm.json'
export async function importAll(json: string): Promise<{ games: number }>  // 全置換
export class BackupFormatError extends Error {}
```
  - 読み込みは「検証 → 全テーブル clear → bulkAdd」を1トランザクションで行う。検証失敗は `BackupFormatError`、DB は無変更

- [ ] **Step 1: テスト**
  - `round trip restores all tables`
  - `invalid json leaves data untouched`：`'{bad'` → BackupFormatError、既存の試合数は変わらない
  - `wrong app or version rejected`：`{"app":"other"}` → BackupFormatError
- [ ] **Step 2:** FAIL → **Step 3:** 実装 → **Step 4:** PASS
- [ ] **Step 5:** Commit `feat: backup export and import`

---

### Task 6: 共有画像（レイアウト・描画・共有）

**Files:**
- Create: `src/share/layout.ts`, `src/share/render.ts`, `src/share/share.ts`
- Test: `tests/share/layout.test.ts`, `tests/share/share.test.ts`

**Interfaces:**
- Consumes: `BoxScore`, `periodLabel`, `fmt*`（Task 2）
- Produces:
```ts
// layout.ts
export const IMAGE_COLUMNS = ['#','名前','MIN','PTS','FG','3P','FT','OR','DR','REB','AST','STL','BLK','TO','PF','EFF'] as const;
export interface ImageSection { title: string; rows: string[][] /* 各行 IMAGE_COLUMNS と同じ長さ */ }
export interface ImageLayout { header: { date: string; homeName: string; awayName: string; score: string };
  periodHeader: string[]; periodRows: string[][]; sections: ImageSection[] }
export function buildImageLayout(game: Game, box: BoxScore, homeName: string): ImageLayout
export function splitForImages(layout: ImageLayout): ImageLayout[]   // 総行数 > 22 なら自チーム / 相手の2枚に分ける
// render.ts
export async function renderLayoutToPng(layout: ImageLayout): Promise<Blob>   // 幅 1200px、本文 28px 以上
// share.ts
export async function shareImages(files: File[]): Promise<'shared'|'cancelled'|'downloaded'>
```
  - sections の順：自チーム（選手行＋「チーム」行＋「合計」行）、相手チーム（同様）。名前は全角 8 文字を超えたら `…` で切る
  - FG/3P/FT 列は `fmtMadeAtt`、その他は `fmtNum`
  - `shareImages`：`navigator.canShare?.({files})` が true なら `navigator.share({files})`、`AbortError` は `'cancelled'`。非対応なら `<a download>` で各ファイルをダウンロードし `'downloaded'`
  - homeName はアプリ設定の自チーム名（Task 7 で `localStorage['hoopstats.teamName']`、未設定は「自チーム」）

- [ ] **Step 1: テスト**
  - `layout shows dash for unrecorded away stats`：away が得点とファウルのみ → away 選手行の REB 列 `'−'`、FG 列 `'1-−'`
  - `period header includes overtime`：periodCount 5 → `['', 'Q1','Q2','Q3','Q4','OT1','計']`
  - `long names truncated`
  - `split into two images when rows exceed 22`：両チーム 12 人ずつ → 2枚、それぞれ section 1つ（header と period 表は両方に載る）
  - `shareImages returns cancelled on AbortError`、`falls back to download when canShare missing`（navigator をモック）
- [ ] **Step 2:** FAIL → **Step 3:** 実装（render は `OffscreenCanvas` ではなく `document.createElement('canvas')` + `toBlob`。iPad Safari 互換のため）→ **Step 4:** PASS
- [ ] **Step 5:** Commit `feat: box score image and sharing`
- 描画結果の目視確認は Task 10 で行う（jsdom に canvas は無い）

---

### Task 7: 名簿・大会・試合準備・ホーム画面

**Files:**
- Create: `src/App.tsx`（ハッシュルート：`#/`, `#/roster`, `#/setup`, `#/game/:id/live`, `#/game/:id/result`, `#/averages`）, `src/ui/screens/Home.tsx`, `Roster.tsx`, `GameSetup.tsx`
- Test: `tests/ui/setup.test.tsx`

**Interfaces:**
- Consumes: Task 4 のリポジトリ関数、Task 5 の `exportAll/importAll/backupFileName`
- Produces: `navigate(path: string): void`（`src/App.tsx` から export）

画面の内容（スペック 7 章）:
- Home：「新しい試合」「名簿」「大会別平均」「バックアップを保存」「バックアップを読み込む」、自チーム名の設定、大会ごと（＋「大会なし」）にまとめた試合一覧（日付・相手・スコア・進行中バッジ）。進行中の試合はタップで入力画面へ、終了した試合は結果画面へ
- Roster：名前と背番号の追加・編集・アーカイブ
- GameSetup：大会の選択／新規作成／大会なし、日付（既定は今日）、相手チーム名、出場する自チーム選手のチェック（既定は全員）、相手の背番号を入力して追加（名前は任意）。「試合開始」で `createGame` → 入力画面へ

- [ ] **Step 1: テスト**（@testing-library/react）
  - `setup creates game with checked players and away numbers`：名簿2人のうち1人チェック、相手 #7 #11 を追加 → 開始 → DB の game.home 長さ 1、away 長さ 2、location.hash が `#/game/<id>/live`
  - `cannot start without opponent name or home players`：開始ボタンが disabled
- [ ] **Step 2:** FAIL → **Step 3:** 実装 → **Step 4:** PASS
- [ ] **Step 5:** Commit `feat: home, roster and game setup screens`

---

### Task 8: 試合中の入力画面

**Files:**
- Create: `src/ui/screens/LiveInput.tsx`, `src/ui/components/MinutesDialog.tsx`, `src/ui/components/EventList.tsx`
- Test: `tests/ui/live.test.tsx`

**Interfaces:**
- Consumes: `recordEvent, undoLastEvent, deleteEvent, updateEvent, setPeriod, setMinutes, addAwayPlayer, finishGame`（Task 4）、`computeBoxScore, periodLabel`（Task 2）

画面（スペック 7 章のスケッチ）:
- 上段：`periodLabel` とスコア、[取り消し] [MIN] [プレー一覧] [ピリオド切替] [試合終了]
- 中段：自チーム選手ボタン（背番号＋名前、PTS と PF を小さく表示）、「チーム」ボタン ｜ 相手選手ボタン、「不明」ボタン、「＋背番号」
- 下段：13 個のプレーボタン（2P○ 2P× 3P○ 3P× FT○ FT× OREB DREB AST STL BLK TO PF）。ボタン最小 64×64px
- ピリオド切替：Q1〜Q4、OT を順に。最後のピリオドの次は「OT を追加」
- MinutesDialog：両チームの選手ごとに数値入力（`inputmode="numeric"`）、空欄で未入力。保存で `setMinutes`、範囲外は入力欄の下にエラー表示
- EventList：現ピリオドから新しい順。各行に削除と、種類・選手の変更
- 直前の記録をトーストで 1.5 秒表示（例：「#7 田中 3P○」）
- 「試合終了」で確認ダイアログ → `finishGame` → 結果画面

- [ ] **Step 1: テスト**
  - `records event after selecting player then action and clears selection`：#7 → 3P○ → DB に FG3_MADE 1件、続けて 3P○ を押しても件数は 1 のまま（Review Focus 5）
  - `action without selected player records nothing`
  - `undo removes last event and updates score`
  - `period switch to OT adds period`：Q4 で「OT を追加」→ ラベル OT1、game.periodCount 5
  - `minutes dialog rejects 41 in regulation`：エラー表示、DB に保存されない
  - `event list delete updates score`
- [ ] **Step 2:** FAIL → **Step 3:** 実装 → **Step 4:** PASS
- [ ] **Step 5:** Commit `feat: live input screen`

---

### Task 9: 結果画面と大会別平均画面

**Files:**
- Create: `src/ui/screens/GameResult.tsx`, `src/ui/screens/Averages.tsx`
- Test: `tests/ui/result.test.tsx`

**Interfaces:**
- Consumes: `computeBoxScore, fmt*`（Task 2）、`tournamentAverages`（Task 3）、`buildImageLayout, splitForImages, renderLayoutToPng, shareImages`（Task 6）、`EventList`（Task 8）

- GameResult：ピリオド別得点表、両チームのボックススコア（画像の列に加えて FG%・3P%・FT%・AST/TO・DD/TD バッジ）、[画像で共有] [プレーを修正]（EventList と MinutesDialog を開く）[入力に戻す]（status を live に戻す）
- 画像で共有：`splitForImages` の各レイアウトを PNG にし、`hoopstats-YYYYMMDD-<相手名>-1.png` の File として `shareImages` に渡す。結果が `'downloaded'` なら「画像を保存しました」と表示
- Averages：大会のセレクト（「大会なし」を含む）、表（#・名前・試合数・PPG・RPG・APG、小数1桁）

- [ ] **Step 1: テスト**
  - `result shows dash for unrecorded away rebounds`
  - `share button passes png files to shareImages`（render と share をモックし、File 名と件数を検証）
  - `averages lists tournament players with one decimal`：ppg 15 → `'15.0'`
- [ ] **Step 2:** FAIL → **Step 3:** 実装 → **Step 4:** PASS
- [ ] **Step 5:** Commit `feat: result and averages screens`

---

### Task 10: E2E（iPad 横向き）と画像の目視確認

**Files:**
- Create: `playwright.config.ts`（viewport 1180×820, `hasTouch: true`, webServer `npm run build && npm run preview -- --port 4173`）、`e2e/flow.spec.ts`

- [ ] **Step 1:** `e2e/flow.spec.ts`：
  - 名簿に3人登録 → 試合作成（相手 #4 #9）→ 各種プレーを入力 → **ページをリロードしてスコアとピリオドが同じことを確認**（Review Focus 1）→ Q2〜Q4 → OT 追加 → MIN 入力 → 試合終了 → 結果画面の最終スコアが入力どおり
  - 共有ボタン押下（chromium は files 共有非対応 → ダウンロード）→ ダウンロードされた PNG を `test-results/box-*.png` に保存
  - `context.setOffline(true)` でリロードしてもホーム画面が表示される（service worker）
- [ ] **Step 2:** `npm run e2e` → PASS
- [ ] **Step 3:** 保存した PNG を目で確認：文字が欠けていない、「−」表示、OT 列あり、1200px 幅で本文が読める大きさ
- [ ] **Step 4:** Commit `test: e2e flow on ipad viewport`

---

### Task 11: 配信準備と使い方

**Files:**
- Create: `README.md`（日本語：iPad でホーム画面に追加する手順、バックアップの勧め、LINE への共有手順）、`.github/workflows/pages.yml`（main への push で build → GitHub Pages へ deploy）

- [ ] **Step 1:** `npm run build` が通り、`dist/` を `npx serve dist` などで開いて動くことを確認
- [ ] **Step 2:** Commit `docs: readme and pages workflow`
- [ ] **Step 3:** GitHub リポジトリの作成と push、Pages の有効化は**ユーザーの承認を得てから**行う（公開を伴うため）
