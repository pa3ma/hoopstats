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
    away: [{ id: 'a4', number: '4', name: '' }],
  });
  window.location.hash = `#/game/${game.id}/live`;
  render(<App />);
  await screen.findByText('試合終了');
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const events = async () => (await db.events.toArray()).sort((a, b) => a.createdAt - b.createdAt);

beforeEach(async () => {
  cleanup();
  await Promise.all([db.roster.clear(), db.tournaments.clear(), db.games.clear(), db.events.clear()]);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('fouls in live input', () => {
  it('PF opens panel and closing records personal', async () => {
    await setup();
    click(/#7 田中/); click('PF');
    const panel = await screen.findByRole('dialog', { name: 'ファウルの種類' });
    fireEvent.click(within(panel).getByRole('button', { name: '閉じる（パーソナル）' }));
    await waitFor(async () => expect(await db.events.count()).toBe(1));
    expect((await events())[0]).toMatchObject({ type: 'PF', foulType: 'personal', playerId: 'h7' });
    expect(screen.queryByRole('dialog', { name: 'ファウルの種類' })).toBeNull();
  });

  it('backdrop tap on fouled-player step records shooting, not personal', async () => {
    await setup();
    click(/#4/); click('PF');
    const panel = await screen.findByRole('dialog', { name: 'ファウルの種類' });
    fireEvent.click(within(panel).getByRole('button', { name: 'シューティング' }));
    fireEvent.click(panel.parentElement!);
    await waitFor(async () => expect(await db.events.count()).toBe(1));
    expect((await events())[0]).toMatchObject({ type: 'PF', foulType: 'shooting' });
    expect(await screen.findByText('FT待ち')).toBeTruthy();
  });

  it('technical from panel records foulType technical', async () => {
    await setup();
    click(/#7 田中/); click('PF');
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'ファウルの種類' })).getByRole('button', { name: 'テクニカル' }));
    await waitFor(async () => expect((await events())[0]?.foulType).toBe('technical'));
  });

  it('shooting with fouled player creates FT pending and links next FT', async () => {
    await setup();
    click(/#4/); click('PF');
    const panel = await screen.findByRole('dialog', { name: 'ファウルの種類' });
    fireEvent.click(within(panel).getByRole('button', { name: 'シューティング' }));
    fireEvent.click(within(panel).getByRole('button', { name: /#7 田中/ }));
    expect(await screen.findByText('FT待ち: #7 田中')).toBeTruthy();
    click('FT○');
    await waitFor(async () => expect(await db.events.count()).toBe(2));
    click('FT○');
    await waitFor(async () => expect(await db.events.count()).toBe(3));
    const [foul, ft1, ft2] = await events();
    expect(foul).toMatchObject({ side: 'away', playerId: 'a4', foulType: 'shooting', fouledPlayerId: 'h7' });
    expect(ft1).toMatchObject({ side: 'home', playerId: 'h7', type: 'FT_MADE', linkedFoulId: foul.id });
    expect(ft2.linkedFoulId).toBe(foul.id);
  });

  it('and-one records away TEAM shooting foul and links FT', async () => {
    await setup();
    click(/#7 田中/); click('2P○');
    fireEvent.click(await screen.findByRole('button', { name: '＋1（カウント）' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'ファウルした選手' })).getByRole('button', { name: '不明' }));
    expect(await screen.findByText('FT待ち: #7 田中')).toBeTruthy();
    await waitFor(async () => expect(await db.events.count()).toBe(2));
    click('FT○');
    await waitFor(async () => expect(await db.events.count()).toBe(3));
    const [, foul, ft] = await events();
    expect(foul).toMatchObject({ side: 'away', playerId: 'TEAM', type: 'PF', foulType: 'shooting', andOne: true, fouledPlayerId: 'h7' });
    expect(ft).toMatchObject({ playerId: 'h7', type: 'FT_MADE', linkedFoulId: foul.id });
  });

  it('selecting another teammate before the first throw makes them the shooter', async () => {
    await setup();
    click(/#7 田中/); click('2P○');
    fireEvent.click(await screen.findByRole('button', { name: '＋1（カウント）' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'ファウルした選手' })).getByRole('button', { name: '不明' }));
    await screen.findByText('FT待ち: #7 田中');
    click(/#8 鈴木/);
    expect(await screen.findByText('FT待ち: #8 鈴木')).toBeTruthy();
  });

  it('undo hides and-one button', async () => {
    await setup();
    click(/#7 田中/); click('2P○');
    await screen.findByRole('button', { name: '＋1（カウント）' });
    click('取り消し');
    await waitFor(() => expect(screen.queryByRole('button', { name: '＋1（カウント）' })).toBeNull());
  });

  it('event list changes foul type', async () => {
    await setup();
    click(/#7 田中/); click('PF');
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'ファウルの種類' })).getByRole('button', { name: 'パーソナル' }));
    await waitFor(async () => expect(await db.events.count()).toBe(1));
    click('プレー一覧');
    const sel = await screen.findByRole('combobox', { name: 'ファウルの種類を変更' });
    fireEvent.change(sel, { target: { value: 'unsportsmanlike' } });
    await waitFor(async () => expect((await events())[0].foulType).toBe('unsportsmanlike'));
  });
});

describe('foul display', () => {
  it('two technicals mark foul boxes warn', async () => {
    await setup();
    for (let i = 0; i < 2; i++) {
      click(/#7 田中/); click('PF');
      fireEvent.click(within(await screen.findByRole('dialog', { name: 'ファウルの種類' })).getByRole('button', { name: 'テクニカル' }));
      await waitFor(async () => expect(await db.events.count()).toBe(i + 1));
      fireEvent.click(await screen.findByRole('button', { name: 'FT終了' }));
      await waitFor(() => expect(screen.queryByText('FT待ち')).toBeNull());
    }
    const boxes = await screen.findByLabelText('#7 ファウル T T');
    expect(boxes.className).toContain('foul-warn');
  });

  it('disqualifying marks foul boxes warn with D', async () => {
    await setup();
    click(/#8 鈴木/); click('PF');
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'ファウルの種類' })).getByRole('button', { name: '失格' }));
    const boxes = await screen.findByLabelText('#8 ファウル D');
    expect(boxes.className).toContain('foul-warn');
  });

  it('result shows FT与 column', async () => {
    game = await createGame({
      tournamentId: null, date: '2026-12-20', opponentName: 'Rivals',
      home: [{ id: 'h7', number: '7', name: '田中' }], away: [{ id: 'a4', number: '4', name: '' }],
    });
    await db.events.bulkAdd([
      { id: 'f1', gameId: game.id, side: 'home', playerId: 'h7', type: 'PF', period: 1, createdAt: 1, foulType: 'shooting' },
    ]);
    window.location.hash = `#/game/${game.id}/result`;
    render(<App />);
    const table = (await screen.findAllByRole('table'))[1];
    const headers = within(table).getAllByRole('columnheader').map(h => h.textContent);
    const col = headers.indexOf('FT与');
    expect(col).toBeGreaterThan(headers.indexOf('PF'));
    const row = within(table).getAllByRole('row')[1];
    expect(within(row).getAllByRole('cell')[col].textContent).toBe('1');
  });
});
