use pay_deliver::Profile;
use serde_json::json;
#[test]
fn d59_network_pairs_are_independent_and_fail_closed() {
    let mut pairs = std::collections::HashSet::new();
    for raw in [
        include_str!("../../../deployments/testnet.json"),
        include_str!("../../../deployments/testnet4.json"),
        include_str!("../../../deployments/mainnet.json"),
    ] {
        let mut m: serde_json::Value = serde_json::from_str(raw).unwrap();
        m["bitcoinApi"] = json!("http://localhost:80");
        m["ckbRpc"] = json!("http://localhost:8114");
        let p: Profile = serde_json::from_value(m).unwrap();
        assert!(pairs.insert((p.ckb_genesis.clone(), p.bitcoin_genesis.clone())));
        assert!(p.check_pair(&p.ckb_genesis, &p.bitcoin_genesis).is_ok());
        assert!(p
            .check_pair(&format!("0x{}", "ab".repeat(32)), &p.bitcoin_genesis)
            .is_err());
        assert!(p.check_pair(&p.ckb_genesis, &"cd".repeat(32)).is_err());
        assert!(p.deployment.is_none());
        assert!(p.previous.is_empty());
    }
}
#[test]
fn d66_d71_reject_unknown_lock_or_stale_spv_and_allow_registered_history() {
    use ckb_types::{packed::Script, prelude::*};
    let mut root: serde_json::Value =
        serde_json::from_str(include_str!("../../../deployments/testnet.json")).unwrap();
    let h = format!("0x{}", "08".repeat(32));
    let instance = Script::default();
    let hash = format!("0x{}", hex::encode(instance.calc_script_hash().as_slice()));
    let code = json!({"codeHash":h,"hashType":"data2","cellDep":{"out_point":{"tx_hash":h,"index":"0x0"},"dep_type":"code"}});
    let d = json!({"version":0,"order":code,"spv":{"typeHash":hash,"script":ckb_jsonrpc_types::Script::from(instance),"proofRpc":"http://localhost:1234"}});
    root["previous"] = json!([d]);
    root["bitcoinApi"] = json!("http://localhost:80");
    root["ckbRpc"] = json!("http://localhost:8114");
    let p: Profile = serde_json::from_value(root).unwrap();
    let correct = Script::new_builder()
        .code_hash([8; 32].pack())
        .hash_type(4u8)
        .build();
    let id = ckb_types::packed::Script::default()
        .calc_script_hash()
        .unpack();
    assert!(p.resolve(&correct, &id).is_ok());
    assert!(p.resolve(&correct, &[0; 32]).is_err());
    assert!(p
        .resolve(&correct.as_builder().hash_type(1u8).build(), &id)
        .is_err());
}

#[test]
fn d59_select_by_profile_and_keep_node_addresses_private() {
    for name in ["testnet", "testnet4", "mainnet"] {
        let path = format!("../../config/pay.{name}.json");
        let p = Profile::load(std::path::Path::new(&path)).unwrap();
        let m: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(format!("../../deployments/{name}.json")).unwrap(),
        )
        .unwrap();
        assert!(m.get("ckbRpc").is_none() && m.get("bitcoinApi").is_none());
        assert_eq!(m["network"], p.network);
        let cfg: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        let report = p.summary();
        assert_eq!(report["status"], "unconfigured");
        assert!(!report.to_string().contains("https:"));
        let mut other = cfg.clone();
        other["network"] = json!("other");
        assert!(Profile::combine(m.clone(), &other).is_err());
        let mut weak = m.clone();
        weak["confirmations"] = json!(23);
        assert!(Profile::combine(weak, &cfg).is_err());
        let mut unsupported = m.clone();
        unsupported["schemaVersion"] = json!(2);
        assert!(Profile::combine(unsupported, &cfg).is_err());
        let mut invalid = cfg.clone();
        invalid["bitcoinApi"] = json!("file:///test");
        assert!(Profile::combine(m, &invalid).is_err());
    }
}

#[test]
fn d66_proof_urls_belong_to_one_registered_instance() {
    use ckb_types::{packed::Script, prelude::*};
    let mut root: serde_json::Value =
        serde_json::from_str(include_str!("../../../deployments/testnet.json")).unwrap();
    let mut nodes: serde_json::Value =
        serde_json::from_str(include_str!("../../../config/pay.testnet.json")).unwrap();
    let spv = Script::default();
    let id = format!("0x{}", hex::encode(spv.calc_script_hash().as_slice()));
    let h = format!("0x{}", "07".repeat(32));
    let code = json!({"codeHash":h,"hashType":"data2","cellDep":{"out_point":{"tx_hash":h,"index":"0x0"},"dep_type":"code"}});
    let d = json!({"version":0,"order":code,"omni":code,"spv":{"typeHash":id,"script":ckb_jsonrpc_types::Script::from(spv)}});
    root["previous"] = json!([d]);
    assert!(Profile::combine(root.clone(), &nodes).is_err());
    nodes["proofs"][&id] = json!("https://example.invalid/proof");
    let loaded = Profile::combine(root.clone(), &nodes).unwrap();
    assert_eq!(
        loaded.previous[0].spv.proof_rpc,
        "https://example.invalid/proof"
    );
    root["deployment"] = d;
    assert!(Profile::combine(root.clone(), &nodes).is_err());
    root["previous"] = json!([]);
    root["deployment"]["spv"]["script"]["args"] = json!("0x01");
    assert!(Profile::combine(root, &nodes).is_err());
}
