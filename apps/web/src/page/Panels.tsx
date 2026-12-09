import { useState } from 'react';
import { translate, type Language } from '../mode';
import { Icon, Modal } from '../ui';
import { formatNumber as fmt, formatDuration } from './format';
import { canStartPayment, date, describe, type CheckoutProps, type Panel } from './decisions';
import { Row, Button, type Screen } from './parts';
import { Checks } from './Checks';

function Data({ label, value, lang }: { label: string; value: string; lang: Language }) {
  const t = translate(lang);
  const [status, set] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      set(t('已复制', 'Copied'));
    } catch {
      set(t('请手动复制', 'Copy manually'));
    }
  }
  return (
    <div className="data-line">
      <div className="key">
        {label} <span role="status">{status}</span>
      </div>
      <div className="split">
        <code>{value}</code>
        <button className="iconbtn" onClick={copy} aria-label={t('复制', 'Copy') + ' ' + label}>
          <Icon name="copy" />
        </button>
      </div>
    </div>
  );
}
function Risk(props: CheckoutProps) {
  const { bill, terms } = describe(props);
  const t = translate(props.lang);
  const deadline = fmt(terms.payDeadlineHeight),
    threshold = fmt(terms.payDeadlineHeight + terms.minDepth);
  const period = (s: number) =>
    props.lang === 'en'
      ? formatDuration(s)
      : s % 86400 === 0
        ? s / 86400 + ' 天'
        : s % 3600 === 0
          ? s / 3600 + ' 小时'
          : fmt(s) + ' 秒';
  return (
    <div className="risk">
      <b>{t('付款必须在第 ' + deadline + ' 块或之前入块', 'Payment must be mined by block ' + deadline)}</b>
      {bill
        ? t(
            '晚到或请求被收回，你可能拿不到回执。已付 BTC 不退。',
            'A late payment or a withdrawal can prevent a receipt. BTC is not refunded.',
          )
        : t(
            '如果付款晚到，或卖家在交付前取回作品，你会拿不到作品，已付 BTC 也不退。',
            'You can lose both the BTC and the artwork if payment is mined late or the seller reclaims first.',
          )}
      <div className="risk-title">
        {bill
          ? t('满足任一条件，收款人可收回请求。', 'The payee can withdraw if any of these holds.')
          : t('满足任一条件，卖家可取回作品。', 'The seller can reclaim if any of these holds.')}
      </div>
      <ol>
        <li>
          {t(
            'SPV 已看到第 ' +
              threshold +
              ' 块，且相应 Client Cell 按 CKB 中位时间已满 ' +
              period(terms.reclaimWaitSeconds) +
              '。',
            'SPV has seen block ' +
              threshold +
              ' and the qualifying client cell has aged ' +
              period(terms.reclaimWaitSeconds) +
              ' by CKB median time.',
          )}
        </li>
        <li>
          {t(
            'SPV 连续停更满 ' + period(terms.reclaimStallSeconds) + '。',
            'SPV has stalled for ' + period(terms.reclaimStallSeconds) + '.',
          )}
        </li>
        <li>
          {t('CKB 中位时间达到 ', 'CKB median time reaches ')}
          {date(terms.reclaimFallbackTime)}
          {t('。', '.')}
        </li>
      </ol>
    </div>
  );
}

function Export({ data, lang, simulation }: CheckoutProps) {
  const instruction = data.instruction;
  if (!instruction) return null;
  const t = translate(lang);
  function save() {
    const contents = JSON.stringify({ demo: !!simulation, instruction }, null, 2);
    const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pay-with-bitcoin-' + (simulation ? 'sample-' : '') + 'instruction.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  return (
    <button className="small-action" onClick={save}>
      <Icon name="download" size={15} />
      {t('导出收款指令', 'Export instruction')}
    </button>
  );
}

function Confirm(props: Screen) {
  const { data, lang, act, artwork, busy, simulation } = props;
  const [confirmed, acknowledge] = useState(false);
  const t = translate(lang);
  const { title, bill, order, terms, price } = describe(props);
  return (
    <>
      <div className="dialog-figure">
        {artwork ? (
          <img alt="" src={artwork.src} />
        ) : (
          <span className="bill-icon">
            <Icon name="receipt" size={30} />
          </span>
        )}
        <span>
          <small>
            {title}
            {artwork ? ' · ' + artwork.edition : ''}
          </small>
          <b>{price}</b>
        </span>
      </div>
      <Row label={t('支付给', 'Pay to')}>
        {bill ? t('收款人', 'Payee') : t('卖家', 'Seller')} · {fmt(terms.amountSats)} sats
      </Row>
      <div className="metadata">
        <Data
          lang={lang}
          label={t('收款地址', 'Payee') + ' · ' + data.chain.bitcoin.network}
          value={order.payeeBtcAddress}
        />
        {!bill && terms.recipientLock && (
          <Data
            lang={lang}
            label={t('你的收件地址', 'Deliver to') + ' · ' + data.chain.ckb.network}
            value={terms.recipientLock.address}
          />
        )}
      </div>
      <Risk {...props} />
      <div className="split">
        <span className="fine">{t('金额不含 BTC 矿工费', 'BTC mining fee excluded')}</span>
        <Export {...props} />
      </div>
      <label className="checkline">
        <input type="checkbox" id="consent" checked={confirmed} onChange={(e) => acknowledge(e.target.checked)} />
        {t(
          '我已核对地址，了解取回条件和付款风险。',
          'I have reviewed the addresses, reclaim terms and payment risk.',
        )}
      </label>
      <button
        className="primary"
        disabled={busy || !canStartPayment(data, confirmed)}
        onClick={() => act('pay', confirmed)}
      >
        {simulation ? t('模拟支付', 'Simulate payment of') : t('支付', 'Pay')} {price}
      </button>
      {simulation && (
        <p className="fine center">
          {t('仅演示，不会调用钱包或转出资金。', 'Simulation only. No wallet access or funds transfer.')}
        </p>
      )}
    </>
  );
}

function Details(props: CheckoutProps) {
  const { data, lang, artwork, simulation } = props;
  const { bill, order, terms, price, done } = describe(props);
  const t = translate(lang);
  const p = data.payment,
    chain = data.chain,
    consumed = data.order?.consumedBy;
  const receipt = data.receipt?.result === 'receipt' ? data.receipt : null;
  return (
    <>
      {bill ? (
        <p className="intro">
          {t(
            '请求不附带商品。只有凭付款证明消费请求的交易才是回执。',
            'No item is attached. Only the transaction settling the request with payment proof is a receipt.',
          )}
        </p>
      ) : (
        simulation &&
        artwork && (
          <p className="intro">
            {t(
              '《' + artwork.zh + '》是 ' + artwork.edition + ' 的演示配图。地址、区块和交易均为样例。',
              artwork.en +
                ' illustrates ' +
                artwork.edition +
                '. All addresses, blocks and transactions are samples.',
            )}
          </p>
        )
      )}
      <Row label={t('金额', 'Amount')}>
        {price} · {fmt(terms.amountSats)} sats
      </Row>
      <Row label={t('Bitcoin 当前高度', 'Bitcoin height')}>#{fmt(chain.bitcoin.tipHeight)}</Row>
      <Row label={t('CKB 已验证至', 'SPV on CKB')}>#{fmt(chain.spv.highestHeight)}</Row>
      <Row label={t('CKB 中位时间', 'CKB median time')}>{date(chain.ckb.medianTime)}</Row>
      {(p || receipt) && (
        <>
          <h3>{t('BTC 付款', 'Bitcoin payment')}</h3>
          {p && (
            <Row label={t('入块高度', 'Mined at')}>
              {p.minedAtHeight === null ? t('尚未入块', 'Unconfirmed') : '#' + fmt(p.minedAtHeight)}
            </Row>
          )}
          <Row label={t('付款输出序号', 'Output index')}>{receipt?.payVout ?? p?.payVout}</Row>
          <Data lang={lang} label="Bitcoin · txid" value={receipt?.btcTxid ?? p?.txid ?? ''} />
        </>
      )}
      {consumed && (
        <>
          <h3>{done ? t('交付凭证', 'Receipt') : t('取回记录', 'Reclaim record')}</h3>
          <Row label={t('消费分支', 'Branch')}>{consumed.witness}</Row>
          <Data lang={lang} label="CKB · tx hash" value={receipt?.ckbTxHash ?? consumed.txHash} />
        </>
      )}
      <h3>{order.goods.kind === 'paymentRequest' ? order.goods.memo : t('订单信息', 'Order information')}</h3>
      {order.goods.kind === 'spore' && <Data lang={lang} label="Spore ID" value={order.goods.sporeId} />}
      <Data lang={lang} label={t('BTC 收款地址', 'Payee BTC address')} value={order.payeeBtcAddress} />
      {terms.recipientLock && (
        <Data
          lang={lang}
          label={bill ? t('请求返回地址', 'Return address') : t('买家 CKB 收件地址', 'CKB delivery address')}
          value={terms.recipientLock.address}
        />
      )}
      {!bill && (
        <Data
          lang={lang}
          label={t('卖家 CKB 取回地址', 'Seller reclaim address')}
          value={terms.refundLock.address}
        />
      )}
      {data.order && (
        <Data
          lang={lang}
          label="Order outpoint"
          value={data.order.outPoint.txHash + ':' + data.order.outPoint.index}
        />
      )}
      {data.instruction && <Data lang={lang} label="Bitcoin · OP_RETURN" value={data.instruction.commitment} />}
      <Row label={t('最晚付款高度', 'Mining deadline')}>#{fmt(terms.payDeadlineHeight)}</Row>
      <Row label={t('付款后所需区块', 'Required blocks after payment')}>{terms.minDepth}</Row>
      <Export {...props} />
    </>
  );
}

function Guide(props: Screen) {
  const { bill, terms } = describe(props);
  const t = translate(props.lang);
  const guide = [
    [
      bill
        ? t('在 CKB 上发起请求', 'Request payment on CKB')
        : t('卖家先锁定作品', 'The seller locks the artwork'),
      bill
        ? t(
            '收款人写明 BTC 金额和收款地址，不附带商品。',
            'The payee specifies an amount and BTC address. No item is attached.',
          )
        : t(
            '卖家把 Spore 锁在订单里，并指定你的 CKB 地址。付款前须等待锁单确认。',
            'The seller locks the Spore for your CKB address. Wait for confirmations before paying.',
          ),
    ],
    [
      t('直接支付 BTC', 'Pay BTC directly'),
      t(
        'BTC 直接付给收款人。交易还要带上当前订单的承诺，普通转账不能代替。',
        'Pay the recipient directly. The transaction must commit to this order. A plain transfer will not work.',
      ),
    ],
    [
      t('等待区块确认', 'Wait for confirmations'),
      t(
        '付款必须按时入块。CKB 上的 SPV 还要看到付款块之后的 ' + terms.minDepth + ' 个区块。',
        'Payment must be mined on time. SPV on CKB needs to see ' +
          terms.minDepth +
          ' more blocks after the payment.',
      ),
    ],
    [
      bill ? t('领取回执', 'Get a receipt') : t('用证明交付', 'Deliver with proof'),
      bill
        ? t(
            '任何人都能提交证明。结清请求的 CKB 交易就是回执。',
            'Anyone can submit proof. The CKB transaction settling the request with proof is the receipt.',
          )
        : t(
            '任何人都能提交证明，合约只把作品交给订单指定的地址。',
            'Anyone can submit proof. Only the designated address receives the artwork.',
          ),
    ],
  ];
  return (
    <>
      {guide.map(([title, body], i) => (
        <div className="guide" key={title}>
          <span className="count">{i + 1}</span>
          <div>
            <b>{title}</b>
            <p>{body}</p>
          </div>
        </div>
      ))}
      <Button onClick={() => props.open('risks')} secondary icon="right">
        {t('查看取回条件', 'See reclaim conditions')}
      </Button>
    </>
  );
}

export function Panels(props: Screen & { panel: Panel; close: () => void; error: string }) {
  const { lang, panel, close, artwork, error } = props;
  const { bill, title, done } = describe(props);
  const t = translate(lang);
  const names = {
    zoom: title + ' · ' + (artwork?.edition ?? ''),
    details: done
      ? bill
        ? t('付款回执', 'Payment receipt')
        : t('交付凭证', 'Delivery receipt')
      : t('交易详情', 'Transaction details'),
    checks: t('检查详情', 'Check details'),
    pay: t('确认付款', 'Review payment'),
    guide: t('如何运作', 'How it works'),
    risks: t('付款与取回', 'Payment and reclaim'),
  };
  return (
    <Modal
      title={names[panel]}
      close={close}
      closeLabel={t('关闭', 'Close')}
      styleName={panel === 'zoom' ? 'photo' : ''}
    >
      {panel === 'zoom' && artwork && <img src={artwork.src} alt={title} />}
      {panel === 'pay' && <Confirm {...props} />}
      {panel === 'checks' && <Checks {...props} />}
      {panel === 'details' && <Details {...props} />}
      {panel === 'guide' && <Guide {...props} />}
      {panel === 'risks' && (
        <>
          <p>
            {t(
              'BTC 直接付给收款人。交付还需要在 CKB 上提交付款证明。',
              'BTC goes straight to the payee. Delivery still requires proof on CKB.',
            )}
          </p>
          <Risk {...props} />
          <p className="fine">§2.4 · §2.6 · 检-10</p>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </Modal>
  );
}
