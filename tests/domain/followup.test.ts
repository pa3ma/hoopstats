import { describe, expect, it } from 'vitest';
import { followUp } from '../../src/domain/court';
import type { EventType, GameEvent, Side } from '../../src/domain/types';

let t = 0;
const ev = (side: Side, playerId: string, type: EventType, period = 1): GameEvent =>
  ({ id: `e${++t}`, gameId: 'g', side, playerId, type, period, createdAt: t });

describe('followUp', () => {
  it('made shot offers assists to teammates only, and the and-one', () => {
    const shot = ev('home', 'h1', 'FG2_MADE');
    expect(followUp([shot], 1)).toEqual({ eventId: shot.id, offer: { home: 'AST' }, exceptId: 'h1', andOne: { side: 'home', playerId: 'h1' } });
  });
  it('the and-one stays available after the assist', () => {
    const f = followUp([ev('away', 'a1', 'FG3_MADE'), ev('away', 'a2', 'AST')], 1);
    expect(f).toMatchObject({ offer: {}, andOne: { side: 'away', playerId: 'a1' } });
  });
  it('miss offers offensive rebounds to the shooting side and defensive ones to the other, also after a block', () => {
    const miss = ev('away', 'a1', 'FG3_MISS');
    expect(followUp([miss], 1)).toMatchObject({ offer: { away: 'OREB', home: 'DREB' }, andOne: null });
    expect(followUp([ev('home', 'h2', 'BLK'), miss].reverse(), 1)).toMatchObject({ offer: { away: 'OREB', home: 'DREB' } });
  });
  it('turnover offers a steal to the other side', () => {
    expect(followUp([ev('home', 'h1', 'TO')], 1)).toMatchObject({ offer: { away: 'STL' } });
  });
  it('nothing after other plays, in another period or without events', () => {
    expect(followUp([ev('home', 'h1', 'FG2_MISS'), ev('home', 'h1', 'OREB')], 1)).toBeNull();
    expect(followUp([ev('home', 'h1', 'FG2_MADE', 1)], 2)).toBeNull();
    expect(followUp([], 1)).toBeNull();
  });
  it('uses the latest event whatever the array order', () => {
    const a = ev('home', 'h1', 'FG2_MISS'); const b = ev('home', 'h2', 'OREB');
    expect(followUp([b, a], 1)).toBeNull();
  });
});
