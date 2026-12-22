import { beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../../src/App';
import { db, createGame, recordEvent } from '../../src/db/db';
import type { Game } from '../../src/domain/types';

let game: Game;
const home = [1, 2, 3, 4, 5, 6].map(n => ({ id: `h${n}`, number: String(n), name: `選手${n}` }));
async function setup() {
  game = await createGame({ tournamentId: null, date: '2026-12-22', opponentName: 'Rivals',
    home, away: [{ id: 'a9', number: '9', name: '' }] });
  window.location.hash = `#/game/${game.id}/live`;
  render(<App />);
  await screen.findByText('試合終了');
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const court = (side = '自チーム') => within(screen.getByRole('group', { name: `${side}コート` }));
const tap = (n: number) => fireEvent.click(court().getByRole('button', { name: new RegExp(`^#${n} 選手`) }));
const events = async () => (await db.events.toArray()).sort((a, b) => a.createdAt - b.createdAt);
async function shootingFoul() {
  fireEvent.click(court('相手').getByRole('button', { name: /^#9(?! ファウル)/ })); click('PF');
  const d = within(await screen.findByRole('dialog', { name: 'ファウルの種類' }));
  fireEvent.click(d.getByRole('button', { name: 'シューティング' }));
  fireEvent.click(d.getByRole('button', { name: /#1 選手1/ }));
  await screen.findByText('0/3');
}

beforeEach(async () => {
  cleanup();
  await Promise.all([db.roster.clear(), db.tournaments.clear(), db.games.clear(), db.events.clear()]);
});

describe('free throws survive interruptions', () => {
  it('undoing a free throw keeps waiting; redo counts it again', async () => {
    await setup(); await shootingFoul();
    click('FT○'); await screen.findByText('1/3');
    click('取り消し'); await screen.findByText('0/3');
    click('やり直し'); await screen.findByText('1/3');
    click('FT×'); await screen.findByText('2/3');
  });

  it('reload keeps the count and shooter', async () => {
    await setup(); await shootingFoul();
    click('FT○'); await screen.findByText('1/3');
    cleanup(); render(<App />);
    await screen.findByText('1/3');
    click('FT○'); await screen.findByText('2/3');
  });

  it('before the first throw another teammate can become the shooter; an opponent tap is ignored', async () => {
    await setup(); await shootingFoul();
    fireEvent.click(court('相手').getByRole('button', { name: /^#9(?! ファウル)/ }));
    expect(screen.getByText('FT待ち: #1 選手1')).toBeTruthy();
    tap(2); await screen.findByText('FT待ち: #2 選手2');
    click('FT○'); await screen.findByText('1/3');
    tap(3);
    await new Promise(r => setTimeout(r, 50));
    expect(screen.getByText('FT待ち: #2 選手2')).toBeTruthy();
    expect((await events())[1]).toMatchObject({ playerId: 'h2', type: 'FT_MADE' });
  });

  it('correcting a personal foul to shooting starts free throws in the period of the foul', async () => {
    await setup();
    await recordEvent(game.id, 'away', 'a9', 'PF', { foulType: 'personal' });
    click('Q2');
    fireEvent.click(await screen.findByRole('button', { name: '#9 ファウル1を修正' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'シューティング' }));
    await screen.findByText('0/3');
    tap(1); await screen.findByText('FT待ち: #1 選手1');
    click('FT○'); await screen.findByText('1/3');
    expect((await events())[1]).toMatchObject({ type: 'FT_MADE', period: 1 });
  });

  it('undo right after FT終了 reopens the free throws', async () => {
    await setup(); await shootingFoul();
    click('FT○'); await screen.findByText('1/3');
    click('FT終了'); await waitFor(() => expect(screen.queryByText(/FT待ち/)).toBeNull());
    click('取り消し'); await screen.findByText('1/3');
  });
});

describe('undo reverts the last operation', () => {
  it('a substitution is undone without losing the previous score, and can be redone', async () => {
    await setup();
    tap(1); click('2P○'); await screen.findByText('2 - 0');
    click(/^#6 選手6/); tap(2);
    await waitFor(() => expect(court().queryByRole('button', { name: /^#2 / })).toBeNull());
    cleanup(); render(<App />); // history survives a reload
    await screen.findByText('2 - 0');
    click('取り消し');
    await waitFor(() => expect(court().getByRole('button', { name: /^#2 / })).toBeTruthy());
    expect(await db.events.count()).toBe(1);
    click('やり直し');
    await waitFor(() => expect(court().getByRole('button', { name: /^#6 / })).toBeTruthy());
  });

  it('a deleted foul, a corrected foul and a timeout are undone', async () => {
    await setup();
    await recordEvent(game.id, 'home', 'h1', 'FG3_MADE');
    await recordEvent(game.id, 'home', 'h1', 'PF', { foulType: 'technical', ftDone: true });
    const box = async () => fireEvent.click(await screen.findByRole('button', { name: '#1 ファウル1を修正' }));
    await box(); fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'パーソナル' }));
    await screen.findByLabelText('#1 ファウル P');
    await box(); fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '削除' }));
    await waitFor(async () => expect(await db.events.count()).toBe(1));
    click('自チーム 前半 タイムアウト1');
    await waitFor(async () => expect((await db.games.get(game.id))!.timeouts?.home[0]).toBe(1));
    click('取り消し');
    await waitFor(async () => expect((await db.games.get(game.id))!.timeouts?.home[0] ?? 0).toBe(0));
    click('取り消し'); await screen.findByLabelText('#1 ファウル P');
    click('取り消し'); await screen.findByLabelText('#1 ファウル T');
    expect(await db.events.count()).toBe(2);
  });
});

describe('foul bookkeeping', () => {
  it('+1 credits the foul to the chosen opponent; cancelling records nothing', async () => {
    await setup();
    tap(1); click('2P○');
    fireEvent.click(await screen.findByRole('button', { name: '＋1（カウント）' }));
    let d = within(await screen.findByRole('dialog', { name: 'ファウルした選手' }));
    fireEvent.click(d.getByRole('button', { name: 'やめる' }));
    expect(await db.events.count()).toBe(1);
    fireEvent.click(await screen.findByRole('button', { name: '＋1（カウント）' }));
    d = within(await screen.findByRole('dialog', { name: 'ファウルした選手' }));
    fireEvent.click(d.getByRole('button', { name: '#9' }));
    await screen.findByText('0/1');
    expect((await events())[1]).toMatchObject({ side: 'away', playerId: 'a9', andOne: true, fouledPlayerId: 'h1' });
  });

  it('an offensive foul awards no free throws even in the bonus', async () => {
    await setup();
    for (let i = 0; i < 4; i++) await recordEvent(game.id, 'home', 'h1', 'PF', { foulType: 'personal', ftMax: 0 });
    await screen.findByLabelText('#1 ファウル P P P P');
    tap(2); click('PF');
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'ファウルの種類' })).getByRole('button', { name: 'オフェンス（FTなし）' }));
    await screen.findByLabelText('#2 ファウル P');
    expect(screen.queryByText(/FT待ち/)).toBeNull();
    expect((await events())[4]).toMatchObject({ foulType: 'personal', ftMax: 0 });
  });

  it('a player with five fouls is marked as out, on court and on the bench', async () => {
    await setup();
    for (const p of ['h1', 'h6']) for (let i = 0; i < 5; i++) await recordEvent(game.id, 'home', p, 'PF', { ftMax: 0 });
    await waitFor(() => expect(court().getByRole('button', { name: /^#1 選手1/ }).textContent).toContain('退場'));
    const b6 = within(screen.getByRole('group', { name: '自チームベンチ' })).getByRole('button', { name: /^#6/ });
    await waitFor(() => expect(b6.textContent).toContain('退場'));
    expect(court().getByRole('button', { name: /^#2 選手2/ }).textContent).not.toContain('退場');
  });

  it('deleting a foul also deletes its free throws; one undo restores all', async () => {
    await setup(); await shootingFoul();
    click('FT○'); await screen.findByText('1/3');
    click('FT○'); await screen.findByText('2/3');
    click('#9 ファウル1を修正');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '削除（FT 2本も消えます）' }));
    await waitFor(async () => expect(await db.events.count()).toBe(0));
    click('取り消し'); await screen.findByText('2/3');
    expect(await db.events.count()).toBe(3);
  });
});
