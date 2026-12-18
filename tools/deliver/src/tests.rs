use super::*;
use bitcoin::{Amount, ScriptBuf};
use btc_ckb_commit::{digest, output_script, CellSuffix};
fn fixture() -> (LiveOrder, Proof, Deployment, VerifiedProofs) {
    let point = OutPoint::new_builder()
        .tx_hash([3; 32].pack())
        .index(5u32)
        .build();
    let recipient = Script::new_builder()
        .args(Bytes::from(vec![3; 20]).pack())
        .build();
    let order = Order {
        version: 0,
        mode: 0,
        instance: [4; 32],
        payer: [0; 20],
        payee: vec![0x51],
        amount: 200000,
        deadline: 2017,
        depth: 1,
        wait: 3600,
        stall: 7200,
        fallback: pay_protocol::ABS | 1800000000,
        fee: 1000,
        recipient: Some(recipient.as_slice().to_vec()),
        refund: recipient.as_slice().to_vec(),
    };
    let lock = Script::new_builder()
        .code_hash([6; 32].pack())
        .hash_type(4u8)
        .args(Bytes::from(order.encode()).pack())
        .build();
    let live = LiveOrder {
        point,
        block: [5; 32],
        output: CellOutput::new_builder()
            .capacity(70000000000u64)
            .lock(lock)
            .build(),
        data: Bytes::from_static(b"invoice 41"),
    };
    let mut tx: BitcoinTx = deserialize(
        &hex::decode(
            include_str!("../../../build/spv/verification/vectors/481824-12.witness.hex").trim(),
        )
        .unwrap(),
    )
    .unwrap();
    let marker = output_script(&digest(&live.reference(), CellSuffix::Index { index: 0 }));
    tx.output = vec![
        bitcoin::TxOut {
            value: Amount::from_sat(200001),
            script_pubkey: ScriptBuf::from_bytes(order.payee),
        },
        bitcoin::TxOut {
            value: Amount::ZERO,
            script_pubkey: ScriptBuf::from_bytes(marker.to_vec()),
        },
    ];
    let job = Job {
        order: live.point.clone().into(),
        bitcoin_txid: tx.txid().to_string(),
        pay_vout: 0,
        auth_vin: None,
        recipient_lock: None,
        fee_shannons: "1000".into(),
    };
    let proof = payment(&job, tx, None).unwrap();
    let h = format!("0x{}", "06".repeat(32));
    let code = json!({"codeHash":h,"hashType":"data2","cellDep":{"out_point":{"tx_hash":h,"index":"0x0"},"dep_type":"code"}});
    let d:Deployment=serde_json::from_value(json!({"version":0,"order":code,"spore":code,"spv":{"typeHash":h,"script":rpc::Script::from(Script::default()),"proofRpc":"http://localhost:1234"}})).unwrap();
    let v = VerifiedProofs {
        client: OutPoint::default().into(),
        tip_height: 2018,
        proofs: vec![rpc::JsonBytes::from_vec(vec![7; 40])],
    };
    (live, proof, d, v)
}
#[test]
fn d02_receipt_is_the_proven_spend_not_the_reclaim() {
    let (live, mut proof, d, v) = fixture();
    let tx = live.transaction(&d, &mut proof, v, 1000).unwrap();
    assert_eq!(tx.header_deps().get(0).unwrap().as_slice(), &live.block);
    assert_eq!(tx.cell_deps().len(), 2);
    assert_eq!(tx.outputs_data().get(0).unwrap().raw_data(), live.data);
    assert_eq!(
        u64::from(tx.outputs().get(0).unwrap().capacity()),
        69_999_999_000u64
    );
    let result = inspect_spend(&live, &tx).unwrap().unwrap();
    assert_eq!(result["result"], "receipt");
    assert_eq!(result["amountSats"], "200001");
    let reclaim = WitnessArgs::new_builder()
        .lock(Some(Bytes::copy_from_slice(&pay_protocol::EXIT)).pack())
        .build();
    let tx = tx
        .as_advanced_builder()
        .set_witnesses(vec![reclaim.as_bytes().pack()])
        .build();
    assert_eq!(
        inspect_spend(&live, &tx).unwrap().unwrap()["result"],
        "reclaimed"
    );
    let tx = tx
        .as_advanced_builder()
        .set_inputs(vec![CellInput::default()])
        .build();
    assert!(inspect_spend(&live, &tx).unwrap().is_none())
}
#[test]
fn d43_d50_malformed_delivery_is_not_prepared() {
    for fault in ["fee", "block", "vout", "asset", "proof"] {
        let (mut live, mut p, d, mut v) = fixture();
        match fault {
            "block" => live.block[0] ^= 1,
            "vout" => p.vout = 1,
            "asset" => {
                live.output = live
                    .output
                    .as_builder()
                    .type_(Some(Script::default()).pack())
                    .build()
            }
            "proof" => v.proofs.clear(),
            _ => {}
        }
        assert!(
            live.transaction(&d, &mut p, v, if fault == "fee" { 1001 } else { 0 })
                .is_err(),
            "{fault}"
        );
    }
}
#[test]
fn d01_spore_has_a_separate_cobuild_witness() {
    let (mut live, mut p, d, v) = fixture();
    let ty = Script::new_builder()
        .code_hash([6; 32].pack())
        .hash_type(4u8)
        .args(Bytes::from(vec![9; 32]).pack())
        .build();
    live.output = live
        .output
        .as_builder()
        .type_(Some(ty.clone()).pack())
        .build();
    let tx = live.transaction(&d, &mut p, v, 300).unwrap();
    assert_eq!(tx.cell_deps().len(), 3);
    assert_eq!(tx.witnesses().len(), 2);
    let extra = tx.witnesses().get(1).unwrap().raw_data();
    assert_eq!(&extra[..4], &0xff000001u32.to_le_bytes());
    for part in [live.output.lock(), tx.outputs().get(0).unwrap().lock()] {
        assert!(extra
            .windows(part.as_slice().len())
            .any(|w| w == part.as_slice()))
    }
    assert!(transfer_spore(&Script::default(), &ty, &ty).is_err());
}
