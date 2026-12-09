use super::*;
use pay_protocol::listing::ListingProof;

// The SDK supplies the exact lock arguments, Bitcoin bytes, signature and destination.
// Replace only the mock proof service's inclusion bytes with a mined regtest proof.
pub(super) fn build(
    cancel: bool,
    cell: &CellReference,
    instance: &Script,
    point: &mut OutPoint,
) -> (Vec<u8>, Vec<u8>, Bytes, Script) {
    let out = std::process::Command::new("node")
        .current_dir("../pay-sdk")
        .args([
            "test/support/vm.mjs",
            if cancel { "cancel" } else { "purchase" },
            &hex::encode(cell.creation_block_hash),
            &hex::encode(instance.as_slice()),
        ])
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    let source = String::from_utf8(out.stdout).unwrap();
    let mut lines = source
        .lines()
        .map(|s| hex::decode(s.strip_prefix("0x").unwrap()).unwrap());
    *point = OutPoint::from_slice(&lines.next().unwrap()).unwrap();
    let args = lines.next().unwrap();
    let witness = lines.next().unwrap();
    let mut proof = ListingProof::decode(&witness).unwrap();
    assert_eq!(witness, proof.encode());
    let (client, inclusion) = prove(&proof.payment.tx);
    proof.payment.inclusion = inclusion;
    let destination = Script::from_slice(&lines.next().unwrap()).unwrap();
    assert!(lines.next().is_none());
    (args, proof.encode(), client, destination)
}

#[test]
#[ignore = "make check runs this after building the browser SDK"]
fn o12_sdk_spends_in_ckb_vm() {
    for path in ["sdk-fill", "sdk-cancel"] {
        let cycles = run(path, "").unwrap_or_else(|e| panic!("{path}: {e}"));
        println!("{path}: {cycles} cycles");
    }
}
