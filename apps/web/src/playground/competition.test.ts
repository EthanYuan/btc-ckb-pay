import { expect, it } from 'vitest';
import { advance, initial, type Bid } from './competition';
for (const winner of ['a', 'b', 'cancel'] as Bid[]) {
  it('O-12 O-14 only a confirmed ' + winner + ' can resolve the listing', () => {
    let s = initial();
    expect(advance(s, { confirm: winner })).toEqual(s);
    expect(advance(s, 'prove')).toEqual(s);
    for (const bid of ['a', 'b', 'cancel'] as Bid[]) s = advance(s, { submit: bid });
    expect(s.pending).toEqual(['a', 'b', 'cancel']);
    expect(advance(s, { submit: 'a' })).toEqual(s);
    expect(advance(s, 'prove')).toEqual(s);
    s = advance(s, { confirm: winner });
    expect(s.winner).toBe(winner);
    expect(s.settled).toBe(false);
    expect(advance(s, { confirm: winner === 'a' ? 'b' : 'a' })).toEqual(s);
    expect(advance(s, { submit: 'a' })).toEqual(s);
    expect(advance(s, 'prove')).toEqual({ ...s, settled: true });
    expect(advance(advance(s, 'prove'), { confirm: 'b' })).toEqual({ ...s, settled: true });
  });
}
