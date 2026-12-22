import { beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../../src/App';
import { db, createGame, recordEvent, setPeriod } from '../../src/db/db';
import type { Game } from '../../src/domain/types';
import { click, otherFoul, score } from './helpers';

let game: Game;
const home = [1, 2, 3, 4, 5, 6].map(n => ({ id: `h${n}`, number: String(n), name: `選手${n}` }));
const away = [10, 11, 12, 13, 14, 15, 16].map(n => ({ id: `a${n}`, number: String(n), name: '' }));
const court = (side = '自チーム') => within(screen.getByRole('group', { name: `${side}コート` }));
const events = async () => (await db.events.toArray()).sort((a, b) => a.createdAt - b.createdAt);
const count = (n: number) => waitFor(async () => expect(await db.events.count()).toBe(n));
const tap = (n: number) => fireEvent.click(court().getByRole('button', { name: new RegExp(`^#${n} 選手`) }));
const settle = () => new Promise(r => setTimeout(r, 50));

async function setup(mode: 'simple' | 'detail' | null) {
  if (mode) localStorage.setItem('hoopstats.awayInput', mode); else localStorage.removeItem('hoopstats.awayInput');
  game = await createGame({ tournamentId: null, date: '2026-12-22', opponentName: 'Rivals', home, away });
  window.location.hash = `#/game/${game.id}/live`;
  render(<App />);
  await screen.findByText('試合終了');
}

beforeEach(async () => {
  cleanup();
  await Promise.all([db.roster.clear(), db.tournaments.clear(), db.games.clear(), db.events.clear()]);
});

describe('simple opponent input', () => {
  it('is the default, lists every opponent and scores with one tap', async () => {
    await setup(null);
    expect(court('相手').getAllByRole('button', { name: /^＋2/ })).toHaveLength(8); // seven players and 不明
    click('＋3 #16'); await score(0, 3);
    click('＋2 #10'); await score(0, 5);
    expect((await events()).map(e => [e.side, e.playerId, e.type])).toEqual([['away', 'a16', 'FG3_MADE'], ['away', 'a10', 'FG2_MADE']]);
  });

  it('scores for an unknown opponent and adds a number from the same row', async () => {
    await setup('simple');
    click('＋2 不明'); await score(0, 2);
    expect((await events())[0]).toMatchObject({ side: 'away', playerId: 'TEAM', type: 'FG2_MADE' });
    expect(screen.queryByRole('group', { name: '相手ベンチ' })).toBeNull();
    expect(court('相手').getByRole('button', { name: '＋背番号' })).toBeTruthy();
  });

  it('ignores the second tap of a double tap', async () => {
    await setup('simple');
    click('＋2 #10'); click('＋2 #10');
    await count(1); await settle();
    expect(await db.events.count()).toBe(1);
  });

  it('F then a foul type records the foul; only foul buttons work meanwhile', async () => {
    await setup('simple');
    click('F #11');
    expect((screen.getByRole('button', { name: '2P○' }) as HTMLButtonElement).disabled).toBe(true);
    click('ファウル 通常'); await count(1);
    expect((await events())[0]).toMatchObject({ side: 'away', playerId: 'a11', type: 'PF', foulType: 'personal' });
    expect((screen.getByRole('button', { name: '2P○' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('any listed opponent can shoot free throws, and scoring is locked meanwhile', async () => {
    await setup('simple');
    tap(1); click('ファウル シュート2本'); await screen.findByText('0/2');
    expect((screen.getByRole('button', { name: '＋2 #10' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(court('相手').getByRole('button', { name: /^#16/ })); await screen.findByText('FT待ち: #16');
    click('FT○'); await screen.findByText('1/2');
    click('FT×'); await waitFor(() => expect(screen.queryByText(/FT待ち/)).toBeNull());
    expect((await events()).slice(1).map(e => [e.playerId, e.type])).toEqual([['a16', 'FT_MADE'], ['a16', 'FT_MISS']]);
  });

  it('switches to the detailed layout and remembers it', async () => {
    await setup('simple');
    click('くわしく');
    expect(court('相手').queryByRole('button', { name: '＋2 #10' })).toBeNull();
    expect(within(screen.getByRole('group', { name: '相手ベンチ' })).getByRole('button', { name: /^#16/ })).toBeTruthy();
    cleanup(); render(<App />);
    await screen.findByText('試合終了');
    expect(screen.getByRole('button', { name: 'くわしく' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('the and-one lists every opponent as the fouler', async () => {
    await setup('simple');
    tap(1); click('2P○');
    fireEvent.click(await screen.findByRole('button', { name: '＋1（カウント）' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'ファウルした選手' })).getByRole('button', { name: '#16' }));
    await screen.findByText('0/1');
  });
});

describe('follow-ups', () => {
  it('after a made shot one tap records the assist; undo offers it again', async () => {
    await setup('detail');
    tap(1); click('2P○');
    await screen.findByRole('button', { name: '＋AST #2 選手2' });
    expect(screen.queryByRole('button', { name: '＋AST #1 選手1' })).toBeNull();
    click('＋AST #2 選手2'); await count(2);
    expect((await events())[1]).toMatchObject({ side: 'home', playerId: 'h2', type: 'AST' });
    await waitFor(() => expect(screen.queryByRole('button', { name: /^＋AST/ })).toBeNull());
    expect(screen.getByRole('button', { name: '＋1（カウント）' })).toBeTruthy();
    click('取り消し');
    await screen.findByRole('button', { name: '＋AST #2 選手2' });
  });

  it('after a miss both sides get the right rebound button in detail mode', async () => {
    await setup('detail');
    tap(1); click('3P×');
    await screen.findByRole('button', { name: '＋OREB #1 選手1' });
    click('＋DREB #10'); await count(2);
    expect((await events())[1]).toMatchObject({ side: 'away', playerId: 'a10', type: 'DREB' });
  });

  it('never blocks the next play: a card tap selects as usual', async () => {
    await setup('detail');
    tap(1); click('2P○');
    await screen.findByRole('button', { name: '＋AST #2 選手2' });
    tap(2);
    expect(screen.queryByRole('button', { name: /^＋AST/ })).toBeNull();
    click('STL'); await count(2);
    expect((await events())[1]).toMatchObject({ playerId: 'h2', type: 'STL' });
  });

  it('× brings the foul boxes back', async () => {
    await setup('detail');
    await recordEvent(game.id, 'home', 'h2', 'PF', { ftMax: 0 });
    await screen.findByLabelText('#2 ファウル P');
    tap(1); click('2P○');
    await screen.findByRole('button', { name: '＋AST #2 選手2' });
    expect(screen.queryByRole('button', { name: '#2 ファウル1を修正' })).toBeNull();
    click('アシストなし');
    expect(screen.getByRole('button', { name: '#2 ファウル1を修正' })).toBeTruthy();
  });
});

describe('split foul buttons', () => {
  it('two-shot foul ends by itself after two throws', async () => {
    await setup('detail');
    fireEvent.click(court('相手').getByRole('button', { name: /^#10 / })); click('ファウル シュート2本');
    await screen.findByText('0/2');
    tap(3); await screen.findByText('FT待ち: #3 選手3');
    click('FT○'); await screen.findByText('1/2'); click('FT○');
    await waitFor(() => expect(screen.queryByText(/FT待ち/)).toBeNull());
    expect((await events())[0]).toMatchObject({ foulType: 'shooting', ftMax: 2 });
  });

  it('closing その他 records nothing', async () => {
    await setup('detail');
    tap(1); click('ファウル その他');
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'ファウルの種類' })).getByRole('button', { name: 'やめる' }));
    await settle();
    expect(await db.events.count()).toBe(0);
    tap(1); await otherFoul('テクニカル'); await count(1);
  });

  it('a two-shot foul can be corrected to three after both throws', async () => {
    await setup('detail');
    fireEvent.click(court('相手').getByRole('button', { name: /^#10 / })); click('ファウル シュート2本');
    await screen.findByText('0/2'); tap(3); await screen.findByText('FT待ち: #3 選手3');
    click('FT○'); await screen.findByText('1/2'); click('FT○');
    await waitFor(() => expect(screen.queryByText(/FT待ち/)).toBeNull());
    fireEvent.click(await screen.findByRole('button', { name: '#10 ファウル1を修正' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'シュート3本' }));
    await screen.findByText('2/3');
  });
});

describe('visibility', () => {
  it('shows team fouls of the period and the bonus', async () => {
    await setup('detail');
    for (let i = 0; i < 3; i++) await recordEvent(game.id, 'home', 'h1', 'PF', { ftMax: 0 });
    await screen.findByLabelText('自チーム チームファウル 3');
    expect(screen.queryByText('次からFT')).toBeNull();
    await recordEvent(game.id, 'home', 'h2', 'PF', { ftMax: 0 });
    await screen.findByText('次からFT');
    await setPeriod(game.id, 2);
    await screen.findByLabelText('自チーム チームファウル 0');
  });

  it('the latest plays are listed and open the editor for that play', async () => {
    await setup('detail');
    await recordEvent(game.id, 'home', 'h1', 'FG2_MADE');
    await recordEvent(game.id, 'away', 'a10', 'TO');
    const strip = within(await screen.findByRole('group', { name: '直前のプレー' }));
    await waitFor(() => expect(strip.getAllByRole('button').map(b => b.textContent)).toEqual(['相手 #10 TO', '#1 選手1 2P○']));
    fireEvent.click(strip.getAllByRole('button')[1]);
    const d = await screen.findByRole('dialog', { name: 'プレー一覧' });
    expect(await within(d).findAllByTestId('event-row')).toHaveLength(1);
    fireEvent.click(within(d).getByRole('button', { name: '削除' }));
    await count(1);
  });

  it('play buttons are not faded while nobody is selected', async () => {
    await setup('detail');
    expect(document.querySelector('.live-plays')!.className).not.toContain('idle');
    expect(screen.getByText('選手をタップ')).toBeTruthy();
  });
});
