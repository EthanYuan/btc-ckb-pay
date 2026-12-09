import { copy } from '../copy';
import { translate } from '../mode';
import { Icon } from '../ui';
import { describe, type CheckoutProps } from './decisions';
import { Row } from './parts';

export function Checks(props: CheckoutProps) {
  const { data, lang } = props;
  const report = data.draftChecks ?? data.prePayment;
  if (!report) return null;
  const { bill } = describe(props);
  const L = translate(lang);
  const buyers = [
    L('订单有效性与锁单确认数', 'Live order and required confirmations'),
    L('核对订单合约与条款', 'Order lock and terms'),
    bill ? L('请求不附带商品', 'No goods attached') : L('核对作品内容与类型', 'Artwork contents and type'),
    L('收款地址属于锁单人', 'Payee matches the order signer'),
    bill
      ? L('请求返回收款人', 'Request returns to payee')
      : L('核对收件和取回地址', 'Delivery and reclaim addresses'),
    L('付款钱包与指定买家一致', 'Wallet matches reserved buyer'),
    L('付款和兜底期限充足', 'Payment and fallback windows'),
    L('没有其他可交付的付款', 'No other qualifying payment'),
    L('核对证明服务、等待期和费用上限', 'SPV instance, periods and fee cap'),
    L('已展示取回条件，付款前仍需确认', 'Reclaim conditions for review before payment'),
    L('本机没有待确认的付款', 'No pending local payment'),
    L('付款金额与报价一致', 'Amount matches the quote'),
    L('钱包、节点与 SPV 使用同一网络', 'Wallet, node and SPV networks match'),
    L('交付交易在大小限制内', 'Delivery fits the size limit'),
    L('SPV 和取证服务正常', 'SPV and proof service are available'),
  ];
  const sellers = [
    L('订单合约与 SPV 实例', 'Order lock and SPV instance'),
    L('核对 BTC 收款地址', 'BTC receiving address'),
    L('收件与取回地址', 'Recipient and reclaim addresses'),
    L('费用和取回期限', 'Fees and reclaim conditions'),
    L('商品与容量', 'Goods and capacity'),
    L('金额与网络', 'Price and network'),
    L('订单大小', 'Order size'),
  ];

  const facts = data.prePayment?.facts;
  return (
    <>
      {facts && (
        <>
          <Row label={L('锁单确认数', 'Order confirmations')}>
            {facts.orderConfirmations} / {facts.requiredConfirmations}
          </Row>
          <Row label={L('到期前剩余区块', 'Blocks left')}>{facts.blocksBeforeDeadline}</Row>
          <Row label={L('SPV 落后区块', 'SPV blocks behind')}>{facts.spvBlocksBehindTip}</Row>
        </>
      )}
      <p className="fine">
        {L('展开可查看设计条款的英文说明。', 'Expand a check to see its rule and reference.')}
      </p>
      <ul className="rulelist">
        {report.results.map(({ id, outcome }) => {
          const text = (data.draftChecks ? copy.seller : copy.buyer).checks[id];
          const label = (data.draftChecks ? sellers : buyers)[Number(id.split('-')[1]) - 1];
          const rule = text?.rule(report.subject);
          return (
            <li key={id}>
              <span className="ruleid">{text?.label ?? id}</span>
              <details>
                <summary>{label ?? text?.topic}</summary>
                {rule && (
                  <p lang="en">
                    {rule.text} · {rule.ref}
                  </p>
                )}
              </details>
              <span className={outcome === 'pass' ? 'green' : outcome === 'fail' ? 'warning' : 'muted'}>
                {outcome === 'pass' ? (
                  <>
                    <Icon name="check" size={16} />
                    <span className="sr">{L('通过', 'Passed')}</span>
                  </>
                ) : outcome === 'fail' ? (
                  L('未通过', 'Failed')
                ) : (
                  L('不适用', 'N/A')
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
