# Pay with CCC

[简体中文](README.zh-CN.md)

This local TypeScript package works with CCC signers and clients. Follow the [root setup](../README.md#build-and-check-the-locks) first. The package includes no wallet keys, UI, matching service or background process. An existing wallet, site or seller can share a CKB outpoint and a quote directly. A caller must trust its own network profile, quote and recipient. Never take the deployment from an order link.

## Direct flow

Run `npm test --prefix pay-sdk` from the repository root. The [complete example](test/flow.mjs) uses the public package entry for signing, reopening, delivery, receipts and signing a spend of the first CKB received. CCC and Bitcoin signatures use ephemeral keys. Nodes, proofs and confirmations are in-memory fixtures. Separate CKB-VM tests exercise the lock rules.

1. Load the public deployment manifest and the corresponding local [node settings](../tools/deliver/README.md). Call `connectProfile(manifest, nodes)` to construct the profile. Create the wallet with the client returned by `networkClient(profile)`. Supply `walletGenesis` as an async function reading the connected wallet's current Bitcoin network independently. A testnet address prefix cannot distinguish the test chains. Profiles without a deployment only support network diagnostics.
2. Construct a `Draft` and a `Quote`. Amounts are bigint in satoshis and shannons. For a separate receiving key, set `draft.terms.payeeScript` and `quote.payeeScript` to `pay.accountScript(profile, address)`. The seller may use a regular CKB signer. The buyer obtains the address independently from the agreed quote. Omitting `quote.payeeScript` requires Bitcoin OmniLock and matching P2WPKH verification with no fallback. A request uses a zero payer hash, the seller as both recipient and refund lock, and an agreed memo. A purchase binds the buyer's P2WPKH hash and the exact Spore, minimum net CKB or xUDT type and amount. Mode 1 commits to the buyer's chosen lock at payment time. Call `prepareOrder(session, draft, quote, source)` then `submit(signer.client, signed)`. The order is output zero. Keep the generated outpoint.
3. Review before signing. The wallet supplies UTXOs including the previous transaction hex. The wallet network reader must fail if the network cannot be identified. Use persistent storage for direct instructions. Show the amount, recipient, selected inputs, exact fee, change, cutoffs and reclaim risks. An irreversible BTC payment can outlive the proof window. A seller can reclaim during a prolonged SPV outage or at the absolute fallback. BTC is never returned by that reclaim.

```ts
import * as pay from "@btc-ckb/pay"

const btc = new pay.Esplora(profile)
const session = { profile, signer, walletGenesis, btc }
const request = { ...session, point, quote, funds, fee, storage, confirmed: false }
const review = await pay.reviewPayment(request)
// Display review.checks and review.plan.instruction. Only check-10 awaits consent.
if (approved) {
  const record = await pay.pay({ ...request, confirmed: true })
  const job = pay.relayJob(review.plan, record.txid, feeShannons)
  // Give the job to an optional delivery runner only with the user's consent.
}
```

4. Call `recover(profile, client, btc, point, storage, recipient)` after reopening. It checks the creating block, canonical CKB spend, output history including the mempool, and spends of saved inputs. A local pending txid blocks retries even on broadcast timeout. Investigate replaced or conflicting payments before clearing that record. Preserve the full chosen lock when exporting a mode 1 instruction. A reclaimed request gives no conclusion about BTC. Use `receipt(client, order)` for CKB-only lookup.
5. Check `deliveryState` with a matched txid, then build with `prepareDelivery(profile, client, btc, point, txid, feeShannons, recipient)`. The lock checks inclusion during CKB execution. The health probe checks the proof service, position, depth and instance. It cannot guarantee that a future proof will be available. Rebuild after a client rotation. Use `reclaimState` and `prepareReclaim` for wait, stall and fallback. Pass the result to `submit` to run CKB preflight and broadcast. A send result is not a confirmation.
6. A closed page runs no code. The buyer can return, or an independent [delivery tool](../tools/deliver/README.md) can keep trying with the job. No Pay server is required. A network endpoint still needs to expose CKB history, Bitcoin Esplora and the configured proof API to the calling application. Check browser CORS and availability.

The package is private and built from local sources. Offline tests use injected clients and generated keys. Run `node pay-sdk/scripts-network.mjs config/pay.testnet.json` from the root to query real network identities and tips without signing. Real-wallet signing, deployed order lifecycles and live Spore transfers require separate verification.

## Swap a Spore without SPV

Supply a `SwapConfig` with the network name, two genesis hashes and registered Spore and hash-lock code records. No proof endpoint or order lock is involved. Verify both chains independently. Use a protected, durable vault implementing `Journal`. Recovery bundles include private keys and possibly the secret. Keep them encrypted outside the public site. Never log them, share them with the other party or pass them to a delivery runner.

1. Each party calls `party` locally. Exchange only the public keys and the buyer's secret hash. Call `agree` with the actual Spore. Compare `agreementHash` independently. Create a `newBundle` per party, export privately, then read it back through `verifyBackup` before funding. The digest is CKB hash of UTF-8 JSON containing ordered name/value pairs. The source lists the field order.
2. The buyer pays the exact `fundingRequest` amount to its P2WSH address using an ordinary wallet. Run `reopenSwap` with both clients. It scans by script, checks replacements, reports ambiguous matches and refreshes the recovery locations. Export again when `backupChanged` is true. Use fresh chain observations and `clocks` for every action. The seller checks funding by two hours and requires three hours left before the CKB refund. Use `sporeDeposit`, `fundAndSign` and `submit`.
3. The buyer waits for 24 CKB confirmations. `claimSpore` stops an hour before the CKB refund using the later of local time and the CKB tip. It persists possible disclosure before returning a witness, including before any RPC preflight. The seller can pass the pending claim ID to `observeClaim` or its transaction to `observeSecret`. The application supplies pending transactions or IDs from a wallet, peer or node. Committed claims are found on reopening. The seller immediately saves a verified secret and uses `bitcoinSpend` and `broadcastBitcoin`. Rebuild with a higher fee to replace a pending seller claim.
4. CKB refund opens when its median reaches eight hours after agreement. Use `refundSpore`. Bitcoin refund opens when its median strictly exceeds sixteen hours after agreement. Use the buyer bundle with `bitcoinSpend`. The two outcomes are independent. Disclosure can allow both parties to race for BTC even when the CKB claim disappears. Retain this warning on every device. Use `loadBundle` locally or `importBundle` with the agreed digest on a new device. Without disclosure evidence an import reports unknown. An uninterrupted local record can establish only that this device has not broadcast.

## Public Spore listings

A buyer and the seller both have a way to spend the same dedicated Bitcoin output. Every other buyer also needs that output. Only one of these transactions can confirm on the same Bitcoin chain. A pending transaction can lose the race. An unrelated transfer to the seller has no such protection.

**Deployment.** Use a new order lock code hash that implements the public proof branch. Add `"publicSales": true` to that deployment object in the trusted testnet manifest, alongside `order`, `spv`, `omni` and `spore`. Keep the old deployment in `previous` with its original capability flags. Retain proof endpoints for each instance in the separate local profile. Never enable this flag for an old binary. The checked-in manifests remain unconfigured. The public workflow supports Testnet3 and Testnet4. The mainnet interface is read-only.

1. **Reserve and lock.** Use a native P2WPKH coin at the seller's Bitcoin OmniLock identity. Check for associated assets and exclude it from other orders, automatic spending and consolidation in the wallet. The SDK reservation covers only callers sharing the same storage. Confirm that the wallet supports signing input 0 with `SINGLE | ANYONECANPAY` on an incomplete, temporarily underfunded PSBT. Set `dedicated` and `supportsPartialSigning` only after these checks. Call `createListing(session, draft)`. Keep the returned CKB outpoint. If submission loses its reply, reconcile the recorded CKB transaction before reusing the coin.
2. **Publish.** Wait for the configured CKB confirmations, at least 24. Call `signListing(session, point)` and share its JSON and the outpoint. For a 10,000 sat coin and 200,000 sat price, input 0 must pay the seller 210,000 sats at output 0. The seller signs only input 0. A wallet may refuse this signature. Never replace it with an ordinary transfer.
3. **Buy or cancel.** A purchase intent includes the independently verified price, seller lock hash, Spore ID, data hash, signed quote, one native P2WPKH funding output, fee and persistent storage. Change and the artwork go to the same Bitcoin identity. A cancellation intent requires the seller wallet and spends only the reserved coin back to that wallet, less the fee. Call `reviewListing(session, intent)`, display the outpoints, net debit, fee, change or return and recipient. After the user confirms, call `executeListing(session, intent, review.reviewId)`. The wallet signs only its input with SIGHASH_ALL. A saved spend blocks a second attempt. Use `savedListing(profile, point, storage)` to inspect the exact transaction if the broadcast reply is missing.
4. **Recover and settle.** Call `listingProgress(profile, client, btc, point)` after reopening. A replacement can have a new txid. Only the actual confirmed spend determines the result. At `ready`, obtain a proof with `prepareListingSettlement(profile, client, btc, point, feeShannons)` and pass the resulting CKB transaction to `submit`. The TypeScript SDK and the network checkout support permissionless submission. The optional Rust command handles direct orders only. Wait for `delivered` or `returned` and verify the receipt. During outages keep the record and retry proof lookup, never payment.

**Limits.** No timeout or service outage releases the artwork. Spending the reserved coin outside the two recognized formats, including a malformed purchase that pays the seller, can strand the artwork indefinitely. Confirmed BTC payments have no automatic refund. A chain reorganization can still invalidate a payment or its order reference. Signing compatibility, a deployed Spore type and complete live proof submission still require testnet verification.

See the executable [seller flow](test/support/offer.mjs), [buyer and cancellation flow](test/support/execution.mjs) and [three competing spends](test/support/competition.mjs). Run `make check` at the repository root for the SDK-to-VM test. It uses local Bitcoin headers and a substitute CKB type script.
