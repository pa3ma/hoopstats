# Foul Types & FT Linking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** PF にファウル種類・被ファウル選手・バスケットカウントを持たせ、フリースローを与えたファウルに紐付け、入力画面を色分け等で直感的にする。

**Architecture:** 既存 `GameEvent` に任意フィールドを追加し、集計は `computeBoxScore` に新カウンタを足す。LiveInput に「ファウル種類パネル」「＋1 ボタン」「FT 待ち状態」を追加。CSS は `src/ui/styles.css` の live セクションを改修。

**Tech Stack:** 既存（Vite 6, React 18, TS strict, Dexie, Vitest, Playwright 1.63.0）

**Spec:** `docs/superpowers/specs/2026-12-20-foul-types-design.md`（初版 `2026-12-20-basketball-stats-design.md` を前提）

## Global Constraints

- 既存データ互換：`foulType` 省略 = `'personal'`、`linkedFoulId` 省略 = 紐付けなし。BackupFile version は 1 のまま
- 種類を選ばずに閉じたらパーソナルで記録（入力手数を増やさない）
- FT 本数の自動判定・ボーナス判定はしない
- LINE 用画像（src/share/*）は変更しない
- プレーボタン最小 64px、15人×2 が 1180×820 に収まることを維持
- UI 文言は日本語、コード・コメント・コミットは英語。コミット末尾：
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` と `Claude-Session: https://claude.ai/code/session_01WosZAEQREU1DjwvTGY6U9b`

## Review Focus

1. **旧データ（foulType なし）を含む試合**：PF は personal として数え、表示・バックアップ読込が壊れない（→ Task 1）
2. **＋1 の後に何もしない／別の選手を選ぶ**：FT 待ちが解除され、以降の FT に誤って linkedFoulId が付かない（→ Task 2）
3. **紐付け元ファウルを削除・取り消し**：linkedFoulId が存在しない ID を指しても集計が落ちず、ftFoulsGiven はファウルのみで判定（→ Task 1, 2）
4. **ファウルパネルを開いたまま別操作**：パネルは閉じ、何も記録されない（→ Task 2）
5. **＋1 表示中に取り消しを押す**：＋1 ボタンが消える（直前の得点が消えたため）（→ Task 2）

---

### Task 1: ドメインと保存（型・集計・バックアップ）

**Files:** Modify `src/domain/types.ts`, `src/domain/stats.ts`, `src/db/db.ts`, `src/db/backup.ts`; Test `tests/domain/stats.test.ts`, `tests/db/db.test.ts`, `tests/db/backup.test.ts`

**Interfaces:**
- Produces（types.ts）:
```ts
export type FoulType = 'personal'|'shooting'|'technical'|'unsportsmanlike'|'disqualifying';
export const FOUL_TYPES: readonly FoulType[];
export const FOUL_TYPE_LABELS: Record<FoulType, string>; // パーソナル, シューティング, テクニカル, アンスポ, 失格
// GameEvent に追加:
foulType?: FoulType; fouledPlayerId?: string; andOne?: boolean; linkedFoulId?: string;
// StatLine に追加（null にならない number）:
techFouls: number; unsportsmanlikeFouls: number; disqualifyingFouls: number; ftFoulsGiven: number;
```
- Produces（db.ts）:
```ts
export async function recordEvent(gameId, side, playerId, type,
  extra?: Pick<GameEvent,'foulType'|'fouledPlayerId'|'andOne'|'linkedFoulId'>): Promise<GameEvent>
// updateEvent の patch に foulType / fouledPlayerId を許可
```
- 集計ルール: `ftFoulsGiven` = その選手の PF のうち `foulType==='shooting'` または、同試合のいずれかの FT イベントの `linkedFoulId` がその PF の id であるものの数。テクニカル/アンスポ/失格も PF 合計（pf）に含める。

- [ ] **Step 1: テスト**（stats）`foul type counters default personal`（foulType 無し PF → pf 1, techFouls 0, ftFoulsGiven 0）、`counts technical unsportsmanlike disqualifying`、`ftFoulsGiven counts shooting and linked fouls once`（shooting PF に FT 2本紐付け → 1）、`dangling linkedFoulId is ignored`。（db）`recordEvent stores extra fields`、`updateEvent changes foulType`。（backup）`accepts events with valid foul fields`、`rejects invalid foulType`（BackupFormatError）、`accepts legacy events without foul fields`
- [ ] **Step 2:** `npx vitest run tests/domain tests/db` → FAIL
- [ ] **Step 3:** 実装（totals / teamRow も同じ規則で合算）
- [ ] **Step 4:** PASS、`npm test`、`npm run build`
- [ ] **Step 5:** Commit `feat: foul types and free-throw links in domain`

---

### Task 2: 試合中の入力（ファウルパネル・＋1・FT 待ち・プレー一覧）

**Files:** Modify `src/ui/screens/LiveInput.tsx`, `src/ui/components/EventList.tsx`; Create `src/ui/components/FoulPanel.tsx`; Test `tests/ui/live.test.tsx`

**Interfaces:**
- Consumes: Task 1 の `recordEvent(…, extra)`, `FOUL_TYPES`, `FOUL_TYPE_LABELS`, `updateEvent`
- Produces: `FoulPanel({ opponents: GamePlayer[]; onSelect(type: FoulType, fouledPlayerId?: string): void; onClose(): void })`

挙動（スペック「入力」）:
- 選手選択中に PF → FoulPanel 表示。種類ボタン5つ＋「閉じる」。閉じる（または背景タップ）→ personal で記録。shooting を押すと相手側選手一覧（＋「指定しない」）を出し、選んだら記録
- personal/technical/unsportsmanlike/disqualifying は押した時点で記録
- shooting 記録後：FT 待ち `{ side: 被ファウル側, playerId: fouledPlayerId ?? null, foulId }` を作る。playerId があればその選手を選択状態にする
- 2P○/3P○ 記録後 4 秒間 `＋1（カウント）` ボタン表示。押すと相手側 TEAM_PLAYER_ID で PF（`foulType:'shooting', andOne:true, fouledPlayerId:得点者`）を記録し、FT 待ち（得点者、選択状態）を作る
- FT 待ち中は上部にバナー `FT待ち: #7 田中`（選手不明なら `FT待ち`）と × ボタン。FT○/FT× に `ft-pending` クラス。FT 待ち中の FT 記録には `linkedFoulId` を付け、待ちは継続
- FT 待ち解除：×、FT 待ち対象と異なる選手の選択、別の得点・ファウル記録、取り消し
- 取り消しで ＋1 ボタンも消す
- EventList：PF 行に種類 `<select>`（FOUL_TYPE_LABELS）を追加し updateEvent。andOne の行はラベルに `（カウント）`

- [ ] **Step 1: テスト**
  - `PF opens panel and closing records personal`
  - `technical from panel records foulType technical`
  - `shooting with fouled player creates FT pending and links next FT`：away #4 を選んで shooting、被ファウル home #7 → バナー `FT待ち: #7 田中`、FT○ 2回 → 2件とも linkedFoulId = そのファウル id
  - `and-one records away TEAM shooting foul and links FT`：#7 2P○ → ＋1 → FT○ → away TEAM PF andOne true、FT の linkedFoulId 一致
  - `selecting another player clears FT pending`（Review Focus 2）
  - `undo hides and-one button`（Review Focus 5、fake timers 可）
  - `event list changes foul type`
- [ ] **Step 2:** FAIL → **Step 3:** 実装 → **Step 4:** PASS、`npm test`、`npm run build`
- [ ] **Step 5:** Commit `feat: foul panel, and-one and FT pending in live input`

---

### Task 3: 表示（選手バッジ・結果画面の FT与 列）

**Files:** Modify `src/ui/screens/LiveInput.tsx`, `src/ui/screens/GameResult.tsx`; Test `tests/ui/live.test.tsx`, `tests/ui/result.test.tsx`

**Interfaces:** Consumes Task 1 の StatLine 新フィールド

- 選手ボタン：`foul-warn` クラス条件 = `pf >= 5 || techFouls + unsportsmanlikeFouls >= 2 || disqualifyingFouls >= 1`。印 `T`×techFouls、`U`×unsportsmanlikeFouls、`D`（失格あり）を小バッジで表示（クラス `foul-badge`）
- GameResult 個人表：PF の右に `FT与` 列（ftFoulsGiven、チーム・合計行も）

- [ ] **Step 1: テスト** `two technicals mark player warn with T badges`、`disqualifying marks warn`、`result shows FT与 column`
- [ ] **Step 2:** FAIL → **Step 3:** 実装 → **Step 4:** PASS
- [ ] **Step 5:** Commit `feat: foul badges and FT-given column`

---

### Task 4: 入力画面の CSS と E2E 確認

**Files:** Modify `src/ui/styles.css`, 必要なら `src/ui/screens/LiveInput.tsx`（クラス付与のみ）, `e2e/flow.spec.ts`

- プレーボタンにカテゴリクラス：`play-score`（2P/3P/FT 緑）、`play-reb`（青）、`play-def`（AST/STL/BLK 紫）、`play-to`（灰）、`play-foul`（橙）。成功（○）は塗り、失敗（×）は枠線のみ（`play-miss`）
- 選手未選択時はプレーボタン `opacity: .45`。選択中の選手は太枠＋`transform: scale(1.05)`
- `:active` で `transform: translateY(2px)` と影の縮小
- 自チーム列と相手列の背景色を分ける。FT 待ちバナーは目立つ色、`ft-pending` はパルスアニメーション（`prefers-reduced-motion` で停止）
- E2E：既存 2 テストが通ること＋15人テストでスクリーンショット `test-results/live-15.png` を更新。and-one を 1 回入れる操作を flow に追加

- [ ] **Step 1:** CSS 実装
- [ ] **Step 2:** `npm test`、`npm run build`、`npm run e2e` → PASS
- [ ] **Step 3:** `test-results/live-15.png` を目視（色分け、収まり、FT 待ちバナー）
- [ ] **Step 4:** Commit `style: color-coded live input`
