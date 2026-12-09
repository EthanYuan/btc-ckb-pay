//! An order can only be spent by proving a spend of its unique Bitcoin outpoint.
use super::*;
use btc_ckb_commit::output_script;
use btc_tx::OutPoint;

pub const PREFIX: &[u8; 4] = b"PUB1";
const BRANCH: &[u8; 4] = &[2, 0, 0, 0];

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Listing {
    pub instance: [u8; 32],
    pub anchor: OutPoint,
    pub amount: u64,
    pub price: u64,
    pub depth: u8,
    pub fee: u64,
    pub refund: Vec<u8>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ListingProof {
    pub listing_tx: Vec<u8>,
    pub payment: Proof,
}

impl ListingProof {
    pub fn encode(&self) -> Vec<u8> {
        let body = table(&[&bytes(&self.listing_tx), &self.payment.encode()[4..]]);
        [BRANCH.as_slice(), &body].concat()
    }
    pub fn decode(raw: &[u8]) -> Result<Self> {
        let [prev, body] = fields(raw.strip_prefix(BRANCH).ok_or(Error::Encoding)?)?;
        Ok(Self {
            listing_tx: payload(prev)?.to_vec(),
            payment: Proof::decode_body(body)?,
        })
    }
}

fn bitcoin_owner(raw: &[u8]) -> Result<(Script, [u8; 20])> {
    let s = Script::from_slice(raw).map_err(|_| Error::Encoding)?;
    let args = s.args().raw_data();
    let [4, hash @ .., 0] = args.as_ref() else {
        return Err(Error::Mode);
    };
    if !matches!(s.hash_type().as_slice(), [0 | 1 | 2 | 4]) {
        return Err(Error::Mode);
    }
    Ok((s, array(hash)?))
}

impl Listing {
    pub fn encode(&self) -> Vec<u8> {
        let body = table(&[
            &self.instance,
            &self.anchor.txid,
            &self.anchor.vout.to_le_bytes(),
            &self.amount.to_le_bytes(),
            &self.price.to_le_bytes(),
            &[self.depth],
            &self.fee.to_le_bytes(),
            &self.refund,
        ]);
        [PREFIX.as_slice(), &body].concat()
    }
    pub fn decode(raw: &[u8]) -> Result<Self> {
        let [i, h, n, l, p, d, f, r] = fields(raw.strip_prefix(PREFIX).ok_or(Error::Encoding)?)?;
        let x = Self {
            instance: array(i)?,
            anchor: OutPoint {
                txid: array(h)?,
                vout: u32le(n)?,
            },
            amount: u64le(l)?,
            price: u64le(p)?,
            depth: array::<1>(d)?[0],
            fee: u64le(f)?,
            refund: r.to_vec(),
        };
        x.gross()?;
        bitcoin_owner(&x.refund)?;
        Ok(x)
    }
    fn gross(&self) -> Result<u64> {
        if self.amount == 0 || self.price == 0 || self.depth == 0 {
            return Err(Error::Payment);
        }
        self.amount
            .checked_add(self.price)
            .filter(|n| *n <= 2_100_000_000_000_000)
            .ok_or(Error::Payment)
    }
    /// Call only after checking inclusion and depth against the registered live client.
    pub fn destination<'a>(
        &'a self,
        cell: &CellReference,
        proof: &'a ListingProof,
    ) -> Result<&'a [u8]> {
        let gross = self.gross()?;
        let (owner, seller) = bitcoin_owner(&self.refund)?;
        let prev = StrippedTransaction::parse(&proof.listing_tx).map_err(|_| Error::Payment)?;
        let anchor = prev
            .outputs()
            .nth(self.anchor.vout as usize)
            .ok_or(Error::Payment)?;
        if prev.txid() != self.anchor.txid
            || anchor.value_sats != self.amount
            || anchor.p2wpkh_key_hash() != Some(&seller)
        {
            return Err(Error::Payment);
        }
        let p = &proof.payment;
        let tx = StrippedTransaction::parse(&p.tx).map_err(|_| Error::Payment)?;
        let mut ins = tx.input_outpoints();
        let mut outs = tx.outputs();
        let pay = outs.next().ok_or(Error::Payment)?;
        if ins.next() != Some(self.anchor) || p.vout != 0 || pay.p2wpkh_key_hash() != Some(&seller)
        {
            return Err(Error::Payment);
        }
        // Only the SPV-proven transaction shape selects cancellation. Missing
        // authorization must never turn a fill into a refund.
        let Some(buyer_input) = ins.next() else {
            if outs.next().is_some()
                || !(1..self.amount).contains(&pay.value_sats)
                || p.vin != 0
                || p.authorization.is_some()
                || p.previous.is_some()
            {
                return Err(Error::Mode);
            }
            return Ok(&self.refund);
        };
        if buyer_input == self.anchor
            || ins.next().is_some()
            || p.vin != 1
            || pay.value_sats != gross
        {
            return Err(Error::Payment);
        }
        let change = outs.next().ok_or(Error::Payment)?;
        let tag = outs.next().ok_or(Error::Commitment)?;
        if change.value_sats < 546 || tag.value_sats != 0 || outs.next().is_some() {
            return Err(Error::Payment);
        }
        let buyer = change.p2wpkh_key_hash().ok_or(Error::Payer)?;
        let auth = p.authorization.as_ref().ok_or(Error::Authorization)?;
        let (recipient, identity) = bitcoin_owner(&auth.recipient)?;
        if identity != *buyer
            || owner.code_hash() != recipient.code_hash()
            || owner.hash_type() != recipient.hash_type()
        {
            return Err(Error::Authorization);
        }
        let purpose = Purpose::PaymentTo {
            pay_vout: 0,
            recipient_lock_hash: ckb_hash::blake2b_256(&auth.recipient),
        };
        if tag.script_pubkey != output_script(&digest(cell, purpose)) {
            return Err(Error::Commitment);
        }
        let funding = StrippedTransaction::parse(p.previous.as_deref().ok_or(Error::Payer)?)
            .map_err(|_| Error::Payer)?;
        let msg = tx
            .p2wpkh_sighash_all(1, &funding, buyer)
            .map_err(|_| Error::Payer)?;
        auth.check(buyer, msg)?;
        Ok(&auth.recipient)
    }
}
