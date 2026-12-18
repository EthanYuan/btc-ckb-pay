#![no_std]
#![forbid(unsafe_code)]
//! Canonical Molecule encoding shared by both CKB locks and the wallet.
extern crate alloc;
pub mod listing;
use alloc::{vec, vec::Vec};
use bitcoin::{
    hashes::{hash160, Hash},
    secp256k1::{ecdsa::Signature, Message, PublicKey, Secp256k1},
};
use btc_ckb_cell_rules::{amount_after_fee, timestamp_seconds, Timestamp};
use btc_ckb_commit::{
    digest, has_exactly_one_marked_output, has_matching_output, CellReference, CellSuffix,
};
use btc_tx::StrippedTransaction;
use ckb_gen_types::{packed::Script, prelude::*};
use sha2::{Digest, Sha256};

pub const ABS: u64 = 0x4000_0000_0000_0000;
pub const MASK: u64 = 0x00ff_ffff_ffff_ffff;
pub const HARD_CAP: u64 = 100_000_000;
/// Union alternative 1, an empty Molecule table (Reclaim or Refund).
pub const EXIT: [u8; 8] = [1, 0, 0, 0, 4, 0, 0, 0];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(i8)]
pub enum Error {
    Encoding = 50,
    Capacity,
    Since,
    Payment,
    Commitment,
    Payer,
    Mode,
    Authorization,
    Secret,
    Deadline,
    Proof,
    Group,
    Read,
}
type Result<T> = core::result::Result<T, Error>;

pub fn minimum(capacity: u64, fee: u64) -> Result<u64> {
    amount_after_fee(capacity, fee, HARD_CAP).ok_or(Error::Capacity)
}
pub fn seconds(since: u64) -> Result<u64> {
    timestamp_seconds(since, Timestamp::Absolute).ok_or(Error::Since)
}
/// A since in whole seconds must never open a fraction of a second early.
pub fn opens(ms: u64, delay: u64) -> Option<u64> {
    ms.div_ceil(1000).checked_add(delay).filter(|n| *n <= MASK)
}

pub fn bytes(data: &[u8]) -> Vec<u8> {
    [&(data.len() as u32).to_le_bytes()[..], data].concat()
}
pub fn table(fields: &[&[u8]]) -> Vec<u8> {
    let mut pos = 4 + 4 * fields.len();
    let mut result = vec![0; pos];
    for (i, f) in fields.iter().enumerate() {
        result[4 * i + 4..4 * i + 8].copy_from_slice(&(pos as u32).to_le_bytes());
        pos += f.len();
        result.extend_from_slice(f);
    }
    result[0..4].copy_from_slice(&(pos as u32).to_le_bytes());
    result
}
fn array<const N: usize>(s: &[u8]) -> Result<[u8; N]> {
    s.try_into().map_err(|_| Error::Encoding)
}
fn u32le(s: &[u8]) -> Result<u32> {
    Ok(u32::from_le_bytes(array(s)?))
}
fn u64le(s: &[u8]) -> Result<u64> {
    Ok(u64::from_le_bytes(array(s)?))
}
pub fn payload(raw: &[u8]) -> Result<&[u8]> {
    if raw.len() < 4 || u32le(&raw[..4])? as usize != raw.len() - 4 {
        return Err(Error::Encoding);
    }
    Ok(&raw[4..])
}
pub fn fields<const N: usize>(raw: &[u8]) -> Result<[&[u8]; N]> {
    let header = 4 * (N + 1);
    if raw.len() < header || u32le(&raw[..4])? as usize != raw.len() {
        return Err(Error::Encoding);
    }
    let mut out = [&raw[..0]; N];
    let mut end = raw.len();
    for i in (0..N).rev() {
        let p = 4 * i + 4;
        let start = u32le(&raw[p..p + 4])? as usize;
        out[i] = raw.get(start..end).ok_or(Error::Encoding)?;
        end = start;
    }
    if end != header {
        return Err(Error::Encoding);
    }
    Ok(out)
}
fn script(s: &[u8]) -> Result<Vec<u8>> {
    Script::from_slice(s).map_err(|_| Error::Encoding)?;
    Ok(s.to_vec())
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Order {
    pub version: u8,
    pub mode: u8,
    pub instance: [u8; 32],
    pub payer: [u8; 20],
    pub payee: Vec<u8>,
    pub amount: u64,
    pub deadline: u32,
    pub depth: u8,
    pub wait: u64,
    pub stall: u64,
    pub fallback: u64,
    pub fee: u64,
    pub recipient: Option<Vec<u8>>,
    pub refund: Vec<u8>,
}
impl Order {
    pub fn encode(&self) -> Vec<u8> {
        table(&[
            &[self.version],
            &[self.mode],
            &self.instance,
            &self.payer,
            &bytes(&self.payee),
            &self.amount.to_le_bytes(),
            &self.deadline.to_le_bytes(),
            &[self.depth],
            &self.wait.to_le_bytes(),
            &self.stall.to_le_bytes(),
            &self.fallback.to_le_bytes(),
            &self.fee.to_le_bytes(),
            self.recipient.as_deref().unwrap_or_default(),
            &self.refund,
        ])
    }
    pub fn decode(raw: &[u8]) -> Result<Self> {
        let [v, m, i, p, s, a, d, c, w, t, f, fee, r, b] = fields(raw)?;
        Ok(Self {
            version: array::<1>(v)?[0],
            mode: array::<1>(m)?[0],
            instance: array(i)?,
            payer: array(p)?,
            payee: payload(s)?.to_vec(),
            amount: u64le(a)?,
            deadline: u32le(d)?,
            depth: array::<1>(c)?[0],
            wait: u64le(w)?,
            stall: u64le(t)?,
            fallback: u64le(f)?,
            fee: u64le(fee)?,
            recipient: (!r.is_empty()).then(|| script(r)).transpose()?,
            refund: script(b)?,
        })
    }
    pub fn target(&self) -> Option<u32> {
        self.deadline.checked_add(self.depth.into())
    }
    pub fn purpose(&self, pay_vout: u32, chosen: Option<&[u8]>) -> Result<CellSuffix> {
        if self.version != 0 {
            return Err(Error::Mode);
        }
        match (self.mode, &self.recipient, chosen) {
            (0, Some(_), None) => Ok(CellSuffix::Index { index: pay_vout }),
            (1, None, Some(lock)) if self.payer != [0; 20] => {
                script(lock)?;
                Ok(CellSuffix::IndexHash {
                    index: pay_vout,
                    hash: ckb_hash::blake2b_256(lock),
                })
            }
            _ => Err(Error::Mode),
        }
    }
    /// Called after SPV verification, and for matching candidates in payment history.
    pub fn destination<'a>(&'a self, cell: &CellReference, p: &'a Proof) -> Result<&'a [u8]> {
        let tx = StrippedTransaction::parse(&p.tx).map_err(|_| Error::Payment)?;
        let out = tx.outputs().nth(p.vout as usize).ok_or(Error::Payment)?;
        if out.value_sats < self.amount || out.script_pubkey != self.payee {
            return Err(Error::Payment);
        }
        let chosen = p.authorization.as_ref().map(|a| a.recipient.as_slice());
        let purpose = self.purpose(p.vout, chosen)?;
        if !has_exactly_one_marked_output(&tx) || !has_matching_output(&tx, &digest(cell, purpose))
        {
            return Err(Error::Commitment);
        }
        if self.payer != [0; 20] {
            let prev = StrippedTransaction::parse(p.previous.as_deref().ok_or(Error::Payer)?)
                .map_err(|_| Error::Payer)?;
            let msg = tx
                .p2wpkh_sighash_all(p.vin, &prev, &self.payer)
                .map_err(|_| Error::Payer)?;
            if let Some(auth) = &p.authorization {
                auth.check(&self.payer, msg)?
            }
        }
        chosen.or(self.recipient.as_deref()).ok_or(Error::Mode)
    }
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Authorization {
    pub recipient: Vec<u8>,
    pub key: Vec<u8>,
    pub signature: Vec<u8>,
}
impl Authorization {
    fn check(&self, pkh: &[u8; 20], msg: [u8; 32]) -> Result<()> {
        let bad = Error::Authorization;
        if self.key.len() != 33 || hash160::Hash::hash(&self.key).to_byte_array() != *pkh {
            return Err(bad);
        }
        let key = PublicKey::from_slice(&self.key).map_err(|_| bad)?;
        let Some((&1, der)) = self.signature.split_last() else {
            return Err(bad);
        };
        let sig = Signature::from_der(der).map_err(|_| bad)?;
        Secp256k1::verification_only()
            .verify_ecdsa(&Message::from_digest(msg), &sig, &key)
            .map_err(|_| bad)
    }
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Proof {
    pub tx: Vec<u8>,
    pub inclusion: Vec<u8>,
    pub vout: u32,
    pub vin: u32,
    pub previous: Option<Vec<u8>>,
    pub authorization: Option<Authorization>,
}
impl Proof {
    pub fn encode(&self) -> Vec<u8> {
        let a = self
            .authorization
            .as_ref()
            .map(|a| table(&[&a.recipient, &bytes(&a.key), &bytes(&a.signature)]))
            .unwrap_or_default();
        let p = self.previous.as_deref().map(bytes).unwrap_or_default();
        let mut w = vec![0; 4];
        w.extend(table(&[
            &bytes(&self.tx),
            &bytes(&self.inclusion),
            &self.vout.to_le_bytes(),
            &self.vin.to_le_bytes(),
            &p,
            &a,
        ]));
        w
    }
    pub fn decode(raw: &[u8]) -> Result<Self> {
        Self::decode_body(raw.strip_prefix(&[0; 4]).ok_or(Error::Encoding)?)
    }
    fn decode_body(raw: &[u8]) -> Result<Self> {
        let [t, i, o, n, p, a] = fields(raw)?;
        let authorization = if a.is_empty() {
            None
        } else {
            let [r, k, s] = fields(a)?;
            Some(Authorization {
                recipient: script(r)?,
                key: payload(k)?.to_vec(),
                signature: payload(s)?.to_vec(),
            })
        };
        Ok(Self {
            tx: payload(t)?.to_vec(),
            inclusion: payload(i)?.to_vec(),
            vout: u32le(o)?,
            vin: u32le(n)?,
            previous: if p.is_empty() {
                None
            } else {
                Some(payload(p)?.to_vec())
            },
            authorization,
        })
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Htlc {
    pub version: u8,
    pub hash: [u8; 32],
    pub refund_since: u64,
    pub fee: u64,
    pub recipient: Vec<u8>,
    pub refund: Vec<u8>,
}
impl Htlc {
    pub fn encode(&self) -> Vec<u8> {
        table(&[
            &[self.version],
            &self.hash,
            &self.refund_since.to_le_bytes(),
            &self.fee.to_le_bytes(),
            &self.recipient,
            &self.refund,
        ])
    }
    pub fn decode(raw: &[u8]) -> Result<Self> {
        let [v, h, t, f, r, b] = fields(raw)?;
        Ok(Self {
            version: array::<1>(v)?[0],
            hash: array(h)?,
            refund_since: u64le(t)?,
            fee: u64le(f)?,
            recipient: script(r)?,
            refund: script(b)?,
        })
    }
    pub fn secret(&self, w: &[u8]) -> Result<[u8; 32]> {
        let s = payload(w.strip_prefix(&[0; 4]).ok_or(Error::Encoding)?)?;
        if self.version != 0 || s.len() != 32 || Sha256::digest(s)[..] != self.hash {
            return Err(Error::Secret);
        }
        array(s)
    }
    pub fn claim(secret: &[u8]) -> Vec<u8> {
        let mut w = vec![0; 4];
        w.extend(bytes(secret));
        w
    }
}
