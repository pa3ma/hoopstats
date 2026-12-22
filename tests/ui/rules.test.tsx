import { beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { otherFoul } from './helpers';
import App from '../../src/App';
import { db, createGame, recordEvent, setPeriod } from '../../src/db/db';
import type { Game } from '../../src/domain/types';

let game: Game;
async function setup(period = 1) {
  game = await createGame({ tournamentId: null, date: '2026-12-20', opponentName: 'Rivals',
    home: [{ id: 'h7', number: '7', name: '田中' }], away: [{ id: 'a4', number: '4', name: '' }] });
  if (period > 1) await setPeriod(game.id, period);
  window.location.hash = `#/game/${game.id}/live`;
  render(<App />);
  await screen.findByText('試合終了');
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const ftBtn = () => screen.getByRole('button', { name: 'FT○' }) as HTMLButtonElement;
async function foul(type: string, shooter?: RegExp) {
  fireEvent.click(within(screen.getByRole('group', { name: '相手コート' })).getByRole('button', { name: /^#4 (?!ファウル)/ }));
  if (type === 'テクニカル') await otherFoul(type); else click(type);
  if (shooter) { await screen.findByText('FT待ち'); click(shooter); }
}

beforeEach(async () => {
  cleanup();
  await Promise.all([db.roster.clear(), db.tournaments.clear(), db.games.clear(), db.events.clear()]);
});

describe('free throw rules', () => {
  it('FT buttons are disabled without a pending foul', async () => {
    await setup();
    click(/^#7 田中/);
    expect(ftBtn().disabled).toBe(true);
  });

  it('shooting foul ends FT pending after 3 free throws', async () => {
    await setup();
    await foul('ファウル シュート3本', /^#7 田中/);
    await screen.findByText('FT待ち: #7 田中'); await screen.findByText('0/3');
    for (let i = 1; i <= 3; i++) {
      click('FT○');
      await waitFor(async () => expect(await db.events.count()).toBe(i + 1));
    }
    await waitFor(() => expect(screen.queryByText(/FT待ち/)).toBeNull());
    expect(ftBtn().disabled).toBe(true);
  });

  it('re-tapping the pending shooter keeps it selected', async () => {
    await setup();
    await foul('ファウル シュート3本', /^#7 田中/);
    await screen.findByText('0/3');
    for (let i = 1; i <= 2; i++) {
      click(/^#7 田中/); click('FT○');
      await waitFor(async () => expect(await db.events.count()).toBe(i + 1));
    }
  });

  it('technical awards one free throw to any opponent', async () => {
    await setup();
    await foul('テクニカル');
    await screen.findByText('FT待ち'); await screen.findByText('0/1');
    click(/^#7 田中/); click('FT×');
    await waitFor(async () => expect(await db.events.count()).toBe(2));
    await waitFor(() => expect(screen.queryByText(/FT待ち/)).toBeNull());
  });

  it('personal foul gives 2 FT only from the 5th team foul of the period', async () => {
    await setup();
    for (let i = 0; i < 4; i++) await recordEvent(game.id, 'away', 'a4', 'PF', { foulType: 'personal' });
    await waitFor(async () => expect(await db.events.count()).toBe(4));
    await foul('ファウル 通常');
    expect(await screen.findByText('0/2')).toBeTruthy();
  });

  it('personal foul below the bonus gives no free throws', async () => {
    await setup();
    await foul('ファウル 通常');
    await waitFor(async () => expect(await db.events.count()).toBe(1));
    expect(screen.queryByText(/FT待ち/)).toBeNull();
  });
});

describe('timeouts by half', () => {
  it('second-half boxes are disabled in Q1/Q2', async () => {
    await setup(2);
    const b = screen.getByRole('button', { name: '自チーム 後半 タイムアウト1' }) as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect((screen.getByRole('button', { name: '自チーム 前半 タイムアウト1' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('unused first-half boxes are struck out in Q3', async () => {
    await setup(3);
    const b = screen.getByRole('button', { name: '自チーム 前半 タイムアウト1' }) as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(b.className).toContain('struck');
    expect((screen.getByRole('button', { name: '自チーム 後半 タイムアウト1' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('live shooting percentages', () => {
  it('court player shows 2P and 3P made/attempts and %', async () => {
    await setup();
    await recordEvent(game.id, 'home', 'h7', 'FG2_MADE');
    await recordEvent(game.id, 'home', 'h7', 'FG2_MISS');
    await recordEvent(game.id, 'home', 'h7', 'FG3_MISS');
    expect(await screen.findByText('2P 1/2 50%')).toBeTruthy();
    expect(await screen.findByText('3P 0/1 0%')).toBeTruthy();
  });
});
