import { translate } from '../mode';
import { Avatar, Coin, Icon } from '../ui';
import { canStartPayment, describe } from './decisions';
import { formatNumber as fmt } from './format';
import { Address, Button, Hint, Row, type Screen } from './parts';

export function Ready(props: Screen) {
  const { data, lang, open, act, busy, artwork, simulation } = props;
  const { bill, title, terms, order, price } = describe(props);
  const t = translate(lang);
  const report = data.draftChecks ?? data.prePayment;
  const facts = data.prePayment?.facts;
  const draft = !!data.draftChecks;
  const confirming = !!facts && facts.orderConfirmations < facts.requiredConfirmations;
  const canPay = canStartPayment(data, true);
  const label = draft
    ? t('草稿', 'Draft')
    : confirming
      ? t('锁单确认中', 'Confirming')
      : !canPay
        ? t('暂不可付款', 'Payment blocked')
        : bill
          ? t('等待付款', 'Awaiting payment')
          : t('已为你锁定', 'Reserved for you');
  const applicable = report?.results.filter((it) => it.outcome !== 'notApplicable') ?? [];
  const passed = applicable.filter((it) => it.outcome === 'pass').length;
  const all = passed === applicable.length;
  return (
    <>
      <div className="eyebrow">
        <span className="account">
          <Avatar />
          {bill ? t('收款人', 'Payee') : t('卖家', 'Seller')}
          {simulation ? (bill ? ' P' : ' S') : ''}
        </span>
        <span className={'state-label ' + (!canPay ? 'warning' : '')}>
          <Icon name={draft ? 'file' : confirming ? 'time' : 'lock'} size={15} />
          {label}
        </span>
      </div>
      <div className="art-title">
        <h1 className={bill ? 'invoice-title' : ''}>{title}</h1>
        {!bill && lang === 'zh-CN' && artwork && <span className="english-title">{artwork.en}</span>}
      </div>
      <div className="quote">
        <Coin />
        <span className="number">
          {price.split(' ')[0]} <em>BTC</em>
        </span>
        <small>{fmt(terms.amountSats)} sats</small>
      </div>
      <div className="order">
        <Row label={t('BTC 收款地址', 'BTC paid to')} icon="wallet">
          <Address value={order.payeeBtcAddress} bitcoin open={open} />
        </Row>
        {bill ? (
          <Row label={t('付款用途', 'Purpose')} icon="receipt">
            {t('仅收款，无商品交付', 'Payment only')}
          </Row>
        ) : (
          <Row label={draft ? t('买家收件地址', 'Deliver to') : t('你的收件地址', 'You receive at')} icon="box">
            <Address value={terms.recipientLock?.address} open={open} />
          </Row>
        )}
        <Row label={t('最晚付款高度', 'Mining deadline')} icon="time">
          #{fmt(terms.payDeadlineHeight)}{' '}
          {facts && (
            <span className="deadline">
              {t('还剩 ' + facts.blocksBeforeDeadline + ' 块', facts.blocksBeforeDeadline + ' blocks left')}
            </span>
          )}
        </Row>
      </div>
      {report && (
        <button className="proof-summary" onClick={() => open('checks')}>
          <span className="inline">
            <span className={all ? 'green' : 'warning'}>
              <Icon name="shield" size={20} />
            </span>
            {all
              ? t(passed + ' 项检查通过', passed + ' checks passed')
              : t(
                  passed + ' / ' + applicable.length + ' 项检查通过',
                  passed + ' of ' + applicable.length + ' checks passed',
                )}
          </span>
          <span className="right">
            <span>{t('查看详情', 'Details')}</span>
            <Icon name="right" size={15} />
          </span>
        </button>
      )}
      {draft ? (
        <>
          <Button
            action="lockOrder"
            disabled={busy || !data.draftChecks?.canLock}
            onClick={() => act('lockOrder')}
          >
            {simulation ? t('模拟', 'Simulate ') : ''}
            {bill ? t('发起收款', 'Request payment') : t('锁定作品', 'Lock artwork')}
          </Button>
          <Hint>{t('发起方在 CKB 上签名，锁定订单。', 'The issuer signs on CKB to lock this order.')}</Hint>
        </>
      ) : confirming && facts ? (
        <>
          {simulation && (
            <Button onClick={simulation.next} secondary icon="play">
              {t('模拟等到锁单确认', 'Skip to confirmed order')}
            </Button>
          )}
          <Hint>
            {t(
              '订单有 ' +
                facts.orderConfirmations +
                ' 个确认，达到 ' +
                facts.requiredConfirmations +
                ' 个后才能付款。',
              'The order has ' +
                facts.orderConfirmations +
                ' of ' +
                facts.requiredConfirmations +
                ' required confirmations.',
            )}
          </Hint>
        </>
      ) : canPay ? (
        <>
          <Button action="pay" disabled={busy} onClick={() => open('pay')}>
            {bill ? t('用 BTC 付款', 'Pay with BTC') : t('用 BTC 购买', 'Buy with BTC')}
          </Button>
          <Hint>
            {bill
              ? t(
                  '付款逾期可能无法取得回执，已付 BTC 不退。',
                  'A late payment can leave you without a receipt or refund.',
                )
              : t(
                  '付款超时入块或卖家先取回作品，已付 BTC 不退。',
                  'Late mining or a reclaim before delivery can cost you the BTC.',
                )}{' '}
            <button className="link" onClick={() => open('risks')}>
              {t('了解风险', 'View risks')}
            </button>
          </Hint>
        </>
      ) : (
        <Hint icon="alert">{t('请核对订单和付款检查结果。', 'Review the order and payment checks.')}</Hint>
      )}
    </>
  );
}
