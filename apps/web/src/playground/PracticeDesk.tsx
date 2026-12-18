import { useState, useEffect, useRef } from 'react';
import { Merchant } from '../Merchant';
import { translate, routeLink } from '../mode';
import { Brand } from '../ui';
import type { Navigation } from '../Header';
import { accept, practice, advance, mint, runAll, receipt } from './studio';
export default function PracticeDesk({ route, setRoute }: Navigation) {
  const [state, update] = useState(practice);
  const [paused, pause] = useState(false);
  const [epoch, reset] = useState(0);
  const [id, view] = useState('');
  const sheet = useRef<HTMLDialogElement>(null);
  const active = state.orders.some((o) => o.status !== 'done');
  const t = translate(route.lang),
    data = receipt(state, id, route.lang);
  useEffect(() => {
    if (!active || paused || id) return;
    const timer = setTimeout(() => update(advance), 2200);
    return () => clearTimeout(timer);
  }, [active, paused, id, state]);
  const buttons = (
    <div className="demo-controls">
      <button
        className="demo-start"
        disabled={active}
        onClick={() => {
          pause(false);
          update(runAll);
        }}
      >
        ▷ {t('一键演示四种卖法', 'Run all four')}
      </button>
      <button disabled={!active} onClick={() => pause(!paused)}>
        {paused ? t('继续', 'Play') : t('暂停', 'Pause')}
      </button>
      <button
        disabled={!active}
        onClick={() => {
          pause(true);
          update(advance);
        }}
      >
        {t('下一步', 'Next step')} →
      </button>
      <button
        onClick={() => {
          pause(false);
          reset((v) => v + 1);
          update(practice());
        }}
      >
        {t('重置', 'Reset')}
      </button>
      <span role="status">
        {active
          ? paused
            ? t('已暂停', 'Paused')
            : t('买家自动操作中', 'Buyers active')
          : state.orders.length
            ? t('已结清 · 新报价已生成', 'Settled · new bids ready')
            : t('可单独操作或一起演示', 'Choose one or run all')}
      </span>
    </div>
  );
  return (
    <>
      <header id="site">
        <nav className="demo-nav">
          <a href={'../' + routeLink({ ...route, mode: 'testnet' })} className="brand">
            <Brand />
          </a>
          <a href={'../' + routeLink({ ...route, mode: 'testnet' })}>Testnet3 ↗</a>
          <button onClick={() => setRoute({ ...route, lang: route.lang === 'en' ? 'zh-CN' : 'en' })}>
            {t('EN', '中文')}
          </button>
          <button onClick={() => setRoute({ ...route, theme: route.theme === 'light' ? 'dark' : 'light' })}>
            {t('切换主题', 'Theme')}
          </button>
        </nav>
      </header>
      <main className="desk-main">
        <Merchant
          key={epoch}
          lang={route.lang}
          demo={{
            buttons,
            state,
            open: (hash) => {
              view(hash);
              sheet.current?.showModal();
            },
            mint: () => update(mint(state)),
            sell: (a, m, b) => update(accept(state, a, m, b)),
          }}
        />
      </main>
      <dialog ref={sheet} className="receipt-sheet" onClose={() => view('')}>
        <div className="desk-head">
          <small>
            {t('模拟交易', 'SIMULATED')} · {data[1]}
          </small>
          <button aria-label={t('关闭', 'Close')} onClick={() => sheet.current?.close()}>
            ✕
          </button>
        </div>
        <h2>{data[0]}</h2>
        <code>{id}</code>
        <p>{t('输入', 'Input')}</p>
        <strong>{data[2]}</strong>
        <p>↓　{t('输出', 'Output')}</p>
        <strong>{data[3]}</strong>
      </dialog>
    </>
  );
}
