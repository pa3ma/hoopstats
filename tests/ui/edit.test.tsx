import { beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../../src/App';
import { db, createGame, recordEvent } from '../../src/db/db';
import type { Game } from '../../src/domain/types';

let game: Game;
async function setup() {
  game = await createGame({ tournamentId: null, date: '2026-12-20', opponentName: 'Rivals',
    home: [{ id: 'h7', number: '7', name: '田中' }, { id: 'h8', number: '8', name: '鈴木' }],
    away: [{ id: 'a4', number: '4', name: '' }] });
  window.location.hash = `#/game/${game.id}/live`;
  render(<App />);
  await screen.findByText('試合終了');
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const btn = (name: string) => screen.getByRole('button', { name, exact: true } as never) as HTMLButtonElement;

beforeEach(async () => {
  cleanup();
  await Promise.all([db.roster.clear(), db.tournaments.clear(), db.games.clear(), db.events.clear()]);
});

describe('FT mode', () => {
  it('only FT buttons work while free throws are pending; FT終了 returns to normal', async () => {
    await setup();
    click(/^#4/); click('PF');
    const panel = await screen.findByRole('dialog', { name: 'ファウルの種類' });
    fireEvent.click(within(panel).getByRole('button', { name: 'シューティング' }));
    fireEvent.click(within(panel).getByRole('button', { name: /#7 田中/ }));
    await screen.findByText('FT待ち: #7 田中');
    expect(btn('2P○').disabled).toBe(true);
    expect(btn('OREB').disabled).toBe(true);
    expect(btn('FT○').disabled).toBe(false);
    click('FT○');
    await waitFor(async () => expect(await db.events.count()).toBe(2));
    click('FT終了');
    await waitFor(() => expect(screen.queryByText(/FT待ち/)).toBeNull());
    expect(btn('FT○').disabled).toBe(true);
    expect(btn('2P○').disabled).toBe(false);
  });
});

describe('corrections', () => {
  it('tapping a foul box lets you change its type', async () => {
    await setup();
    await recordEvent(game.id, 'home', 'h7', 'PF', { foulType: 'personal' });
    fireEvent.click(await screen.findByRole('button', { name: '#7 ファウル1を修正' }));
    const d = await screen.findByRole('dialog', { name: 'ファウルを修正' });
    fireEvent.click(within(d).getByRole('button', { name: 'テクニカル' }));
    await waitFor(async () => expect((await db.events.toArray())[0].foulType).toBe('technical'));
    expect(screen.queryByRole('dialog', { name: 'ファウルを修正' })).toBeNull();
  });

  it('a foul can be deleted from its box', async () => {
    await setup();
    await recordEvent(game.id, 'home', 'h7', 'PF');
    fireEvent.click(await screen.findByRole('button', { name: '#7 ファウル1を修正' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'ファウルを修正' })).getByRole('button', { name: '削除' }));
    await waitFor(async () => expect(await db.events.count()).toBe(0));
  });

  it('play list opens filtered to the selected player', async () => {
    await setup();
    await recordEvent(game.id, 'home', 'h7', 'FG2_MADE');
    await recordEvent(game.id, 'home', 'h8', 'FG3_MADE');
    click(/^#7 田中/);
    click('プレー一覧');
    const d = await screen.findByRole('dialog', { name: 'プレー一覧' });
    expect(within(d).getAllByTestId('event-row')).toHaveLength(1);
    fireEvent.click(within(d).getByRole('button', { name: '全員を表示' }));
    expect(within(d).getAllByTestId('event-row')).toHaveLength(2);
  });
});

describe('redo', () => {
  it('redo restores the event removed by undo', async () => {
    await setup();
    expect(btn('やり直し').disabled).toBe(true);
    click(/^#7 田中/); click('3P○');
    await screen.findByText('3 - 0');
    click('取り消し');
    await screen.findByText('0 - 0');
    click('やり直し');
    await screen.findByText('3 - 0');
    expect(await db.events.count()).toBe(1);
    await waitFor(() => expect(btn('やり直し').disabled).toBe(true));
  });

  it('a new play clears the redo history', async () => {
    await setup();
    click(/^#7 田中/); click('3P○');
    await screen.findByText('3 - 0');
    click('取り消し');
    await screen.findByText('0 - 0');
    click(/^#8 鈴木/); click('2P○');
    await screen.findByText('2 - 0');
    expect(btn('やり直し').disabled).toBe(true);
  });
});
