.PHONY: check contracts
contracts:
	python3 scripts/contracts.py --lint

check: contracts
	cargo fmt -- --check
	cargo clippy --locked --offline --workspace --all-targets -- -D warnings
	cargo test --locked --offline --workspace
	npm test --prefix pay-sdk
	cargo test --locked --offline -p pay-protocol --test vm o12_sdk_spends_in_ckb_vm -- --ignored --nocapture
	$(MAKE) -C apps/web check
	python3 scripts/test-preflight.py

PROFILE ?= config/pay.testnet.json
.PHONY: check-config
check-config:
	cargo run --locked --offline -p pay-deliver -- check-config "$(PROFILE)"
.PHONY: e2e
e2e:
	cargo run --locked --offline -p pay-deliver -- status "$(PROFILE)"

.PHONY: setup setup-js preflight
setup-js:
	bash scripts/dependencies.sh
	npm ci --ignore-scripts --prefix build/ccc/packages/bitcoin
	npm run build --prefix build/ccc/packages/bitcoin
	npm ci --ignore-scripts --prefix pay-sdk
	npm run build --prefix pay-sdk
	npm ci --prefix apps/web

setup: setup-js
	cargo fetch --locked

preflight: check check-config
	$(MAKE) check-config PROFILE=config/pay.testnet4.json
	$(MAKE) check-config PROFILE=config/pay.mainnet.json
	python3 scripts/preflight.py
	python3 scripts/preflight.py --network testnet4
	python3 scripts/check-testnet3-release.py
	$(MAKE) check-config PROFILE=deployments/testnet3-v0/pay.testnet.json
