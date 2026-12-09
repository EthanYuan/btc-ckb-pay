"""Create an offline inventory and a ckb-cli deployment recipe. Never sign or send."""
import argparse
import hashlib
import json
import os
import pathlib
import re

root = pathlib.Path(__file__).resolve().parents[1]
race = (root / "contracts/race").exists()
names = ["mining-pool-race"] if race else ["pay-order-lock", "htlc-lock"]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--network", choices=["testnet"] if race else ["testnet","testnet4"], default="testnet")
parser.add_argument("--lock-args", help="20-byte testnet secp lock args for a local ckb-cli recipe")
args = parser.parse_args()
manifest = json.loads((root / f"deployments/{args.network}.json").read_text())
if manifest["network"] not in ("Testnet3","Testnet4") or manifest["deployment"] is not None:
    raise SystemExit("expected an undeployed testnet manifest")
target = pathlib.Path(os.environ.get("CARGO_TARGET_DIR",root / "target"))
release = target / "riscv64imac-unknown-none-elf/release"
dest = pathlib.Path(os.environ.get("PREFLIGHT_OUT", root / "build" / ("preflight-" + args.network)))
dest.mkdir(parents=True,exist_ok=True)
summary = dict(network=manifest["network"], ckbGenesis=manifest["ckbGenesis"], bitcoinGenesis=manifest["bitcoinGenesis"], deployment=None, contracts=[])
recipe = ["dep_groups = []", ""]
for name in names:
    binary = (release / name).read_bytes()
    if len(binary) >= 512000:
        raise SystemExit("code alone exceeds the transaction size limit")
    if binary[:6] != b"\x7fELF\x02\x01" or binary[18:20] != b"\xf3\x00":
        raise SystemExit("expected a little-endian RISC-V ELF")
    h = "0x" + hashlib.blake2b(binary, digest_size=32, person=b"ckb-default-hash").hexdigest()
    record = dict(name=name,codeHash=h, hashType="data2",bytes=len(binary),
                  minimumSecpCellShannons=str((61+len(binary))*100_000_000))
    if race:
        record["feeCeilingShannons"]=os.environ.get("RACE_FEE_CEILING_SHANNONS","1000000")
    summary["contracts"].append(record)
    (dest/name).write_bytes(binary)
    recipe += ["[[cells]]",f'name = "{name}"','enable_type_id = false',f'location = {{ file = "{name}" }}',""]
if args.lock_args:
    if not re.fullmatch(r"0x[0-9a-f]{40}",args.lock_args) or int(args.lock_args,16)==0:
        raise SystemExit("expected nonzero 20-byte public lock args")
    recipe+=["[lock]",'code_hash = "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8"','hash_type = "type"',f'args = "{args.lock_args}"']
    (dest/"deployment.toml").write_text("\n".join(recipe)+"\n")
payload=json.dumps(summary,indent=2)+"\n"
(dest/"inventory.json").write_text(payload)
print(payload,end="")
