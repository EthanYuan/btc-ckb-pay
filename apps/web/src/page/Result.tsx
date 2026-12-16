import { translate } from '../mode';
import { Ckb, Coin, Icon } from '../ui';
import { btc, date, describe } from './decisions';
import { formatNumber as fmt } from './format';
import { Address, Button, Heading, Hint, Row, type Screen } from './parts';

function Blocks({ data, lang }: Screen) {
  const p = data.payment;
  if (!p || p.minedAtHeight === null || !data.order) return null;
  const top = p.minedAtHeight,
    depth = data.order.terms.minDepth;
  const n = Math.max(0, Math.min(depth, p.spvHighestHeight - top));
  return (
    <>
      <div className="statebar">
        <span>{translate(lang)('付款后新增的区块', 'Blocks after payment')}</span>
        <strong>
          {n} / {depth}
        </strong>
      </div>
      {depth <= 8 && (
        <div className="blocks">
          {Array.from({ length: depth }, (_, i) => {
            const on = i < n;
            return (
              <span key={i} className={!on ? 'empty' : i === depth - 1 ? 'fresh' : ''}>
                <svg aria-hidden="true" viewBox="0 0 54 58">
                  <g
                    stroke={on ? '#302119' : 'currentColor'}
                    strokeWidth="1.3"
                    strokeLinejoin="round"
                    strokeDasharray={on ? undefined : '4 3'}
                  >
                    <path fill={on ? '#ffbf82' : 'transparent'} d="M27 2 52 15 27 28 2 15Z" />
                    <path fill={on ? '#ff814b' : 'transparent'} d="M2 15 27 28 27 56 2 43Z" />
                    <path fill={on ? '#cb4722' : 'transparent'} d="M27 28 52 15 52 43 27 56Z" />
                  </g>
                </svg>
                {fmt(top + i + 1)}
              </span>
            );
          })}
        </div>
      )}
    </>
  );
}

function Reclaim(props: Screen) {
  const { data, simulation, act, busy, lang } = props;
  const { reclaim, late } = describe(props);
  const t = translate(lang),
    v = data.reclaim;
  if (!v) return null;
  const stall = simulation?.event === 'stall',
    resume = simulation?.event === 'resume';
  const rows: [string, string, boolean][] = [
    [
      t('等待期', 'Waiting period'),
      v.wait.clientCell
        ? date(v.wait.clientCell.opensAt)
        : t(
            'SPV 需先看到第 ' + fmt(v.wait.requiredHeight) + ' 块',
            'SPV must first see block ' + fmt(v.wait.requiredHeight),
          ),
      v.wait.met,
    ],
    [
      t('SPV 停更', 'SPV stalled'),
      t('若持续停更，至 ', 'If still stalled, at ') + date(v.stall.opensAt),
      v.stall.met,
    ],
    [t('兜底取回', 'Fallback'), date(v.fallback.time), v.fallback.met],
  ];
  const heading = reclaim
    ? t('可以取回作品', 'Reclaim available')
    : stall
      ? t('SPV 已停更两天', 'Two days without updates')
      : resume
        ? t('SPV 已恢复更新', 'SPV is back')
        : t('付款期限已过', 'Deadline passed');
  const description = reclaim
    ? late
      ? t(
          'BTC 晚入块，不能用于交付。卖家可以取回作品，买家已付的 BTC 不退。',
          'The payment was late. The seller can reclaim the artwork and keep the BTC.',
        )
      : t(
          '已满足取回条件。任何人都能提交取回交易，作品只会退回卖家的地址。',
          'Anyone can now submit a reclaim. Only the seller’s return address can receive the artwork.',
        )
    : stall
      ? t('停更时间还不够，作品仍然锁在订单里。', 'The stall period has not elapsed. The artwork stays locked.')
      : resume
        ? t('停更计时已重置，等待期已经开始。', 'The stall clock reset and the waiting period has started.')
        : t(
            '未发现付款。还没有满足取回条件，作品仍然锁在订单里。',
            'No payment found. The artwork stays locked until a reclaim condition is met.',
          );
  return (
    <>
      <Heading tag={t('卖家视角', 'Seller view')} title={heading} tone={reclaim ? 'ready' : 'normal'}>
        {description}
      </Heading>
      <div className="claim">
        {rows.map(([label, value, met]) => (
          <div key={label}>
            <div>
              {label}
              <small>{value}</small>
            </div>
            <strong className={met ? 'green' : 'muted'}>
              {met ? t('可以取回', 'Available') : t('未满足', 'Not met')}
            </strong>
          </div>
        ))}
      </div>
      {reclaim ? (
        <Button action="reclaim" onClick={() => act('reclaim')} disabled={busy}>
          {simulation ? t('模拟取回作品', 'Simulate reclaim') : t('取回作品', 'Reclaim artwork')}
        </Button>
      ) : (
        simulation && (
          <Button secondary icon="play" onClick={simulation.next}>
            {stall
              ? t('模拟恢复更新', 'Resume SPV updates')
              : resume
                ? t('模拟等待期结束', 'Skip to the end of the wait')
                : t('模拟 SPV 停更', 'Simulate an SPV stall')}
          </Button>
        )
      )}
    </>
  );
}

export function Result(props: Screen) {
  const { lang, data, open, act, busy, simulation, artwork } = props;
  const { title, terms, price, bill, done, back, late, expired, reclaim } = describe(props);
  const t = translate(lang),
    p = data.payment;
  const amount = (
    <Row label={t('已付金额', 'Amount paid')} icon="coin">
      {price}
    </Row>
  );
  const item = (
    <Row label={bill ? t('账单编号', 'Invoice') : t('作品', 'Artwork')} icon={bill ? 'receipt' : 'file'}>
      {title}
    </Row>
  );
  const recipient = (
    <Row label={t('收件地址', 'Deliver to')} icon="wallet">
      <Address value={terms.recipientLock?.address} open={open} />
    </Row>
  );
  const fixedArtwork = !bill && terms.mode === 0 && terms.recipientLock !== null;
  const artworkStatus = fixedArtwork && p && p.minedAtHeight !== null ? (
    <div className="state-order artwork-status">
      <Row
        label={
          <>
            <span className="chain-dot"><Coin /></span>
            Bitcoin
          </>
        }
      >
        {t('卖家已收到 ', 'Seller received ') + btc(p.amountSats)}
      </Row>
      <Row label={<><Ckb />CKB</>}>
        <span className={done ? 'green' : 'warning'}>
          {done
            ? t('《' + title + '》已转到你的地址', title + ' moved to your address')
            : t('《' + title + '》仍锁在订单中', title + ' is locked in the order')}
        </span>
      </Row>
      {recipient}
    </div>
  ) : null;
  const proofProgress = (
    <>
      {artworkStatus}
      <Blocks {...props} />
      {!artworkStatus && (
        <div className="state-order">
          {amount}
          {bill || !p?.canDeliver ? item : recipient}
        </div>
      )}
    </>
  );
  const deadline = (
    <Row label={t('最晚付款高度', 'Deadline')} icon="time">
      #{fmt(terms.payDeadlineHeight)}
    </Row>
  );
  const details = (
    <Button onClick={() => open('details')} secondary icon="up">
      {t('查看交易记录', 'View transaction record')}
    </Button>
  );
  const receipt = data.receipt?.result === 'receipt';
  if (done && (!bill || receipt))
    return (
      <>
        <Heading
          tone={artworkStatus ? 'ready' : 'success'}
          tag={t('CKB 已确认', 'Confirmed on CKB')}
          title={bill ? t('付款回执已生成', 'Receipt issued') : t('作品已到账', 'It’s yours')}
        >
          {bill
            ? t(
                '收款请求已凭付款证明结清。这笔 CKB 交易就是回执。',
                'The proof settled this payment request. The CKB transaction is your receipt.',
              )
            : t(
                'CKB 合约已验证 BTC 付款证明。你可以在凭证中核对付款和交付交易。',
                'The CKB contract verified the Bitcoin payment. The receipt links both transactions.',
              )}
        </Heading>
        {artworkStatus ?? (
          <div className="state-order">
            {item}
            {amount}
            {!bill && recipient}
          </div>
        )}
        <Button onClick={() => open('details')}>
          {bill ? t('查看付款回执', 'View payment receipt') : t('查看交付凭证', 'View delivery receipt')}
        </Button>
        {bill && simulation?.previousRequest ? (
          <button className="aux full" onClick={simulation.previousRequest}>
            <Icon name="replay" size={15} />
            {t('查看上一笔已收回的请求', 'See earlier withdrawn request')}
          </button>
        ) : (
          artwork && (
            <button className="aux full" onClick={() => open('zoom')}>
              <Icon name="zoom" size={15} />
              {t('全屏欣赏作品', 'View the artwork')}
            </button>
          )
        )}
      </>
    );
  if (back && bill)
    return (
      <>
        <Heading tag={t('此前的请求', 'Earlier request')} title={t('收款请求已收回', 'Request withdrawn')}>
          {t(
            '收款人收回了这张请求。没有付款回执，BTC 是否支付需要另查。',
            'The payee withdrew this request. There is no receipt. Check Bitcoin separately for a payment.',
          )}
        </Heading>
        <div className="state-order">
          {item}
          <Row label={t('请求金额', 'Amount requested')} icon="coin">
            {price}
          </Row>
          <Row label={t('消费分支', 'Witness')} icon="box">
            {data.order?.consumedBy?.witness}
          </Row>
        </div>
        {details}
        {simulation?.currentReceipt && (
          <button className="aux full" onClick={simulation.currentReceipt}>
            {t('返回本次付款回执', 'Back to current receipt')}
          </button>
        )}
      </>
    );
  if (back)
    return (
      <>
        <Heading
          tone={late ? 'bad' : 'success'}
          tag={t('订单已结束', 'Order closed')}
          title={t('卖家已取回作品', 'Artwork reclaimed')}
        >
          {late
            ? t(
                '卖家收到了 BTC，也取回了作品。这笔付款不会自动退回。',
                'The seller received the BTC and reclaimed the artwork. There is no automatic refund.',
              )
            : t(
                '未发现付款。作品已退回卖家的 CKB 地址。',
                'No payment was found. The artwork returned to the seller.',
              )}
        </Heading>
        <div className="state-order">
          {item}
          <Row label={t('卖家收款', 'Seller received')} icon="coin">
            {p ? price : t('未发现付款', 'No payment found')}
          </Row>
          <Row label={t('作品退回至', 'Returned to')} icon="wallet">
            <Address value={terms.refundLock.address} open={open} />
          </Row>
        </div>
        {details}
        {simulation && (
          <button className="aux full" onClick={simulation.restart}>
            {t('重新播放此场景', 'Replay scenario')}
          </button>
        )}
      </>
    );
  if (expired || reclaim) return <Reclaim {...props} />;
  if (p?.phase === 'unconfirmed')
    return (
      <>
        <Heading tag={t('BTC 已发出', 'BTC sent')} title={t('付款仍未入块', 'Payment still pending')}>
          {t(
            'Bitcoin 当前高度为 ' + fmt(data.chain.bitcoin.tipHeight) + '，付款还没有入块。请勿重复支付。',
            'Bitcoin is at block ' +
              fmt(data.chain.bitcoin.tipHeight) +
              '. Your payment is still unconfirmed. Do not pay again.',
          )}
        </Heading>
        <div className="state-order">
          <Row label={t('已发金额', 'Amount sent')} icon="coin">
            {price}
          </Row>
          {deadline}
        </div>
        {simulation && (
          <Button secondary icon="play" onClick={simulation.next}>
            {t('查看付款入块结果', 'See when payment lands')}
          </Button>
        )}
      </>
    );
  if (late && p?.minedAtHeight != null)
    return (
      <>
        <Heading
          tone="bad"
          tag={t('BTC 已入块', 'BTC mined')}
          title={t(
            '付款晚了 ' + (p.minedAtHeight - terms.payDeadlineHeight) + ' 个区块',
            'Payment mined too late',
          )}
        >
          {t(
            '卖家已收到 BTC，但这笔付款无法交付作品。继续等待更多确认也无法改变结果。',
            'The seller received the BTC. This payment cannot deliver the artwork, even with more confirmations.',
          )}
        </Heading>
        <div className="state-order">
          {amount}
          {deadline}
          <Row label={t('实际入块高度', 'Mined at')} icon="box">
            <span className="error">#{fmt(p.minedAtHeight)}</span>
          </Row>
        </div>
        {simulation && (
          <Button secondary icon="play" onClick={simulation.next}>
            {t('查看卖家何时可取回', 'See when reclaim opens')}
          </Button>
        )}
        <Hint icon="alert">{t('已付 BTC 不退，请勿重复付款。', 'BTC is not refunded. Do not pay again.')}</Hint>
      </>
    );
  if (p?.phase === 'waitingForProof' && p.proofHeight !== null) {
    const left = p.proofHeight - p.spvHighestHeight;
    return (
      <>
        <Heading
          tag={t('还差 ' + left + ' 个区块', left === 1 ? 'One more block' : left + ' more blocks')}
          title={t('等待付款证明', 'Waiting for proof')}
        >
          {t(
            '付款已在第 ' +
              p.minedAtHeight +
              ' 块入块。CKB 上的 SPV 已看到第 ' +
              p.spvHighestHeight +
              ' 块，看到第 ' +
              p.proofHeight +
              ' 块后就能取证。',
            'Payment was mined at ' +
              p.minedAtHeight +
              '. SPV on CKB is at ' +
              p.spvHighestHeight +
              '. The proof becomes available at ' +
              p.proofHeight +
              '.',
          )}
        </Heading>
        {proofProgress}
        {simulation && (
          <Button secondary icon="play" onClick={simulation.next}>
            {t('模拟第 ' + p.proofHeight + ' 块到达', 'Simulate block ' + p.proofHeight)}
          </Button>
        )}
        <Hint icon="lock">
          {t('已付款，请勿重复支付。', 'Payment sent. Do not pay again.')}
        </Hint>
      </>
    );
  }
  if (p?.canDeliver && data.order?.state === 'live') {
    const urgent = p.latestSafeMoment;
    return (
      <>
        <Heading
          tone={urgent ? 'normal' : 'ready'}
          tag={urgent ? t('临近取回窗口', 'Window closing') : t('BTC 付款证明已就绪', 'Bitcoin proof ready')}
          title={
            urgent
              ? t('请尽快交付', 'Deliver promptly')
              : bill
                ? t('可以生成回执了', 'Ready for a receipt')
                : artworkStatus
                  ? t('卖家离线也能交付', 'The seller can be offline')
                  : t('可以领取作品了', 'Ready for delivery')
          }
        >
          {urgent
            ? t(
                '尽量在 CKB 中位时间 ' +
                  date(urgent.time) +
                  ' 前完成交付。此后卖家可能先取回作品，已付 BTC 不退。',
                'Aim to deliver before ' +
                  date(urgent.time) +
                  ' by CKB median time. A reclaim can leave you without the artwork or a refund.',
              )
            : bill
              ? t(
                  '任何人都能在 CKB 上提交证明，结清请求并生成回执。',
                  'Anyone can submit the proof on CKB to settle the request and issue a receipt.',
                )
              : t(
                  '任何人都能提交付款证明，无需卖家再次签名。CKB 合约只会把作品交给订单指定的买家。',
                  'Anyone can submit the proof without another seller signature. The CKB contract delivers only to the buyer named in the order.',
                )}
        </Heading>
        {proofProgress}
        <Button action="deliver" disabled={busy} onClick={() => act('deliver')}>
          {bill
            ? t('提交证明，生成回执', 'Submit proof for receipt')
            : t('立即提交证明，领取作品', 'Submit proof to claim artwork')}
        </Button>
        <Hint icon="shield">{t('提交证明不会再次支付 BTC。', 'Submitting proof does not pay BTC again.')}</Hint>
      </>
    );
  }
  return (
    <>
      <Heading title={t('等待更新', 'Waiting for an update')} tag={title}>
        {t('请勿重复付款。', 'Do not pay again.')}
      </Heading>
      {details}
    </>
  );
}
