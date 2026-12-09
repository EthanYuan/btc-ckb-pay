# Working conventions for agents

This repository is the payment protocol: two locks and an SDK that let wallets, marketplaces and applications accept native BTC for assets on CKB. Read [README.md](README.md) for what it does. The slice plan lives in `PLAN.md`, a local file that is not committed. If it is missing, ask the owner which slice comes next. Slice IDs from the plan stay out of commits, code and documents: readers of the repository cannot look them up.

## Boundaries

- Use the pinned ckb-bitcoin-spv verification crates for Rust and @ckb-ccc/bitcoin for browser and Node clients. Keep Bitcoin parsing, proofs and commitments in those dependencies. Pin both revisions in `scripts/dependencies.sh`.
- **No dependency on `btc-mining-pool-race`, and none the other way.**
- **The SDK does not depend on the demo page.** The demo page calls only the SDK's public interface, so another application can do everything the demo does.
- **A deployed lock is not changed in place.** Each deployment gets its own entry in the deployment info, and the SDK must still recognise orders made under earlier ones so they can be delivered or reclaimed.
- **Networks, lock addresses and the SPV instance come from the deployment info, never from constants in code.** SPV instances do get replaced.
- Use TypeScript and CCC for the SDK and web client. Keep contracts in Rust. The optional delivery command is Rust.
- **Test wallet private keys are never committed.**

## How to work

1. **One slice at a time.** Write the tests first, name them after the rule or case IDs in the design docs, then write the implementation.
2. **Done means `make check` is green.** It uses fixtures only and never touches the network. It currently checks the web app. Checks that need testnet go under `make e2e` and are run by hand at milestones.
3. **A slice lands on main as one commit.** Work on a short-lived branch. The commit message says what is now possible and which rule IDs are covered. Refactors, toolchain changes and doc fixes get their own commits, never mixed with a feature.
4. **Update progress in the same commit.** Update the progress table in both READMEs, and tick the slice in your local `PLAN.md`.
5. **Negative tests must prove they can fail.** Every rule that guards funds has at least one negative test. Before committing, remove the rule temporarily, confirm the test turns red, then restore it.
6. **Stop and report when the implementation disagrees with the design docs.** Do not change a rule on your own. The design doc is fixed first, the code second.
7. **No empty directories or modules up front.** A directory appears with the first code that needs it.

## Languages

- English comes first. Code, comments, commit messages and this file are English only.
- Reader-facing documents exist in English and Chinese: `NAME.md` is English, `NAME.zh-CN.md` is the Chinese translation. Today that means the README; later also anything under `docs/`.
- Change both versions in the same commit. If they disagree, the English one wins.
- The design doc is the exception for now: `docs/design.zh-CN.md` exists in Chinese only, and it is the authority until an English version is added.

## Commits and pushes

- Never push or add a remote without an explicit instruction.
- By default, commit as the machine account `Chengxing-Alter-Ego` and open pull requests from its fork. Use the repository owner's identity only when the owner says so in that very request.
- Name the identity explicitly in every git and gh command. Do not rely on the globally active account. Check the author of the last commit before pushing.
- Approving and merging are done by a human, never by an agent.

## Toolchain

Run `make setup` from the root once, then `make preflight` offline. Use Rust 1.100.0 from `rust-toolchain.toml`, rustfmt, Clippy, clang, Python 3.11+, GNU Make, Node 22.12+ and the `riscv64imac-unknown-none-elf` target.

- Contract tests use ckb-testtool. Bitcoin-side fixtures come from real blocks.

## Design docs

Rules and test cases come from the design docs, written in Chinese:

- [docs/design.zh-CN.md](docs/design.zh-CN.md), 《原生 BTC 付款与购买 Spore PoC 详细设计》 (detailed design): order terms, the rules for each transaction, client checks, the case tables. Rule IDs look like 检-4, 卖-1, 取-1, 交-7; case IDs look like D-55
- [BTCC specification and vectors](https://github.com/Chengxing-Alter-Ego/ckb-bitcoin-spv/tree/fd8ba4257020306c6bae466b0748bd1e42325de0/verification).

Not in any repository: 《原生 BTC 付款与购买 Spore PoC 概要设计》 (outline design; the README covers the same ground) and 《PoC 交付物与仓库拆分》 (deliverables and repository split), with the module table for the payment protocol and the delivery paths in section 6. Their location on the owner's machine is in `AGENTS.local.md`, which is not committed. If you cannot read them, ask the owner.
