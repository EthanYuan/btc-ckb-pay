import { ccc } from '@ckb-ccc/connector-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { acceptsBitcoin } from './session';
import type { Language } from './mode';
type Props = {
  network: string;
  lang: Language;
  request: number;
  client: ccc.Client;
  choose: (s?: ccc.SignerBtc) => void;
};
export default function WalletPicker(props: Props) {
  const { client, network, lang } = props;
  const clients = useMemo(() => [{ name: 'CKB Testnet', client }], [client]);
  const filter = useCallback(
    async ({ signer }: ccc.SignerInfo) =>
      signer instanceof ccc.SignerDummy || acceptsBitcoin(network, signer),
    [network],
  );
  return (
    <ccc.Provider
      name="Pay with Bitcoin"
      locale={lang === 'en' ? 'en' : 'zh-Hans'}
      defaultClient={client}
      clientOptions={clients}
      signerFilter={filter}
    >
      <Connection {...props} />
    </ccc.Provider>
  );
}
function Connection({ network, request, client: pinned, choose, lang }: Props) {
  const { open, wallet, signerInfo, client, disconnect } = ccc.useCcc();
  const [failed, report] = useState<number>();
  useEffect(() => {
    open();
  }, [open, request]);
  useEffect(() => {
    choose();
    if (!wallet || !signerInfo) return;
    const signer = signerInfo.signer;
    let current = true;
    async function read() {
      if (
        signer.client !== client ||
        client.addressPrefix !== 'ckt' ||
        (client !== pinned && (!(ccc.Proxy.inner in client) || client[ccc.Proxy.inner] !== pinned)) ||
        !acceptsBitcoin(network, signer) ||
        !('getBtcAccount' in signer) ||
        !(await signer.isConnected())
      )
        throw Error('Incompatible testnet wallet');
      if (current) choose(signer as ccc.SignerBtc);
    }
    void read().catch(() => {
      if (current) {
        report(request);
        disconnect();
      }
    });
    return () => {
      current = false;
    };
  }, [wallet, signerInfo, client, pinned, choose, network, disconnect, request]);
  return failed === request ? (
    <p role="alert">
      {lang === 'en' ? 'Check the selected testnet and reconnect.' : '请核对所选测试网并重新连接。'}
    </p>
  ) : null;
}
