import { checkPaymentCommitment } from "./commitment.js";
import { ccc } from "@ckb-ccc/core";
import { sha256 } from "@noble/hashes/sha2.js";
import { Address, NETWORK, TEST_NETWORK, OutScript } from "@scure/btc-signer";
import { parseBitcoin, type Funding } from "@ckb-ccc/bitcoin";
import { ensure, reference, ZERO, type Order, type Profile } from "./order.js";
import type { Candidate } from "./payment.js";
const id = (value: string) => {
  ensure(/^[a-f0-9]{64}$/.test(value), "invalid bitcoin hash");
  return value;
};
const natural = (value: number) => {
  ensure(
    Number.isSafeInteger(value) && value >= 0 && value <= 0xffffffff,
    "invalid bitcoin index",
  );
  return value;
};
export const networkOf = (p: Pick<Profile, "network">) =>
  p.network === "Mainnet" ? NETWORK : TEST_NETWORK;
export function accountScript(p: Profile, address: string) {
  const output = Address(networkOf(p)).decode(address);
  ensure(output, "invalid account");
  return ccc.hexFrom(OutScript.encode(output));
}
type Row = { txid: string; vout: { scriptpubkey: string; value: number }[] };
export class Esplora {
  constructor(
    readonly profile: Profile,
    readonly send: typeof fetch = (...args) => fetch(...args),
  ) {}
  private async get(path: string) {
    const res = await this.send(this.profile.bitcoinApi + path, {
      signal: AbortSignal.timeout(30000),
      redirect: "error",
      cache: "no-store",
    });
    ensure(res.ok, "Bitcoin HTTP " + res.status);
    return res;
  }
  private async text(path: string) {
    return (await (await this.get(path)).text()).trim();
  }
  async height() {
    const s = await this.text("/blocks/tip/height");
    ensure(/^\d+$/.test(s), "missing height");
    return natural(Number(s));
  }
  async hash(n: number) {
    return id(await this.text("/block-height/" + natural(n)));
  }
  async coinbase(n: number) {
    return id(await this.text("/block/" + (await this.hash(n)) + "/txid/0"));
  }
  async raw(txid: string) {
    const hex = ccc.hexFrom(await this.text("/tx/" + id(txid) + "/hex"));
    ensure(parseBitcoin(hex).txid === txid, "wrong Bitcoin transaction");
    return hex;
  }
  async status(txid: string) {
    const s = await (await this.get("/tx/" + id(txid) + "/status")).json();
    if (s.confirmed === false) return null;
    ensure(
      s.confirmed === true &&
        id(s.block_hash) === (await this.hash(natural(s.block_height))),
      "noncanonical BTC payment",
    );
    return natural(s.block_height);
  }
  async position(txid: string, height: number) {
    const p = await (
      await this.get("/tx/" + id(txid) + "/merkle-proof")
    ).json();
    ensure(p.block_height === height, "proof from another block");
    return natural(p.pos);
  }
  async outspend(txid: string, vout: number) {
    const s = await (
      await this.get("/tx/" + id(txid) + "/outspend/" + natural(vout))
    ).json();
    ensure(typeof s.spent === "boolean", "missing outspend");
    return s.spent ? id(s.txid) : undefined;
  }
  async verifyCoins(coins: Funding[]) {
    for (const f of coins) {
      const want = parseBitcoin(f.previousTx);
      ensure(
        parseBitcoin(await this.raw(want.txid)).stripped === want.stripped &&
          want.outputs[f.vout] &&
          !(await this.outspend(want.txid, f.vout)),
        "spent or incorrect wallet input",
      );
    }
    return true;
  }
  async *transactions(script: ccc.Hex) {
    const hash = ccc.hexFrom(sha256(ccc.bytesFrom(script)).reverse()).slice(2);
    const path = "/scripthash/" + hash + "/txs/";
    const pages = new Set<string>();
    for (const kind of ["mempool", "chain"]) {
      let cursor = "";
      while (true) {
        const rows: Row[] = await (await this.get(path + kind + cursor)).json();
        ensure(
          Array.isArray(rows) && !(kind === "mempool" && rows.length >= 50),
          "incomplete Bitcoin history",
        );
        for (const row of rows) {
          id(row.txid);
          ensure(Array.isArray(row.vout), "missing outputs");
          yield row;
        }
        if (kind === "mempool" || rows.length < 25) break;
        cursor = "/" + id(rows.at(-1)!.txid);
        ensure(!pages.has(cursor), "repeated Bitcoin history page");
        pages.add(cursor);
      }
    }
  }
  async candidate(
    o: Order,
    txid: string,
    recipient?: ccc.Script,
  ): Promise<Candidate> {
    const raw = await this.raw(txid),
      tx = parseBitcoin(raw);
    let possible = false;
    for (const [vout, out] of tx.outputs.entries()) {
      if (out.amount < o.terms.amount || out.script !== o.terms.payeeScript)
        continue;
      try {
        checkPaymentCommitment(tx, reference(o), { vout, recipient });
        possible = true;
        break;
      } catch {
        continue;
      }
    }
    if (!possible) return { raw, height: null, recipient };
    const height = await this.status(txid);
    const previous: ccc.Hex[] = [];
    if (o.terms.payerPkh !== ZERO)
      for (const input of tx.inputs) previous.push(await this.raw(input.txid));
    return { raw, height, previous, recipient };
  }
  async *payments(o: Order, recipient?: ccc.Script) {
    for await (const row of this.transactions(o.terms.payeeScript)) {
      if (
        row.vout.some(
          (v) =>
            "0x" + v.scriptpubkey === o.terms.payeeScript &&
            BigInt(v.value) >= o.terms.amount,
        )
      )
        yield await this.candidate(o, row.txid, recipient);
    }
  }
  async median() {
    const tip = await this.height(),
      head = await this.hash(tip);
    const times: number[] = [];
    let hash = head;
    for (let i = 0; i < 11; i++) {
      const block = await (await this.get("/block/" + hash)).json();
      ensure(
        block.id === hash && block.height === tip - i,
        "Bitcoin chain changed",
      );
      times.push(natural(block.timestamp));
      hash = id(block.previousblockhash);
    }
    ensure((await this.hash(tip)) === head, "Bitcoin chain changed");
    return times.sort((a, b) => a - b)[5]!;
  }
}
