"""Exercise offline packaging against real CKB-VM binaries and both deployment manifests."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import tomllib

root = Path(__file__).resolve().parents[1]
race = (root / "contracts/race").is_dir()
for key in (["testnet"] if race else ["testnet", "testnet4"]):
    with tempfile.TemporaryDirectory(dir=root/"build") as work:
        env = dict(os.environ, PREFLIGHT_OUT=work)
        args = [sys.executable, "scripts/preflight.py", "--network", key]
        public = "0x" + "1a" * 20
        def run(*extra):
            return subprocess.run(args + list(extra), env=env, cwd=root, capture_output=True, text=True)
        for bad in ("0x00", "0x" + "00" * 20, "0x" + "gg" * 20):
            assert run("--lock-args", bad).returncode != 0
        assert run("--network","mainnet").returncode != 0
        proc = run("--lock-args", public)
        assert proc.returncode == 0, proc.stderr
        dest = Path(work)
        inventory = json.loads((dest / "inventory.json").read_text())
        recipe = tomllib.loads((dest / "deployment.toml").read_text())
        assert recipe["lock"]["args"] == public and recipe["dep_groups"] == []
        assert len(recipe["cells"]) == len(inventory["contracts"]) == (1 if race else 2)
        for info, cell in zip(inventory["contracts"], recipe["cells"]):
            blob = (dest / cell["location"]["file"]).read_bytes()
            assert len(blob) == info["bytes"] and len(blob) < 512000
            assert cell["name"] == info["name"] and cell["enable_type_id"] is False
            assert info["codeHash"] == "0x"+hashlib.blake2b(blob,digest_size=32,person=b"ckb-default-hash").hexdigest()
            assert int(info["minimumSecpCellShannons"]) == (61+len(blob))*100000000
        assert inventory["deployment"] is None and inventory == json.loads(proc.stdout)
        print(inventory["network"], "offline inventory and unsigned deployment recipe OK")
