import { useCallback, lazy, Suspense, useEffect, useState } from 'react';
import { ccc } from '@ckb-ccc/core';
const WalletPicker = lazy(() => import('./WalletPicker'));
import * as pay from '../../../pay-sdk/dist/index.js';
import { selectProfile } from './networks';
import { translate, type Route } from './mode';

import { acceptsBitcoin, pointOf, walletChain } from './session';
import { PublicListing } from './PublicListing';
import { Swap } from './Swap';
async function connectWallet(profile: pay.Profile, signer: ccc.SignerBtc) {
  const walletGenesis = async () => {
    if (!acceptsBitcoin(profile.network, signer) || !(await signer.isConnected()))
      throw Error('Wrong Bitcoin network');
    const provider = (signer as unknown as { provider?: { getChain?: () => Promise<{ enum: string }> } })
      .provider;
    if (provider?.getChain && !walletChain(profile.network, (await provider.getChain()).enum))
      throw Error('Wallet chain mismatch');
    return profile.bitcoinGenesis;
  };
  const btc = new pay.Esplora(profile);
  const wallet = await pay.readWallet(profile, signer, btc, walletGenesis);
  return {
    profile,
    signer,
    btc,
    walletGenesis,
    wallet,
    owner: (await signer.getRecommendedAddressObj()).script,
  };
}
type Session = Awaited<ReturnType<typeof connectWallet>>;
type Order = Awaited<ReturnType<typeof pay.loadOrder>>;
export function NetworkOrder({ route }: { route: Route }) {
  const t = translate(route.lang);
  const [profile] = useState(() => selectProfile(route.network));
  const [client] = useState(() => pay.networkClient(profile));
  const [btc] = useState(() => new pay.Esplora(profile));
  const [height, setHeight] = useState(''),
    [refresh, tick] = useState(0);
  const [point, setPoint] = useState(''),
    [payment, setPayment] = useState(''),
    [utxo, setUtxo] = useState(''),
    [price, priceOf] = useState(''),
    [wallet, setWallet] = useState<Session>();
  const [order, show] = useState<Order>(),
    [message, set] = useState(''),
    [busy, wait] = useState(false);
  const [preview, review] = useState<Awaited<ReturnType<typeof pay.reviewPayment>>>();
  const [fee, feeOf] = useState('500');
  const [asset, setAsset] = useState(''),
    [buyer, setBuyer] = useState(''),
    [pkh, setKey] = useState('');
  const [receiver, setReceiver] = useState('');
  const [receiveAddress, setReceiveAddress] = useState('');
  const [expectedAddress, setExpectedAddress] = useState('');
  const [chooseAtPayment, allowChoice] = useState(false);
  const [request, open] = useState(0);
  const [selected, choose] = useState<ccc.SignerBtc>();
  const change = useCallback((s?: ccc.SignerBtc) => {
    setWallet(undefined);
    review(undefined);
    show(undefined);
    choose(s);
  }, []);
  useEffect(() => {
    if (!selected) return;
    let active = true;
    void connectWallet(profile, selected)
      .then((w) => {
        if (active) {
          setWallet(w);
          set(w.wallet.script);
        }
      })
      .catch(() => {
        if (active) set('Check the selected Bitcoin testnet.');
      });
    return () => {
      active = false;
    };
  }, [profile, selected]);
  const connect = (
    <button type="button" disabled={busy} onClick={() => open((x) => x + 1)}>
      {wallet ? t('切换 CCC 钱包', 'Switch CCC wallet') : t('连接 CCC 钱包', 'Connect CCC wallet')}
    </button>
  );
  const write = profile.network !== 'Mainnet' && !!profile.deployment;
  useEffect(() => {
    let active = true;
    async function read() {
      try {
        await pay.networks(profile, client, btc);
        const [tip, b] = await Promise.all([client.getTipHeader(), btc.height()]);
        if (active) setHeight('CKB #' + tip.number + ' · BTC #' + b);
      } catch {
        if (active) setHeight('offline');
      }
    }
    void read();
    const timer = setInterval(read, 60000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [profile, client, btc, refresh]);
  useEffect(
    () =>
      wallet?.signer.onReplaced(() => {
        setWallet(undefined);
        review(undefined);
        show(undefined);
      }),
    [wallet],
  );
  async function run(op: () => Promise<string>) {
    if (busy) return;
    wait(true);
    set('');
    try {
      set(await op());
    } catch (e) {
      set(e instanceof Error ? e.message : String(e));
    } finally {
      wait(false);
    }
  }
  async function lookup() {
    const p = pointOf(point);
    await pay.networks(profile, client, btc);
    const o = await pay.loadOrder(profile, client, p);
    show(o);
    if (!o.live) {
      const spent = await pay.receipt(client, o);
      return spent
        ? spent.result + ' · ' + spent.ckbTxHash
        : t('已花费，等待核对回执', 'Spent, checking receipt');
    }
    const result = await pay.recover(profile, client, btc, p, localStorage);
    const id = result.existing.txid ?? result.saved?.txid;
    if (id) setPayment(id);
    return (
      (result.changedBlock
        ? t('生成区块已改变，请勿重复付款', 'Creation block changed. Do not repay.')
        : result.existing.status) + (id ? ' · ' + id : '')
    );
  }
  async function purchase(session: Session, o: Order) {
    const rows = utxo.trim().split(/\s+/);
    const funds = await Promise.all(
      rows.map(async (row) => {
        if (!/^[a-f0-9]{64}:(0|[1-9][0-9]{0,9})$/.test(row)) throw Error('txid:vout');
        const [hash, index] = row.split(':');
        if (!hash || !index || !/^\d+$/.test(index)) throw Error('txid:vout');
        return { previousTx: await btc.raw(hash), vout: Number(index) };
      }),
    );
    const common = {
      seller: o.terms.refund,
      amount: BigInt(price),
      payeeScript: expectedAddress.trim() ? pay.accountScript(profile, expectedAddress.trim()) : undefined,
    };
    const user = {
      buyer:
        o.terms.mode === 1 && receiver.trim()
          ? (await ccc.Address.fromString(receiver.trim(), client)).script
          : session.owner,
      payerPkh: session.wallet.pkh,
    };
    const quote: pay.Quote =
      o.terms.payerPkh === pay.ZERO
        ? { ...common, kind: 'request', memo: o.cell.outputData }
        : o.cell.cellOutput.type
          ? { ...common, ...user, kind: 'spore', type: o.cell.cellOutput.type, data: o.cell.outputData }
          : { ...common, ...user, kind: 'ckb', minCapacity: o.cell.cellOutput.capacity - o.terms.maxFee };
    return {
      ...session,
      point: pointOf(point),
      quote,
      storage: localStorage,
      fee: BigInt(fee),
      funds,
      confirmed: false,
    };
  }
  async function create(s: Session) {
    const amount = BigInt(price),
      request = route.view === 'request';
    const tip = await client.getTipHeader();
    const source = request ? undefined : await client.getCellLiveNoCache(pointOf(asset), true, true);
    if (!request && (!source || !source.cellOutput.type)) throw Error('Missing Spore');
    const recipient =
      request || chooseAtPayment ? s.owner : (await ccc.Address.fromString(buyer, client)).script;
    const payeeScript = receiveAddress.trim() ? pay.accountScript(profile, receiveAddress.trim()) : undefined;
    const terms: pay.Terms = {
      version: 0,
      mode: !request && chooseAtPayment ? 1 : 0,
      spvTypeHash: profile.deployment!.spv.typeHash,
      payerPkh: request ? pay.ZERO : ccc.hexFrom(pkh),
      payeeScript: payeeScript ?? s.wallet.script,
      amount,
      deadline: (await btc.height()) + 144,
      depth: 6,
      wait: 3600n,
      stall: 259200n,
      fallback: pay.ABS | (tip.timestamp / 1000n + 2592000n),
      maxFee: 1000000n,
      recipient: !request && chooseAtPayment ? undefined : recipient,
      refund: s.owner,
    };
    const draft = {
      terms,
      capacity: (source?.cellOutput.capacity ?? 90000000000n) + (source ? 1000000n : 0n),
      type: source?.cellOutput.type,
      data: source?.outputData ?? ('0x' as const),
    };
    const quote: pay.Quote = request
      ? { kind: 'request', seller: s.owner, payeeScript, amount, memo: draft.data }
      : {
          kind: 'spore',
          seller: s.owner,
          payeeScript,
          amount,
          buyer: recipient,
          payerPkh: terms.payerPkh,
          type: draft.type!,
          data: draft.data,
        };
    const signed = await pay.prepareOrder(s, draft, quote, source ?? undefined);
    return (await pay.submit(client, signed)) + ':0';
  }
  const button = (label: string, fn: () => Promise<string>) => (
    <button type="button" disabled={busy} onClick={() => void run(fn)}>
      {label}
    </button>
  );
  const input = (label: string, value: string, update: (s: string) => void, placeholder = '') => (
    <label>
      {label}
      <input
        autoComplete="off"
        disabled={busy}
        placeholder={placeholder}
        value={value}
        onChange={(e) => {
          update(e.target.value);
          review(undefined);
        }}
      />
    </label>
  );
  return (
    <div className="order-network">
      {request > 0 && (
        <Suspense fallback={<p>CCC…</p>}>
          <WalletPicker
            network={profile.network}
            client={client}
            request={request}
            lang={route.lang}
            choose={change}
          />
        </Suspense>
      )}
      <div className="tip">
        <span>
          {profile.network} ·{' '}
          {height === 'offline'
            ? t('节点不可用', 'Nodes unavailable')
            : height || t('正在核对两条链…', 'Checking both networks…')}
        </span>
        {button(t('刷新', 'Refresh'), async () => {
          tick((v) => v + 1);
          return '';
        })}
      </div>
      {route.view === 'art' && (
        <>
          <PublicListing
            key={wallet?.wallet.publicKey ?? 'read'}
            lang={route.lang}
            profile={profile}
            client={client}
            btc={btc}
            wallet={wallet}
            busy={busy}
            run={run}
          />
          {!profile.deployment &&
            profile.network !== 'Mainnet' &&
            profile.previous.some((d) => d.publicSales === true) &&
            !wallet &&
            connect}
        </>
      )}
      {write && route.view === 'art' && (
        <Swap
          lang={route.lang}
          profile={profile}
          client={client}
          btc={btc}
          signer={wallet?.signer}
          account={wallet?.wallet.script}
        />
      )}
      {profile.deployment || profile.previous.length ? (
        <fieldset disabled={busy}>
          {input(
            t('订单输出', 'Order outpoint'),
            point,
            (s) => {
              setPoint(s);
              setReceiver('');
              setExpectedAddress('');
              setPayment('');
              show(undefined);
            },
            '0x…:0',
          )}
          {button(t('检查订单和回执', 'Inspect order and receipt'), lookup)}
          {order && (
            <p>
              {order.terms.amount.toString()} sat · {order.confirmations} {t('个确认', 'confirmations')} ·{' '}
              {t('付款截止高度', 'Pay by block')} {order.terms.deadline}
              <br />
              {t('卖家收款脚本', 'Payee script')} {order.terms.payeeScript}
              <br />
              {t('取回地址脚本', 'Reclaim lock')} {ccc.hexFrom(order.terms.refund.toBytes())}
            </p>
          )}
          {write && (
            <>
              {connect}
              {wallet && (
                <>
                  {input(t('双方约定金额（聪）', 'Agreed satoshis'), price, priceOf)}
                  <details>
                    <summary>{t('卖家创建订单', 'Create an order')}</summary>
                    {input(
                      t('BTC 收款地址（留空使用同钥地址）', 'BTC receiving address (blank for same key)'),
                      receiveAddress,
                      setReceiveAddress,
                    )}
                    <p>
                      {t(
                        '独立收款请核对网络和地址。订单不会验证收款私钥归属。',
                        'For independent receipt, check the network and address. The order does not verify who controls that key.',
                      )}
                    </p>
                    {route.view === 'art' && (
                      <>
                        {input('Spore', asset, setAsset, '0x…:0')}
                        <label>
                          <input
                            type="checkbox"
                            checked={chooseAtPayment}
                            onChange={(e) => allowChoice(e.target.checked)}
                          />
                          {t('付款人签名指定收件人', 'Buyer authorizes the recipient at payment')}
                        </label>
                        {!chooseAtPayment &&
                          input(t('买家 CKB 地址', 'Buyer address'), buyer, setBuyer, 'ckt…')}
                        {input('P2WPKH', pkh, setKey, '0x…')}
                      </>
                    )}
                    <p>
                      {t(
                        '144 块付款窗口，深度 6。请在钱包核对资产和手续费。',
                        '144-block payment window, depth 6. Review the asset and fee in your wallet.',
                      )}
                    </p>
                    {button(t('签名并提交锁单', 'Sign and submit order'), () => create(wallet))}
                  </details>
                  {order?.live && (
                    <>
                      {order.terms.mode === 1 &&
                        input(
                          t(
                            '收件人 CKB 地址（默认自己）',
                            'Recipient CKB address (defaults to your account)',
                          ),
                          receiver,
                          setReceiver,
                          'ckt…',
                        )}
                      {input(
                        t(
                          '约定的 BTC 收款地址（留空核验同钥）',
                          'Agreed BTC receiving address (blank for same-key check)',
                        ),
                        expectedAddress,
                        setExpectedAddress,
                      )}
                      {input(t('钱包付款输入', 'Wallet inputs'), utxo, setUtxo, 'txid:vout')}
                      {input(t('BTC 手续费（聪）', 'BTC fee in sats'), fee, feeOf)}
                      {button(t('检查付款', 'Review payment'), async () => {
                        const x = await pay.reviewPayment(await purchase(wallet, order));
                        review(x);
                        return x.checks.results
                          .filter((v) => v.outcome === 'fail' && v.id !== 'check-10')
                          .map((v) => v.id)
                          .join(', ');
                      })}
                      {preview && (
                        <>
                          <pre>{JSON.stringify(preview.plan.instruction, null, 2)}</pre>
                          {button(t('确认并签署 BTC 付款', 'Confirm and sign BTC payment'), async () => {
                            const request = await purchase(wallet, order);
                            const now = await pay.reviewPayment(request);
                            if (now.plan.psbt !== preview.plan.psbt) throw Error('Review changed');
                            const paid = await pay.pay({ ...request, confirmed: true });
                            review(undefined);
                            setPayment(paid.txid);
                            return paid.txid;
                          })}
                        </>
                      )}
                    </>
                  )}
                </>
              )}
              {order?.live && (
                <>
                  <details>
                    <summary>{t('提交交付证明或取回', 'Deliver or reclaim')}</summary>
                    {input('Bitcoin txid', payment, setPayment)}
                    {button(t('提交交付交易', 'Submit delivery'), async () =>
                      pay.submit(
                        client,
                        await pay.prepareDelivery(
                          profile,
                          client,
                          btc,
                          pointOf(point),
                          payment,
                          10000n,
                          order.terms.mode === 1
                            ? receiver.trim()
                              ? (await ccc.Address.fromString(receiver.trim(), client)).script
                              : wallet?.owner
                            : undefined,
                        ),
                      ),
                    )}
                    {(['wait', 'stall', 'fallback'] as const).map((kind) => (
                      <span key={kind}>
                        {button(t('取回 · ', 'Reclaim · ') + kind, async () =>
                          pay.submit(
                            client,
                            await pay.prepareReclaim(profile, client, pointOf(point), kind, 10000n),
                          ),
                        )}
                      </span>
                    ))}
                  </details>
                </>
              )}
            </>
          )}
        </fieldset>
      ) : null}
      {message && <output>{message}</output>}
    </div>
  );
}
