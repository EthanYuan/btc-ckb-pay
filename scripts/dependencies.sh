#!/usr/bin/env bash
# Export immutable public sources. Optional positional arguments are local
# SPV and CCC repositories containing exactly the same Git objects.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build
export_source() {
    local name=$1 repo=$2 sha=$3 local_repo=$4
    shift 4
    local dir="build/$name"
    if [[ -e "$dir" ]]; then
        [[ -f "$dir/.revision" && $(<"$dir/.revision") = "$sha" ]] || {
            echo "$dir has an unknown revision. Move it aside before setup." >&2
            exit 1
        }
        return
    fi
    local stage
    stage=$(mktemp -d "build/$name.XXXXXXXX")
    if [[ -z "$local_repo" ]]; then
        local_repo="$stage/source"
        git init -q "$local_repo"
        git -C "$local_repo" fetch --depth=1 --no-tags "https://github.com/Chengxing-Alter-Ego/$repo.git" "$sha"
    fi
    [[ $(git -C "$local_repo" rev-parse --verify "$sha^{commit}") = "$sha" ]]
    mkdir "$stage/tree"
    git -C "$local_repo" archive "$sha" -- "$@" | tar x -C "$stage/tree"
    printf '%s\n' "$sha" > "$stage/tree/.revision"
    mv -T "$stage/tree" "$dir"
}
export_source spv ckb-bitcoin-spv fd8ba4257020306c6bae466b0748bd1e42325de0 "${1:-}" verification verifier prover Cargo.toml LICENSE
export_source ccc ccc 28fac9297c862645996d7db9d7d90fe388b0c49a "${2:-}" packages/bitcoin
cmp build/spv/verification/vectors/cell-commitment-v0.json build/ccc/packages/bitcoin/test/vectors/cell-commitment-v0.json
