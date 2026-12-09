use btc_ckb_commit::CellReference;
use pay_protocol::{Order, Proof};

#[test]
fn wallet_selects_the_same_destination_as_the_lock() {
    let bytes = |line: &str| hex::decode(line).unwrap();
    let mut fields = include_str!("../../pay-sdk/test/authorization.hex")
        .lines()
        .map(bytes);
    let (args, witness, recipient) = (
        fields.next().unwrap(),
        fields.next().unwrap(),
        fields.next().unwrap(),
    );
    let order = Order::decode(&args).unwrap();
    let proof = Proof::decode(&witness).unwrap();
    assert_eq!(order.encode(), args);
    assert_eq!(proof.encode(), witness);
    let cell = CellReference {
        tx_hash: std::array::from_fn(|i| i as u8),
        output_index: 1,
        creation_block_hash: std::array::from_fn(|i| i as u8 + 32),
    };
    assert_eq!(order.destination(&cell, &proof).unwrap(), recipient);
    let mut wrong = cell;
    wrong.output_index = 0;
    assert!(order.destination(&wrong, &proof).is_err());
}
