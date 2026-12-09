import { translate, type Language } from './mode';
import { Icon, Modal } from './ui';

export function PayQuestions({ lang, close }: { lang: Language; close: () => void }) {
  const t = translate(lang);
  const sections = [
    {
      title: t("开始之前", "Getting started"),
      questions: [
        {
          question: t("可以先试一次，不连接钱包吗？", "Can I try this without a wallet?"),
          answer: t(
            "可以。进入「练习场」，在作品订单里模拟购买，或切到「收款请求」模拟付款和查看回执。练习使用模拟资产。切回网络页后，可以查看所选网络的部署状态。",
            "Yes. Open Playground to practice buying artwork, or switch to Payment request to try a payment and find its receipt. Playground uses simulated assets. Switch back to the network view to see its deployment status.",
          ),
        },
        {
          question: t("我只有 BTC，怎样收到第一笔 CKB？", "How do I get my first CKB if I only have BTC?"),
          answer: t(
            "选择卖 CKB 的一对一订单，核对自己的 CKB 收款地址，再按订单付 BTC。任何人都能替你提交付款证明，交付手续费可以从订单预留的容量支付。等交付交易确认，你就能用自己的钱包花这笔 CKB。",
            "Use a direct order selling CKB. Check your CKB receiving address, then pay BTC through that order. Anyone can submit the payment proof. The order can cover the delivery fee. Once delivery confirms, your wallet can spend the CKB.",
          ),
        },
        {
          question: t("买作品时，谁决定收件人？", "Who chooses where the artwork goes?"),
          answer: t(
            "一对一订单可以预先写好收件人，也可以让指定买家付款时签名选择。后一种请保存完整收件地址，交付时还要用。公开卖单的作品和找零都由成交买家的同一把 Bitcoin 钥匙控制。",
            "A direct order can name the recipient in advance or let the designated buyer sign for a recipient at payment. In the latter case, save the full recipient address for delivery. On a public listing, the winning buyer controls the artwork and the change with the same Bitcoin key.",
          ),
        },
      ],
    },
    {
      title: t("付款与交付", "Payment and delivery"),
      questions: [
        {
          question: t("一对一订单付了 BTC，为什么还没收到作品？", "I paid BTC on a direct order. Where is my artwork?"),
          answer: t(
            "先查原付款是否在最晚付款高度或之前入块。等 Bitcoin 达到订单要求的确认数、证明可用后，任何人都可向 CKB 提交交付交易，确认后作品才到账。一对一直付把 BTC 直接付给卖家。若付款入块太晚，或卖家先在 CKB 取回作品，已付 BTC 不会自动退回。",
            "Check whether your original payment was mined by the deadline. Once it has enough Bitcoin confirmations and proof is available, anyone can submit delivery on CKB. The artwork arrives when delivery confirms. A direct payment goes straight to the seller. If it was mined too late or the seller reclaims the artwork first, the BTC stays with the seller.",
          ),
        },
        {
          question: t("关了页面，怎样查付款或收款回执？", "I closed the page. How do I find my payment or receipt?"),
          answer: t(
            "回到原网络，输入订单输出（CKB 交易哈希和输出序号），选择「检查订单和回执」。保留原 BTC 交易 ID，广播超时后也先查这笔交易。收款请求的回执是用付款证明完成这张请求的 CKB 交易。看到「已收回」时还要单独核对 BTC。",
            "Return to the original network, enter the order outpoint (CKB transaction hash and output index) and choose “Inspect order and receipt”. Keep the original BTC transaction ID and check it after a timeout before trying another payment. A request receipt is the confirmed CKB transaction that completes the request using payment proof. If the request was reclaimed, check the BTC payment separately.",
          ),
        },
        {
          question: t("用哈希锁交换时，为什么要保存恢复包？", "Why save the recovery bundle for a hash-lock swap?"),
          answer: t(
            "恢复包让你关页后继续领取或到期退款，请私下保管。买家提交领取作品的交易时，秘密就可能公开，卖家可以凭它领取 BTC，即使 CKB 交易仍未确认。重新打开后分别查两条链上的领取或退款状态。",
            "Keep the recovery bundle private. It lets you resume a claim or refund after closing the page. Submitting the artwork claim can reveal the secret before CKB confirms it. The seller can then claim BTC. On reopening, check the claim or refund on each chain.",
          ),
        },
      ],
    },
    {
      title: t("公开卖单", "Public listings"),
      questions: [
        {
          question: t("我先点了购买，另一位买家先成交，我也会扣款吗？", "Another buyer won after I clicked Buy. Do I pay too?"),
          answer: t(
            "按公开卖单购买时，两份购买和卖家撤单都要花同一枚 Bitcoin 输出。在同一条确认链上只有一笔能成交。另一位买家先确认，你的购买就不能扣走这笔 BTC。先广播还要等确认。请从订单购买，单独向卖家地址转账没有这项保护。",
            "Both purchases and the cancellation spend the same Bitcoin output. Only one can confirm on the same chain. If the other purchase confirms first, yours cannot debit your BTC. Broadcasting first does not secure the artwork. Buy through the listing. A separate transfer to the seller does not have this protection.",
          ),
        },
        {
          question: t("标价 200,000 聪，钱包为什么显示卖家收 210,000 聪？", "The price is 200,000 sats. Why does the seller receive 210,000?"),
          answer: t(
            "这个例子里，卖家先放入自己的一枚 10,000 聪输出。成交时这 10,000 聪和买家出的 200,000 聪一起付回卖家。签名前核对净价、自己承担的矿工费、找零和作品收件人。",
            "In this example the seller contributes a 10,000-sat output. The seller receives those sats back along with the 200,000-sat price. Before signing, check the net price, your miner fee, change and artwork recipient.",
          ),
        },
        {
          question: t("买到了作品或撤了单，作品什么时候到账？", "When does the artwork arrive after a purchase or cancellation?"),
          answer: t(
            "成交要等购买交易在 Bitcoin 确认。撤单则由卖家把专用输出花回自己的 Bitcoin 地址。确认深度足够后，任何人都能提交证明。CKB 确认后，作品交给成交买家或退回卖家。公开卖单没有超时取回，误把专用输出用于别的交易可能让作品长期锁定。",
            "A purchase must confirm on Bitcoin. To cancel, the seller spends the dedicated output back to their Bitcoin address. After enough confirmations, anyone can submit proof. CKB settlement delivers the artwork to the winning buyer or returns it to the seller. Public listings have no timeout reclaim. Spending the dedicated output elsewhere can leave the artwork locked.",
          ),
        },
      ],
    },
  ];
  return (
    <Modal title={t('玩法问答', 'Q&A')} closeLabel={t('关闭', 'Close')} close={close} styleName="pay-questions">
      {sections.map(({ title, questions }) => (
        <section key={title}>
          <h3>{title}</h3>
          {questions.map(({ question, answer }) => (
            <details key={question}>
              <summary>{question}<Icon name="down" size={16} /></summary>
              <p>{answer}</p>
            </details>
          ))}
        </section>
      ))}
    </Modal>
  );
}
