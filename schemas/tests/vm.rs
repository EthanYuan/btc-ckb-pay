use bitcoin::{
    consensus::{deserialize, serialize},
    hashes::{hash160, Hash},
    secp256k1::{Message, Secp256k1, SecretKey},
    Amount, ScriptBuf,
};
use btc_ckb_commit::{digest, output_script, CellReference};
use ckb_bitcoin_spv_prover::{BlockProofGenerator, DummyService};
use ckb_bitcoin_spv_verifier::types::{
    core as spv, packed as wire,
    prelude::{Builder as SpvBuilder, Entity as SpvEntity},
};
use ckb_testtool::{
    builtin::ALWAYS_SUCCESS,
    ckb_types::{
        bytes::Bytes,
        core::{BlockBuilder, ScriptHashType, TransactionBuilder},
        packed::*,
        prelude::*,
    },
    context::Context,
};
use pay_protocol::*;
use sha2::{Digest, Sha256};

mod listings;
#[path = "listings/sdk.rs"]
mod sdk;

fn mine(h: &mut bitcoin::block::Header) {
    while h.validate_pow(h.target()).is_err() {
        h.nonce += 1;
    }
}
// Re-mine the SPV regtest branch after replacing its seal with a payment.
fn prove(raw: &[u8]) -> (Bytes, Vec<u8>) {
    use ckb_bitcoin_spv_verifier::types::prelude::Pack as SpvPack;
    let mut b: bitcoin::Block = deserialize(
        &hex::decode(
            include_str!("../../build/spv/verification/vectors/spv-regtest/2017.block.hex").trim(),
        )
        .unwrap(),
    )
    .unwrap();
    let mut headers: Vec<bitcoin::block::Header> =
        include_str!("../../build/spv/verification/vectors/spv-regtest/2016-2018.headers.hex")
            .lines()
            .map(|s| deserialize(&hex::decode(s).unwrap()).unwrap())
            .collect();
    b.txdata[1] = deserialize(raw).unwrap();
    b.header.merkle_root = b.compute_merkle_root().unwrap();
    mine(&mut b.header);
    headers[1] = b.header;
    headers[2].prev_blockhash = b.header.block_hash();
    mine(&mut headers[2]);
    let mut svc = DummyService::bootstrap(2016, headers[0]).unwrap();
    let before: wire::SpvClient = SpvPack::pack(&svc.tip_client());
    let update = svc.update(headers[1..].to_vec()).unwrap();
    let client: wire::SpvClient = SpvPack::pack(&svc.tip_client());
    before
        .verify_new_client(&client, update, 0)
        .map_err(|e| e as i8)
        .unwrap();
    let merkle = BlockProofGenerator::from_slice(&serialize(&b))
        .unwrap()
        .generate_txoutproof_via_indexes(&[1])
        .unwrap();
    let proof = wire::TransactionProof::new_builder()
        .height(SpvPack::pack(&2017u32))
        .tx_index(SpvPack::pack(&1u32))
        .header_proof(SpvPack::pack(
            &svc.generate_header_proof(2017).unwrap().unwrap(),
        ))
        .transaction_proof(SpvPack::pack(&spv::Bytes::from(merkle)))
        .build();
    (
        Bytes::copy_from_slice(client.as_slice()),
        proof.as_slice().to_vec(),
    )
}
fn lock(n: u8) -> Script {
    Script::new_builder()
        .args(Bytes::from(vec![n; 20]).pack())
        .build()
}
fn run(path: &str, fault: &str) -> Result<u64, String> {
    let mut ctx = Context::default();
    let hash = path == "claim" || path == "refund";
    let file = if hash { "htlc-lock" } else { "pay-order-lock" };
    let elf = std::fs::read(format!(
        "../target/riscv64imac-unknown-none-elf/release/{file}"
    ))
    .unwrap();
    let code = ctx.deploy_cell(elf.into());
    let ok = ctx.deploy_cell(ALWAYS_SUCCESS.clone());
    let plain = ctx
        .build_script_with_hash_type(&ok, ScriptHashType::Data2, Bytes::new())
        .unwrap();
    let instance = lock(4);
    let seller = lock(1);
    let buyer = lock(2);
    let mut point = OutPoint::new_builder()
        .tx_hash([8; 32].pack())
        .index(1u32)
        .build();
    let header = BlockBuilder::default()
        .timestamp(1_700_000_000_001u64)
        .nonce(123u128)
        .build()
        .header();
    let cell = CellReference {
        tx_hash: [8; 32],
        output_index: 1,
        creation_block_hash: header.hash().unpack(),
    };
    let secp = Secp256k1::new();
    let key = SecretKey::from_slice(&sha2::Sha256::digest(
        ctx.create_cell(CellOutput::default(), Bytes::new())
            .as_slice(),
    ))
    .unwrap();
    let pk = key.public_key(&secp).serialize();
    let pkh = hash160::Hash::hash(&pk).to_byte_array();
    let mut order = Order {
        version: 0,
        mode: u8::from(path == "chosen"),
        instance: instance.calc_script_hash().unpack(),
        payer: if path == "request" { [0; 20] } else { pkh },
        payee: [&[0u8, 20][..], &[9; 20]].concat(),
        amount: 200000,
        deadline: 2017,
        depth: 1,
        wait: 3600,
        stall: 86400,
        fallback: ABS | 1_800_000_000,
        fee: 1000,
        recipient: match path {
            "chosen" => None,
            "request" => Some(seller.as_slice().to_vec()),
            _ => Some(buyer.as_slice().to_vec()),
        },
        refund: seller.as_slice().to_vec(),
    };
    let chosen = (path == "chosen").then_some(buyer.as_slice());
    let mut btc: bitcoin::Transaction =
        deserialize(&btc_ckb_testkit::regtest_commitment().transaction).unwrap();
    let mut prev = btc.clone();
    prev.output[0].script_pubkey = ScriptBuf::from_bytes([&[0, 20][..], &pkh].concat());
    btc.input[0].previous_output = bitcoin::OutPoint::new(prev.txid(), 0);
    btc.output[0].script_pubkey = ScriptBuf::from_bytes(order.payee.clone());
    btc.output[0].value = Amount::from_sat(order.amount);
    btc.output[1].script_pubkey = ScriptBuf::from_bytes(
        output_script(&digest(&cell, order.purpose(0, chosen).unwrap())).to_vec(),
    );
    if fault == "two" {
        btc.output.push(bitcoin::TxOut {
            value: Amount::ZERO,
            script_pubkey: ScriptBuf::from_bytes(b"\x6a\x24BTCC".to_vec()),
        })
    }
    let raw = serialize(&btc);
    let (client, inclusion) = prove(&raw);
    let authorization = chosen.map(|r| {
        let msg = btc_tx::StrippedTransaction::parse(&raw)
            .unwrap()
            .p2wpkh_sighash_all(
                0,
                &btc_tx::StrippedTransaction::parse(&serialize(&prev)).unwrap(),
                &pkh,
            )
            .unwrap();
        let mut sig = secp
            .sign_ecdsa(
                &Message::from_digest(if fault == "sig" { [0; 32] } else { msg }),
                &key,
            )
            .serialize_der()
            .to_vec();
        sig.push(if fault == "flag" { 2 } else { 1 });
        Authorization {
            recipient: r.to_vec(),
            key: if fault == "key" {
                vec![3; 33]
            } else {
                pk.to_vec()
            },
            signature: sig,
        }
    });
    let mut proof = Proof {
        tx: raw,
        inclusion,
        vout: 0,
        vin: 0,
        previous: (path != "request").then(|| serialize(&prev)),
        authorization,
    };
    let exits = matches!(path, "wait" | "stall" | "fallback" | "refund");
    let mut secret = vec![8; 32];
    if fault == "long" {
        secret.push(8)
    }
    let h = Htlc {
        version: 0,
        hash: Sha256::digest(&secret).into(),
        refund_since: order.fallback,
        fee: 1000,
        recipient: buyer.as_slice().to_vec(),
        refund: seller.as_slice().to_vec(),
    };
    let mut since = match path {
        "wait" => ABS | 1_700_003_601,
        "stall" => ABS | 1_700_086_401,
        "fallback" | "refund" => order.fallback,
        _ => 0,
    };
    match fault {
        "low" => order.amount += 1,
        "payee" => order.payee[3] += 1,
        "previous" => proof.previous.as_mut().unwrap()[0] ^= 1,
        "no-prev" => proof.previous = None,
        "payer" => order.payer = [5; 20],
        "depth" => order.depth = 2,
        "late" => order.deadline -= 1,
        "instance" => order.instance = [5; 32],
        "proof" => proof.inclusion[9] ^= 1,
        "tx" => proof.tx[0] ^= 1,
        "wrong-point" => point = point.as_builder().index(2u32).build(),
        "no-auth" => proof.authorization = None,
        "wrong-recipient" => {
            proof.authorization.as_mut().unwrap().recipient = seller.as_slice().to_vec()
        }
        "early" => since -= 1,
        "relative" => since |= 1 << 63,
        "bad-mode" => {
            order.mode = 10;
            order.fallback &= MASK
        }
        "height" | "client" => order.deadline += 1,
        "secret" => secret[1] ^= 1,
        "fee-cap" | "cap-ok" => order.fee = u64::MAX,
        "unregistered" => order.payer = [0; 20],
        _ => {}
    }
    let args = if hash { h.encode() } else { order.encode() };
    let sale = matches!(path, "fill" | "cancel")
        .then(|| listings::build(path, fault, &cell, &order, &key));
    let sale = match path {
        "sdk-fill" | "sdk-cancel" => Some(sdk::build(
            path == "sdk-cancel",
            &cell,
            &instance,
            &mut point,
        )),
        _ => sale,
    };
    let args = sale.as_ref().map_or(args, |a| a.0.clone());
    let script = ctx
        .build_script_with_hash_type(&code, ScriptHashType::Data2, args.into())
        .unwrap();
    let witness = if exits {
        EXIT.to_vec()
    } else if hash {
        Htlc::claim(&secret)
    } else {
        proof.encode()
    };
    let (witness, client, sale_target) = match sale {
        Some((_, w, c, target)) => (w, c, Some(target)),
        None => (witness, client, None),
    };
    if fault == "timeout" {
        since = order.fallback;
    }
    let w = WitnessArgs::new_builder()
        .lock(Some(Bytes::from(witness)).pack())
        .build();
    let ty =
        (path != "request" && fault != "duplicate" && fault != "no-type").then(|| plain.clone());
    let data = Bytes::from(vec![8; 701]);
    let cap = 100_000_000_000u64;
    let input = CellOutput::new_builder()
        .lock(script)
        .type_(ty.pack())
        .capacity(cap)
        .build();
    ctx.create_cell_with_out_point(point.clone(), input.clone(), data.clone());
    ctx.insert_header(header.clone());
    ctx.link_cell_with_block(point.clone(), header.hash(), 0);
    let target = if fault == "redirect" {
        lock(9)
    } else if let Some(t) = sale_target {
        t
    } else if exits || path == "request" {
        seller
    } else {
        buyer
    };
    let fee = match fault {
        "fee" => 1001,
        "fee-cap" => HARD_CAP + 1,
        "cap-ok" => HARD_CAP,
        _ => 1000,
    };
    let mut output = input
        .clone()
        .as_builder()
        .capacity(cap - fee)
        .lock(target)
        .build();
    if fault == "melt" {
        output = output.as_builder().type_(None::<Script>.pack()).build()
    }
    let mut tx = TransactionBuilder::default();
    if matches!(fault, "typed" | "twin" | "sponsor") {
        let extra = if fault == "twin" {
            input.clone()
        } else {
            CellOutput::new_builder()
                .lock(plain.clone())
                .type_((fault == "typed").then(|| plain.clone()).pack())
                .capacity(cap)
                .build()
        };
        let p = ctx.create_cell(extra.clone(), Bytes::new());
        tx = tx
            .input(CellInput::new_builder().previous_output(p).build())
            .output(extra)
            .output_data(Bytes::new().pack())
            .witness(w.as_bytes().pack());
    }
    tx = tx
        .input(
            CellInput::new_builder()
                .previous_output(point)
                .since(since)
                .build(),
        )
        .output(output)
        .output_data(
            if fault == "data" {
                Bytes::from(vec![7; 701])
            } else {
                data
            }
            .pack(),
        )
        .witness(w.as_bytes().pack());
    if fault == "duplicate" {
        let second = ctx.create_cell(input, Bytes::new());
        tx = tx
            .input(CellInput::new_builder().previous_output(second).build())
            .output(
                CellOutput::new_builder()
                    .capacity(cap)
                    .lock(lock(7))
                    .build(),
            )
            .output_data(Bytes::new().pack());
    }
    if !hash && path != "fallback" {
        let data = if path == "stall" && fault != "client" {
            Bytes::from(vec![1])
        } else {
            client
        };
        let dep = ctx.create_cell(
            CellOutput::new_builder()
                .type_(Some(instance).pack())
                .build(),
            data,
        );
        ctx.link_cell_with_block(dep.clone(), header.hash(), 0);
        tx = tx.cell_dep(CellDep::new_builder().out_point(dep).build());
        if fault != "no-header" {
            tx = tx.header_dep(header.hash());
        }
    }
    let tx = ctx.complete_tx(tx.build());
    ctx.verify_tx(&tx, 100_000_000).map_err(|e| e.to_string())
}
fn reject(path: &str, faults: &[&str]) {
    for f in faults {
        let e = run(path, f).expect_err(&format!("{path}: {f}"));
        assert!(e.contains("ValidationFailure"), "{path}: {f}: {e}");
    }
}
#[test]
fn d01_d02_d22_a01_h01_valid_paths() {
    for p in [
        "request", "pay", "chosen", "wait", "stall", "fallback", "claim", "refund",
    ] {
        for f in ["", "sponsor"] {
            let c = run(p, f).unwrap_or_else(|e| panic!("{p} {f} {e}"));
            println!("{p} {f} {c} cycles")
        }
    }
}
#[test]
fn d10_d12_d21_d24_d30_d31_d32_d33_d50_reject_invalid_payment() {
    reject(
        "pay",
        &[
            "wrong-point",
            "two",
            "payer",
            "previous",
            "no-prev",
            "low",
            "payee",
            "depth",
            "late",
            "instance",
            "proof",
            "tx",
            "no-header",
            "bad-mode",
        ],
    )
}
#[test]
fn a02_a03_a04_a05_authorization() {
    reject(
        "chosen",
        &[
            "sig",
            "key",
            "flag",
            "no-auth",
            "wrong-recipient",
            "unregistered",
        ],
    )
}
#[test]
fn d35_d39_d53_d60_d62_h13_since() {
    for p in ["wait", "stall", "fallback", "refund"] {
        reject(p, &["early", "relative"])
    }
    for p in ["stall", "wait"] {
        reject(p, &["no-header", "instance"]);
    }
    reject("wait", &["height"]);
    reject("stall", &["client"]);
    assert!(run("fallback", "bad-mode").is_ok());
}
#[test]
fn d40_to_d44_d47_h12_h20_h21_preserve() {
    for p in ["pay", "fallback", "claim", "refund"] {
        reject(
            p,
            &[
                "duplicate",
                "redirect",
                "melt",
                "data",
                "fee",
                "typed",
                "twin",
            ],
        )
    }
}
#[test]
fn d49_fee_ceiling() {
    for p in ["pay", "fallback"] {
        reject(p, &["fee-cap"]);
        assert!(run(p, "cap-ok").is_ok())
    }
}
#[test]
fn h02_length_and_hash() {
    reject("claim", &["secret", "long"])
}

#[test]
fn d44_h21_untyped_duplicate() {
    for path in ["request", "fallback", "claim", "refund"] {
        reject(path, &["duplicate"])
    }
}
