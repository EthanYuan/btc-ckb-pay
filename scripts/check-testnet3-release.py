"""Validate the recorded Testnet3 locks against the local preflight build."""
import hashlib
import json
from pathlib import Path

repo = Path(__file__).resolve().parents[1]
record = repo / 'deployments/testnet3-v0'
build = repo / 'build/preflight-testnet'
read = lambda p: json.loads(p.read_text(encoding='utf-8'))
profile = read(record / 'pay.testnet.json')
manifest = read(record / 'testnet.json')
template = read(repo / 'deployments/testnet.json')
inventory = read(build / 'inventory.json')
tx = read(record / 'receipt.json')
d = manifest['deployment']


def check(value, message):
    if not value:
        raise SystemExit(message)


check(profile['manifest'] == 'testnet.json' and profile['network'] == template['network'] == 'Testnet3', 'wrong profile')
check(dict(manifest, deployment=None) == template, 'wrong network or confirmation policy')
check(tx['status'] == 'committed' and tx['network'] == 'Testnet3', 'missing deployment receipt')
check(d['version'] == 0 and d['publicSales'] is True, 'unexpected lock version or listing policy')
check(set(profile['proofs']) == {d['spv']['typeHash']}, 'missing or ambiguous proof service')
for field in ('ckbGenesis', 'bitcoinGenesis'):
    check(tx[field] == template[field] == inventory[field], 'genesis mismatch')
for i, (key, name) in enumerate([('order', 'pay-order-lock'), ('htlc', 'htlc-lock')]):
    dep = d[key]
    data = (build / name).read_bytes()
    out = tx['outputs'][i]
    check(dep['cellDep'] == {'out_point': {'tx_hash': tx['hash'], 'index': hex(i)}, 'dep_type': 'code'}, name + ' dependency changed')
    check(out['index'] == i and out['role'] == name and len(data) == out['bytes'], name + ' bytes mismatch')
    check(hashlib.sha256(data).hexdigest() == out['sha256'], name + ' release hash mismatch')
    digest = '0x' + hashlib.blake2b(data, digest_size=32, person=b'ckb-default-hash').hexdigest()
    check(digest == dep['codeHash'] == out['codeHash'], name + ' code hash mismatch')
    check(dep['hashType'] == out['hashType'] == 'data2', 'incorrect hash type')
    check(int(out['capacityShannons']) == (len(data) + 61) * 100_000_000, name + ' capacity mismatch')
fee = sum(int(c['capacityShannons']) for c in tx['inputs']) - sum(int(c['capacityShannons']) for c in tx['outputs'])
check(0 < fee <= 1_000_000 and str(fee) == tx['feeShannons'], 'fee mismatch')
print('Testnet3 receipt matches the preflight build. Recheck live cells before use.')
