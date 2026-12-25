import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../../src/App';
import { db, addRosterPlayer, createGame } from '../../src/db/db';

async function resetDb() {
  await Promise.all([db.roster.clear(), db.tournaments.clear(), db.games.clear(), db.events.clear()]);
}

beforeEach(async () => {
  cleanup();
  await resetDb();
  localStorage.clear();
});

describe('GameSetup', () => {
  it('setup creates game with checked players and away numbers', async () => {
    await addRosterPlayer('Taro', '4');
    await addRosterPlayer('Jiro', '5');
    window.location.hash = '#/setup';
    render(<App />);

    fireEvent.change(await screen.findByLabelText('相手チーム名'), { target: { value: 'Rivals' } });
    const jiro = await screen.findByLabelText(/Jiro/);
    fireEvent.click(jiro); // uncheck Jiro
    const num = screen.getByLabelText('相手の背番号');
    fireEvent.change(num, { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: '追加' }));
    fireEvent.change(screen.getByLabelText('相手の背番号'), { target: { value: '11' } });
    fireEvent.click(screen.getByRole('button', { name: '追加' }));

    // duplicate away number is rejected
    fireEvent.change(screen.getByLabelText('相手の背番号'), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: '追加' }));
    expect(screen.getByText('その背番号はすでに追加されています')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '試合開始' }));
    await waitFor(async () => expect(await db.games.count()).toBe(1));
    const g = (await db.games.toArray())[0];
    expect(g.home).toHaveLength(1);
    expect(g.home[0].name).toBe('Taro');
    expect(g.away).toHaveLength(2);
    expect(g.tournamentId).toBeNull();
    await waitFor(() => expect(window.location.hash).toBe(`#/game/${g.id}/live`));
  });

  it('creates a new tournament on start', async () => {
    await addRosterPlayer('Taro', '4');
    window.location.hash = '#/setup';
    render(<App />);
    fireEvent.change(await screen.findByLabelText('相手チーム名'), { target: { value: 'Rivals' } });
    await screen.findByLabelText(/Taro/);
    fireEvent.change(screen.getByLabelText('大会'), { target: { value: '__new__' } });
    fireEvent.change(screen.getByLabelText('新しい大会名'), { target: { value: 'Winter Cup' } });
    fireEvent.click(screen.getByRole('button', { name: '試合開始' }));
    await waitFor(async () => expect(await db.games.count()).toBe(1));
    const t = await db.tournaments.toArray();
    expect(t.map(x => x.name)).toEqual(['Winter Cup']);
    expect((await db.games.toArray())[0].tournamentId).toBe(t[0].id);
  });

  it('cannot start without opponent name or home players', async () => {
    await addRosterPlayer('Taro', '4');
    window.location.hash = '#/setup';
    render(<App />);
    const start = (await screen.findByRole('button', { name: '試合開始' })) as HTMLButtonElement;
    await screen.findByLabelText(/Taro/);
    expect(start.disabled).toBe(true); // no opponent name
    fireEvent.change(screen.getByLabelText('相手チーム名'), { target: { value: 'Rivals' } });
    expect(start.disabled).toBe(false);
    fireEvent.click(screen.getByLabelText(/Taro/));
    expect(start.disabled).toBe(true); // no home players
  });
});

describe('Roster', () => {
  it('adds, edits, archives and restores players', async () => {
    window.location.hash = '#/roster';
    render(<App />);
    fireEvent.change(await screen.findByLabelText('名前'), { target: { value: 'Taro' } });
    fireEvent.change(screen.getByLabelText('背番号'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: '追加' }));
    await screen.findByText('Taro');
    expect((await db.roster.toArray())[0].number).toBe('10');

    fireEvent.click(screen.getByRole('button', { name: '編集' }));
    fireEvent.change(screen.getByLabelText('名前を編集'), { target: { value: 'Taro2' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByText('Taro2');

    fireEvent.click(screen.getByRole('button', { name: 'アーカイブ' }));
    await waitFor(async () => expect((await db.roster.toArray())[0].archived).toBe(true));
    fireEvent.click(await screen.findByText(/アーカイブ済み/));
    fireEvent.click(await screen.findByRole('button', { name: '戻す' }));
    await waitFor(async () => expect((await db.roster.toArray())[0].archived).toBe(false));
  });
});

describe('Home', () => {
  it('lists games grouped with score and live badge, and routes on tap', async () => {
    const g = await createGame({
      tournamentId: null, date: '2026-12-20', opponentName: 'Rivals',
      home: [{ id: 'h1', number: '4', name: 'Taro' }], away: [{ id: 'a1', number: '7', name: '' }],
    });
    await db.events.add({ id: 'e1', gameId: g.id, side: 'home', playerId: 'h1', type: 'FG3_MADE', period: 1, createdAt: 1 });
    window.location.hash = '#/';
    render(<App />);
    expect(await screen.findByText('vs Rivals')).toBeTruthy();
    expect(screen.getByText('3 - 0')).toBeTruthy();
    expect(screen.getByText('進行中')).toBeTruthy();
    expect(screen.getByText('大会なし')).toBeTruthy();
    fireEvent.click(screen.getByText('vs Rivals'));
    expect(window.location.hash).toBe(`#/game/${g.id}/live`);
  });

  it('tells how many games were entered after the last backup', async () => {
    const mk = () => createGame({
      tournamentId: null, date: '2026-12-20', opponentName: 'Rivals',
      home: [{ id: 'h1', number: '4', name: 'Taro' }], away: [],
    });
    await mk();
    localStorage.setItem('hoopstats.lastBackup', String(Date.now() + 1000));
    window.location.hash = '#/';
    render(<App />);
    await screen.findByText('vs Rivals');
    expect(screen.queryByText(/バックアップ（/)).toBeNull();
    cleanup();
    localStorage.setItem('hoopstats.lastBackup', '1000');
    render(<App />);
    expect(await screen.findByText(/のあとに入力した試合が1試合あります/)).toBeTruthy();
  });

  it('a cancelled share is not counted as a backup, a finished one is', async () => {
    await createGame({
      tournamentId: null, date: '2026-12-20', opponentName: 'Rivals',
      home: [{ id: 'h1', number: '4', name: 'Taro' }], away: [],
    });
    const share = vi.fn().mockRejectedValueOnce(new DOMException('', 'AbortError')).mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    try {
      window.location.hash = '#/';
      render(<App />);
      await screen.findByText(/日時がまだ記録されていません/);
      fireEvent.click(screen.getByRole('button', { name: 'バックアップを保存' }));
      await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
      await new Promise(r => setTimeout(r, 20));
      expect(localStorage.getItem('hoopstats.lastBackup')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'バックアップを保存' }));
      await waitFor(() => expect(localStorage.getItem('hoopstats.lastBackup')).not.toBeNull());
      await waitFor(() => expect(screen.queryByText(/日時がまだ記録されていません/)).toBeNull());
    } finally {
      delete (navigator as { canShare?: unknown }).canShare;
      delete (navigator as { share?: unknown }).share;
    }
  });

  it('stores team name in localStorage', async () => {
    window.location.hash = '#/';
    render(<App />);
    const input = (await screen.findByLabelText('自チーム名')) as HTMLInputElement;
    expect(input.value).toBe('');
    fireEvent.change(input, { target: { value: 'Tigers' } });
    expect(localStorage.getItem('hoopstats.teamName')).toBe('Tigers');
  });

  it('start button is disabled while the date is empty', async () => {
    await addRosterPlayer('Taro', '4');
    window.location.hash = '#/setup';
    render(<App />);
    fireEvent.change(await screen.findByLabelText('相手チーム名'), { target: { value: 'Rivals' } });
    await screen.findByLabelText(/Taro/);
    const btn = screen.getByRole('button', { name: '試合開始' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('日付'), { target: { value: '' } });
    expect(btn.disabled).toBe(true);
  });
});
