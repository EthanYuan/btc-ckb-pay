.PHONY: setup check

setup:
	bash scripts/dependencies.sh
	cargo fetch --locked
	npm ci --ignore-scripts --prefix build/ccc/packages/bitcoin
	npm run build --prefix build/ccc/packages/bitcoin
	npm ci --ignore-scripts --prefix pay-sdk
	npm run build --prefix pay-sdk
	npm ci --prefix apps/web

check:
	cargo fmt --all -- --check
	cargo clippy --locked --offline --workspace --all-targets -- -D warnings
	python3 scripts/contracts.py --lint
	cargo test --locked --offline --workspace
	npm test --prefix pay-sdk
	npm run typecheck --prefix apps/web
	npm test --prefix apps/web
