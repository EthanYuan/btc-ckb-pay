//! Lock groups are not necessarily contiguous. Payouts use absolute positions.
use btc_ckb_cell_rules::{check_other_inputs, check_preserved_output};
use ckb_std::{
    ckb_constants::Source::{GroupInput, Input},
    error::SysError,
    high_level::*,
};
use pay_protocol::{minimum, Error};
pub type Check<T> = Result<T, i8>;
pub fn run(check: impl FnOnce(usize, &[u8], &[u8], u64) -> Check<()>) -> Check<()> {
    let read = |_| Error::Read as i8;
    if !matches!(load_input(1, GroupInput), Err(SysError::IndexOutOfBound)) {
        return Err(Error::Group as i8);
    }
    let hash = load_script_hash().map_err(read)?;
    let mut index = 0;
    while load_cell_lock_hash(index, Input).map_err(read)? != hash {
        index += 1;
    }
    check_other_inputs(|i, _| i == index).map_err(|e| e as i8)?;
    let args = load_script().map_err(read)?.args().raw_data();
    let w = load_witness_args(index, Input)
        .map_err(read)?
        .lock()
        .to_opt()
        .ok_or(Error::Encoding as i8)?
        .raw_data();
    check(
        index,
        &args,
        &w,
        load_input_since(index, Input).map_err(read)?,
    )
}
pub fn preserve(index: usize, destination: &[u8], fee: u64) -> Check<()> {
    let cap = load_cell_capacity(index, Input).map_err(|_| Error::Read as i8)?;
    let floor = minimum(cap, fee).map_err(|e| e as i8)?;
    check_preserved_output(index, &ckb_hash::blake2b_256(destination), floor).map_err(|e| e as i8)
}
