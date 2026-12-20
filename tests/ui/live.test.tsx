import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../../src/App';
import { db, createGame } from '../../src/db/db';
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
});
