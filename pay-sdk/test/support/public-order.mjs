import { ccc } from "@ckb-ccc/core";
import { Transaction } from "@scure/btc-signer";
import { parseBitcoin } from "@ckb-ccc/bitcoin";
import * as pay from "@btc-ckb/pay";

export function publicOrder(profile, fixture) {
  const base = fixture(),
    { btc, ckb, seller, buyer, source, funds } = base;
  const p = {
    ...profile,
    deployment: { ...profile.deployment, publicSales: true },
  };
  const prev = new Transaction();
  prev.addInput({ txid: "ab".repeat(32), index: 1 });
  prev.addOutput({ amount: 10000n, script: ccc.bytesFrom(seller.btcScript) });
  const anchor = { previousTx: ccc.hexFrom(prev.unsignedTx), vout: 0 };
  const s = { seller: seller.lock, price: 200000n, anchor };
  const raw = new Map(
    [anchor, ...funds].map((c) => [
      parseBitcoin(c.previousTx).txid,
      c.previousTx,
    ]),
  );
  const state = { raw, height: 894 };
  btc.raw = async (id) => {
    if (!raw.has(id)) throw Error("unknown tx");
    return raw.get(id);
  };
  btc.outspend = async (id) =>
    id === parseBitcoin(anchor.previousTx).txid ? state.spend : undefined;
  btc.status = async (id) => (id === state.spend ? state.height : 880);
  function signed(psbt, who, index, flag) {
    const t = Transaction.fromPSBT(ccc.bytesFrom(psbt), {
      allowUnknownOutputs: true,
    });
    t.signIdx(who.key, index, [flag]);
    if (flag === 1) t.finalize();
    return ccc.hexFrom(t.toPSBT());
  }
  function broadcast(psbt) {
    const t = Transaction.fromPSBT(ccc.bytesFrom(psbt), {
      allowUnknownOutputs: true,
    });
    const bytes = ccc.hexFrom(t.extract());
    raw.set(t.id, bytes);
    state.spend = t.id;
    return "0x" + t.id;
  }
  const session = (signer) => ({
    profile: p,
    signer,
    btc,
    walletGenesis: async () => p.bitcoinGenesis,
  });
  async function lock() {
    const tx = pay.lockListing(p, source, s, 6, 1000000n);
    const signed = await pay.fundAndSign(tx, seller, 1000n);
    const point = { txHash: await pay.submit(ckb, signed), index: 0 };
    const order = await pay.loadListing(p, ckb, point);
    const quote = signedQuote();
    return { point, order, quote };
  }
  function signedQuote() {
    return signed(pay.sellerTemplate(s), seller, 0, 131);
  }
  return { ...base, p, s, state, session, signed, broadcast, lock };
}
