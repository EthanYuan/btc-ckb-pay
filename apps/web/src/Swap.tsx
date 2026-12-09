import { useState } from 'react';
import { ccc } from '@ckb-ccc/core';
import * as pay from '../../../pay-sdk/dist/index.js';
import { memoryJournal, pointOf } from './session';
import { type Language, translate } from './mode';

type Session = { bundle: pay.Bundle; vault: ReturnType<typeof memoryJournal> };
type Props = {
  lang: Language;
  profile: pay.Profile;
  client: ccc.Client;
  btc: pay.Esplora;
  signer?: ccc.Signer;
  account?: ccc.Hex;
};
export function Swap({ lang, profile, client, btc, signer, account }: Props) {
  const t = translate(lang);
  const [file, select] = useState<File>(),
    [digest, setDigest] = useState('');
  const [state, load] = useState<Session>(),
    [msg, set] = useState(''),
    [busy, wait] = useState(false);
  const [point, choose] = useState(''),
    [dest, to] = useState(''),
    [fee, price] = useState('500'),
    [ack, agree] = useState(false);
  const d = profile.deployment;
  if (!d?.htlc || !d.spore || profile.network === 'Mainnet') return null;
  const p = { ...profile, htlc: d.htlc, spore: d.spore };
  const reset = () => {
    load(undefined);
    agree(false);
    set('');
    choose('');
    to('');
  };
  async function run(action: 'read' | 'deposit' | 'claim' | 'return' | 'spend') {
    if (busy) return;
    wait(true);
    set('');
    try {
      if (!file || file.size > 262144 || !/^0x[a-f0-9]{64}$/.test(digest)) throw Error();
      const s = state ?? {
        bundle: pay.importBundle(p, await file.text(), ccc.hexFrom(digest)),
        vault: memoryJournal(),
      };
      const { bundle: b, vault } = s;
      const result = await pay.reopenSwap(p, b, client, btc, vault);
      const clocks = await pay.clocks(client, btc);
      load(s);
      const locked = result.deposits[0]?.locked,
        funding = result.funding[0]?.funding;
      if (result.ambiguous) throw Error();
      if (action === 'read') {
        const window = pay.swapClocks(b.deal, clocks);
        set(
          [
            b.role,
            b.disclosure,
            'BTC ' + (result.funding[0]?.status ?? '—'),
            'Spore ' + (result.deposits[0]?.status ?? '—'),
            t('CKB 退款', 'CKB refund') + ' ' + new Date(b.deal.ckbRefund * 1000).toISOString(),
            t('BTC 退款', 'BTC refund') + ' ' + new Date(b.deal.btcRefund * 1000).toISOString(),
            window.canClaim
              ? t('仍在领取窗口', 'Claim window open')
              : t('领取窗口已关闭', 'Claim window closed'),
          ].join(' · '),
        );
        return;
      }
      if (!ack) throw Error();
      if (action === 'spend') {
        if (!funding) throw Error();
        const signed = pay.bitcoinSpend(p, b, funding, ccc.hexFrom(dest), BigInt(fee), clocks);
        set(await pay.broadcastBitcoin(btc, signed));
        return;
      }
      let tx: ccc.Transaction;
      if (action === 'deposit') {
        if (!signer || !funding || result.deposits.length) throw Error();
        const src = await pay.loadCell(client, pointOf(point));
        if (!src.live) throw Error();
        tx = await pay.fundAndSign(pay.sporeDeposit(p, b, src.cell, funding, clocks), signer);
      } else {
        if (!locked) throw Error();
        if (action === 'claim' && (!funding?.live || funding.confirmations < b.deal.depth)) throw Error();
        tx =
          action === 'claim'
            ? pay.claimSpore(p, b, locked, clocks, 10000n, vault)
            : pay.refundSpore(p, b.deal, locked, clocks, 10000n);
      }
      await pay.networks(profile, client, btc);
      set(await pay.submit(client, tx));
    } catch {
      set(
        t(
          '未完成。请检查恢复文件、协议摘要、资产状态和时间窗口。若已发起领取，秘密可能已公开，请先重新查询。',
          'Check the backup, agreement hash, assets and deadlines. After attempting a claim the secret may be public. Refresh before retrying.',
        ),
      );
    } finally {
      wait(false);
      agree(false);
    }
  }
  const b = state?.bundle;
  const request = b ? pay.fundingRequest(p, b, ccc.hexFrom(digest)) : undefined;
  return (
    <details>
      <summary>{t('双边哈希锁 · 恢复交易', 'Hash locks · Resume swap')}</summary>
      <fieldset disabled={busy}>
        <p>
          {t(
            '恢复包含私钥。仅在此页内存中读取，请保留原文件。请从交易对方独立核对协议摘要。',
            'The backup holds a private key. It stays in page memory. Keep the file and verify the agreement hash independently.',
          )}
        </p>
        <label>
          {t('恢复包', 'Backup')}
          <input
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              reset();
              select(e.target.files?.[0]);
            }}
          />
        </label>
        <label>
          {t('协议摘要', 'Agreement hash')}
          <input
            value={digest}
            onChange={(e) => {
              reset();
              setDigest(e.target.value);
            }}
            autoComplete="off"
          />
        </label>
        <button type="button" onClick={() => void run('read')}>
          {t('核对两条链', 'Check both chains')}
        </button>
        {msg && <p role="status">{msg}</p>}
        {b && request && (
          <>
            <p>
              {b.role} · {request.amount.toString()} sat · {request.address}
            </p>
            <p>Spore · {b.deal.type}</p>
            <label>
              <input type="checkbox" checked={ack} onChange={(e) => agree(e.target.checked)} />
              {t(
                '我已核对双方、资产和金额。领取会公开秘密，退款可能与领取竞争。',
                'I checked the parties, assets and amount. A claim reveals the secret. A refund may race a claim.',
              )}
            </label>
            {b.role === 'seller' && (
              <>
                <label>
                  Spore outpoint
                  <input value={point} onChange={(e) => choose(e.target.value)} />
                </label>
                <button type="button" disabled={!signer || !ack} onClick={() => void run('deposit')}>
                  {t('签名锁定 Spore', 'Sign Spore deposit')}
                </button>
              </>
            )}
            <button
              type="button"
              disabled={!ack}
              onClick={() => void run(b.role === 'buyer' ? 'claim' : 'return')}
            >
              {b.role === 'buyer' ? t('领取 Spore', 'Claim Spore') : t('退回 Spore', 'Refund Spore')} · 10,000
              shannons
            </button>
            <label>
              {t('比特币收款脚本', 'Bitcoin destination script')}
              <input value={dest} placeholder={account ?? '0x…'} onChange={(e) => to(e.target.value)} />
            </label>
            <label>
              {t('BTC 手续费（聪）', 'BTC fee in sats')}
              <input value={fee} onChange={(e) => price(e.target.value)} />
            </label>
            <button type="button" disabled={!ack || !dest} onClick={() => void run('spend')}>
              {b.role === 'buyer'
                ? t('广播 BTC 退款', 'Broadcast BTC refund')
                : t('广播 BTC 领取', 'Broadcast BTC claim')}
            </button>
          </>
        )}
      </fieldset>
    </details>
  );
}
