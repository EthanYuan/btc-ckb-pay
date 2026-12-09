//! A keyless relayer. Inputs are order and Bitcoin outpoints, never wallet keys.
use anyhow::{anyhow, bail, ensure, Context, Result};
use bitcoin::{
    consensus::{deserialize, serialize},
    Transaction as BitcoinTx, Txid,
};
use btc_ckb_commit::CellReference;
use btc_ckb_offchain::{
    rpc::{HttpRpc, Rpc},
    spv::{ProofClient, ProofRequest, VerifiedProofs},
};
use ckb_jsonrpc_types as rpc;
use ckb_types::{
    bytes::Bytes,
    core::{TransactionBuilder, TransactionView},
    packed::{CellDep, CellInput, CellOutput, OutPoint, Script, WitnessArgs},
    prelude::*,
};
use pay_protocol::{bytes, table, Authorization, Order, Proof};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{io::Read, num::NonZeroUsize, time::Duration};

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub network: String,
    pub ckb_rpc: String,
    pub bitcoin_api: String,
    pub ckb_genesis: String,
    pub bitcoin_genesis: String,
    pub confirmations: u64,
    pub deployment: Option<Deployment>,
    #[serde(default)]
    pub previous: Vec<Deployment>,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Deployment {
    pub version: u8,
    pub order: Code,
    pub spv: Instance,
    pub spore: Option<Code>,
    pub xudt: Option<Code>,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Instance {
    pub type_hash: ckb_types::H256,
    pub script: rpc::Script,
    pub proof_rpc: String,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Code {
    pub code_hash: ckb_types::H256,
    pub hash_type: rpc::ScriptHashType,
    pub cell_dep: rpc::CellDep,
}
impl Code {
    fn matches(&self, script: &Script) -> bool {
        let tag: ckb_types::core::ScriptHashType = self.hash_type.into();
        script.code_hash().as_slice() == self.code_hash.as_bytes()
            && script.hash_type().as_slice() == [tag as u8]
    }
}
impl Profile {
    pub fn check_pair(&self, ckb: &str, btc: &str) -> Result<()> {
        ensure!(
            ckb == self.ckb_genesis && btc == self.bitcoin_genesis,
            "genesis mismatch"
        );
        ensure!(
            ckb.starts_with("0x")
                && hex::decode(&ckb[2..])?.len() == 32
                && hex::decode(btc)?.len() == 32,
            "invalid genesis"
        );
        ensure!(self.confirmations > 0, "zero confirmations");
        Ok(())
    }
    pub fn resolve(&self, script: &Script, id: &[u8; 32]) -> Result<&Deployment> {
        let mut matches = self.deployment.iter().chain(&self.previous).filter(|d| {
            let spv: Script = d.spv.script.clone().into();
            d.version == 0
                && d.order.matches(script)
                && d.spv.type_hash.as_bytes() == id
                && spv.calc_script_hash().as_slice() == id
        });
        let d = matches
            .next()
            .context("unknown order lock or SPV instance")?;
        ensure!(matches.next().is_none(), "ambiguous deployment");
        Ok(d)
    }
}
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Job {
    pub order: rpc::OutPoint,
    pub bitcoin_txid: String,
    pub pay_vout: u32,
    pub auth_vin: Option<u32>,
    pub recipient_lock: Option<rpc::Script>,
    pub fee_shannons: String,
}
pub struct Network<'a> {
    profile: &'a Profile,
    ckb: HttpRpc,
    api: reqwest::blocking::Client,
}
impl<'a> Network<'a> {
    pub fn connect(profile: &'a Profile) -> Result<Self> {
        let ckb = HttpRpc::new(&profile.ckb_rpc)?;
        let api = reqwest::blocking::Client::builder()
            .timeout(Duration::from_secs(30))
            .redirect(reqwest::redirect::Policy::none())
            .user_agent("btc-ckb-pay/0.1")
            .build()?;
        let n = Self { profile, ckb, api };
        n.verify()?;
        Ok(n)
    }
    fn get(&self, path: &str) -> Result<String> {
        let url = format!(
            "{}/{}",
            self.profile.bitcoin_api.trim_end_matches('/'),
            path
        );
        let resp = self.api.get(url).send()?.error_for_status()?;
        let mut s = String::new();
        resp.take(8_000_001).read_to_string(&mut s)?;
        ensure!(s.len() <= 8_000_000, "oversized Bitcoin response");
        Ok(s.trim().to_owned())
    }
    fn verify(&self) -> Result<()> {
        let genesis = self.ckb.call("get_block_hash", json!(["0x0"]))?;
        self.profile.check_pair(
            genesis.as_str().context("CKB genesis")?,
            &self.get("block-height/0")?,
        )
    }
    pub fn status(&self) -> Result<Value> {
        Ok(
            json!({"network":self.profile.network,"status":if self.profile.deployment.is_some(){"configured"}else{"unconfigured"},"ckbTip":self.ckb.call("get_tip_block_number",json!([]))?,"bitcoinTip":self.get("blocks/tip/height")?.parse::<u32>()?,"ckbGenesis":self.profile.ckb_genesis,"bitcoinGenesis":self.profile.bitcoin_genesis}),
        )
    }
    fn bitcoin(&self, id: Txid) -> Result<BitcoinTx> {
        let tx: BitcoinTx = deserialize(&hex::decode(self.get(&format!("tx/{id}/hex"))?)?)?;
        ensure!(tx.txid() == id, "Bitcoin txid mismatch");
        Ok(tx)
    }
    fn committed(
        &self,
        hash: &ckb_types::H256,
    ) -> Result<(TransactionView, ckb_types::core::HeaderView)> {
        let record = self.ckb.call("get_transaction", json!([hash]))?;
        ensure!(
            record["tx_status"]["status"] == "committed",
            "transaction not committed"
        );
        let tx: rpc::TransactionView = serde_json::from_value(record["transaction"].clone())?;
        let tx = ckb_types::packed::Transaction::from(tx.inner).into_view();
        ensure!(
            tx.hash().as_slice() == hash.as_bytes(),
            "CKB transaction hash mismatch"
        );
        let block = &record["tx_status"]["block_hash"];
        let header: rpc::HeaderView =
            serde_json::from_value(self.ckb.call("get_header", json!([block]))?)?;
        let header: ckb_types::core::HeaderView = header.into();
        ensure!(
            json!(ckb_types::H256::from(header.hash())) == *block
                && self.ckb.call(
                    "get_block_hash",
                    json!([format!("0x{:x}", header.number())])
                )? == *block,
            "CKB block reorganized"
        );
        Ok((tx, header))
    }
    fn original(&self, point: &rpc::OutPoint) -> Result<LiveOrder> {
        let (tx, header) = self.committed(&point.tx_hash)?;
        let i = point.index.value() as usize;
        let output = tx.outputs().get(i).context("missing order output")?;
        let data = tx
            .outputs_data()
            .get(i)
            .context("missing order data")?
            .raw_data();
        let order = LiveOrder {
            point: point.clone().into(),
            output,
            data,
            block: header.hash().unpack(),
        };
        self.profile
            .resolve(&order.output.lock(), &order.terms()?.instance)?;
        Ok(order)
    }
    fn order(&self, job: &Job) -> Result<Option<LiveOrder>> {
        let live: rpc::CellWithStatus =
            serde_json::from_value(self.ckb.call("get_live_cell", json!([job.order, true]))?)?;
        if live.status == "dead" || live.status == "unknown" {
            return Ok(None);
        }
        ensure!(live.status == "live", "unexpected order status");
        let cell = live.cell.context("missing order cell")?;
        let original = self.original(&job.order)?;
        ensure!(
            CellOutput::from(cell.output) == original.output
                && cell.data.context("order data")?.content.as_bytes() == original.data.as_ref(),
            "order content mismatch"
        );
        Ok(Some(original))
    }
    pub fn receipt(&self, point: &rpc::OutPoint) -> Result<Value> {
        let order = self.original(point)?;
        let status = self.ckb.call("get_live_cell", json!([point, false]))?;
        if status["status"] == "live" {
            return Ok(json!({"result":"live"}));
        }
        let key = json!({"script":rpc::Script::from(order.output.lock()),"script_type":"lock","script_search_mode":"exact","group_by_transaction":false});
        let mut params = json!([key, "desc", "0x40"]);
        let mut seen = std::collections::HashSet::new();
        loop {
            let page = self.ckb.call("get_transactions", params.clone())?;
            let rows = page["objects"]
                .as_array()
                .context("missing index entries")?;
            if rows.is_empty() {
                bail!("spend not yet indexed")
            }
            for row in rows.iter().filter(|r| r["io_type"] == "input") {
                let id = serde_json::from_value(row["tx_hash"].clone())?;
                if let Some(found) = inspect_spend(&order, &self.committed(&id)?.0)? {
                    return Ok(found);
                }
            }
            let next = page["last_cursor"].as_str().context("missing cursor")?;
            ensure!(seen.insert(next.to_owned()), "stuck index cursor");
            params = json!([key, "desc", "0x40", next]);
        }
    }
    pub fn deliver(&self, job: &Job, broadcast: bool) -> Result<Value> {
        self.verify()?;
        let Some(live) = self.order(job)? else {
            return Ok(json!({"status":"consumed","spend":self.receipt(&job.order)?}));
        };
        let o = live.terms()?;
        let deployment = self.profile.resolve(&live.output.lock(), &o.instance)?;
        let id = job.bitcoin_txid.parse::<Txid>()?;
        let tx = self.bitcoin(id)?;
        let prev = if o.payer == [0; 20] {
            None
        } else {
            let vin = job.auth_vin.context("missing payer input")?;
            let input = tx.input.get(vin as usize).context("invalid payer input")?;
            Some(self.bitcoin(input.previous_output.txid)?)
        };
        let mut proof = payment(job, tx, prev)?;
        o.destination(&live.reference(), &proof)
            .map_err(|e| anyhow!("invalid payment: {e:?}"))?;
        let status: Value = serde_json::from_str(&self.get(&format!("tx/{id}/status"))?)?;
        if status["confirmed"] == false {
            return Ok(json!({"status":"unconfirmed"}));
        }
        let height: u32 = serde_json::from_value(status["block_height"].clone())?;
        if height > o.deadline {
            return Ok(json!({"status":"minedAfterDeadline","height":height}));
        }
        ensure!(
            status["block_hash"] == self.get(&format!("block-height/{height}"))?,
            "Bitcoin block changed"
        );
        let position: Value = serde_json::from_str(&self.get(&format!("tx/{id}/merkle-proof"))?)?;
        ensure!(position["block_height"] == height, "Bitcoin height changed");
        let index = serde_json::from_value(position["pos"].clone())?;
        let request = ProofRequest::new(&proof.tx, height, index, o.depth.into())?;
        let service = HttpRpc::new(&deployment.spv.proof_rpc)?;
        let verifier = ProofClient::new(&self.ckb, deployment.spv.script.clone(), o.instance)?;
        let verified = verifier.fetch(&service, &[request], NonZeroUsize::new(3).unwrap())?;
        let built =
            live.transaction(deployment, &mut proof, verified, job.fee_shannons.parse()?)?;
        let hash = ckb_types::H256::from(built.hash());
        let tx = rpc::Transaction::from(built.data());
        if !broadcast {
            return Ok(json!({"status":"prepared","txHash":hash,"transaction":tx}));
        }
        self.verify()?;
        ensure!(
            self.order(job)?
                .is_some_and(|cell| cell.block == live.block),
            "order changed before broadcast"
        );
        let result = self
            .ckb
            .call("send_transaction", json!([tx, "passthrough"]))?;
        ensure!(result == json!(hash), "unexpected transaction hash");
        Ok(json!({"status":"submitted","txHash":hash}))
    }
}
pub fn stripped(mut tx: BitcoinTx) -> Vec<u8> {
    for i in &mut tx.input {
        i.witness.clear()
    }
    serialize(&tx)
}
pub fn payment(job: &Job, tx: BitcoinTx, previous: Option<BitcoinTx>) -> Result<Proof> {
    ensure!(tx.txid().to_string() == job.bitcoin_txid, "wrong payment");
    let vin = job.auth_vin.unwrap_or(0);
    let authorization = if let Some(lock) = &job.recipient_lock {
        let w = &tx.input.get(vin as usize).context("missing input")?.witness;
        ensure!(w.len() == 2, "expected native P2WPKH witness");
        let lock: Script = lock.clone().into();
        Some(Authorization {
            recipient: lock.as_slice().to_vec(),
            key: w[1].to_vec(),
            signature: w[0].to_vec(),
        })
    } else {
        None
    };
    Ok(Proof {
        tx: stripped(tx),
        inclusion: Vec::new(),
        vout: job.pay_vout,
        vin,
        previous: previous.map(stripped),
        authorization,
    })
}
pub struct LiveOrder {
    pub point: OutPoint,
    pub output: CellOutput,
    pub data: Bytes,
    pub block: [u8; 32],
}
impl LiveOrder {
    pub fn terms(&self) -> Result<Order> {
        Order::decode(&self.output.lock().args().raw_data())
            .map_err(|e| anyhow!("invalid order: {e:?}"))
    }
    fn reference(&self) -> CellReference {
        CellReference {
            tx_hash: self.point.tx_hash().unpack(),
            output_index: self.point.index().unpack(),
            creation_block_hash: self.block,
        }
    }
    fn transaction(
        &self,
        d: &Deployment,
        p: &mut Proof,
        v: VerifiedProofs,
        fee: u64,
    ) -> Result<TransactionView> {
        let o = self.terms()?;
        let capacity: u64 = self.output.capacity().unpack();
        ensure!(
            fee <= o.fee.min(pay_protocol::HARD_CAP),
            "excessive delivery fee"
        );
        ensure!(v.proofs.len() == 1, "expected one verified proof");
        p.inclusion = v.proofs[0].as_bytes().to_vec();
        let lock = Script::from_slice(
            o.destination(&self.reference(), p)
                .map_err(|e| anyhow!("payment: {e:?}"))?,
        )?;
        let output = self
            .output
            .clone()
            .as_builder()
            .lock(lock.clone())
            .capacity(capacity.checked_sub(fee).context("insufficient capacity")?)
            .build();
        ensure!(
            !output.is_lack_of_capacity(ckb_types::core::Capacity::bytes(self.data.len())?)?,
            "insufficient occupied capacity"
        );
        let w = WitnessArgs::new_builder()
            .lock(Some(Bytes::from(p.encode())).pack())
            .build();
        let mut tx = TransactionBuilder::default()
            .input(
                CellInput::new_builder()
                    .previous_output(self.point.clone())
                    .build(),
            )
            .output(output)
            .output_data(self.data.pack())
            .header_dep(self.block.pack())
            .cell_dep(d.order.cell_dep.clone())
            .cell_dep(CellDep::new_builder().out_point(v.client).build())
            .witness(w.as_bytes().pack());
        if let Some(ty) = self.output.type_().to_opt() {
            if let Some(spore) = d.spore.as_ref().filter(|code| code.matches(&ty)) {
                tx = tx
                    .cell_dep(spore.cell_dep.clone())
                    .witness(Bytes::from(transfer_spore(&ty, &self.output.lock(), &lock)?).pack());
            } else if let Some(token) = d.xudt.as_ref().filter(|code| code.matches(&ty)) {
                tx = tx.cell_dep(token.cell_dep.clone())
            } else {
                bail!("unknown asset type")
            }
        }
        let tx = tx.build();
        ensure!(
            tx.data().as_slice().len() + 4 <= 512000,
            "oversized delivery"
        );
        Ok(tx)
    }
}
/// CoBuild SighashAll with the same transfer action and script-info hash as CCC.
pub fn transfer_spore(ty: &Script, from: &Script, to: &Script) -> Result<Vec<u8>> {
    let id = ty.args().raw_data();
    ensure!(id.len() == 32, "invalid Spore ID");
    let address = |s: &Script| [&[0; 4][..], s.as_slice()].concat();
    let transfer = table(&[&id, &address(from), &address(to)]);
    let data = [&1u32.to_le_bytes()[..], &transfer].concat();
    let action = table(&[
        &ckb_hash::blake2b_256(b"CCC_DEFAULT_COBUILD_INFO"),
        ty.calc_script_hash().as_slice(),
        &bytes(&data),
    ]);
    let message = table(&[&table(&[&action])]);
    Ok([
        &0xff000001u32.to_le_bytes()[..],
        &table(&[&bytes(&[]), &message]),
    ]
    .concat())
}

#[cfg(test)]
mod tests;

/// Only call on a committed transaction. Consensus has already checked the proof.
fn inspect_spend(order: &LiveOrder, tx: &TransactionView) -> Result<Option<Value>> {
    let Some(i) = tx
        .inputs()
        .into_iter()
        .position(|input| input.previous_output() == order.point)
    else {
        return Ok(None);
    };
    let witness = tx
        .witnesses()
        .get(i)
        .context("missing spending witness")?
        .raw_data();
    let w = WitnessArgs::from_slice(&witness)?
        .lock()
        .to_opt()
        .context("missing lock witness")?
        .raw_data();
    let hash = ckb_types::H256::from(tx.hash());
    if w.as_ref() == pay_protocol::EXIT {
        return Ok(Some(json!({"result":"reclaimed","ckbTxHash":hash})));
    }
    let proof = Proof::decode(&w).map_err(|_| anyhow!("malformed payment proof"))?;
    order
        .terms()?
        .destination(&order.reference(), &proof)
        .map_err(|_| anyhow!("wrong receipt payment"))?;
    let tx: BitcoinTx = deserialize(&proof.tx)?;
    let paid = tx
        .output
        .get(proof.vout as usize)
        .context("missing payment output")?
        .value
        .to_sat();
    Ok(Some(
        json!({"result":"receipt","ckbTxHash":hash,"btcTxid":tx.txid().to_string(),"payVout":proof.vout,"amountSats":paid.to_string()}),
    ))
}

impl Profile {
    /// Resolve paths against the selected local file, independent of the working directory.
    pub fn load(path: &std::path::Path) -> Result<Self> {
        let cfg: Value = serde_json::from_slice(&std::fs::read(path)?)?;
        if let Some(name) = cfg["manifest"].as_str() {
            let file = path
                .parent()
                .context("missing profile directory")?
                .join(name);
            return Self::combine(serde_json::from_slice(&std::fs::read(file)?)?, &cfg);
        }
        let p: Self = serde_json::from_value(cfg)?;
        p.validate()?;
        Ok(p)
    }
    pub fn combine(mut manifest: Value, nodes: &Value) -> Result<Self> {
        ensure!(
            manifest["schemaVersion"] == 1 && manifest["network"] == nodes["network"],
            "wrong profile or manifest version"
        );
        for name in ["ckbRpc", "bitcoinApi"] {
            ensure!(manifest.get(name).is_none(), "endpoint in public manifest");
            manifest[name] = nodes[name].clone();
        }
        let attach = |d: &mut Value| -> Result<()> {
            let id = d["spv"]["typeHash"]
                .as_str()
                .context("missing SPV type hash")?
                .to_owned();
            ensure!(
                d["spv"].get("proofRpc").is_none(),
                "proof endpoint in manifest"
            );
            d["spv"]["proofRpc"] = nodes["proofs"][&id].clone();
            Ok(())
        };
        if !manifest["deployment"].is_null() {
            attach(&mut manifest["deployment"])?;
        }
        if let Some(old) = manifest["previous"].as_array_mut() {
            for d in old {
                attach(d)?;
            }
        }
        let p: Self = serde_json::from_value(manifest)?;
        p.validate()?;
        Ok(p)
    }
    fn validate(&self) -> Result<()> {
        let url = |input: &str| -> Result<()> {
            let u = reqwest::Url::parse(input).map_err(|_| anyhow!("invalid endpoint"))?;
            ensure!(
                matches!(u.scheme(), "http" | "https") && u.host_str().is_some(),
                "invalid endpoint scheme"
            );
            Ok(())
        };
        self.check_pair(&self.ckb_genesis, &self.bitcoin_genesis)?;
        ensure!(
            self.confirmations >= 24 && !self.network.is_empty(),
            "invalid confirmation minimum or network"
        );
        url(&self.ckb_rpc)?;
        url(&self.bitcoin_api)?;
        for d in self.deployment.iter().chain(&self.previous) {
            let spv: Script = d.spv.script.clone().into();
            ensure!(
                d.version == 0 && spv.calc_script_hash().as_slice() == d.spv.type_hash.as_bytes(),
                "unsupported deployment or SPV script"
            );
            url(&d.spv.proof_rpc)?;
            let id: [u8; 32] = spv.calc_script_hash().unpack();
            let tag: ckb_types::core::ScriptHashType = d.order.hash_type.into();
            let script = Script::new_builder()
                .code_hash(d.order.code_hash.0.pack())
                .hash_type(tag as u8)
                .build();
            self.resolve(&script, &id)?;
        }
        Ok(())
    }
    pub fn summary(&self) -> Value {
        json!({"network":self.network,"ckbGenesis":self.ckb_genesis,"bitcoinGenesis":self.bitcoin_genesis,"confirmations":self.confirmations,"status":if self.deployment.is_some(){"configured"}else{"unconfigured"},"previous":self.previous.len()})
    }
}
