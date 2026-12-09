use anyhow::{bail, ensure, Result};
use pay_deliver::{Job, Network, Profile};
use std::{env, fs, thread, time::Duration};
fn main() -> Result<()> {
    let args: Vec<_> = env::args().skip(1).collect();
    let [mode, profile, tail @ ..] = args.as_slice() else {
        bail!("pay-deliver check-config|status PROFILE | receipt PROFILE OUTPOINT | prepare|submit|watch PROFILE JOB")
    };
    let cfg = Profile::load(std::path::Path::new(profile))?;
    if mode == "check-config" && tail.is_empty() {
        println!("{}", cfg.summary());
        return Ok(());
    }
    if mode == "status" && tail.is_empty() {
        println!("{}", Network::connect(&cfg)?.status()?);
        return Ok(());
    }
    if mode == "receipt" && tail.len() == 1 {
        let point = serde_json::from_slice(&fs::read(&tail[0])?)?;
        println!("{}", Network::connect(&cfg)?.receipt(&point)?);
        return Ok(());
    }
    ensure!(
        matches!(mode.as_str(), "prepare" | "submit" | "watch") && tail.len() == 1,
        "expected prepare, submit or watch and exactly one job"
    );
    let job: Job = serde_json::from_slice(&fs::read(&tail[0])?)?;
    let watch = mode == "watch";
    loop {
        match Network::connect(&cfg).and_then(|n| n.deliver(&job, mode != "prepare")) {
            Ok(result) => {
                println!("{result}");
                if !watch
                    || matches!(
                        result["status"].as_str(),
                        Some("consumed" | "minedAfterDeadline")
                    )
                {
                    break;
                }
            }
            Err(e) if watch => eprintln!("retrying: {e:#}"),
            Err(e) => return Err(e),
        }
        thread::sleep(Duration::from_secs(30))
    }
    Ok(())
}
