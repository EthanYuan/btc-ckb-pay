#![no_std]
#![no_main]
#[path = "../../common.rs"]
mod common;
use ckb_std::{default_alloc, entry};
use common::{preserve, run, Check};
use pay_protocol::{seconds, Error, Htlc, EXIT, MASK};
entry!(main);
default_alloc!();
fn main() -> i8 {
    run(check).err().unwrap_or(0)
}
fn check(index: usize, args: &[u8], w: &[u8], since: u64) -> Check<()> {
    let o = Htlc::decode(args).map_err(|e| e as i8)?;
    let dest = if w == EXIT {
        if seconds(since).map_err(|e| e as i8)? < o.refund_since & MASK {
            return Err(Error::Since as i8);
        }
        &o.refund
    } else {
        o.secret(w).map_err(|e| e as i8)?;
        &o.recipient
    };
    preserve(index, dest, o.fee)
}
