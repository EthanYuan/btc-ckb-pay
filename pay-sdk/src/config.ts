import { ccc } from "@ckb-ccc/core";
import {
  dep,
  ensure,
  scriptOf,
  type Deployment,
  type Profile,
} from "./order.js";
type PublicDeployment = Omit<Deployment, "spv"> & {
  spv: Omit<Deployment["spv"], "proofRpc">;
};
export type Manifest = Omit<
  Profile,
  "ckbRpc" | "bitcoinApi" | "deployment" | "previous"
> & {
  schemaVersion: number;
  deployment: PublicDeployment | null;
  previous: PublicDeployment[];
};
export type Endpoints = {
  network: string;
  ckbRpc: string;
  bitcoinApi: string;
  proofs: Record<string, string>;
};
function endpoint(url: string) {
  const parsed = new URL(url);
  ensure(
    ["https:", "http:"].includes(parsed.protocol) && parsed.hostname,
    "invalid endpoint",
  );
  return url.replace(/\/+$/, "");
}
/** An application chooses both trusted inputs. Never accept a profile supplied by an order link. */
export function connectProfile(m: Manifest, nodes: Endpoints): Profile {
  ensure(
    m.schemaVersion === 1 && m.network && m.network === nodes.network,
    "wrong network or schema",
  );
  ensure(
    !("ckbRpc" in m) && !("bitcoinApi" in m),
    "private endpoint in deployment manifest",
  );
  ensure(
    /^0x[a-f\d]{64}$/.test(m.ckbGenesis) &&
      /^[a-f\d]{64}$/.test(m.bitcoinGenesis) &&
      Number.isSafeInteger(m.confirmations) &&
      m.confirmations >= 24,
    "invalid network identity or confirmation minimum",
  );
  const seen = new Set<string>();
  function attach(d: PublicDeployment): Deployment {
    ensure(
      d.version === 0 && !("proofRpc" in d.spv),
      "invalid public deployment",
    );
    const proofRpc = nodes.proofs[d.spv.typeHash];
    ensure(proofRpc, "missing proof endpoint");
    const result = { ...d, spv: { ...d.spv, proofRpc: endpoint(proofRpc) } };
    ensure(scriptOf(result).hash() === d.spv.typeHash, "SPV script mismatch");
    const key = [d.order.codeHash, d.order.hashType, d.spv.typeHash].join("/");
    ensure(!seen.has(key), "ambiguous order deployment");
    seen.add(key);
    ensure(
      d.order && (!d.publicSales || d.omni),
      "missing wallet or order lock",
    );
    for (const code of [d.order, d.omni, d.spore, d.xudt, d.htlc]) {
      if (!code) continue;
      ensure(
        ["code", "dep_group"].includes(code.cellDep.dep_type),
        "invalid cell dep",
      );
      dep(code).toBytes();
      ccc.Script.from({
        codeHash: code.codeHash,
        hashType: code.hashType,
        args: "0x",
      }).toBytes();
    }
    return result;
  }
  return {
    ...m,
    ckbRpc: endpoint(nodes.ckbRpc),
    bitcoinApi: endpoint(nodes.bitcoinApi),
    deployment: m.deployment === null ? null : attach(m.deployment),
    previous: m.previous.map(attach),
  };
}
