import type { OrderDraft, OutPoint, PayClient, ReclaimConditions, ReclaimPath } from '../pay';
import type { Language } from '../mode';
import type { PageData } from './usePageData';

export type OrderInput = {
  client: PayClient;
  draft: OrderDraft;
  outPoint: OutPoint;
  artwork?: { src: string; edition: string; zh: string; en: string };
  simulation?: {
    next: () => void;
    restart: () => void;
    previousRequest?: () => void;
    currentReceipt?: () => void;
    event?: 'stall' | 'resume';
  };
};
export type CheckoutProps = OrderInput & { data: PageData; lang: Language; onInspect?: () => void };
export type Panel = 'details' | 'checks' | 'pay' | 'zoom' | 'guide' | 'risks';
export type Action = 'pay' | 'lockOrder' | 'deliver' | 'reclaim';
export function canStartPayment(data: PageData, acknowledged: boolean) {
  return (
    acknowledged &&
    !!data.instruction &&
    data.order?.state === 'live' &&
    !data.payment &&
    data.prePayment?.canPay === true
  );
}
export function openPath(conditions: ReclaimConditions | null): ReclaimPath | undefined {
  return (['wait', 'stall', 'fallback'] as const).find((path) => conditions?.[path].met);
}
export function btc(sats: number) {
  const digits = String(sats).padStart(9, '0');
  const rest = digits.slice(-8).replace(/0+$/, '');
  return digits.slice(0, -8) + (rest ? '.' + rest : '') + ' BTC';
}
export function date(seconds: number) {
  return new Date(seconds * 1000).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
}
export function describe({ data, draft, lang, artwork }: CheckoutProps) {
  const order = data.order ?? draft;
  const goods = order.goods;
  const bill = goods.kind === 'paymentRequest';
  const title = bill ? goods.memo : artwork ? (lang === 'en' ? artwork.en : artwork.zh) : goods.name;
  const terms = order.terms;
  const price = btc(terms.amountSats);
  const done = data.order?.state === 'delivered';
  const back = data.order?.state === 'reclaimed';
  const late = data.payment?.phase === 'minedAfterDeadline';
  const expired = (data.prePayment?.facts.blocksBeforeDeadline ?? 0) < 0;
  const reclaim = openPath(data.reclaim);
  return { order, bill, title, terms, price, done, back, late, expired, reclaim };
}
