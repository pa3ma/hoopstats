import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../../src/App';
import { db, createGame, createTournament, recordEvent } from '../../src/db/db';
import type { Game } from '../../src/domain/types';

vi.mock('../../src/share/render', () => ({
  renderLayoutToPng: vi.fn(async () => new Blob(['x'], { type: 'image/png' })),
}));
vi.mock('../../src/share/share', () => ({
  shareImages: vi.fn(async () => 'downloaded'),
}));
import { shareImages } from '../../src/share/share';

let game: Game;

async function mkGame(tournamentId: string | null = null) {
  return createGame({
    tournamentId, date: '2026-12-20', opponentName: 'Rivals',
    home: [{ id: 'h7', number: '7', name: '田中' }],
    away: [{ id: 'a1', number: '11', name: '' }],
  });
}

beforeEach(async () => {
  cleanup();
  localStorage.clear();
  vi.mocked(shareImages).mockClear();
  await Promise.all([db.roster.clear(), db.tournaments.clear(), db.games.clear(), db.events.clear()]);
});
afterEach(() => vi.restoreAllMocks());

async function openResult() {
  game = await mkGame();
  await recordEvent(game.id, 'away', 'a1', 'FG2_MADE');
  window.location.hash = `#/game/${game.id}/result`;
  render(<App />);
  await screen.findByText('画像で共有');
}

describe('GameResult', () => {
  it('result shows dash for unrecorded away rebounds', async () => {
    await openResult();
    expect(screen.getByRole('heading', { name: '2026-12-20 自チーム vs Rivals' })).toBeTruthy();
    const awayTable = screen.getAllByRole('table')[2];
    const row = within(awayTable).getByText('合計').closest('tr')!;
    const cells = within(row).getAllByRole('cell').map(c => c.textContent);
    // columns: '', label, MIN, PTS, FG, FG%, 3P, 3P%, FT, FT%, OR, DR, REB
    expect(cells[3]).toBe('2');
    expect(cells[12]).toBe('\u2212');
  });

  it('tapping a player row highlights it', async () => {
    await openResult();
    const row = within(screen.getAllByRole('table')[1]).getByText('田中').closest('tr')!;
    fireEvent.click(row);
    expect(row.getAttribute('aria-selected')).toBe('true');
    fireEvent.click(row);
    expect(row.getAttribute('aria-selected')).toBe('false');
  });

  it('share button passes png files to shareImages', async () => {
    await openResult();
    fireEvent.click(screen.getByRole('button', { name: '画像で共有' }));
    await waitFor(() => expect(shareImages).toHaveBeenCalledTimes(1));
    const files = vi.mocked(shareImages).mock.calls[0][0];
    expect(files.map(f => f.name)).toEqual(['バスタッツ-20261220-Rivals-1.png']);
    expect(files[0].type).toBe('image/png');
    expect(await screen.findByText('画像を保存しました')).toBeTruthy();
  });

  it('copies the home rows for the season sheet', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await openResult();
    fireEvent.click(screen.getByRole('button', { name: '集計シート用にコピー' }));
    expect(await screen.findByText(/コピーしました/)).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith('2026-12-20\tRivals\t7\t田中\t' + '\t0'.repeat(12));
  });

  it('shows not-found message with a home link for an unknown game', async () => {
    window.location.hash = '#/game/nope/result';
    render(<App />);
    expect(await screen.findByText('この試合は見つかりません')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'ホーム' })).toBeTruthy();
  });

  it('sanitizes the opponent name in share file names', async () => {
    game = await createGame({
      tournamentId: null, date: '2026-12-20', opponentName: 'A/B  C:D*?',
      home: [{ id: 'h7', number: '7', name: '田中' }], away: [],
    });
    window.location.hash = `#/game/${game.id}/result`;
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: '画像で共有' }));
    await waitFor(() => expect(shareImages).toHaveBeenCalledTimes(1));
    expect(vi.mocked(shareImages).mock.calls[0][0][0].name).toBe('バスタッツ-20261220-A_B_C_D_-1.png');
  });

  it('moving an event to another period updates period scores', async () => {
    game = await mkGame();
    await recordEvent(game.id, 'home', 'h7', 'FG2_MADE');
    window.location.hash = `#/game/${game.id}/result`;
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'プレーを修正' }));
    const row = await screen.findByTestId('event-row');
    // Filter defaults to the current period (Q1); move the event to Q3.
    fireEvent.change(within(row).getByLabelText('ピリオドを変更'), { target: { value: '3' } });
    await waitFor(async () => expect((await db.events.toArray())[0].period).toBe(3));
    const scores = screen.getAllByRole('table')[0];
    const homeRow = within(scores).getByText('自チーム').closest('tr')!;
    await waitFor(() =>
      expect(within(homeRow).getAllByRole('cell').map(c => c.textContent)).toEqual(['自チーム', '0', '0', '2', '0', '2']));
  });

  it('reopen sets game live and navigates to live input', async () => {
    await openResult();
    fireEvent.click(screen.getByRole('button', { name: '入力に戻す' }));
    await waitFor(async () => expect((await db.games.get(game.id))!.status).toBe('live'));
    await waitFor(() => expect(window.location.hash).toBe(`#/game/${game.id}/live`));
  });
});

describe('Averages', () => {
  it('averages lists tournament players with one decimal', async () => {
    const t = await createTournament('夏季大会');
    const g = await mkGame(t.id);
    for (let i = 0; i < 5; i++) await recordEvent(g.id, 'home', 'h7', 'FG3_MADE');
    window.location.hash = '#/averages';
    render(<App />);
    expect(await screen.findByText('15.0')).toBeTruthy();
    expect(screen.getByText('田中')).toBeTruthy();
  });

  it('shows empty message when no records', async () => {
    window.location.hash = '#/averages';
    render(<App />);
    expect(await screen.findByText('記録がありません')).toBeTruthy();
  });
});
