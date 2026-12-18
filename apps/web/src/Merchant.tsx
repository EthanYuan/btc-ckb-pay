import { useEffect, useRef, useState } from 'react';
import { translate, type Language } from './mode';
import './merchant.css';

const paths = ['B1', 'B2', 'B3', 'B4'] as const;
export type Method = (typeof paths)[number];
type Bid = { buyer: string; id: string; price: number };
export type Artwork = {
  id: string;
  img: string;
  name: string;
  hash: string;
  index: number;
  capacityCkb: number;
  offers: Record<Method, Bid[]>;
};
export type Order = {
  number: number;
  method: Method;
  asset: string;
  buyer: string;
  price: number;
  status: string;
  depth?: number;
  ckbDepth?: number;
  notice?: string;
  txs: Record<string, string>;
};
export type State = {
  network: 'Testnet3' | 'practice';
  round: number;
  at: number;
  ckbHeight: number;
  height: number;
  liquid?: number;
  seller: { ckb: string; bitcoin: string };
  inventory: Artwork[];
  orders: Order[];
  canMint: boolean;
  minting?: string;
  session?: string;
  mintPending?: boolean;
  mintError?: boolean;
};
import { txUrl } from './txUrl';
const short = (id: string) => id.slice(0, 8) + '…' + id.slice(-5);
const name = (buyer: string) => (buyer === 'payer' ? 'Milo' : 'Luna');
const picture = (a: Artwork) => <img src={'data:image/svg+xml;base64,' + a.img} alt={a.name} />;
function Link({ hash, label, open }: { hash: string; label: string; open?: (hash: string) => void }) {
  if (open)
    return (
      <button type="button" className="demo-receipt" onClick={() => open(hash)}>
        {label} ↗
      </button>
    );
  return (
    <a href={txUrl(hash)} target="_blank" rel="noopener noreferrer" title={hash}>
      {label} ↗
    </a>
  );
}
function progress(o: Order, t: ReturnType<typeof translate>) {
  const ckb = 'CKB ' + Math.min(24, o.ckbDepth ?? 0) + '/24';
  const btc = (n: number) => 'BTC ' + Math.min(n, o.depth ?? 0) + '/' + n;
  switch (o.status) {
    case 'queued':
      return t('正在核对库存', 'Checking inventory');
    case 'lock':
      return t('作品锁定', 'Artwork locked') + ' · ' + ckb;
    case 'pay':
      return t('付款后区块', 'Blocks after payment') + ' · ' + btc(6);
    case 'fund':
      return t('买家锁款', 'Funds locked') + ' · ' + btc(3);
    case 'receipt':
      return t('卖家领取', 'Claiming BTC') + ' · ' + btc(1);
    case 'delivery':
      return t('交货待确认', 'Delivery pending') + ' · CKB';
    case 'done':
      return t('已交货并收款', 'Delivered and paid');
    default:
      return t('核对中', 'Checking');
  }
}
export type PracticeControls = {
  state: State;
  open: (id: string) => void;
  mint: () => void;
  sell: (a: string, m: Method, b: string) => void;
  buttons: React.ReactNode;
};
export function Merchant({
  lang,
  initial,
  demo,
}: {
  lang: Language;
  initial?: State;
  demo?: PracticeControls;
}) {
  const t = translate(lang);
  const [live, set] = useState<State | undefined>(initial);
  const state = demo?.state ?? live;
  const simulation = !!demo;
  const [asset, select] = useState(''),
    [method, pick] = useState<Method>('B1'),
    [buyer, choose] = useState('payer'),
    [page, turn] = useState(0);
  const [busy, wait] = useState(false),
    [offline, fail] = useState(false),
    [message, report] = useState('');
  const seq = useRef(0);
  const methods = {
    B1: [t('指定收件人', 'Fixed recipient'), t('锁单时写好收货地址', 'Set the address before locking')],
    B2: [t('双链互换', 'Atomic swap'), t('买家先锁 BTC，卖家再锁作品', 'Lock BTC first, then the Spore')],
    B3: [t('付款时指定', 'Buyer chooses'), t('买家付款时签名确认地址', 'Buyer signs for the recipient')],
    B4: [t('公开挂单', 'Public listing'), t('卖家预签，买家接单', 'Seller presigns a public offer')],
  };
  const labels: Record<string, string> = {
    lock: t('锁单', 'Lock'),
    pay: t('付款', 'Pay'),
    delivery: t('交货', 'Deliver'),
    fund: t('锁款', 'Fund'),
    receipt: t('收款', 'Claim'),
  };
  useEffect(() => {
    if (import.meta.env.MODE === 'practice' || simulation) return;
    let current = true;
    async function sync() {
      const id = ++seq.current;
      try {
        let r = await fetch('./api/state', { cache: 'no-store' });
        if (!r.ok || !r.headers.get('content-type')?.includes('application/json'))
          r = await fetch('./merchant.json', { cache: 'no-store' });
        const data: State = await r.json();
        if (data.network !== 'Testnet3' || !Array.isArray(data.inventory) || !Array.isArray(data.orders))
          throw Error();
        if (current && id === seq.current) {
          set(data);
          fail(false);
        }
      } catch {
        if (current && id === seq.current) fail(true);
      }
    }
    void sync();
    const timer = setInterval(sync, 15000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [simulation]);
  if (!state)
    return (
      <section className="desk-empty" role="status">
        {offline
          ? t('暂时无法读取库存，稍后自动重试。', 'Inventory offline. Retrying shortly.')
          : t('正在读取卖家库存…', 'Reading inventory…')}
      </section>
    );
  const available = state.inventory.filter((a) => !state.orders.some((o) => o.asset === a.id));
  const item = available.find((a) => a.id === asset) ?? available[0];
  const bids = item?.offers[method] ?? [],
    bid = bids.find((b) => b.buyer === buyer) ?? bids[0];
  const pages = Math.max(1, Math.ceil(available.length / 8)),
    index = Math.min(page, pages - 1);
  const done = state.orders.filter((o) => o.status === 'done');
  const income = done.reduce((sum, o) => sum + o.price - (o.method === 'B2' ? 250 : 0), 0);
  const disabled = !simulation && (busy || offline || !state.session);
  async function act(action: 'mint' | 'sell') {
    if (demo) {
      if (action === 'mint') demo.mint();
      else if (item && bid) demo.sell(item.id, method, bid.buyer);
      select('');
      turn(0);
      return;
    }
    if (import.meta.env.MODE === 'practice' || disabled || !state?.session) return;
    wait(true);
    report('');
    try {
      const r = await fetch('./api/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Pay-Session': state.session },
        body: JSON.stringify(
          action === 'mint' ? { action } : { action, method, asset: item?.id, bid: bid?.id },
        ),
      });
      if (!r.ok) throw Error();
      const data: State = await r.json();
      ++seq.current;
      set(data);
      if (action === 'sell') {
        report(t('已接单，进度见下方交易记录。', 'Order accepted. Follow it in Transactions.'));
        select('');
        turn(0);
      } else
        report(
          t('正在铸造，确认后会排在库存首位。', 'Minting. The new piece will appear first once confirmed.'),
        );
    } catch {
      report(
        t(
          '没有收到确认。请先刷新核对库存和订单。',
          'No confirmation. Refresh and check orders before retrying.',
        ),
      );
    } finally {
      wait(false);
    }
  }
  return (
    <div className={'merchant' + (demo && state.orders.length ? ' has-demo-orders' : '')}>
      <div className="merchant-top">
        <div>
          <div className="merchant-net">
            <i />{' '}
            {demo ? (
              t('练习场 · 全程模拟', 'PLAYGROUND · SIMULATED')
            ) : (
              <>
                TESTNET3{' '}
                <span>
                  BTC #{state.height} · CKB #{state.ckbHeight}
                </span>
              </>
            )}
          </div>
          <h1>{t('卖家工作台', 'Seller studio')}</h1>
          {demo ? (
            <div className="merchant-id">
              {t(
                '无需钱包，不上链。点交易名称查看模拟输入和输出。',
                'No wallet or network. Open a transaction to inspect simulated inputs and outputs.',
              )}
            </div>
          ) : (
            <div className="merchant-id">
              {t('Pay 专用卖家', 'Pay seller')}{' '}
              <a
                title={state.seller.ckb}
                target="_blank"
                rel="noreferrer"
                href={'https://pudge.explorer.nervos.org/address/' + state.seller.ckb}
              >
                {short(state.seller.ckb)} ↗
              </a>{' '}
              <a
                title={state.seller.bitcoin}
                target="_blank"
                rel="noreferrer"
                href={'https://blockstream.info/testnet/address/' + state.seller.bitcoin}
              >
                {short(state.seller.bitcoin)} ↗
              </a>
            </div>
          )}
        </div>
        <div className="merchant-kpis">
          <div>
            {t('可售作品', 'Available')}
            <b>{available.length}</b>
          </div>
          <div>
            {t('进行中', 'In progress')}
            <b>{state.orders.length - done.length}</b>
          </div>
          <div>
            {t('已结清收入', 'Settled income')}
            <b>
              {income} <small>sat</small>
            </b>
          </div>
        </div>
      </div>
      {demo?.buttons}
      {!demo && (!state.session || offline) && (
        <p className="desk-note" role="status">
          {offline
            ? t('连接中断，已暂停操作。', 'Disconnected. Actions paused.')
            : t(
                '只读交易记录。铸造和锁单请使用本机卖家工作台。',
                'Read-only record. Mint and sell from the local seller console.',
              )}{' '}
          {state.at && new Date(state.at).toLocaleString(lang)}
        </p>
      )}
      <div className="merchant-columns">
        <section className="desk-panel gallery-panel">
          <div className="desk-head">
            <h2>
              {t('我的 Spore', 'My Spores')} <small> / RIDGE</small>
            </h2>
            <button
              type="button"
              className="mint-button"
              disabled={disabled || !state.canMint || state.mintPending}
              onClick={() => void act('mint')}
            >
              {state.mintPending ? t('铸造中…', 'Minting…') : t('＋ 随机铸造', '＋ Mint random')}
            </button>
          </div>
          <div className="desk-hint">
            {demo
              ? t('选一件作品，也可以随机铸造。', 'Pick a piece or mint a new one.')
              : t(
                  '每次铸造 1 件，占用 1,000 测试 CKB。',
                  'Mint one piece for 1,000 test CKB in capacity.',
                )}{' '}
            {state.liquid != null && (
              <span>
                {t('可用', 'Free')} {state.liquid.toLocaleString(lang)} CKB
              </span>
            )}
            {state.minting && (
              <Link open={demo?.open} hash={state.minting} label={t('查看铸造', 'View mint')} />
            )}
            {state.mintError && t('铸造待核对', 'Check mint')}
          </div>
          {!available.length && <p>{t('暂无可售作品，可随机铸造一件。', 'Mint a new piece to restock.')}</p>}
          <div className="ridge-grid">
            {available.slice(index * 8, index * 8 + 8).map((a) => (
              <button
                type="button"
                aria-pressed={a === item}
                key={a.id}
                onClick={() => {
                  select(a.id);
                  report('');
                }}
              >
                {picture(a)}
                {a === item && <span aria-hidden="true">✓</span>}
              </button>
            ))}
          </div>
          <div className="desk-pages">
            <div>
              {item && (
                <>
                  <strong>{item.name}</strong>　
                  <Link open={demo?.open} hash={item.hash} label={t('铸造交易', 'Mint')} />
                </>
              )}
            </div>
            <div>
              <button
                type="button"
                aria-label={t('上一页', 'Previous')}
                disabled={!index}
                onClick={() => {
                  turn(index - 1);
                  select(available[(index - 1) * 8]!.id);
                }}
              >
                ‹
              </button>
              {index + 1} / {pages}
              <button
                type="button"
                aria-label={t('下一页', 'Next')}
                disabled={index === pages - 1}
                onClick={() => {
                  turn(index + 1);
                  select(available[(index + 1) * 8]!.id);
                }}
              >
                ›
              </button>
            </div>
          </div>
        </section>
        <section className="desk-panel sell-panel">
          <div className="desk-head">
            <h2>{t('选择卖法', 'Sale method')}</h2>
            <small>
              {t('第 ', 'Round ')}
              {state.round}
              {t(' 轮 · 自动议价', ' · auto quotes')}
            </small>
          </div>
          <div className="method-grid">
            {paths.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={method === m}
                onClick={() => {
                  pick(m);
                  report('');
                }}
              >
                <b>{m}</b>
                <strong>{methods[m][0]}</strong>
                <span>{methods[m][1]}</span>
              </button>
            ))}
          </div>
          <h3>
            {t('选择买家报价', 'Choose a bid')}{' '}
            <small>
              {demo
                ? t('模拟买家 · 模拟币', 'NPCs · virtual coins')
                : t('模拟买家 · 真实测试币', 'NPCs · test coins')}
            </small>
          </h3>
          <div className="bid-grid">
            {bids.map((q) => (
              <button key={q.id} type="button" aria-pressed={bid === q} onClick={() => choose(q.buyer)}>
                <i>{name(q.buyer)[0]}</i>
                {name(q.buyer)}
                <strong>{q.price} sat</strong>
              </button>
            ))}
          </div>
          {!bid && (
            <p>
              {t(
                '该方式暂无可用报价，请检查库存和测试币额度。',
                'No bid. Check available artwork and test funds.',
              )}
            </p>
          )}
          <div className="desk-hint">
            {item && t('交货时随作品转出约 ', 'Delivery transfers about ')}
            {item?.capacityCkb}{' '}
            {item &&
              (demo
                ? t('模拟 CKB。', 'virtual CKB.')
                : t('测试 CKB 容量。', 'test CKB with the Spore.'))}{' '}
            {method === 'B2' && t('领款费 250 sat。', 'Claim fee 250 sat.')}
          </div>
          <button
            type="button"
            className="merchant-submit"
            disabled={disabled || !bid || !item}
            onClick={() => void act('sell')}
          >
            {busy
              ? t('提交中…', 'Submitting…')
              : method +
                ' · ' +
                (method === 'B2'
                  ? t('接受互换', 'Accept swap')
                  : method === 'B4'
                    ? t('公开挂单', 'List')
                    : t('锁单出售', 'Lock & sell'))}{' '}
            <span>
              {item?.name}　{bid && bid.price + ' sat'} →
            </span>
          </button>
        </section>
      </div>
      {message && (
        <p role="status" className="desk-note">
          {message}
        </p>
      )}
      <section className="desk-panel ledger">
        <div className="desk-head">
          <h2>{t('订单与交易', 'Transactions')}</h2>
          <small>{t('全部交货后自动生成新报价', 'New quotes after the last delivery')}</small>
        </div>
        {state.orders.length === 0 && (
          <p>{t('接单后在这里查看两条链的交易。', 'Accept an offer to follow both chains here.')}</p>
        )}
        {[...state.orders].reverse().map((o) => {
          const a = state.inventory.find((i) => i.id === o.asset);
          return (
            <div key={o.number} className="desk-order">
              <div>
                {a && picture(a)}
                <span>
                  <strong>{a?.name}</strong>
                  <small>
                    #{o.number} · {name(o.buyer)}
                  </small>
                </span>
              </div>
              <div>
                <b>{o.method}</b> {o.price} sat{demo && <small>{methods[o.method][0]}</small>}
              </div>
              <div className={o.status === 'done' ? 'desk-done' : ''}>
                {demo
                  ? o.status === 'done'
                    ? t('已交货并收款', 'Delivered and paid')
                    : o.status === 'queued'
                      ? t('已接单', 'Accepted')
                      : t('模拟', 'Simulated') + ' · ' + labels[o.status]
                  : progress(o, t)}{' '}
                {o.notice && <small>{t('正在重查链上状态', 'Rechecking chain status')}</small>}
              </div>
              <div>
                {a && <Link open={demo?.open} hash={a.hash} label={t('铸造', 'Mint')} />}
                {Object.entries(o.txs).map(([k, id]) => (
                  <Link open={demo?.open} key={k} hash={id} label={labels[k] ?? k} />
                ))}
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
}
