import type { State, Artwork, Method, Order } from '../Merchant';
import { translate, type Language } from '../mode';
const paths: Record<Method, string[]> = {
  B1: ['lock', 'pay', 'delivery', 'done'],
  B2: ['fund', 'lock', 'delivery', 'receipt', 'done'],
  B3: ['lock', 'pay', 'delivery', 'done'],
  B4: ['lock', 'pay', 'delivery', 'done'],
};
function piece(i: number, round: number, seed = i * 73): Artwork {
  const name = 'Ridge ' + String(i).padStart(2, '0'),
    id = 'demo-' + i;
  const hue = [18, 179, 253, 80, 351, 206, 36, 157, 268, 13, 214, 151][(i - 1) % 12]!;
  const x = 43 + (seed % 155),
    y = 43 + (seed % 52);
  const img = btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><defs><linearGradient x2="0" y2="1" id="s"><stop stop-color="hsl(' +
      hue +
      ',54%,47%)"/><stop offset="1" stop-color="hsl(' +
      (hue + 20) +
      ',90%,76%)"/></linearGradient></defs><path fill="url(#s)" d="M0 0H240V240H0Z"/><circle fill="#fff0bc" cx="' +
      x +
      '" cy="' +
      y +
      '" r="' +
      (25 + (seed % 17)) +
      '"/><path fill="#2c3d61" d="M0 149 ' +
      (33 + (seed % 70)) +
      ' 82 130 149 185 102 240 145V240H0Z"/><path fill="#111e39" d="M0 179 91 ' +
      (126 + (seed % 30)) +
      ' 180 179 240 148V240H0Z"/><text x="17" y="217" fill="#fff4d0" font-family="monospace" font-size="16">RIDGE / ' +
      String(i).padStart(2, '0') +
      '</text></svg>',
  );
  return { id, name, img, hash: id + '-mint', index: 0, capacityCkb: 1000, offers: quotes(i, round) };
}
function quotes(i: number, round: number) {
  const bids = (method: Method) =>
    ['payer', 'payer2'].map((buyer, n) => ({
      id: buyer,
      buyer,
      price: (method === 'B2' ? 1000 : 600) + ((i * 3 + n * 7 + round * 2) % 6) * 10,
    }));
  return { B1: bids('B1'), B2: bids('B2'), B3: bids('B3'), B4: bids('B4') };
}
export function practice(): State {
  return {
    round: 1,
    at: 0,
    height: 0,
    ckbHeight: 0,
    network: 'practice',
    seller: { ckb: '', bitcoin: '' },
    inventory: Array.from({ length: 12 }, (_, i) => piece(i + 1, 1)),
    orders: [],
    canMint: true,
  };
}
export function mint(s: State): State {
  return {
    ...s,
    inventory: [piece(s.inventory.length + 1, s.round, Math.floor(Math.random() * 65536)), ...s.inventory],
  };
}
export function accept(s: State, asset: string, method: Method, buyer: string): State {
  const offer = s.inventory.find((a) => a.id === asset)?.offers[method].find((q) => q.buyer === buyer);
  if (!offer || s.orders.some((o) => o.asset === asset)) throw Error('Unavailable bid');
  const order: Order = {
    number: s.orders.length + 1,
    method,
    buyer,
    asset,
    price: offer.price,
    status: 'queued',
    txs: {},
  };
  return { ...s, orders: [...s.orders, order] };
}
export function runAll(s: State) {
  let state = s;
  while (state.inventory.length - state.orders.length < 4) state = mint(state);
  const free = state.inventory.filter((a) => !state.orders.some((o) => o.asset === a.id));
  (['B1', 'B2', 'B3', 'B4'] as const).forEach((m, i) => {
    state = accept(state, free[i]!.id, m, i % 2 ? 'payer2' : 'payer');
  });
  return state;
}
export function advance(s: State): State {
  if (!s.orders.some((o) => o.status !== 'done')) return s;
  const orders = s.orders.map((o) => {
    if (o.status === 'done') return o;
    const flow = paths[o.method];
    const status = flow[flow.indexOf(o.status) + 1]!;
    const txs = status === 'done' ? o.txs : { ...o.txs, [status]: 'demo-' + o.number + '-' + status };
    return { ...o, status, txs };
  });
  if (orders.some((o) => o.status !== 'done')) return { ...s, orders };
  const round = s.round + 1;
  let next = {
    ...s,
    round,
    orders,
    inventory: s.inventory.map((a, i) => ({ ...a, offers: quotes(i + 1, round) })),
  };
  if (next.inventory.length === orders.length)
    next = { ...next, inventory: [piece(next.inventory.length + 1, round), ...next.inventory] };
  return next;
}
export function receipt(s: State, id: string, lang: Language) {
  const t = translate(lang);
  const mint = s.inventory.find((a) => a.hash === id);
  if (mint)
    return [
      t('铸造', 'Mint') + ' · ' + mint.name,
      'CKB',
      t('卖家可用容量', 'Seller capacity'),
      mint.name + ' · ' + mint.capacityCkb + ' CKB',
    ];
  const o = s.orders.find((a) => Object.values(a.txs).includes(id));
  if (!o) return [];
  const item = s.inventory.find((a) => a.id === o.asset)!;
  const who = o.buyer === 'payer' ? 'Milo' : 'Luna',
    amount = o.price + ' sat',
    seller = t('卖家', 'Seller');
  const recipient = t('收货地址', 'recipient'),
    asset = item.name + ' · ' + item.capacityCkb + ' CKB';
  const lock = {
    B1: t('订单指定收件人', 'Fixed recipient'),
    B2: 'HTLC',
    B3: t('等待买家指定收件人', 'Buyer authorization pending'),
    B4: t('公开挂单', 'Public listing'),
  }[o.method];
  const key = Object.keys(o.txs).find((k) => o.txs[k] === id);
  if (key === 'lock') return [t('锁单', 'Lock'), 'CKB', seller + ' · ' + asset, lock + ' · ' + asset];
  if (key === 'fund') return [t('锁款', 'Fund'), 'Bitcoin', who + ' · ' + amount, 'HTLC · ' + amount];
  if (key === 'receipt')
    return [
      t('领取 BTC', 'Claim BTC'),
      'Bitcoin',
      'HTLC · ' + amount,
      seller + ' · ' + (o.price - 250) + ' sat ' + t('（扣除 250 sat 手续费）', '(250 sat fee)'),
    ];
  if (key === 'delivery')
    return [t('交货', 'Deliver'), 'CKB', lock + ' · ' + asset, who + ' · ' + recipient + ' · ' + asset];
  return [
    t('付款', 'Payment'),
    'Bitcoin',
    who + ' · ' + amount + (o.method === 'B4' ? t(' + 卖家预签输入', ' + seller presigned input') : ''),
    seller +
      ' + ' +
      amount +
      (o.method === 'B3' ? t(' · 买家签名指定收件人', ' · buyer-authorized recipient') : ''),
  ];
}
