import { useReducer } from 'react';
import { translate, type Language } from '../mode';
import { advance, initial, type Bid } from './competition';
import artwork from './beyond-the-tide.png';
import './competition.css';

export function PublicPractice({ lang, reset }: { lang: Language; reset: () => void }) {
  const t = translate(lang);
  const [state, send] = useReducer(advance, undefined, initial);
  const { pending, winner, settled } = state;
  const who = {
    a: t('买家甲', 'Buyer A'),
    b: t('买家乙', 'Buyer B'),
    cancel: t('卖家撤单', 'Seller cancels'),
  };
  const change = { a: '49,500', b: '29,500', cancel: '9,500' };
  const recipient = winner === 'cancel' ? t('卖家', 'the seller') : winner ? who[winner] : '';
  return (
    <div className="gallery competition">
      <div className="media">
        <img className="competition-art" src={artwork} alt={t('潮汐之外', 'Beyond the Tide')} />
        <div className="pic-bottom">
          <span>{t('潮汐之外', 'Beyond the Tide')}</span>
          <span>Spore #17</span>
        </div>
      </div>
      <section className="content">
        <div className="eyebrow">
          <span>{t('公开卖单 · 模拟', 'Public listing · Simulation')}</span>
          <span>200,000 sat</span>
        </div>
        <h1>{t('谁能买到这件作品？', 'Who gets the artwork?')}</h1>
        <p className="lead">
          {t(
            '甲、乙和卖家撤单都要花同一笔 10,000 聪。先模拟提交，再选一笔让它确认。',
            'Both purchases and the cancellation spend the same 10,000 sats. Submit contenders, then choose which one confirms.',
          )}
        </p>
        <div className="bids">
          {(['a', 'b', 'cancel'] as Bid[]).map((bid) => {
            const sent = pending.includes(bid),
              won = winner === bid;
            return (
              <div key={bid} className={won ? 'won' : ''}>
                <div>
                  <strong>{who[bid]}</strong>
                  <small>
                    {bid === 'cancel' ? t('退回', 'Return') : t('找零', 'Change')} {change[bid]} sat
                  </small>
                </div>
                {winner ? (
                  <span>
                    {won ? t('已确认', 'Confirmed') : sent ? t('未成交', 'Excluded') : t('已结束', 'Closed')}
                  </span>
                ) : (
                  <button
                    className="small-action"
                    onClick={() => send(sent ? { confirm: bid } : { submit: bid })}
                  >
                    {sent
                      ? t('让这笔确认', 'Confirm this one')
                      : bid === 'cancel'
                        ? t('提交撤单', 'Cancel listing')
                        : t('提交购买', 'Submit purchase')}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <p role="status">
          {winner
            ? settled
              ? t('作品已交给', 'Artwork delivered to ') + recipient
              : t(
                  'BTC 花费已达到约定深度，作品仍锁在 CKB。',
                  'The Bitcoin spend has reached depth. The artwork is still locked on CKB.',
                )
            : t(
                '每笔交易的矿工费为 500 聪。先提交不保证成交。',
                'Each transaction includes a 500 sat fee. Submission order does not decide the outcome.',
              )}
        </p>
        {winner && (
          <p>
            {winner === 'cancel'
              ? t(
                  '卖家收回 9,500 聪。两位买家都不扣款。',
                  'The seller gets 9,500 sats back. Neither buyer pays.',
                )
              : t(
                  '卖家收 210,000 聪，净收 200,000 聪。另一位买家不扣款。',
                  'The seller receives 210,000 sats, netting 200,000. The other buyer pays nothing.',
                )}
          </p>
        )}
        {winner && !settled ? (
          <button className="primary" onClick={() => send('prove')}>
            {t('提交证明，完成交付', 'Submit proof to release the artwork')}
          </button>
        ) : (
          <button className="small-action" onClick={reset}>
            {t('重新模拟', 'Start over')}
          </button>
        )}
      </section>
    </div>
  );
}
