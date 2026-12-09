import { useState } from 'react';
import { ccc } from '@ckb-ccc/core';
import * as pay from '../../../pay-sdk/dist/index.js';
import { translate, type Language } from './mode';
import { pointOf } from './session';
import { bitcoinPoint, parseOffer, listingAccess } from './listingInput';
import './listing.css';

type Props = {
  lang: Language;
  profile: pay.Profile;
  client: ccc.Client;
  btc: pay.Esplora;
  wallet?: pay.ListingSession;
  busy: boolean;
  run: (op: () => Promise<string>) => Promise<void>;
};
type Preview = Awaited<ReturnType<typeof pay.reviewListing>>;
export function PublicListing({ lang, profile, client, btc, wallet, busy, run }: Props) {
  const t = translate(lang);
  const access = listingAccess(
    profile.network,
    profile.deployment?.publicSales === true,
    profile.previous.some((d) => d.publicSales === true),
  );
  const [fields, change] = useState({
    point: '',
    coin: '',
    asset: '',
    price: '',
    fee: '500',
    quote: '',
    seller: '',
    id: '',
    hash: '',
  });
  const [dedicated, confirmCoin] = useState(false),
    [supports, confirmWallet] = useState(false);
  const [preview, show] = useState<{ review: Preview; intent: pay.ListingIntent }>();
  const [details, display] = useState('');
  const [ready, allow] = useState(false);
  if (!access.read) return null;
  function update(k: keyof typeof fields, v: string) {
    change((old) => ({ ...old, [k]: v }));
    show(undefined);
    allow(false);
    display('');
    if (k === 'coin') confirmCoin(false);
  }
  const input = (k: keyof typeof fields, label: string, placeholder = '') => (
    <label>
      {label}
      <input
        autoComplete="off"
        value={fields[k]}
        placeholder={placeholder}
        onChange={(e) => update(k, e.target.value)}
      />
    </label>
  );
  const action = (label: string, fn: () => Promise<string>) => (
    <button type="button" onClick={() => void run(fn)}>
      {label}
    </button>
  );
  const coin = async () => {
    const { txid, vout } = bitcoinPoint(fields.coin);
    return { previousTx: await btc.raw(txid), vout };
  };
  const point = () => pointOf(fields.point);
  async function inspect() {
    allow(false);
    show(undefined);
    display('');
    const s = await pay.listingProgress(profile, client, btc, point()),
      o = s.order;
    const names = {
      available: t('尚未花费', 'Unspent'),
      pending: t('待入块', 'Pending'),
      confirming: t('等待确认深度', 'Waiting for depth'),
      ready: t('可申请证明', 'Ready for proof'),
      delivered: t('作品已交付', 'Delivered'),
      returned: t('作品已退回', 'Returned'),
      indexing: t('等待回执索引', 'Indexing receipt'),
    };
    const saved = pay.savedListing(profile, point(), localStorage);
    const lines = [
      names[s.status],
      o.terms.price.toString() + ' sat · ' + o.confirmations + ' ' + t('个 CKB 确认', 'CKB confirmations'),
      'Spore ID  ' + o.cell.cellOutput.type!.args,
      t('内容哈希  ', 'Data hash  ') + ccc.hashCkb(o.cell.outputData),
      t('卖家 lock 哈希  ', 'Seller lock hash  ') + o.terms.refund.hash(),
      'L  ' + o.anchorId + ':' + o.terms.listingVout + ' · ' + o.terms.amount.toString() + ' sat',
    ];
    if (saved) lines.push(t('本地签名记录  ', 'Locally signed  ') + saved.txid);
    if ('txid' in s) lines.push('BTC  ' + s.txid);
    if ('ckbTxHash' in s) lines.push('CKB  ' + s.ckbTxHash);
    if (s.status === 'ready') lines.push(t('作品去向  ', 'Recipient  ') + s.match.recipient.hash());
    display(lines.join('\n'));
    allow(s.status === 'ready' && access.settle);
    return '';
  }
  async function create() {
    const source = await client.getCellLiveNoCache(pointOf(fields.asset), true, true);
    if (!source) throw Error(t('作品已花费或未找到', 'Spore unavailable'));
    const p = await pay.createListing(wallet!, {
      source,
      price: BigInt(fields.price),
      anchor: await coin(),
      depth: Math.max(6, pay.policy(profile).minimumDepth),
      maxFee: 1000000n,
      storage: localStorage,
      dedicated,
      supportsPartialSigning: supports,
    });
    update('point', p.txHash + ':0');
    return t(
      '已提交。请保存订单出点，等待确认后再签报价。',
      'Submitted. Save the outpoint and wait for confirmations before signing the offer.',
    );
  }
  async function review(cancel: boolean) {
    show(undefined);
    const common = { point: point(), storage: localStorage, fee: BigInt(fields.fee) };
    const intent: pay.ListingIntent = cancel
      ? { ...common, kind: 'cancel' }
      : {
          ...common,
          kind: 'purchase',
          quote: parseOffer(fields.quote),
          funding: await coin(),
          expected: {
            price: BigInt(fields.price),
            sporeId: ccc.hexFrom(fields.id),
            sellerHash: ccc.hexFrom(fields.seller),
            dataHash: ccc.hexFrom(fields.hash),
          },
        };
    const checked = await pay.reviewListing(wallet!, intent);
    show({ review: checked, intent });
    return '';
  }
  return (
    <details className="listing-form">
      <summary>{t('公开卖单 · 购买与撤单', 'Public listing · Buy or cancel')}</summary>
      <fieldset disabled={busy}>
        <p>
          {t(
            '购买和撤单会花同一枚 BTC 输出。只按最终确认的花费交付，不能靠超时取回。',
            'Purchase and cancellation spend the same Bitcoin coin. Only its confirmed spend releases the artwork. There is no timeout.',
          )}
        </p>
        {input('point', t('公开订单出点', 'Listing outpoint'), '0x…:0')}
        {action(t('查订单与实际花费', 'Inspect listing and actual spend'), inspect)}
        {details && <pre role="status">{details}</pre>}
        {ready &&
          action(
            t('取证并提交交付或退回 · 10,000 shannons', 'Prove and settle · 10,000 shannons'),
            async () => {
              const tx = await pay.prepareListingSettlement(profile, client, btc, point(), 10000n);
              const id = await pay.submit(client, tx);
              allow(false);
              return id;
            },
          )}
        {access.create && !wallet && (
          <p>
            {t(
              '连接下方钱包可创建、预签、购买或撤单。',
              'Connect the wallet below to list, sign, buy or cancel.',
            )}
          </p>
        )}
        {wallet && access.settle && (
          <>
            {input('fee', t('BTC 矿工费（聪）', 'Bitcoin fee (sat)'))}
            {access.create && (
              <>
                {input('price', t('作品净价（聪）', 'Net price (sat)'))}
                {input(
                  'coin',
                  t('本人专用 BTC 输出 · 不含关联资产', 'Your dedicated, asset-free BTC output'),
                  'txid:vout',
                )}
                <details>
                  <summary>{t('卖家锁单与发布', 'List and publish')}</summary>
                  {input('asset', t('原作品出点', 'Original Spore outpoint'), '0x…:0')}
                  <label>
                    <input
                      type="checkbox"
                      checked={dedicated}
                      onChange={(e) => confirmCoin(e.target.checked)}
                    />
                    {t(
                      '这枚输出已留给本单，已排除自动选币。误花可能永久锁住作品。',
                      'I reserved this coin and excluded it from automatic selection. A stray spend can lock the artwork indefinitely.',
                    )}
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={supports}
                      onChange={(e) => confirmWallet(e.target.checked)}
                    />
                    {t(
                      '钱包支持对未补齐的报价签 0x83。',
                      'My wallet supports 0x83 signing on incomplete offers.',
                    )}
                  </label>
                  {action(t('锁定作品', 'Lock Spore'), create)}
                  {action(t('确认后签署报价', 'Sign confirmed listing'), async () => {
                    update('quote', JSON.stringify(await pay.signListing(wallet, point())));
                    return t(
                      '复制下方报价与订单出点分享。',
                      'Share the quote below and the listing outpoint.',
                    );
                  })}
                </details>
                <label>
                  {t('预签报价', 'Signed offer')}
                  <textarea
                    spellCheck={false}
                    value={fields.quote}
                    onChange={(e) => update('quote', e.target.value)}
                  />
                </label>
                <details>
                  <summary>{t('买家核对作品', 'Verify your purchase')}</summary>
                  <p>
                    {t(
                      '请用独立取得的信息核对作品和卖家。',
                      'Use an independent source for the expected artwork and seller.',
                    )}
                  </p>
                  {input('seller', t('约定卖家 lock 哈希', 'Expected seller lock hash'))}
                  {input('id', 'Spore ID')}
                  {input('hash', t('约定内容哈希', 'Expected content hash'))}
                  {action(t('预览购买', 'Review purchase'), () => review(false))}
                </details>
              </>
            )}
            {action(t('卖家预览撤单', 'Review seller cancellation'), () => review(true))}
            {preview && (
              <div className="listing-review">
                <strong>
                  {preview.intent.kind === 'cancel' ? t('撤单', 'Cancel listing') : t('购买', 'Purchase')} ·{' '}
                  {preview.review.debit.toString()} sat
                </strong>
                <p>
                  {t('含矿工费', 'Includes fee')} {preview.review.fee.toString()} sat ·{' '}
                  {t('找零或退回', 'Change or return')} {preview.review.returned.toString()} sat
                </p>
                <p>
                  {t('作品收件 lock 哈希', 'Recipient lock hash')} {preview.review.recipient.hash()}
                </p>
                {action(t('确认、签名并广播', 'Confirm, sign and broadcast'), async () => {
                  const current = preview;
                  show(undefined);
                  const entry = await pay.executeListing(wallet, current.intent, current.review.reviewId);
                  return t('已广播，等待确认。', 'Broadcast. Waiting for confirmation. ') + entry.txid;
                })}
              </div>
            )}
          </>
        )}
      </fieldset>
    </details>
  );
}
