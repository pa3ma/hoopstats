import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../../src/App';
import * as dbmod from '../../src/db/db';
import { db, createGame, addRosterPlayer, recordEvent, setPeriod } from '../../src/db/db';
import type { Game } from '../../src/domain/types';

let game: Game;

async function setup() {
  game = await createGame({
    tournamentId: null, date: '2026-12-20', opponentName: 'Rivals',
    home: [{ id: 'h7', number: '7', name: '田中' }, { id: 'h8', number: '8', name: '鈴木' }],
    away: [{ id: 'a1', number: '11', name: '' }],
  });
  window.location.hash = `#/game/${game.id}/live`;
  render(<App />);
  await screen.findByText('試合終了');
}

beforeEach(async () => {
  cleanup();
  await Promise.all([db.roster.clear(), db.tournaments.clear(), db.games.clear(), db.events.clear()]);
});
afterEach(() => vi.restoreAllMocks());

describe('LiveInput', () => {
  it('records event after selecting player then action and clears selection', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: /#7 田中/ }));
    fireEvent.click(screen.getByRole('button', { name: '3P○' }));
    await waitFor(async () => expect(await db.events.count()).toBe(1));
    expect((await db.events.toArray())[0].type).toBe('FG3_MADE');
    expect(await screen.findByRole('status')).toHaveProperty('textContent', '#7 田中 3P○');
    fireEvent.click(screen.getByRole('button', { name: '3P○' }));
    await new Promise(r => setTimeout(r, 50));
    expect(await db.events.count()).toBe(1);
  });

  it('action without selected player records nothing', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: '2P○' }));
    await new Promise(r => setTimeout(r, 50));
    expect(await db.events.count()).toBe(0);
  });

  it('undo removes last event and updates score', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: /#7 田中/ }));
    fireEvent.click(screen.getByRole('button', { name: '3P○' }));
    await screen.findByText('3 - 0');
    fireEvent.click(screen.getByRole('button', { name: '取り消し' }));
    await screen.findByText('0 - 0');
    expect(await db.events.count()).toBe(0);
  });

  it('period switch to OT adds period', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Q4' }));
    fireEvent.click(screen.getByRole('button', { name: 'OT追加' }));
    await waitFor(async () => expect((await db.games.get(game.id))!.periodCount).toBe(5));
    expect((await db.games.get(game.id))!.currentPeriod).toBe(5);
    expect(await screen.findByRole('button', { name: 'OT1' })).toBeTruthy();
  });

  it('minutes dialog rejects 41 in regulation', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'MIN' }));
    fireEvent.change(await screen.findByLabelText(/#7 田中 出場時間/), { target: { value: '41' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(await screen.findByText('0〜40の整数で入力してください')).toBeTruthy();
    expect((await db.games.get(game.id))!.minutes).toEqual({});
  });

  it('minutes dialog saves valid values', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'MIN' }));
    fireEvent.change(await screen.findByLabelText(/#7 田中 出場時間/), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(async () => expect((await db.games.get(game.id))!.minutes).toEqual({ 'home:h7': 20 }));
  });

  it('event list delete updates score', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: /#7 田中/ }));
    fireEvent.click(screen.getByRole('button', { name: '2P○' }));
    await screen.findByText('2 - 0');
    fireEvent.click(screen.getByRole('button', { name: 'プレー一覧' }));
    const row = await screen.findByTestId('event-row');
    fireEvent.click(within(row).getByRole('button', { name: '削除' }));
    await screen.findByText('0 - 0');
    expect(await db.events.count()).toBe(0);
  });

  it('shows not-found message for unknown game', async () => {
    window.location.hash = '#/game/nope/live';
    render(<App />);
    expect(await screen.findByText('この試合は見つかりません')).toBeTruthy();
  });

  it('finish game confirms then navigates to result', async () => {
    await setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: '試合終了' }));
    await waitFor(() => expect(window.location.hash).toBe(`#/game/${game.id}/result`));
    expect((await db.games.get(game.id))!.status).toBe('final');
  });

  it('OT add does nothing when confirm is cancelled', async () => {
    const c = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'OT追加' }));
    expect(c).toHaveBeenCalledWith('OT1を追加しますか？');
    await new Promise(r => setTimeout(r, 50));
    expect((await db.games.get(game.id))!.periodCount).toBe(4);
  });

  it('OT取消 appears only for an empty last OT and removes it', async () => {
    await setup();
    expect(screen.queryByRole('button', { name: 'OT取消' })).toBeNull();
    await setPeriod(game.id, 5);
    fireEvent.click(await screen.findByRole('button', { name: 'OT取消' }));
    await waitFor(async () => expect((await db.games.get(game.id))!.periodCount).toBe(4));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'OT取消' })).toBeNull());
    await setPeriod(game.id, 5);
    await recordEvent(game.id, 'home', 'h7', 'PF');
    await screen.findByRole('button', { name: 'OT1' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'OT取消' })).toBeNull());
  });

  it('shows an error banner when recording fails', async () => {
    await setup();
    vi.spyOn(dbmod, 'recordEvent').mockRejectedValue(new Error('boom'));
    fireEvent.click(screen.getByRole('button', { name: /#7 田中/ }));
    fireEvent.click(screen.getByRole('button', { name: '2P○' }));
    expect(await screen.findByText('記録できませんでした。もう一度押してください')).toBeTruthy();
    expect(await db.events.count()).toBe(0);
  });

  it('shows a generic error banner when period change fails', async () => {
    await setup();
    vi.spyOn(dbmod, 'setPeriod').mockRejectedValue(new Error('boom'));
    fireEvent.click(screen.getByRole('button', { name: 'Q2' }));
    expect(await screen.findByText('操作に失敗しました')).toBeTruthy();
  });

  it('undo shows a toast naming the removed play', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: /#7 田中/ }));
    fireEvent.click(screen.getByRole('button', { name: '3P○' }));
    await screen.findByText('3 - 0');
    fireEvent.click(screen.getByRole('button', { name: '取り消し' }));
    expect(await screen.findByText('取り消し: #7 田中 3P○')).toBeTruthy();
  });

  it('＋選手 adds an unused roster player to the home team', async () => {
    const extra = await addRosterPlayer('佐藤', '9');
    await addRosterPlayer('山田', '10').then(p => db.roster.update(p.id, { archived: true }));
    await setup();
    await db.roster.put({ id: 'h7', number: '7', name: '田中', archived: false });
    fireEvent.click(screen.getByRole('button', { name: '＋選手' }));
    const dlg = await screen.findByRole('dialog', { name: '選手を追加' });
    expect(within(dlg).queryByText('#10 山田')).toBeNull();
    expect(within(dlg).queryByText('#7 田中')).toBeNull();
    fireEvent.click(await within(dlg).findByRole('button', { name: '#9 佐藤' }));
    await waitFor(async () =>
      expect((await db.games.get(game.id))!.home).toContainEqual({ id: extra.id, number: '9', name: '佐藤' }));
    expect(await screen.findByRole('button', { name: /#9 佐藤/ })).toBeTruthy();
  });

  it('event list can move an event to another period', async () => {
    await setup();
    await setPeriod(game.id, 2);
    fireEvent.click(await screen.findByRole('button', { name: /#7 田中/ }));
    fireEvent.click(screen.getByRole('button', { name: '2P○' }));
    await screen.findByText('2 - 0');
    fireEvent.click(screen.getByRole('button', { name: 'プレー一覧' }));
    const row = await screen.findByTestId('event-row');
    fireEvent.change(within(row).getByLabelText('ピリオドを変更'), { target: { value: '3' } });
    await waitFor(async () => expect((await db.events.toArray())[0].period).toBe(3));
  });
});
