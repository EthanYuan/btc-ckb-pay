# Keyless delivery

Run from the repository root. Use a trusted network profile. The three templates under `config/` are read-only starting points. Use `make e2e PROFILE=deployments/testnet3-v0/pay.testnet.json` to check the Testnet3 release.

```sh
make check-config PROFILE=config/pay.mainnet.json
make e2e PROFILE=config/pay.testnet.json
make e2e PROFILE=config/pay.testnet4.json
make e2e PROFILE=config/pay.mainnet.json
cargo run --locked --offline -p pay-deliver -- prepare build/network.json build/job.json
```

Select a file under `config/`. Its `manifest` path resolves relative to that file. Public manifests in `deployments/` identify the network pair and contain verified code records only. Keep private node URLs and credentials out of version control and browser bundles. To customize, copy the node file to `build/`, preserving its relative path to the manifest. Set `deployment` only after verifying the published code cells. The offline check prints no endpoint. A single combined profile remains supported by the CLI. Use CKB RPC with indexer and transaction history, a Bitcoin Esplora API, and a proof service for the exact instance. The two genesis hashes pin the networks. Obtain the wallet's network separately. Adjusting an endpoint alone cannot switch the chain.

Each deployment has `version: 0`, an `order` code record, an `omni` code record when using same-key verification or public listings, optional `htlc`, `spore` and `xudt` code records, and `spv` with `typeHash` and the full CKB RPC type `script`. In the node file, `proofs` maps each exact SPV type hash to a proof URL. Each code record has `codeHash`, `hashType` and a CKB RPC `cellDep` including its outpoint and dep type. Retain superseded records in `previous`. Existing orders select by code hash, hash type and the pinned SPV hash. Never substitute a newer instance. Profiles must come from a trusted source. The relayer checks endpoint identity, not the publisher's identity.

A job is a JSON object. `order` is a CKB RPC outpoint (`tx_hash` and hex `index`). `bitcoinTxid` is the display txid without a prefix, `payVout` is the zero-based payment index and `feeShannons` is a decimal string. Include `authVin` for a reserved payer and the full RPC `recipientLock` for a recipient chosen at payment time. The SDK can export these inputs. No private keys are used.

- `prepare` checks the live order, its creation header and the payment. It fetches the previous transaction when required and verifies inclusion against a live client, then prints an unsigned CKB delivery. No broadcast.
- `submit` runs the same checks and sends the CKB transaction once. Submission alone does not establish confirmation.
- `watch` retries every 30 seconds, including after client rotation, until the payment is late or an indexed spend is found. Check stderr for persistent service or configuration errors. Stop with Ctrl+C. A job follows one txid. Update it after replacement.
- `receipt` takes a file containing just the order outpoint. It inspects the matching input in a committed spend. A reclaim reports no conclusion about BTC. An unavailable index is an error.

The submit and watch modes can spend a live order on the network selected by the profile. Test with test coins. Fees come only from the allowed order deduction. A separate fee input requires wallet assistance. Direct BTC payments are irreversible even when CKB delivery misses the reclaim window.
