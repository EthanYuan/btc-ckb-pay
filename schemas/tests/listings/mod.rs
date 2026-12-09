use super::*;
use pay_protocol::listing::{Listing, ListingProof};

fn omni(pkh: &[u8; 20]) -> Script {
    Script::new_builder()
        .args(Bytes::from([&[4][..], pkh, &[0]].concat()).pack())
        .build()
}

fn out(amount: u64, script: Vec<u8>) -> bitcoin::TxOut {
    bitcoin::TxOut {
        value: Amount::from_sat(amount),
        script_pubkey: ScriptBuf::from_bytes(script),
    }
}

pub(super) fn build(
    path: &str,
    fault: &str,
    cell: &CellReference,
    order: &Order,
    key: &SecretKey,
) -> (Vec<u8>, Vec<u8>, Bytes, Script) {
    let cancel = path == "cancel";
    let secp = Secp256k1::new();
    let pk = key.public_key(&secp).serialize();
    let pkh = hash160::Hash::hash(&pk).to_byte_array();
    let seller = omni(&[9; 20]);
    let buyer = omni(&pkh);
    let target = if fault == "foreign" {
        omni(&[8; 20])
    } else if cancel {
        seller.clone()
    } else {
        buyer.clone()
    };
    let mut listing: bitcoin::Transaction =
        deserialize(&btc_ckb_testkit::regtest_commitment().transaction).unwrap();
    listing.output[1] = out(10000, order.payee.clone());
    let mut funding = listing.clone();
    funding.output[0] = out(250000, [&[0, 20][..], &pkh].concat());
    let mut terms = Listing {
        instance: order.instance,
        anchor: btc_tx::OutPoint {
            txid: listing.txid().to_byte_array(),
            vout: 1,
        },
        amount: 10000,
        price: 200000,
        depth: order.depth,
        fee: order.fee,
        refund: seller.as_slice().to_vec(),
    };
    let mut tx = listing.clone();
    tx.input.truncate(1);
    tx.input[0].previous_output = bitcoin::OutPoint::new(listing.txid(), 1);
    tx.output = vec![out(if cancel { 9500 } else { 210000 }, order.payee.clone())];
    if !cancel {
        let mut pay = tx.input[0].clone();
        pay.previous_output = bitcoin::OutPoint::new(funding.txid(), 0);
        tx.input.push(pay);
        let recipient = if fault == "foreign" {
            omni(&[8; 20])
        } else {
            buyer.clone()
        };
        let purpose = btc_ckb_commit::Purpose::PaymentTo {
            pay_vout: 0,
            recipient_lock_hash: recipient.calc_script_hash().unpack(),
        };
        tx.output.push(out(49500, [&[0, 20][..], &pkh].concat()));
        tx.output
            .push(out(0, output_script(&digest(cell, purpose)).to_vec()));
    }
    match fault {
        "wrong-anchor" => tx.input[0].previous_output.vout = 0,
        "wrong-vout" => terms.anchor.vout = 0,
        "wrong-txid" => terms.anchor.txid[0] ^= 1,
        "anchor-value" => terms.amount -= 1,
        "seller-key" => {
            terms.refund = omni(&[1; 20]).as_slice().to_vec();
            tx.output[0].script_pubkey = ScriptBuf::from_bytes([&[0, 20][..], &[1; 20]].concat());
        }
        "seller-format" => terms.refund = lock(1).as_slice().to_vec(),
        "price" => terms.price = 199999,
        "zero-price" => terms.price = 0,
        "zero-depth" => terms.depth = 0,
        "overflow" => terms.price = u64::MAX,
        "wrong-payee" => tx.output[0].script_pubkey = ScriptBuf::new(),
        "under" => tx.output[0].value = Amount::from_sat(200000),
        "free" => tx.output[0].value = Amount::ZERO,
        "no-fee" => tx.output[0].value = Amount::from_sat(10000),
        "dust" => tx.output[1].value = Amount::from_sat(545),
        "malformed-change" => tx.output[1].script_pubkey = ScriptBuf::new(),
        "double-tag" => tx.output.push(tx.output[2].clone()),
        "extra-in" => tx.input.push(tx.input[0].clone()),
        "extra-out" => tx.output.push(tx.output[0].clone()),
        "nonzero-tag" => tx.output[2].value = Amount::from_sat(1),
        "bad-tag" => tx.output[2].script_pubkey = ScriptBuf::new(),
        _ => {}
    }
    let tx = serialize(&tx);
    let (client, inclusion) = prove(&tx);
    let authorization = (!cancel).then(|| {
        let msg = btc_tx::StrippedTransaction::parse(&tx)
            .unwrap()
            .p2wpkh_sighash_all(
                1,
                &btc_tx::StrippedTransaction::parse(&serialize(&funding)).unwrap(),
                &pkh,
            )
            .unwrap();
        let mut sig = secp
            .sign_ecdsa(&Message::from_digest(msg), key)
            .serialize_der()
            .to_vec();
        sig.push(1);
        Authorization {
            recipient: if fault == "foreign" {
                omni(&[8; 20]).as_slice().to_vec()
            } else {
                buyer.as_slice().to_vec()
            },
            key: pk.to_vec(),
            signature: sig,
        }
    });
    let mut proof = ListingProof {
        listing_tx: serialize(&listing),
        payment: Proof {
            tx,
            inclusion,
            vout: 0,
            vin: u32::from(!cancel),
            previous: (!cancel).then(|| serialize(&funding)),
            authorization,
        },
    };
    match fault {
        "prev-anchor" => proof.listing_tx[0] ^= 1,
        "pay-prev" => proof.payment.previous.as_mut().unwrap()[0] ^= 1,
        "no-buyer" => proof.payment.authorization = None,
        "bad-sig" => proof.payment.authorization.as_mut().unwrap().signature[2] ^= 1,
        "bad-index" => proof.payment.vin ^= 1,
        "bad-pay-index" => proof.payment.vout = 1,
        "unexpected-prev" => proof.payment.previous = Some(serialize(&funding)),
        "wrong-proof" => proof.payment.inclusion[9] ^= 1,
        _ => {}
    }
    let args = terms.encode();
    let mut witness = proof.encode();
    if fault.is_empty() {
        assert_eq!(Listing::decode(&args).unwrap(), terms);
        assert_eq!(ListingProof::decode(&witness).unwrap(), proof);
        for i in 0..args.len() {
            assert!(Listing::decode(&args[..i]).is_err())
        }
        for i in 0..witness.len() {
            assert!(ListingProof::decode(&witness[..i]).is_err())
        }
    }
    if fault == "short" {
        witness.pop();
    }
    if fault == "timeout" {
        witness = EXIT.to_vec();
    }
    (args, witness, client, target)
}

#[test]
fn o01_o07_o12_fill_and_cancel_preserve_the_spore() {
    for path in ["fill", "cancel"] {
        for f in ["", "sponsor"] {
            let cycles = run(path, f).unwrap_or_else(|e| panic!("{path} {f} {e}"));
            println!("{path} {f} {cycles} cycles");
        }
    }
}
#[test]
fn o01_o02_o07_o13_reject_fake_listing_proof_and_time_exit() {
    for path in ["fill", "cancel"] {
        reject(
            path,
            &[
                "wrong-anchor",
                "wrong-vout",
                "wrong-txid",
                "anchor-value",
                "prev-anchor",
                "seller-key",
                "seller-format",
                "zero-price",
                "overflow",
                "zero-depth",
                "depth",
                "instance",
                "wrong-proof",
                "wrong-payee",
                "bad-index",
                "bad-pay-index",
                "extra-in",
                "extra-out",
                "timeout",
                "short",
                "no-header",
                "no-type",
                "data",
                "melt",
                "fee",
                "redirect",
                "typed",
                "twin",
            ],
        );
    }
}
#[test]
fn o03_o04_o05_o13_reject_invalid_purchase_even_if_mined() {
    reject(
        "fill",
        &[
            "wrong-point",
            "price",
            "under",
            "dust",
            "malformed-change",
            "double-tag",
            "nonzero-tag",
            "bad-tag",
            "pay-prev",
            "foreign",
            "bad-sig",
            "no-buyer",
        ],
    );
}
#[test]
fn o06_o13_cancel_requires_an_explicit_return() {
    reject("cancel", &["unexpected-prev", "free", "no-fee"]);
}
