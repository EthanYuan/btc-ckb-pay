"""Build both locks without enabling native test dependencies."""
import json
import os
import shlex
import subprocess
import sys
from pathlib import Path

locked = ["--locked", "--offline"]
metadata = json.loads(subprocess.check_output(["cargo", "metadata", "--format-version", "1", *locked]))
std, = [p for p in metadata["packages"] if p["name"] == "ckb-std"]
include = Path(std["manifest_path"]).parent / "c/ckb-c-stdlib/libc"
os.environ["CC_riscv64imac_unknown_none_elf"] = os.environ.get("CLANG", "clang")
os.environ["CC_SHELL_ESCAPED_FLAGS"] = "1"
os.environ["CFLAGS_riscv64imac_unknown_none_elf"] = shlex.join([
    "--target=riscv64", "-march=rv64imc", "-mabi=lp64", "-nostdinc", "-nostdlib",
    "-DCKB_DECLARATION_ONLY", f"-I{include}"
])
args = [*locked, "--release", "--target", "riscv64imac-unknown-none-elf",
        "-p", "pay-order-lock", "-p", "htlc-lock", "--features", "vm"]
if "--lint" in sys.argv:
    subprocess.run(["cargo", "clippy", *args, "--", "-D", "warnings"], check=True)
subprocess.run(["cargo", "build", *args], check=True)
