use ckb_gen_types::{packed::Script, prelude::*};
use pay_protocol::*;
fn order() -> Order {
    let lock = Script::default().as_slice().to_vec();
    Order {
        version: 0,
        mode: 0,
        instance: [7; 32],
        payer: [0; 20],
        payee: vec![0, 20],
        amount: 200000,
        deadline: 1000,
        depth: 6,
        wait: 3600,
        stall: 259200,
        fallback: ABS | 1800000000,
        fee: 1000000,
        recipient: Some(lock.clone()),
        refund: lock,
    }
}
#[test]
fn d53_strict_molecule_even_when_mode_is_reclaim_only() {
    let mut o = order();
    o.mode = 9;
    let data = o.encode();
    assert_eq!(Order::decode(&data).unwrap(), o);
    for i in 0..data.len() {
        assert!(Order::decode(&data[..i]).is_err())
    }
    for i in 0..15 {
        let mut d = data.clone();
        d[i * 4..i * 4 + 4].fill(255);
        assert!(Order::decode(&d).is_err())
    }
    let mut b = data.clone();
    b.push(1);
    assert!(Order::decode(&b).is_err());
}
#[test]
fn d49_fee_is_capped_and_d35_since_is_absolute() {
    assert_eq!(minimum(200_000_000, u64::MAX), Ok(100_000_000));
    assert_eq!(minimum(5, 6), Err(Error::Capacity));
    assert_eq!(seconds(ABS | 99), Ok(99));
    assert!(seconds(99).is_err());
    assert!(seconds(ABS | (1 << 63) | 99).is_err());
    assert_eq!(opens(1001, 10), Some(12));
    assert_eq!(opens(1000, u64::MAX), None);
}
#[test]
fn d02_witness_union_is_unambiguous() {
    let p = Proof {
        tx: vec![1; 90],
        inclusion: vec![2; 50],
        vout: 0,
        vin: 1,
        previous: None,
        authorization: None,
    };
    let w = p.encode();
    assert_eq!(Proof::decode(&w).unwrap(), p);
    assert!(Proof::decode(&EXIT).is_err());
    assert!(Proof::decode(&w[..w.len() - 1]).is_err());
}
