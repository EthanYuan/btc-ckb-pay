import { useEffect, useState, useSyncExternalStore } from 'react';
import { Header, type Navigation } from '../Header';
import { routeLink, translate, type View } from '../mode';
import { Icon } from '../ui';
import { usePageData } from '../page/usePageData';
import { Checkout } from '../page/Checkout';
import { createPractice, findReplay, orderInput, type Run } from './session';
import { PublicPractice } from './PublicPractice';
import { ReplayPicker, Transport } from './Replay';

export default function Playground({ route, setRoute }: Navigation) {
  const [auction, openSale] = useState(false);
  const [round, restart] = useState(0);
  const [practice, setPractice] = useState(createPractice);
  const [replay, setReplay] = useState(() => findReplay(route.replay));
  const [choosing, choose] = useState(false);
  const [playing, play] = useState(false);
  const t = translate(route.lang);
  const run = replay ?? practice[route.view];
  const { player } = run;
  const step = useSyncExternalStore(
    player.subscribe,
    () => player.step,
    () => player.step,
  );
  const activeView: View = player.scenario.draft.goods.kind === 'paymentRequest' ? 'request' : 'art';
  const pause = () => play(false);
  function changeView(view: View) {
    pause();
    setReplay(null);
    openSale(false);
    setRoute((s) => ({ ...s, view, replay: undefined }));
  }
  function pick() {
    pause();
    choose(true);
  }
  function reset() {
    setPractice(createPractice());
    changeView(route.view);
  }
  useEffect(() => {
    const selected = replay ? { id: player.scenario.id, step: step.id } : undefined;
    setRoute((s) =>
      s.replay?.id === selected?.id && s.replay?.step === selected?.step ? s : { ...s, replay: selected },
    );
  }, [replay, player, step, setRoute]);
  useEffect(() => {
    if (!replay) return;
    const stop = () => play(false);
    const key = (event: KeyboardEvent) => {
      if (
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        document.querySelector('dialog[open]')
      )
        return;
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        stop();
        if (event.key === 'ArrowRight') player.next();
        else player.back();
      }
    };
    document.addEventListener('keydown', key);
    document.addEventListener('visibilitychange', stop);
    return () => {
      document.removeEventListener('keydown', key);
      document.removeEventListener('visibilitychange', stop);
    };
  }, [player, replay]);
  useEffect(() => {
    if (!playing || !replay) return;
    const timer = window.setTimeout(() => {
      if (document.hidden || document.querySelector('dialog[open]')) {
        play(false);
        return;
      }
      player.next();
      if (player.atEnd) play(false);
    }, 3000);
    return () => clearTimeout(timer);
  }, [playing, player, step, replay]);
  return (
    <div className={replay ? 'replaying' : ''}>
      <Header
        route={route}
        setRoute={setRoute}
        activeView={activeView}
        onView={changeView}
        practice={{ replays: pick, reset, pause }}
      />
      <main id="main">
        {!replay && activeView === 'art' && (
          <div className="sale-choices">
            <button aria-pressed={!auction} onClick={() => openSale(false)}>
              {t('指定买家', 'Reserved order')}
            </button>
            <button aria-pressed={auction} onClick={() => openSale(true)}>
              {t('公开卖单', 'Public listing')}
            </button>
          </div>
        )}
        {auction && !replay && activeView === 'art' ? (
          <PublicPractice key={round} lang={route.lang} reset={() => restart((r) => r + 1)} />
        ) : (
          <Order
            key={(replay ? 'replay' : 'practice') + player.scenario.id + step.id}
            run={run}
            lang={route.lang}
            pause={pause}
          />
        )}
        <div className="practice-actions">
          <button
            className="small-action"
            onClick={() => {
              pause();
              if (auction && !replay) openSale(false);
              else player.restart();
            }}
          >
            <Icon name="replay" size={14} />
            {auction && !replay
              ? t('返回指定买家订单', 'Back to reserved order')
              : replay
                ? t('重新回放', 'Restart replay')
                : activeView === 'request'
                  ? t('从发起请求开始', 'Start with a new request')
                  : t('从卖家锁单开始', 'Start as the seller')}
          </button>
          <a className="small-action" href={routeLink({ ...route, mode: 'testnet' })}>
            {t('退出练习场', 'Exit Playground')}
            <Icon name="up" size={14} />
          </a>
        </div>
      </main>
      {choosing && (
        <ReplayPicker
          run={run}
          lang={route.lang}
          close={() => choose(false)}
          enter={(next) => {
            choose(false);
            setReplay(next);
          }}
        />
      )}
      {replay && (
        <Transport
          run={replay}
          lang={route.lang}
          playing={playing}
          play={play}
          pick={pick}
          exit={() => changeView(route.view)}
        />
      )}
    </div>
  );
}

function Order({ run, lang, pause }: { run: Run; lang: Navigation['route']['lang']; pause: () => void }) {
  const input = orderInput(run);
  const { data, error } = usePageData(input.client, input.outPoint, input.draft);
  const t = translate(lang);
  if (error)
    return (
      <p role="alert">
        {t('无法读取订单', 'Order unavailable')} · {error}
      </p>
    );
  if (!data)
    return (
      <div className="loading" role="status">
        {t('读取订单…', 'Loading order…')}
      </div>
    );
  return <Checkout {...input} data={data} lang={lang} onInspect={pause} />;
}
