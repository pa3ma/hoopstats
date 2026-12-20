import { beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../../src/App';
import { db, createGame, recordEvent } from '../../src/db/db';
import type { Game } from '../../src/domain/types';

let game: Game;
const home = [1, 2, 3, 4, 5, 6].map(n => ({ id: `h${n}`, number: String(n), name: `選手${n}` }));

async function setup() {
  game = await createGame({ tournamentId: null, date: '2026-12-20', opponentName: 'Rivals',
    home, away: [{ id: 'a4', number: '4', name: '' }] });
  window.location.hash = `#/game/${game.id}/live`;
  render(<App />);
  await screen.findByText('試合終了');
}
const bench = () => screen.getByRole('group', { name: '自チームベンチ' });
const court = () => screen.getByRole('group', { name: '自チームコート' });

beforeEach(async () => {
  cleanup();
  await Promise.all([db.roster.clear(), db.tournaments.clear(), db.games.clear(), db.events.clear()]);
});

describe('court and bench', () => {
  it('sixth player sits on the bench and cannot take plays', async () => {
    await setup();
    expect(within(court()).queryByRole('button', { name: /^#6 / })).toBeNull();
    fireEvent.click(within(bench()).getByRole('button', { name: /^#6 / }));
    fireEvent.click(screen.getByRole('button', { name: '2P○' }));
    await new Promise(r => setTimeout(r, 50));
    expect(await db.events.count()).toBe(0);
    expect(screen.getByText('交代: #6 選手6 → ?')).toBeTruthy();
  });

  it('bench then court tap swaps players', async () => {
    await setup();
    fireEvent.click(within(bench()).getByRole('button', { name: /^#6 / }));
    fireEvent.click(within(court()).getByRole('button', { name: /^#2 / }));
    await waitFor(async () => expect((await db.games.get(game.id))!.onCourt?.home).toEqual(['h1', 'h6', 'h3', 'h4', 'h5']));
    expect(await within(court()).findByRole('button', { name: /^#6 / })).toBeTruthy();
    expect(within(bench()).getByRole('button', { name: /^#2 / })).toBeTruthy();
    expect(screen.queryByText(/^交代:/)).toBeNull();
  });

  it('tapping the same bench player cancels; court tap then selects normally', async () => {
    await setup();
    const b6 = within(bench()).getByRole('button', { name: /^#6 / });
    fireEvent.click(b6);
    fireEvent.click(b6);
    expect(screen.queryByText(/^交代:/)).toBeNull();
    fireEvent.click(within(court()).getByRole('button', { name: /^#1 / }));
    fireEvent.click(screen.getByRole('button', { name: '2P○' }));
    await waitFor(async () => expect(await db.events.count()).toBe(1));
  });

  it('foul boxes show score-sheet marks; bench shows count only', async () => {
    await setup();
    const s = await recordEvent(game.id, 'home', 'h1', 'PF', { foulType: 'shooting' });
    await recordEvent(game.id, 'away', 'a4', 'FT_MADE', { linkedFoulId: s.id });
    await recordEvent(game.id, 'away', 'a4', 'FT_MISS', { linkedFoulId: s.id });
    await recordEvent(game.id, 'home', 'h1', 'PF', { foulType: 'technical' });
    await recordEvent(game.id, 'home', 'h6', 'PF');
    expect(await screen.findByLabelText('#1 ファウル P2 T')).toBeTruthy();
    await waitFor(() => expect(within(bench()).getByRole('button', { name: /^#6 / }).textContent).toBe('#6 選手6 ①'));
  });

  it('timeout boxes toggle', async () => {
    await setup();
    const box = screen.getByRole('button', { name: '自チーム 前半 タイムアウト1' });
    fireEvent.click(box);
    await waitFor(async () => expect((await db.games.get(game.id))!.timeouts?.home[0]).toBe(1));
    await waitFor(() => expect(box.getAttribute('aria-pressed')).toBe('true'));
    fireEvent.click(box);
    await waitFor(async () => expect((await db.games.get(game.id))!.timeouts?.home[0]).toBe(0));
  });

  it('period table shows points per period', async () => {
    await setup();
    await recordEvent(game.id, 'home', 'h1', 'FG3_MADE');
    const table = await screen.findByRole('table', { name: 'クォーター別得点' });
    await waitFor(() => expect(within(table).getAllByRole('cell').map(c => c.textContent).slice(0, 2)).toEqual(['3', '0']));
  });

  it('shooting foul on a bench player does not preselect the hidden player', async () => {
    await setup();
    fireEvent.click(within(screen.getByRole('group', { name: '相手コート' })).getByRole('button', { name: /^#4/ }));
    fireEvent.click(screen.getByRole('button', { name: 'PF' }));
    const panel = await screen.findByRole('dialog', { name: 'ファウルの種類' });
    fireEvent.click(within(panel).getByRole('button', { name: 'シューティング' }));
    fireEvent.click(within(panel).getByRole('button', { name: /#6 選手6/ }));
    await screen.findByText('FT待ち: #6 選手6');
    fireEvent.click(screen.getByRole('button', { name: 'FT○' }));
    await new Promise(r => setTimeout(r, 50));
    expect(await db.events.count()).toBe(1);
  });

  it('subbing out the pending shooter moves FT pending to the substitute', async () => {
    await setup();
    fireEvent.click(within(screen.getByRole('group', { name: '相手コート' })).getByRole('button', { name: /^#4/ }));
    fireEvent.click(screen.getByRole('button', { name: 'PF' }));
    const panel = await screen.findByRole('dialog', { name: 'ファウルの種類' });
    fireEvent.click(within(panel).getByRole('button', { name: 'シューティング' }));
    fireEvent.click(within(panel).getByRole('button', { name: /#1 選手1/ }));
    await screen.findByText('FT待ち: #1 選手1');
    fireEvent.click(within(bench()).getByRole('button', { name: /^#6 / }));
    fireEvent.click(within(court()).getByRole('button', { name: /^#1 / }));
    await screen.findByText('FT待ち: #6 選手6');
    fireEvent.click(await within(court()).findByRole('button', { name: /^#6 / }));
    fireEvent.click(screen.getByRole('button', { name: 'FT○' }));
    await waitFor(async () => expect(await db.events.count()).toBe(2));
    const evs = (await db.events.toArray()).sort((a, b) => a.createdAt - b.createdAt);
    expect(evs[1]).toMatchObject({ playerId: 'h6', linkedFoulId: evs[0].id });
  });
});
