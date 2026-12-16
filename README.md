# btc-ckb-pay

English | [简体中文](README.zh-CN.md)

![A bitcoin payment is mined; its proof opens a locked box on CKB, which hands out the asset](docs/images/banner.svg)

Pay with native BTC on Bitcoin, and let a CKB contract deliver the asset.

The buyer sends BTC straight to the seller. Nothing is bridged or wrapped, and nobody holds the money in between. A CKB lock then checks an SPV proof of that payment and hands the asset to the buyer. Anyone can submit the proof, and the seller does not have to sign again.

> **Proof of concept.** Playground is simulated. Live profiles can read both chains. No Pay deployment is registered.

## What it is for

The five uses work independently.

1. **Get paid in BTC as a CKB user.** Create a payment request on CKB. Once the payer has sent the BTC, the CKB transaction that consumes the request with the proof is the receipt.
2. **Buy CKB with BTC.** The buyer needs no CKB beforehand: someone else submits the delivery, and the fee comes out of the order cell.
3. **Buy a Spore with BTC.**
4. **Swap through a hash lock, without SPV.** Either side can back out when the other stalls.
5. **Sell a Spore to the public.** Each purchase and the cancellation spend the same dedicated Bitcoin output. Only the confirmed spend can release the artwork.

Wallets and marketplaces use the two Rust locks and [TypeScript SDK](pay-sdk/README.md). Pay with Bitcoin uses its public API. Playground loads a separate in-memory client.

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

## Public listings

In Playground choose **Artwork → Public listing**. Submit two competing purchases and a cancellation, then choose which one confirms. Submit proof to see the artwork move. This simulation needs no wallet.

On a supported testnet, the seller reserves a P2WPKH output and signs a partial quote after locking the Spore. The buyer verifies the asset, price and seller independently. With a 10,000 sat listing coin and a net price of 200,000 sats, the seller receives 210,000 sats. A cancellation must spend the same coin back to its owner. Both outcomes require proof. An unrecognized spend can leave the artwork locked indefinitely. There is no timeout refund. See the [wallet requirements, SDK calls and recovery steps](pay-sdk/README.md#public-spore-listings).

## Limits you should know

- **A direct payment cannot be refunded.** The BTC goes straight to the seller. If it is mined after the latest payment height, the seller keeps it and can still reclaim the asset. The client refuses to start a payment when too little time is left.
- **A valid payment still needs its proof submitted in time.** Once any of the three reclaim conditions is met, delivery and reclaim race each other, and whichever confirms first takes effect. Only the fallback time is fixed in advance, so the client can show the conditions before paying but cannot give three exact times. The proof can be submitted as soon as an SPV client cell has seen the payment's own block height plus the depth, which can be well before the latest payment height; deliver right away. The seller cannot reclaim through the wait until a client cell has seen the latest payment height plus the depth and CKB's median time has then advanced by the whole waiting period. The client counts from the median time when such a cell first appears, not from the timestamp of any single client cell, and from then on shows the earlier of that deadline and the fallback time as the latest safe moment to deliver. Until the proof can be fetched, the page shows that it is waiting for the proof; once it can, the page says to deliver now. The fallback time and the stall condition are shown throughout. When SPV catches up with the payment only shortly before the fallback time, that window ends at the fallback time. Anyone can submit the proof.
- **The buyer depends on SPV staying alive.** If the SPV client stops updating for the period agreed in the order, three days in the example, the seller can reclaim the asset and the BTC is not returned. The client checks that SPV is updating before paying. The order also carries a far-off fallback time after which the seller can reclaim regardless.
- **With a hash lock, both sides must act on time.** Once the secret is public, a side that waits too long can lose out. The two refund times are each judged by their own chain's median time, so the gap between them is a planning margin and not a guaranteed window. A recovery bundle cannot prove the secret was never revealed: the client records that the secret may be public before it broadcasts the claim, and shows the state as unknown when a bundle without that record is imported. A device that has not broadcast says only that, never that the secret is still private, because another device may have imported the bundle. The seller's client stores the secret as soon as it has seen and verified it.

## Design

The detailed design is in [docs/design.zh-CN.md](docs/design.zh-CN.md): order terms, the rules for each transaction, the checks a client runs before paying, and the test cases. It is in Chinese for now; an English version will follow once the rules settle.

## Try Pay with Bitcoin

Use Node.js 22.12+ and npm. From the repository root run `make setup-js`, then `npm run dev --prefix apps/web`. Open the printed URL. Choose **Playground** to buy a sample Spore or settle a payment request. To start in English, append `?mode=playground&lang=en` to the URL. The default testnet view has no configured deployment. It never substitutes simulated data.

Testnet3 is the default. Select Testnet4 or read-only mainnet in the header. A configured testnet connects to UniSat for CKB and BTC. Verify the amount, script, buyer authorization, deadlines and transaction fee before signing. The Spore swap panel accepts a recovery file and an independently verified agreement hash. The private key stays in page memory. Preserve the file securely. Test actual wallets, Spore type execution and proof service rotation after deployment.

**Replay** offers four scenarios and 22 steps, including a seller reclaim and a late payment. Exit a replay to resume practice. The replay URL records the current step, for example `?mode=playground&lang=en&replay=direct-payment&step=waiting-for-proof`. Reset, reload or leave Playground to clear practice. No wallet is accessed or transaction broadcast. The illustration, chain data, addresses and exported instructions are examples.

Run `make check` in `apps/web` for the web checks alone.

## Build and check the locks

Use Rust 1.100.0 as pinned in `rust-toolchain.toml` with rustfmt, Clippy and the RISC-V target, Python 3.11+, clang, GNU Make and Node.js 22.12+. Run `make setup` once. For existing clones containing both exact revisions, run `bash scripts/dependencies.sh /path/to/spv /path/to/ccc` first. Run `make preflight` offline to check the contracts, SDK, web app and profiles. The command writes RISC-V binaries, CKB code hashes and minimum code cell capacities to `build/preflight-testnet/`. For an unsigned ckb-cli recipe run `python3 scripts/preflight.py --lock-args PUBLIC_LOCK_ARGS` with the deployer's 20-byte public secp lock args. Inspect the recipe from that directory. No command above signs or deploys anything. Record verified on-chain outpoints and SPV identity only after deployment.

The same check packages Testnet4 under `build/preflight-testnet4/`. Add `--network testnet4` to select it. Run `make e2e` for a read-only chain probe.

Both locks cap deductions at 100,000,000 shannons. The version byte is 0. The first union alternative contains the payment proof or the length-prefixed secret. The second contains an empty Molecule table. CKB timestamps are milliseconds. The earliest absolute since rounds creation time up to a whole second before adding the wait.

## Progress

| Milestone | Status |
| --- | --- |
| Order lock: a payment request and its receipt | SPV delivery and three reclaim paths tested in CKB-VM |
| Buy CKB, buy a Spore | Lock checks recipient, capacity, type and data in CKB-VM |
| [Public API example](pay-sdk/test/flow.mjs) | Request a payment, buy and spend the first CKB, buy a Spore or select a recipient offline |
| [TypeScript SDK](pay-sdk/README.md) | CCC signing, payment checks, recovery, delivery and receipt lookup tested offline |
| Playground artwork delivery | See the seller receive BTC while the artwork stays locked on CKB. Anyone can submit proof without another seller signature. CKB delivers the artwork only to the buyer named in the order. |
| Pay with Bitcoin | Artwork and payment requests, wallet checks, receipts, reclaim, swap recovery and isolated Playground replays |
| Network selection | [Separate public manifests and local endpoints](tools/deliver/README.md) for Testnet3, Testnet4 and Mainnet. All three currently have no Pay deployment. |
| Delivery tool | [Prepare, submit, watch and inspect receipts](tools/deliver/README.md) with a network profile |
| Hash lock | CKB-VM claim and refund, Bitcoin signatures and [recovery after reopening](pay-sdk/README.md#swap-a-spore-without-spv) tested offline |
| Recipient chosen at payment time | P2WPKH authorization verified in CKB-VM |
| Public Spore listings | [Terms, competing purchases and cancellation](docs/design.zh-CN.md#8-公开预签卖单) specified |
| Public purchase and cancellation proofs | Require the shared spend, buyer authorization and exact asset return in the order lock (O-01 to O-07, O-12, O-13). |
| Partially signed offers | Rebuild the seller template, sign only the buyer input and identify the actual spend with CCC (O-01, O-03 to O-06, O-09, O-12). |
| Public order settlement | Lock a Spore under an explicitly enabled deployment and recover the canonical purchase or cancellation by outpoint (O-01, O-02, O-07, O-10, O-14). |
| Publish an offer | Verify the seller, reserve the Bitcoin coin locally and sign only after CKB confirmation (O-08, O-09). |
| Buy or cancel a public listing | Bind wallet confirmation to the quoted asset, fee, change and recipient. Save the exact transaction before broadcast (O-09, O-10, O-12, O-14). |
| SDK to VM regression | Run both SDK-built public spends against the compiled order lock and freshly mined local proofs (O-12). |
| Public listing practice | Simulate both buyers and a cancellation in any order. Confirm one spend and submit its proof without a wallet (O-12, O-14). |
| Network listing controls | Inspect a known order, check an independent quote, preview signing and submit a proof on supported testnets (O-08 to O-10, O-14). |
| Concurrent purchase regression | Settle each of three conflicting signed spends, then replace the index response and check the committed receipt (O-12, O-14). |
| Public sale guide | Document the deployment flag, wallet compatibility limits, required independent checks and recovery (O-08 to O-11). |

## Layout

```txt
contracts/pay-order-lock/   Order lock: deliver against a payment proof, reclaim after the deadline
contracts/htlc-lock/        Hash lock
schemas/                    Order terms, payment proof, hash lock terms
pay-sdk/                    TypeScript SDK for CCC wallets and marketplaces
tools/deliver/              Watches orders and submits delivery for the buyer
apps/web/                   Pay with Bitcoin, network and Playground clients
deployments/                Deployment info: networks, lock addresses, SPV instance
docs/                       Order terms, transaction layouts, checks before paying
```

## Dependencies

- The [setup script](scripts/dependencies.sh) pins the [Rust verification crates and vectors](https://github.com/Chengxing-Alter-Ego/ckb-bitcoin-spv/tree/fd8ba4257020306c6bae466b0748bd1e42325de0/verification) and [CCC Bitcoin package](https://github.com/Chengxing-Alter-Ego/ccc/tree/28fac9297c862645996d7db9d7d90fe388b0c49a/packages/bitcoin). It compares the BTCC fixtures before building. Both revisions are on contribution forks.
- The Spore contract and OmniLock, both already deployed on CKB.
- An SPV instance deployed on CKB, and its proof service. The hash lock does not need it.

## License

[MIT](LICENSE)
