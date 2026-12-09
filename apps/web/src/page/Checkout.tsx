import { useRef, useState } from 'react';
import { translate } from '../mode';
import { Coin, Icon } from '../ui';
import { formatNumber as fmt } from './format';
import { canStartPayment, describe, type Action, type CheckoutProps, type Panel } from './decisions';
import { errorMessage } from './usePageData';
import { Ready } from './Ready';
import { Result } from './Result';
import { Panels } from './Panels';
import type { Screen } from './parts';

export function Checkout(props: CheckoutProps) {
  const { client, draft, outPoint, data, lang, onInspect, simulation } = props;
  const t = translate(lang);
  const [panel, show] = useState<Panel | null>(null);
  const [error, report] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const { expired, back, done, reclaim } = describe(props);
  function open(id: Panel) {
    onInspect?.();
    show(id);
  }
  async function act(action: Action, confirmed = false) {
    if (locked.current) return;
    locked.current = true;
    onInspect?.();
    setBusy(true);
    report('');
    try {
      if (action === 'pay' && canStartPayment(data, confirmed)) {
        await client.pay(outPoint, { reclaimConditionsConfirmed: confirmed });
      } else if (action === 'lockOrder' && data.draftChecks?.canLock) {
        await client.lockOrder(draft);
      } else if (action === 'deliver' && data.order?.state === 'live' && data.payment?.canDeliver) {
        await client.deliver(outPoint);
      } else if (action === 'reclaim' && data.order?.state === 'live' && reclaim) {
        await client.reclaim(outPoint, reclaim);
      } else throw new Error(t('订单状态已改变，请重新核对。', 'Order state changed. Review it again.'));
      show(null);
    } catch (reason) {
      report(errorMessage(reason));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  const view: Screen = { ...props, open, act, busy };
  const ready = !data.payment && !expired && !back && !done && !reclaim;
  return (
    <>
      <div className="gallery" onClickCapture={onInspect}>
        <Media {...view} />
        <section className="content" aria-live="polite">
          {ready ? <Ready {...view} /> : <Result {...view} />}
          {error && !panel && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </section>
      </div>
      <Timeline {...view} />
      <footer className="foot">
        <span>
          {simulation
            ? t('模拟订单，不连接钱包或区块链。', 'Simulated orders only. No wallet or blockchain connection.')
            : null}
        </span>
        <button className="small-action" onClick={() => open('details')}>
          Bitcoin #{fmt(data.chain.bitcoin.tipHeight)} <span>·</span> CKB #{fmt(data.chain.ckb.tipNumber)}{' '}
          <Icon name="up" size={14} />
        </button>
      </footer>
      {panel && (
        <Panels
          {...view}
          key={panel}
          panel={panel}
          error={error}
          close={() => {
            show(null);
            report('');
          }}
        />
      )}
    </>
  );
}

function Media(props: Screen) {
  const { lang, data, artwork, open } = props;
  const { title, bill, done, back, terms } = describe(props);
  const t = translate(lang);
  const status = done
    ? t('已开回执', 'RECEIPT')
    : back
      ? t('已收回', 'CLOSED')
      : data.payment
        ? t('已付款', 'PAID')
        : data.draftChecks
          ? t('草稿', 'DRAFT')
          : t('待付款', 'DUE');
  return (
    <figure className="media">
      {bill ? (
        <div className="bill-zone">
          <div className="paper">
            <div className="credit">
              <span className="bill-brand" lang="en">
                Pay with Bitcoin
              </span>
              <Coin />
            </div>
            <h2>
              {fmt(terms.amountSats)} <small>sats</small>
            </h2>
            <p>{title}</p>
            <div className="credit dashed">
              <span>{t('收款人', 'Payee')}</span>
              <span className={'stamp ' + (done ? 'good' : '')}>{status}</span>
            </div>
          </div>
        </div>
      ) : artwork ? (
        <button
          className="art"
          onClick={() => open('zoom')}
          aria-label={t('放大查看', 'View in full screen') + ' · ' + title}
        >
          <img src={artwork.src} alt={title} />
          <span className="zoom">
            <Icon name="zoom" />
          </span>
        </button>
      ) : (
        <div className="bill-zone">{title}</div>
      )}
      <figcaption className="pic-bottom">
        <span className="media-id">
          <Icon name={bill ? 'receipt' : 'box'} size={16} />
          {bill ? title : (artwork?.edition ?? title)}
        </span>
        <button className="small-action" onClick={() => open('details')}>
          {bill ? t('请求详情', 'Request details') : t('作品与订单', 'Artwork & order')}
          <Icon name="up" size={15} />
        </button>
      </figcaption>
    </figure>
  );
}

function Timeline(props: Screen) {
  const { lang, data, open } = props;
  const { bill, back, done, expired, late, reclaim } = describe(props);
  const t = translate(lang);
  const unpaid = expired || (back && !data.payment);
  const labels = bill
    ? back
      ? [t('发起请求', 'Request'), t('收回请求', 'Withdrawn')]
      : [t('发起请求', 'Request'), t('支付 BTC', 'Pay BTC'), t('等待确认', 'Confirm'), t('生成回执', 'Receipt')]
    : unpaid
      ? [t('锁定作品', 'Lock'), t('付款到期', 'Expired'), t('等待取回', 'Wait'), t('取回作品', 'Reclaim')]
      : [
          t('锁定作品', 'Lock'),
          t('支付 BTC', 'Pay BTC'),
          t('等待确认', 'Confirm'),
          late
            ? back
              ? t('卖家取回', 'Reclaimed')
              : reclaim
                ? t('等待取回', 'Reclaim')
                : t('交付失败', 'Failed')
            : t('交付作品', 'Deliver'),
        ];
  const current =
    done || back
      ? labels.length
      : reclaim || data.payment?.canDeliver || late
        ? 3
        : data.payment || expired
          ? 2
          : data.prePayment?.canPay
            ? 1
            : 0;
  return (
    <section className="track">
      <span className="track-title">{t('订单进度', 'Progress')}</span>
      <ol>
        {labels.map((label, i) => {
          const bad = late && i === 2;
          return (
            <li key={i} className={bad ? 'bad' : i === current ? 'current' : i < current ? 'past' : ''}>
              <span className="node">
                {bad ? <Icon name="close" /> : i < current ? <Icon name="check" /> : i + 1}
              </span>
              <span className="step-text">{label}</span>
            </li>
          );
        })}
      </ol>
      <button className="small-action" onClick={() => open('guide')}>
        <Icon name="help" size={16} />
        {t('如何运作', 'How it works')}
      </button>
    </section>
  );
}
