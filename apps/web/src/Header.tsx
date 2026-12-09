import { useState, type Dispatch, type SetStateAction } from 'react';
import { routeLink, translate, type Route, type View } from './mode';
import { PayQuestions } from './PayQuestions';
import { Brand, Icon, Modal } from './ui';

export type Navigation = { route: Route; setRoute: Dispatch<SetStateAction<Route>> };
type Props = Navigation & {
  onView: (view: View) => void;
  activeView?: View;
  practice?: { replays: () => void; reset: () => void; pause: () => void };
};
export function Header({ route, setRoute, onView, activeView = route.view, practice }: Props) {
  const [menu, open] = useState<'practice' | 'questions' | null>(null);
  const t = translate(route.lang);
  const testnet = routeLink({ ...route, mode: 'testnet' });
  return (
    <header id="site">
      <nav aria-label={t('导航', 'Navigation')}>
        <button className="brand" onClick={() => onView('art')} lang="en">
          <Brand />
        </button>
        <div className="tabs">
          {(['art', 'request'] as const).map((view) => (
            <button
              key={view}
              aria-pressed={view === activeView}
              className={view === activeView ? 'selected' : ''}
              onClick={() => onView(view)}
            >
              {view === 'art' ? t('作品订单', 'Artwork') : t('收款请求', 'Payment request')}
            </button>
          ))}
        </div>
        <div className="tools">
          {practice ? (
            <>
              <button
                className="stage-note mode"
                onClick={() => {
                  practice.pause();
                  open('practice');
                }}
                aria-haspopup="dialog"
              >
                <span className="dot" />
                {t('练习场', 'Playground')}
                <Icon name="down" size={13} />
              </button>
              <button className="navlink" aria-label={t('场景回放', 'Replay')} onClick={practice.replays}>
                <Icon name="replay" size={16} />
                <span>{t('场景回放', 'Replay')}</span>
              </button>
            </>
          ) : (
            <>
              <select
                aria-label={t('网络来源', 'Network source')}
                className="network-select"
                value={route.network ?? 'testnet'}
                onChange={(e) => setRoute({ ...route, network: e.target.value as Route['network'] })}
              >
                <option value="testnet">Testnet3</option>
                <option value="testnet4">Testnet4</option>
                <option value="mainnet">{t('主网 · 只读', 'Mainnet · read only')}</option>
              </select>
              <a
                className="navlink"
                aria-label={t('练习场', 'Playground')}
                href={routeLink({ ...route, mode: 'playground' })}
              >
                <Icon name="play" size={15} />
                <span>{t('练习场', 'Playground')}</span>
              </a>
            </>
          )}
          <button
            type="button"
            className="questions-trigger"
            aria-label={t('玩法问答', 'Q&A')}
            aria-haspopup="dialog"
            onClick={() => {
              practice?.pause();
              open('questions');
            }}
          >
            <span className="questions-full">{t('玩法问答', 'Q&A')}</span>
            <span className="questions-short" aria-hidden="true">{t('问答', 'Q&A')}</span>
          </button>
          <span className="sep" />
          <button
            className="iconbtn language"
            aria-label={t('Switch to English', '切换到中文')}
            onClick={() => setRoute((s) => ({ ...s, lang: s.lang === 'en' ? 'zh-CN' : 'en' }))}
          >
            {t('EN', '中')}
          </button>
          <button
            className="iconbtn"
            aria-label={t('切换明暗模式', 'Switch theme')}
            onClick={() => setRoute((s) => ({ ...s, theme: s.theme === 'dark' ? 'light' : 'dark' }))}
          >
            <Icon name={route.theme === 'dark' ? 'sun' : 'moon'} />
          </button>
        </div>
      </nav>
      {menu === 'questions' && <PayQuestions lang={route.lang} close={() => open(null)} />}
      {menu === 'practice' && practice && (
        <Modal title={t('练习场', 'Playground')} closeLabel={t('关闭', 'Close')} close={() => open(null)}>
          <p className="intro">
            {t(
              '这里用模拟订单练习，不连接钱包或区块链。重置、刷新或退出会清空本次练习。',
              'Practice with simulated orders, without a wallet or chain connection. Resetting, reloading or leaving clears your practice.',
            )}
          </p>
          <button
            className="secondary"
            onClick={() => {
              practice.reset();
              open(null);
            }}
          >
            <Icon name="replay" />
            {t('重置练习', 'Reset practice')}
          </button>
          <a className="primary" href={testnet}>
            {route.network === 'mainnet'
              ? t('退出练习场，返回主网', 'Exit to mainnet')
              : t('退出练习场，返回测试网', 'Exit to testnet')}
            <Icon name="arrow" />
          </a>
        </Modal>
      )}
    </header>
  );
}
