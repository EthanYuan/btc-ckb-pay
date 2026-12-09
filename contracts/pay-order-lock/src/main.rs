#![no_std]
#![no_main]
#[path = "../../common.rs"]
mod common;
use btc_ckb_commit::CellReference;
use btc_ckb_spv::{info_creation_timestamp_ms, Client};
use ckb_std::{
    ckb_constants::Source, default_alloc, entry, error::SysError, high_level::load_cell_type_hash,
};
use common::{preserve, run, Check};
use pay_protocol::listing::{Listing, ListingProof, PREFIX};
use pay_protocol::{opens, seconds, Error, Order, Proof, EXIT, MASK};
entry!(main);
default_alloc!(16384, 2359296, 64);
fn main() -> i8 {
    run(check).err().unwrap_or(0)
}

fn any_dep(instance: &[u8; 32], mut accept: impl FnMut(usize) -> bool) -> bool {
    for i in 0.. {
        match load_cell_type_hash(i, Source::CellDep) {
            Ok(Some(h)) if h == *instance && accept(i) => return true,
            Ok(_) => continue,
            Err(SysError::IndexOutOfBound) => break,
            Err(_) => return false,
        }
    }
    false
}
fn mature(o: &Order, t: u64) -> bool {
    if t >= o.fallback & MASK {
        return true;
    }
    any_dep(&o.instance, |i| {
        if let Ok(ms) = info_creation_timestamp_ms(i, &o.instance) {
            return opens(ms, o.stall).is_some_and(|at| t >= at);
        }
        let Ok(c) = Client::load(i, &o.instance) else {
            return false;
        };
        o.target().is_some_and(|h| c.tip_height() >= h)
            && c.creation_timestamp_ms()
                .ok()
                .and_then(|ms| opens(ms, o.wait))
                .is_some_and(|at| t >= at)
    })
}
fn check(index: usize, args: &[u8], w: &[u8], since: u64) -> Check<()> {
    if args.starts_with(PREFIX) {
        let listing = Listing::decode(args).map_err(|e| e as i8)?;
        let proof = ListingProof::decode(w).map_err(|e| e as i8)?;
        if !matches!(load_cell_type_hash(index, Source::Input), Ok(Some(_))) {
            return Err(Error::Mode as i8);
        }
        if !any_dep(&listing.instance, |i| {
            Client::load(i, &listing.instance)
                .and_then(|c| {
                    c.verify(
                        &proof.payment.tx,
                        &proof.payment.inclusion,
                        listing.depth.into(),
                    )
                })
                .is_ok()
        }) {
            return Err(Error::Proof as i8);
        }
        let cell = CellReference::from_input(index).map_err(|_| Error::Read as i8)?;
        let dest = listing.destination(&cell, &proof).map_err(|e| e as i8)?;
        return preserve(index, dest, listing.fee);
    }
    let o = Order::decode(args).map_err(|e| e as i8)?;
    if w == EXIT {
        if !mature(&o, seconds(since).map_err(|e| e as i8)?) {
            return Err(Error::Since as i8);
        }
        return preserve(index, &o.refund, o.fee);
    }
    let p = Proof::decode(w).map_err(|e| e as i8)?;
    if !any_dep(&o.instance, |i| {
        Client::load(i, &o.instance)
            .and_then(|c| c.verify(&p.tx, &p.inclusion, o.depth.into()))
            .is_ok_and(|fact| fact.height <= o.deadline)
    }) {
        return Err(Error::Proof as i8);
    }
    let cell = CellReference::from_input(index).map_err(|_| Error::Read as i8)?;
    let dest = o.destination(&cell, &p).map_err(|e| e as i8)?;
    preserve(index, dest, o.fee)
}
