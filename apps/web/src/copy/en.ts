/**
 * English design references, check explanations and scenario narration.
 *
 * A sentence that states a rule is a `RuleText`: the sentence plus a reference
 * to where docs/design.zh-CN.md says it (a section such as §2.4, a rule ID such
 * as 取-1, or a case ID such as D-72). The check details show the reference alongside the rule. Write such a sentence from the design doc's own sentence and keep
 * its qualifiers: who may act, until when, measured by what. If the design doc
 * does not say it, it does not go on the page.
 *
 * Text between backticks is shown as code.
 */

export interface RuleText {
  text: string;
  ref: string;
}

const rule = (text: string, ref: string): RuleText => ({ text, ref });

/** The two kinds of cell the order lock is used for in this demo. */
type Subject = 'spore' | 'paymentRequest';

/** Words that differ between an order for goods and a payment request (design §2.7). */
const words = {
  spore: { seller: 'seller', buyer: 'buyer', cell: 'order cell', goods: 'asset' },
  paymentRequest: { seller: 'payee', buyer: 'payer', cell: 'request cell', goods: 'request cell' },
} as const;

type Words = { seller: string; buyer: string; cell: string; goods: string };

/** A rule sentence in both wordings. */
const forBoth = (make: (w: Words) => RuleText): Record<Subject, RuleText> => ({
  spore: make(words.spore),
  paymentRequest: make(words.paymentRequest),
});

interface CheckCopy {
  /** The ID as the design doc writes it. */
  label: string;
  topic: string;
  rule: (subject: Subject) => RuleText;
}

const sellerChecks: Record<string, CheckCopy> = {
  'seller-1': {
    label: '卖-1',
    topic: 'Lock identity, terms and SPV instance',
    rule: () =>
      rule(
        "The order lock's code hash and hash type are taken from the deployment info for the current CKB network. The encoded terms parse back unchanged, `mode` is 0 or 1, `spv_type_hash` equals the current instance registered in the deployment info, and the client cell the proof service returns right now belongs to that instance.",
        '§2.6 卖-1',
      ),
  },
  'seller-2': {
    label: '卖-2',
    topic: 'Receiving address',
    rule: () =>
      rule(
        "The wallet's current Bitcoin address is a native SegWit address. Its script equals `payee_script` and equals `0014 ‖ auth value`. The public key the wallet gives is a 33-byte compressed key.",
        '§2.6 卖-2',
      ),
  },
  'seller-3': {
    label: '卖-3',
    topic: 'Recipient and reclaim locks',
    rule: (subject) =>
      subject === 'paymentRequest'
        ? rule("The recipient lock and the reclaim lock are both the payee's own lock.", '§2.7')
        : rule(
            "`refund_lock` is the seller's own lock. With `mode = 0`, `recipient_lock` is the lock the buyer gave; with `mode = 1` it is left empty and `payer_pkh` is required.",
            '§2.6 卖-3',
          ),
  },
  'seller-4': {
    label: '卖-4',
    topic: 'Fee limit, periods and fallback time',
    rule: () =>
      rule(
        "`max_fee` does not exceed the contract's limit. D, c, the waiting period and the SPV stall period are within the agreed ranges, and the stall period is not shorter than the waiting period. The flag of `reclaim_fallback` is absolute timestamp, its low 56 bits are UNIX seconds, and F is between 14 and 90 days after the order is locked.",
        '§2.6 卖-4',
      ),
  },
  'seller-5': {
    label: '卖-5',
    topic: 'Goods and capacity',
    rule: (subject) =>
      subject === 'paymentRequest'
        ? rule("The request cell's capacity is enough to hold the terms.", '§2.7')
        : rule(
            "A Spore for sale has no `mutant[]` parameter. xUDT for sale has args of exactly 32 bytes, or flags whose low 29 bits are 0. The order cell's capacity is enough to hold the terms.",
            '§2.6 卖-5',
          ),
  },
  'seller-6': {
    label: '卖-6',
    topic: 'Price and Bitcoin network',
    rule: () =>
      rule(
        '`amount` equals the price the two sides agreed on. The wallet, the Bitcoin data source and the SPV instance are on the same Bitcoin network.',
        '§2.6 卖-6',
      ),
  },
  'seller-7': {
    label: '卖-7',
    topic: 'Size of the order cell',
    rule: () =>
      rule(
        "The order cell's output is no larger than 480,000 bytes. Above that, no direct-payment order is created.",
        '§2.6 卖-7',
      ),
  },
};

const buyerChecks: Record<string, CheckCopy> = {
  'check-1': {
    label: '检-1',
    topic: 'Order cell and its confirmations',
    rule: () =>
      rule('The order cell is live, and the block that created it has 24 CKB confirmations.', '§2.6 检-1'),
  },
  'check-2': {
    label: '检-2',
    topic: 'Lock identity and terms',
    rule: () =>
      rule(
        "The lock's code hash and hash type both equal the order lock registered in the deployment info for the current CKB network. The terms can be parsed, and `mode = 0`.",
        '§2.6 检-2',
      ),
  },
  'check-3': {
    label: '检-3',
    topic: 'What the cell holds',
    rule: (subject) =>
      subject === 'paymentRequest'
        ? rule('The cell has no type script, and the memo in its data matches the bill.', '§2.7')
        : rule(
            'The order cell holds exactly the goods the page showed and the buyer confirmed. For a Spore: the type and data are that very work, and its content type has no `mutant[]` parameter.',
            '§2.6 检-3',
          ),
  },
  'check-4': {
    label: '检-4',
    topic: 'Receiving script matches the CKB identity',
    rule: (subject) => {
      const w = words[subject];
      return rule(
        `The ${w.seller}'s CKB lock is identified as OmniLock by code hash and hash type, its auth flag is Bitcoin, and no extra mode such as an administrator is enabled. In the lock transaction the inputs are grouped by the ${w.seller}'s full lock; from the signature in the witness of that group's first input the signing digest is rebuilt and the compressed public key recovered. Its HASH160 equals the auth value, and \`payee_script\` equals \`0014 ‖ auth value\`. If no compressed public key can be recovered, or it does not match, the payment stops.`,
        subject === 'paymentRequest' ? '§2.6 检-4, §2.7' : '§2.6 检-4',
      );
    },
  },
  'check-5': {
    label: '检-5',
    topic: 'Recipient and reclaim locks',
    rule: (subject) =>
      subject === 'paymentRequest'
        ? rule("The recipient lock and the reclaim lock are both the payee's lock.", '§2.7')
        : rule("`recipient_lock` is the buyer's own CKB lock, and `refund_lock` is the seller's.", '§2.6 检-5'),
  },
  'check-6': {
    label: '检-6',
    topic: 'Paying address',
    rule: (subject) =>
      subject === 'paymentRequest'
        ? rule('Does not apply to a payment request: the paying address is left empty.', '§2.7')
        : rule(
            'The public key hash of the current wallet address equals `payer_pkh`. If it does not, the client says the order is reserved for another buyer.',
            '§2.6 检-6',
          ),
  },
  'check-7': {
    label: '检-7',
    topic: 'Time left before D and before F',
    rule: () =>
      rule(
        'The current Bitcoin height is at least 15 blocks before D. The flag of `reclaim_fallback` is absolute timestamp, and F, read from its low 56 bits, is at least 7 days after the current CKB time and no later than 90 days after the order cell was created.',
        '§2.6 检-7',
      ),
  },
  'check-8': {
    label: '检-8',
    topic: 'No earlier payment that could deliver',
    rule: (subject) => {
      const w = words[subject];
      return rule(
        `The history of the ${w.seller}'s receiving address holds no payment that would pass the delivery rules: one that carries this order's commitment, whose amount, receiving script and paying input satisfy 交-4 to 交-6, and that was mined no later than D. If there is one, the client does not pay again and goes on to submit the proof. If the mempool holds an unconfirmed payment that satisfies everything else, the ${w.buyer} is told first and by default waits for it to be mined: it may come from another device that imported the same order record. A transaction that only carries the commitment and fails the other conditions does not count.`,
        '§2.6 检-8',
      );
    },
  },
  'check-9': {
    label: '检-9',
    topic: 'SPV instance, depth, periods and fee limit',
    rule: () =>
      rule(
        '`spv_type_hash` equals the current instance registered in the deployment info. `min_depth`, `reclaim_wait` and `reclaim_stall` are each no lower than the agreed value, `reclaim_stall` is not smaller than `reclaim_wait`, and `max_fee` does not exceed the agreed value.',
        '§2.6 检-9',
      ),
  },
  'check-10': {
    label: '检-10',
    topic: 'Reclaim conditions shown and confirmed',
    rule: (subject) => {
      const w = words[subject];
      return rule(
        `The ${w.buyer} is shown when the ${w.seller} can reclaim: once SPV has seen D + c and W has then passed; once SPV has stopped updating for the whole \`reclaim_stall\`; once the fallback time F has come. The client explains that in the last two cases, if the proof has not been submitted yet, the ${w.seller} can reclaim the ${w.goods} and the BTC already paid is not returned. The ${w.buyer} signs only after confirming.`,
        '§2.6 检-10',
      );
    },
  },
  'check-11': {
    label: '检-11',
    topic: 'No pending payment of your own',
    rule: () =>
      rule(
        'The order record saved on this device holds no payment of its own that was sent and is still unconfirmed. If it does, the client first finds out whether that payment was replaced, conflicted or mined, and does not pay twice.',
        '§2.6 检-11',
      ),
  },
  'check-12': {
    label: '检-12',
    topic: 'Amount',
    rule: (subject) =>
      subject === 'paymentRequest'
        ? rule('`amount` equals the amount on the bill.', '§2.7')
        : rule('`amount` equals the price the page showed and the buyer confirmed.', '§2.6 检-12'),
  },
  'check-13': {
    label: '检-13',
    topic: 'One and the same Bitcoin network',
    rule: () =>
      rule(
        "The wallet's network, the Bitcoin data source the client uses, and the SPV instance behind `spv_type_hash` are the same Bitcoin network. The client compares the data source's genesis block hash and confirms that the outputs about to be spent can be found in that data source.",
        '§2.6 检-13',
      ),
  },
  'check-14': {
    label: '检-14',
    topic: 'Size of the delivery transaction',
    rule: () =>
      rule(
        'The size of the delivery transaction, estimated with the payment inputs already selected, does not exceed 500,000 bytes. Above that, the payment stops.',
        '§2.6 检-14',
      ),
  },
  'check-15': {
    label: '检-15',
    topic: 'SPV is updating and proofs can be fetched',
    rule: () =>
      rule(
        "The SPV instance is updating normally: its info cell was created no more than 2 hours ago, the highest height it has seen is no more than 6 blocks behind the Bitcoin tip, and at that height the block hash SPV records matches the Bitcoin data source. The proof service is checked separately: a proof is fetched for a recent Bitcoin transaction, and the client cell it returns is live with a type script hash equal to the order's `spv_type_hash`. If any of this fails, the client does not pay for now.",
        '§2.6 检-15',
      ),
  },
};

export const en = {
  /** Locale used to format dates and numbers. */
  locale: 'en-US',
  timeZoneLabel: 'UTC',

  app: {
    title: 'Pay with Bitcoin',
    tagline: 'Pay with native BTC on Bitcoin, and let a CKB contract deliver the asset.',
    sampleBadge: 'Sample data',
    sampleBanner:
      'Everything on this page is scripted sample data. The page is not connected to a chain, a wallet or a backend: no order, block, address or payment shown here is real.',
    connectWallet: 'Connect wallet',
    walletNotWired: 'Wallet connection is not wired up in this prototype.',
    themeLabel: 'Theme',
    theme: { auto: 'Auto', light: 'Light', dark: 'Dark' },
    refsLabel: 'Design references',
    refsHint: 'Show, next to each sentence that states a rule, the section of the design doc it comes from.',
    refPrefix: 'design',
    pageLabel: 'Demo page',
    designDocUrl: 'https://github.com/EthanYuan/btc-ckb-pay/blob/main/docs/design.zh-CN.md',
  },

  chains: { ckb: 'CKB', bitcoin: 'Bitcoin' },

  player: {
    heading: 'Sample player',
    intro: 'Pick a scripted scenario and step through it. These controls are not part of the demo page.',
    scenarioLabel: 'Scenario',
    stepOf: (index: number, count: number) => `Step ${index} of ${count}`,
    prev: 'Back',
    next: 'Next',
    restart: 'Restart',
    keys: 'The left and right arrow keys step as well.',
    stepsLabel: 'Steps',
  },

  /** Who or what moves the script to a step. */
  actors: {
    seller: 'Seller S',
    buyer: 'Buyer A',
    payee: 'Payee P',
    payer: 'Payer Q',
    anyone: 'Someone else',
    miner: 'Bitcoin block',
    spv: 'SPV update',
    clock: 'Time passes',
  },

  parties: {
    seller: 'Seller S',
    buyer: 'Buyer A',
    payee: 'Payee P',
    payer: 'Payer Q',
  },

  units: {
    day: 'd',
    hour: 'h',
    minute: 'min',
    second: 's',
    sats: (amount: string) => `${amount} sats`,
    ckb: (amount: string) => `${amount} CKB`,
  },

  common: {
    loading: 'Loading…',
    actionFailed: (message: string) => `The action did not go through: ${message}`,
  },

  lanes: {
    bitcoin: 'Bitcoin',
    ckb: 'CKB',
    tipHeight: 'Tip height',
    tipBlock: 'Tip block',
    medianTime: 'Median time',
    medianTimeRule: rule(
      "CKB's median time is the median of the timestamps of the 37 blocks before a block. Whether an absolute time in `since` has come is judged against it.",
      '§2.4',
    ),
    payment: 'Payment',
    paymentNone: 'None',
    paymentUnconfirmed: 'Broadcast, not mined',
    paymentMined: (height: number) => `Mined at height ${height}`,
    deadline: 'Latest payment height D',
    orderCell: 'Order cell',
    requestCell: 'Request cell',
    cellDraft: 'Not created yet',
    cellLive: (confirmations: string) => `Live, ${confirmations} confirmations`,
    cellDelivered: 'Spent by delivery',
    cellReclaimed: 'Spent by reclaim',
    spv: 'SPV instance on CKB',
    spvHeight: 'Highest Bitcoin height seen',
    spvInfoCell: 'Live info cell created',
  },

  order: {
    heading: { spore: 'Order', paymentRequest: 'Payment request' },
    state: {
      draft: 'Not locked yet',
      live: 'Live',
      delivered: 'Delivered',
      reclaimed: 'Reclaimed',
    },
    termsInArgs: rule(
      'The terms are written into the lock args: anyone who reads the order cell reads all the terms.',
      '§2.1',
    ),
    fields: {
      goods: 'Goods',
      sporeGoods: (name: string, contentType: string) => `${name}, content type ${contentType}`,
      requestGoods: 'No asset attached; the cell has no type script',
      memo: 'Memo in the cell data',
      price: 'Price',
      amount: 'Amount',
      payTo: 'Pay to',
      payer: 'Payer',
      recipientLock: 'Recipient lock',
      refundLock: 'Reclaim lock',
      deadline: 'Latest payment height D',
      depth: 'Depth c',
      wait: 'Reclaim wait W',
      stall: 'SPV stall period',
      fallback: 'Fallback time F',
      maxFee: 'Fee limit',
      spv: 'SPV instance',
      cell: 'Cell',
      createdIn: 'Created in CKB block',
      spentBy: 'Spent by',
    },
    fieldNames: {
      price: 'amount',
      payTo: 'payee_script',
      payer: 'payer_pkh',
      recipientLock: 'recipient_lock',
      refundLock: 'refund_lock',
      deadline: 'pay_deadline_height',
      depth: 'min_depth',
      wait: 'reclaim_wait',
      stall: 'reclaim_stall',
      fallback: 'reclaim_fallback',
      maxFee: 'max_fee',
      spv: 'spv_type_hash',
    },
    hints: {
      deadline: rule('The payment must be mined at a height no later than this.', '§1'),
      depth: rule("At least this many blocks on top of the payment's block.", '§1'),
      wait: rule('CKB time.', '§1'),
      stall: rule("CKB time, counted from when the instance's info cell was created.", '§1'),
      fallback: rule('CKB absolute time.', '§1'),
      maxFee: rule(
        "The most a transaction without a signature may spend from the order cell's capacity as its fee. The contract has a hard cap of its own; terms above it count as the hard cap.",
        '§1, 交-7',
      ),
      payerReserved: rule(
        "The public key hash of the buyer's P2WPKH address. The payment builder picks at least one input from that registered address.",
        '§2.1, §2.5',
      ),
      payerAny: rule(
        "All zero: anyone can pay. The payment builder uses the wallet's own spendable inputs, and no address has to be registered beforehand.",
        '§2.1, §2.5',
      ),
    },
    anyPayer: 'Any payer',
    witness: (name: string) => `witness ${name}`,
  },

  seller: {
    heading: {
      spore: 'Seller: check the terms, then lock the order',
      paymentRequest: 'Payee: check the terms, then create the request',
    },
    intro: rule(
      "The order lock runs only when the cell is spent. Nobody checks the terms when an order is created, so an order with wrong terms can still be created. Before signing the lock transaction, the seller's page checks each item below, and creates no order if any one fails.",
      '§2.6',
    ),
    requestIntro: rule(
      "A payment with no asset attached uses the same order lock: a cell with no type script, whose data can hold a memo such as a bill number, with `payer_pkh` all zero and `recipient_lock` = `refund_lock` = the payee's CKB lock. Before creating a request, the payee runs 卖-1 to 卖-7 in the same way; 卖-3 becomes “both locks are the payee's own”, and 卖-5 looks at capacity only.",
      '§2.7',
    ),
    action: { spore: 'Sign and lock the order', paymentRequest: 'Sign and create the request' },
    actionHint: {
      spore: 'The seller signs one CKB transaction.',
      paymentRequest: 'The payee signs one CKB transaction.',
    },
    blocked: 'A check did not pass, so nothing is created.',
    checks: sellerChecks,
  },

  checks: {
    outcome: { pass: 'Pass', fail: 'Stop', notApplicable: 'Does not apply', toConfirm: 'To confirm below' },
  },

  buyer: {
    heading: { spore: 'Buyer: checks before paying', paymentRequest: 'Payer: checks before paying' },
    intro: rule(
      'Before signing, the client checks each item below. If any one fails, it stops and says why.',
      '§2.6',
    ),
    requestIntro: rule(
      'Before paying a payment request, all the checks for an order apply as usual; only the four that concern the goods and the two parties are replaced. The request cell uses the same order lock, so it too can be reclaimed before the payer has submitted the proof.',
      '§2.7',
    ),
    allPass: 'All checks pass.',
    stopped: (count: number) =>
      count === 1 ? 'The client stops: 1 check did not pass.' : `The client stops: ${count} checks did not pass.`,
    observed: {
      confirmations: (have: string, need: number) => `${have} confirmations; ${need} required`,
      beforeDeadline: (blocks: number, need: number) =>
        blocks >= 0
          ? `Bitcoin is ${blocks} blocks before D; at least ${need} required`
          : `Bitcoin is ${-blocks} blocks past D`,
      beforeFallback: (duration: string) => `F is ${duration} away`,
      spv: (age: string, behind: number) =>
        `Info cell created ${age} ago; SPV is ${behind} blocks behind the Bitcoin tip`,
    },
    checks: buyerChecks,
    instruction: {
      heading: 'Payment instruction',
      intro: rule(
        "The buyer's client generates a payment instruction from the order cell, saves it before signing, and lets the buyer export it. Later reconciliation goes by this instruction and the outputs actually on chain.",
        '§2.6',
      ),
      commitment: rule(
        'The payment has exactly one output that starts with `OP_RETURN OP_PUSHBYTES_36 "CKBP"`. Its commitment is computed from the outpoint of the order cell, the hash of the block that created the order cell, and the payment output index.',
        '交-5, §2.5',
      ),
      fields: {
        ckbNetwork: 'CKB network',
        orderOutPoint: 'Order outpoint',
        orderBlockHash: 'Hash of the block that created the order cell',
        payeeScript: 'Receiving script',
        amount: 'Amount',
        payVout: 'Payment output index',
        commitment: 'Commitment',
        deadline: 'D',
        depth: 'c',
        wait: 'Reclaim wait',
        stall: 'SPV stall period',
        fallback: 'Fallback time',
      },
      exportAction: 'Export as JSON',
      fileName: 'payment-instruction.sample.json',
    },
    confirm: {
      label: {
        spore: 'I have read when the seller can reclaim.',
        paymentRequest: 'I have read when the payee can take the request back.',
      },
      where: (heading: string) => `The three conditions are listed on this page under “${heading}”.`,
    },
    action: 'Sign the Bitcoin payment',
    actionHint: {
      spore: 'The buyer signs one Bitcoin transaction.',
      paymentRequest: 'The payer signs one Bitcoin transaction.',
    },
    needConfirm: 'Confirm the reclaim conditions first.',
  },

  afterPaying: {
    heading: 'After paying',
    intro: rule(
      "After paying, three things are shown separately: how far the SPV on chain has got, whether this payment's proof can be fetched, and whether the delivery transaction has confirmed on CKB.",
      '§2.4',
    ),
    facts: {
      spv: 'SPV on chain has seen',
      spvValue: (height: number) => `Bitcoin height ${height}`,
      proof: "This payment's proof",
      proofYes: 'Can be fetched',
      proofNo: 'Cannot be fetched yet',
      proofLate: 'Cannot be used to deliver',
      delivery: 'Delivery transaction on CKB',
      deliveryYes: 'Confirmed',
      deliveryNo: 'Not confirmed',
    },
    phase: {
      unconfirmed: {
        title: 'Payment broadcast, not mined yet',
        rule: rule('The payment must be mined at a height no later than D.', '§1'),
        fact: (tip: number, deadline: number) => `Bitcoin is at height ${tip}. D is ${deadline}.`,
      },
      waitingForProof: {
        title: 'Waiting for the proof',
        rule: rule(
          "When the proof can be submitted depends on the payment's own block height: as soon as CKB has a client cell that has seen at least the payment height plus c. A payment mined early does not have to wait for D + c.",
          '§2.4',
        ),
        fact: (v: { paymentHeight: number; depth: number; proofHeight: number; seen: number }) =>
          `Payment height ${v.paymentHeight} + c ${v.depth} = ${v.proofHeight}. SPV has seen ${v.seen}.`,
      },
      deliverNow: {
        title: 'Deliver now',
        rule: forBoth((w) =>
          rule(
            `The proof can be fetched, so the page says to deliver now. Anyone can submit it for the ${w.buyer}, and delivery needs no signature.`,
            '§2.4, §2.3',
          ),
        ),
        noSafeMomentYet: forBoth((w) =>
          rule(
            `No latest safe moment is shown yet: M₁ can be read only once a client cell has seen D + c. Before that, the ${w.seller} cannot reclaim through the wait.`,
            '§2.4, D-72',
          ),
        ),
        fact: (required: number, seen: number) => `D + c is ${required}. SPV has seen ${seen}.`,
      },
      minedAfterDeadline: {
        title: 'Mined after the latest payment height',
        rule: rule(
          "Delivery requires the payment's block height to be no later than D. A payment mined later than D is rejected.",
          '交-3, D-32',
        ),
        consequence: rule(
          'When a payment is mined later than D, both the BTC and the asset end up with the seller.',
          '§1',
        ),
        fact: (height: number, deadline: number) => `Mined at height ${height}. D is ${deadline}.`,
      },
      delivered: {
        title: 'Delivered',
        rule: {
          spore: rule(
            'The output went to the recipient lock in the order, with the same type and data. Delivery needed no signature.',
            '交-7, §2.3',
          ),
          paymentRequest: rule(
            "After anyone submits the proof, the request cell goes back to the payee's lock, as 交-7 requires.",
            '§2.7',
          ),
        },
      },
    },
    safeMoment: {
      label: 'Latest safe moment to deliver',
      rule: rule(
        "Once a client cell has seen D + c, the client reads M₁ and shows the earlier of M₁ + W and F as the latest safe moment to deliver. It is judged by CKB's median time, not by the block timestamp of any one client cell. Leave time before it for the transaction to confirm.",
        '§2.4',
      ),
      m1: rule(
        "M₁ is CKB's median time before B₁, the first CKB block that created a client cell that has seen at least D + c.",
        '§2.4',
      ),
      m1Value: (time: string) => `M₁ = ${time}`,
      basis: { wait: 'M₁ + W comes before F', fallback: 'F comes before M₁ + W' },
      left: (duration: string) => `${duration} left by CKB median time`,
      passed: 'Passed by CKB median time',
    },
    throughout: {
      heading: 'Shown throughout',
      rule: rule(
        'After paying, the fallback time F and the countdown of the stall condition are shown throughout. The stall period counts from when the info cell was created, not from the moment of payment.',
        '§2.4, D-72',
      ),
      fallback: 'Fallback time F',
      stall: 'Stall condition, if SPV does not update again',
      opensAt: (time: string) => `from ${time}`,
    },
    deliver: {
      action: 'Submit the payment and its proof',
      hint: 'Anyone can do this. No signature.',
    },
    track: {
      label: 'Bitcoin heights that matter for this payment',
      payment: 'payment',
      proof: 'payment + c',
      deadline: 'D',
      deadlinePlusDepth: 'D + c',
      spv: (height: number) => `SPV has seen ${height}`,
    },
  },

  reclaim: {
    heading: {
      spore: 'When the seller can reclaim',
      paymentRequest: 'When the payee can take the request back',
    },
    lead: {
      spore: rule(
        'The seller can reclaim once any one of three conditions is met. Reclaim needs no signature, and the asset can only go back to the lock the seller wrote down in advance.',
        '取-1, §2.4',
      ),
      paymentRequest: rule(
        'When nobody pays the request, the payee takes the capacity back under the reclaim rules: once any one of three conditions is met, without a signature, and only to the lock written down in advance.',
        '§2.7, 取-1, §2.4',
      ),
    },
    race: rule(
      'Delivery has no deadline of its own: as long as the order cell exists, a payment proof that meets the terms can be used. Once a reclaim condition is met, delivery and reclaim can both be sent, and whichever confirms first takes effect.',
      '§2.4, D-37',
    ),
    status: { met: 'Met', notMet: 'Not met' },
    left: (duration: string) => `${duration} left by CKB median time`,
    wait: {
      title: 'After the wait',
      rule: forBoth((w) =>
        rule(
          `The reclaim references one SPV client cell whose highest recorded height is at least D + c. The ${w.seller} then waits W, counted from the timestamp of the block that created that client cell. Whether the wait is over is judged by CKB's median time.`,
          '取-1, §1',
        ),
      ),
      noCell: (required: number, seen: number) =>
        `No client cell has seen D + c (${required}) yet. SPV has seen ${seen}.`,
      cell: (v: { seen: number; created: string; wait: string; opens: string }) =>
        `A live client cell has seen ${v.seen}. The block that created it has timestamp ${v.created}. W is ${v.wait}, so a reclaim that references this cell is valid once CKB's median time reaches ${v.opens}.`,
    },
    stall: {
      title: 'SPV has stopped updating for the whole stall period',
      rule: forBoth((w) =>
        rule(
          `The reclaim references the instance's info cell, which every SPV update consumes and creates anew. Once the live info cell has existed for the whole stall period written in the order, the ${w.seller} can reclaim. When SPV resumes, the update replaces the info cell, and the new one has to last the whole period again.`,
          '取-1, §2.4',
        ),
      ),
      fact: (v: { created: string; period: string; opens: string }) =>
        `The live info cell was created at ${v.created}. The stall period in this order is ${v.period}. If no update replaces the cell, reclaim opens at ${v.opens}.`,
      elapsed: (elapsed: string, period: string) => `${elapsed} of ${period} elapsed`,
    },
    fallback: {
      title: 'Fallback time',
      rule: forBoth((w) =>
        rule(
          `From the fallback time F on, as long as the order still exists, the ${w.seller} can reclaim whatever the state of SPV.`,
          '取-1, §2.4',
        ),
      ),
      fact: (time: string) => `F in this order is ${time}.`,
    },
    action: 'Reclaim',
    actionHint: 'No signature. The cell goes back to the reclaim lock in the order.',
    spent: {
      delivered: 'The cell was delivered. Reclaim no longer applies.',
      reclaimed: {
        spore: rule('Reclaimed: the output went to the reclaim lock in the order, with the same type and data.', '取-2'),
        paymentRequest: rule(
          'Reclaimed: the request cell went back to the reclaim lock in the order.',
          '取-2, §2.7',
        ),
      },
    },
  },

  receipt: {
    heading: 'Receipt',
    intro: rule(
      "The transaction that consumes the request cell with the proof is the receipt. It is found by the request cell's outpoint; its witness holds the Bitcoin transaction that paid the request, from which the txid, the payment output index and the amount are read.",
      '§2.7',
    ),
    branch: rule(
      'A receipt depends on which branch consumed the cell: whether delivered or reclaimed, the request cell goes back to the payee. Only the transaction whose witness is PayProof is the receipt. One whose witness is Reclaim shows only that the request was taken back, not that nobody paid BTC: the payer may have paid and not got the proof in before the reclaim.',
      '§2.7',
    ),
    lookedUp: 'Looked up by outpoint',
    result: {
      live: 'No receipt yet: the request cell is still live.',
      receipt: 'Receipt found',
      reclaimed: 'Request reclaimed; check the BTC payment separately',
      notFound: 'No such request cell is known.',
    },
    reclaimedRule: rule(
      'The payer checks that payment on Bitcoin, using the payment instruction.',
      '§2.7',
    ),
    fields: {
      ckbTx: 'CKB transaction',
      witness: 'Witness',
      btcTxid: 'Bitcoin txid',
      payVout: 'Payment output index',
      amount: 'Amount',
    },
  },

  scenarios: {
    'direct-payment': {
      title: 'Direct payment',
      summary: 'The seller locks a Spore, the buyer pays BTC, and anyone delivers with the proof.',
      steps: {
        draft: {
          title: 'The seller writes the order',
          text: 'Seller S offers Spore 17 to Buyer A for 200,000 sats. The page checks the terms; then the seller signs one CKB transaction that puts the Spore under the order lock.',
        },
        confirming: {
          title: 'Locked; the buyer has to wait',
          text: "The order cell is on CKB. The block that created it has 9 confirmations and 检-1 asks for 24, so Buyer A's client stops.",
        },
        'checks-pass': {
          title: 'All 15 checks pass',
          text: 'About four and a half hours later Buyer A opens the order again. Bitcoin is at height 978, 22 blocks before D. Every check passes. The buyer reads when the seller can reclaim, confirms, and signs one Bitcoin transaction.',
        },
        'waiting-for-proof': {
          title: 'Paid; waiting for the proof',
          text: 'The payment was mined at height 980. The proof needs SPV to have seen 986, and it has seen 985.',
        },
        'deliver-now': {
          title: 'The proof can be fetched: deliver now',
          text: 'SPV has seen 986. Anyone can submit the payment and its proof now. To show the next state, the script lets nobody do so yet; the button on the page delivers at once.',
        },
        'latest-safe-moment': {
          title: 'SPV has seen D + c: a latest safe moment',
          text: "SPV has seen 1006, so the seller's wait has begun. The page adds the latest safe moment to deliver.",
        },
        delivered: {
          title: 'Delivered',
          text: "A third account submitted the payment and its proof. Spore 17 is under Buyer A's lock, and the order cell is spent.",
        },
      },
    },
    'payment-request': {
      title: 'Payment request and receipt',
      summary: 'A CKB user asks for BTC with no asset attached; the transaction that settles the request is the receipt.',
      steps: {
        draft: {
          title: 'The payee writes a request',
          text: 'Payee P asks for 50,000 sats against bill INV-2026-1201. No asset is attached: the request is a cell under the same order lock.',
        },
        'checks-pass': {
          title: 'The payer checks the request and pays',
          text: "The request cell has 30 confirmations. `payer_pkh` is all zero, so Payer Q pays from a wallet whose address was never registered. Four checks read differently for a request.",
        },
        'deliver-now': {
          title: 'Paid; the proof can be fetched',
          text: 'The payment was mined at height 913 and SPV has seen 919. Anyone can submit the proof.',
        },
        receipt: {
          title: 'The receipt',
          text: "The proof was submitted. The request cell went back to Payee P's lock, and the transaction that consumed it is the receipt.",
        },
        'reclaimed-request': {
          title: 'A different request, taken back',
          text: 'The page is now opened on an earlier request of Payee P. It was consumed through the reclaim branch, so the lookup finds no receipt.',
        },
      },
    },
    'seller-reclaims': {
      title: 'Not delivered: the seller reclaims',
      summary: 'Nobody pays. The three reclaim conditions side by side, through an SPV stall that is too short to count.',
      steps: {
        'unpaid-past-deadline': {
          title: 'Nobody has paid, and D has passed',
          text: "Bitcoin is at height 1003, past D, so the buyer's client refuses to start a payment (检-7). None of the three reclaim conditions is met yet.",
        },
        'spv-stalled-two-days': {
          title: 'SPV has not updated for two days',
          text: 'The live info cell is two days old. The stall period in this order is three days, so the stall condition is not met. No client cell has seen D + c either: SPV stopped at 1003.',
        },
        'spv-resumes': {
          title: 'SPV resumes; the stall count starts over',
          text: "One update catches up to height 1736. It replaces the info cell, so the stall period counts from zero again, and it writes a client cell that has seen D + c: the seller's wait begins.",
        },
        'wait-over': {
          title: 'The wait is over',
          text: "CKB's median time has reached the moment the wait ends for that client cell. The seller can reclaim, without signing.",
        },
        reclaimed: {
          title: 'Reclaimed',
          text: "Spore 17 is back under Seller S's reclaim lock, and the order cell is spent.",
        },
      },
    },
    'late-payment': {
      title: 'Payment mined after D',
      summary: 'The buyer pays, but the payment is mined after the latest payment height.',
      steps: {
        'checks-pass': {
          title: 'The buyer pays with 16 blocks to spare',
          text: 'Bitcoin is at height 984, 16 blocks before D; 检-7 asks for at least 15. Every check passes, and Buyer A pays.',
        },
        'unconfirmed-at-deadline': {
          title: 'Bitcoin reaches D; the payment is not mined',
          text: 'In this script the payment is still unconfirmed when Bitcoin reaches height 1000.',
        },
        'mined-after-deadline': {
          title: 'Mined at 1002, after D',
          text: 'The payment is mined two blocks after D. It cannot deliver.',
        },
        'wait-over': {
          title: "The seller's wait is over",
          text: "A client cell that has seen D + c has been on chain for the whole wait, by CKB's median time. The seller can reclaim.",
        },
        reclaimed: {
          title: 'The seller has the asset back',
          text: "Spore 17 is back under Seller S's reclaim lock. The 200,000 sats stay with the seller.",
        },
      },
    },
  },
};
