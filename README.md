# btc-ckb-pay

English | [简体中文](README.zh-CN.md)

![A bitcoin payment is mined; its proof opens a locked box on CKB, which hands out the asset](docs/images/banner.svg)

Pay with native BTC on Bitcoin, and let a CKB contract deliver the asset.

The buyer sends BTC straight to the seller. Nothing is bridged or wrapped, and nobody holds the money in between. A CKB lock then checks an SPV proof of that payment and hands the asset to the buyer. Anyone can submit the proof, and the seller does not have to sign again.

> **Status: proof of concept, testnet only, no code yet.**

## What it is for

Four uses, each of which works on its own:

1. **Get paid in BTC as a CKB user.** Create a payment request on CKB. Once the payer has sent the BTC, the CKB transaction that consumes the request with the proof is the receipt.
2. **Buy CKB with BTC.** The buyer needs no CKB beforehand: someone else submits the delivery, and the fee comes out of the order cell.
3. **Buy a Spore with BTC.**
4. **Swap through a hash lock, without SPV.** Either side can back out when the other stalls.

This repository delivers the two locks and an SDK for wallets, marketplaces and applications to integrate. It ships one demo page, and the SDK does not depend on it.

## How a direct payment works

![Diagram of a direct payment: the seller locks the order on CKB, the buyer pays on Bitcoin with a commitment to the order cell, and anyone delivers on CKB with the SPV proof.](docs/images/overview.svg)

One sale takes one Bitcoin transaction and two CKB transactions.

1. **Lock the order.** The seller signs one CKB transaction that puts the asset under the order lock. The terms are written into the lock: the seller's BTC receiving script, the price, the buyer's CKB lock, the seller's reclaim lock, the latest payment height, the required depth and the SPV instance.
2. **Pay.** The buyer waits until the order cell has 24 CKB confirmations, then signs one Bitcoin transaction. It pays the seller's script and carries an `OP_RETURN` commitment to this exact order cell. One payment therefore settles one order only, and a payment made before the order existed cannot be reused. The wait matters because the commitment includes the hash of the CKB block that created the order cell: if that block is reorganised and the order comes back in another block, a payment already made cannot deliver, and the BTC is not returned.
3. **Deliver.** Anyone sends one CKB transaction with the payment and its SPV proof. Neither the seller nor the buyer has to sign it. The order lock releases the asset to the buyer's lock and nowhere else.

**Who is being paid.** The seller lists with a CKB address controlled by a Bitcoin wallet. The first version supports one kind of seller account: an OmniLock address owned by a Bitcoin key, used with a native SegWit (P2WPKH) Bitcoin address. Taproot and other address types are not supported yet. The buyer's client derives the BTC receiving script from that CKB identity and checks it against the order before paying, so the buyer does not have to trust an address pasted into a chat.

**If nobody pays.** The seller takes the asset back without signing. There are three ways to reclaim, and any one of them is enough.

- **After the wait.** The reclaim transaction references one SPV client cell that has already seen the latest payment height plus the depth, and that same cell has been on chain for the whole waiting period. The wait runs from the timestamp of the block that created that cell, and whether it has elapsed is judged by CKB's median time. This is the normal path.
- **SPV has stopped updating.** The reclaim transaction references the SPV info cell, which every update replaces. Once the live info cell is older than the stall period agreed in the order, three days in the example, the seller can reclaim. An update replaces the cell and closes this path again.
- **Fallback time.** From a fixed time written into the order, 30 days after the order is locked in the example, the seller can reclaim without referencing SPV at all.

## Direct payment or hash lock

| | Direct payment | Hash lock |
| --- | --- | --- |
| Transactions | 1 on Bitcoin, 2 on CKB | 2 on Bitcoin, 2 on CKB |
| SPV on CKB | Yes | No |
| After paying, the buyer must | Make sure delivery lands on chain before the seller can first reclaim, by submitting the proof or having someone submit it. The seller can first reclaim when the earliest of the three conditions above is met. Before the buyer pays, the client shows the three conditions | Claim the asset within the time limit |
| To be paid, the seller must | Do nothing; the BTC arrives directly | Claim the BTC with the secret within the time limit |
| Can the BTC be refunded | No | After the deadline the buyer can send a refund. A seller who knows the secret can still claim until that refund confirms, and whichever confirms first decides who gets the BTC |

A third option, used only when needed: the buyer chooses the recipient at payment time by signing it into the Bitcoin transaction, and the order lock verifies that signature.

## Limits you should know

- **A direct payment cannot be refunded.** The BTC goes straight to the seller. If it is mined after the latest payment height, the seller keeps it and can still reclaim the asset. The client refuses to start a payment when too little time is left.
- **A valid payment still needs its proof submitted in time.** Once any of the three reclaim conditions is met, delivery and reclaim race each other, and whichever confirms first takes effect. Only the fallback time is fixed in advance, so the client can show the conditions before paying but cannot give three exact times. The proof can be submitted as soon as an SPV client cell has seen the payment's own block height plus the depth, which can be well before the latest payment height; deliver right away. The seller cannot reclaim through the wait until a client cell has seen the latest payment height plus the depth and CKB's median time has then advanced by the whole waiting period. The client counts from the median time when such a cell first appears, not from the timestamp of any single client cell, and from then on shows the earlier of that deadline and the fallback time as the latest safe moment to deliver. Until the proof can be fetched, the page shows that it is waiting for the proof; once it can, the page says to deliver now. The fallback time and the stall condition are shown throughout. When SPV catches up with the payment only shortly before the fallback time, that window ends at the fallback time. Anyone can submit the proof.
- **The buyer depends on SPV staying alive.** If the SPV client stops updating for the period agreed in the order, three days in the example, the seller can reclaim the asset and the BTC is not returned. The client checks that SPV is updating before paying. The order also carries a far-off fallback time after which the seller can reclaim regardless.
- **With a hash lock, both sides must act on time.** Once the secret is public, a side that waits too long can lose out. The two refund times are each judged by their own chain's median time, so the gap between them is a planning margin and not a guaranteed window. A recovery bundle cannot prove the secret was never revealed: the client records that the secret may be public before it broadcasts the claim, and shows the state as unknown when a bundle without that record is imported. A device that has not broadcast says only that, never that the secret is still private, because another device may have imported the bundle. The seller's client stores the secret as soon as it has seen and verified it.

## Design

The detailed design is in [docs/design.zh-CN.md](docs/design.zh-CN.md): order terms, the rules for each transaction, the checks a client runs before paying, and the test cases. It is in Chinese for now; an English version will follow once the rules settle.

## Checks available in this branch

Run `make setup` once and `make check` offline.

| Change | Check |
|---|---|
| Encode order terms and proof witnesses | `make check` |
| Deliver fixed-recipient BTC orders and reclaim expired orders | `make check` |
| Verify a recipient chosen at Bitcoin payment time | `make check` |
| Claim or refund a hash-locked Spore on CKB | `make check` |
| Verify and relay delivery proofs without a wallet key | `make check` |
| Check the order, goods and reclaim clocks before payment | `make check` |
| Prepare Bitcoin payments and derive CKB delivery outputs | `make check` |
| Save the buyer instruction before signing and recover it after restart | `make check` |
| Read canonical payments, receipt transactions and chain clocks | `make check` |
| Resolve wallet profiles and earlier SPV deployments | `make check` |
| Drive direct orders through the public CCC wallet client | `make check` |
| Sign the Bitcoin hash lock and construct both CKB exits | `make check` |
| Recover both sides of a swap after closing the wallet | `make check` |
| Replay a Bitcoin payment request with a simulated clock | `make check` |
| Simulate Spore purchases and expired orders | `make check` |
| Explain late payments and check each replay in both languages | `make check` |
| Select a network separately from Playground and wallet state | `make check` |
| Display checkout checks, proof details and reclaim clocks | `make check` |
| Render the checkout actions and the resulting receipt | `make check` |
| Run the bilingual checkout and isolate Playground scenarios | `make check` |
| Connect the checkout to CCC wallet and payment evidence | `make check` |
| Resume a hash-locked exchange from a browser backup | `make check` |
