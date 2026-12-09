export type Bid = 'a' | 'b' | 'cancel';
type Competition = { pending: Bid[]; winner?: Bid; settled: boolean };
type Event = { submit: Bid } | { confirm: Bid } | 'prove';
export const initial = (): Competition => ({ pending: [], settled: false });
export function advance(s: Competition, event: Event): Competition {
  if (event === 'prove') return s.winner ? { ...s, settled: true } : s;
  if (s.winner) return s;
  if ('submit' in event)
    return s.pending.includes(event.submit) ? s : { ...s, pending: [...s.pending, event.submit] };
  return s.pending.includes(event.confirm) ? { ...s, winner: event.confirm } : s;
}
