.PHONY: setup check

setup:
	bash scripts/dependencies.sh
	cargo fetch --locked

check:
	cargo fmt --all -- --check
	cargo clippy --locked --offline --workspace --all-targets -- -D warnings
	cargo test --locked --offline --workspace
