import { useState } from 'react';
import { translate, type Language } from '../mode';
import { Icon, Modal, type IconName } from '../ui';
import { scenarios } from '../sample/scenarios';
import { createRun, type Run } from './session';
import { actorNames, scenarioNames, stepName, title } from './labels';
import { stepText } from './scriptText';

type Props = { run: Run; lang: Language };
export function ReplayPicker({
  run,
  lang,
  close,
  enter,
}: Props & { close: () => void; enter: (next: Run) => void }) {
  const t = translate(lang);
  const [story, select] = useState(run.player.scenario);
  const [index, go] = useState(run.player.index);
  const icons: IconName[] = ['file', 'receipt', 'replay', 'alert'];
  return (
    <Modal
      title={t('场景回放', 'Replay a scenario')}
      styleName="drawer"
      close={close}
      closeLabel={t('关闭', 'Close')}
    >
      <p className="intro">
        {t(
          '选择一个场景和起点。退出回放后，继续刚才的练习。',
          'Choose a starting point. Exit the replay to resume your practice.',
        )}
      </p>
      <div className="scenes">
        {scenarios.map((s, i) => (
          <button
            key={s.id}
            className={s === story ? 'chosen' : ''}
            aria-pressed={s === story}
            onClick={() => {
              select(s);
              go(0);
            }}
          >
            <Icon name={icons[i] ?? 'play'} size={20} />
            {title(scenarioNames[s.id], lang)}
          </button>
        ))}
      </div>
      <h3 className="split">
        {t('选择步骤', 'Choose a step')}
        <small className="muted">
          {story.steps.length} {t('步', 'steps')}
        </small>
      </h3>
      <div className="steps">
        {story.steps.map((s, i) => (
          <button
            key={s.id}
            className={index === i ? 'chosen' : ''}
            aria-pressed={index === i}
            onClick={() => go(i)}
          >
            <i>{i + 1}</i>
            {stepName(story.id, s.id, lang)}
            <span className="role">{title(actorNames[s.actor], lang)}</span>
          </button>
        ))}
      </div>
      <button className="primary open-scene" onClick={() => enter(createRun(story, story.steps[index]?.id))}>
        <Icon name="play" size={17} />
        {t('从这一步回放', 'Replay from this step')}
      </button>
      <p className="fine center">
        {t(
          '可用左右方向键切换步骤，也可以按播放键自动回放。',
          'Use the arrow keys or press play to advance automatically.',
        )}
      </p>
    </Modal>
  );
}
export function Transport({
  run: { player },
  lang,
  playing,
  play,
  pick,
  exit,
}: Props & {
  playing: boolean;
  play: (value: boolean) => void;
  pick: () => void;
  exit: () => void;
}) {
  const t = translate(lang);
  const { scenario, step } = player;
  const label = playing ? t('暂停', 'Pause') : t('自动播放', 'Play');
  return (
    <div id="dock">
      <div className="dock-inner">
        <button className="pick softbtn" onClick={pick} aria-label={title(scenarioNames[scenario.id], lang)}>
          <Icon name="list" size={16} />
          <span>{title(scenarioNames[scenario.id], lang)}</span>
        </button>
        <div
          className="dock-copy"
          aria-live="polite"
          title={lang === 'en' ? stepText(scenario.id, step.id)?.text : undefined}
        >
          <small>
            {player.index + 1} / {player.length} · {title(actorNames[step.actor], lang)}
          </small>
          <b>{stepName(scenario.id, step.id, lang)}</b>
        </div>
        <div className="inline">
          <button
            aria-label={t('上一步', 'Previous')}
            className="softbtn"
            disabled={player.atStart}
            onClick={() => {
              play(false);
              player.back();
            }}
          >
            <Icon name="left" size={16} />
          </button>
          <button
            aria-label={label}
            title={label}
            className="softbtn play"
            onClick={() => {
              if (player.atEnd) player.restart();
              play(!playing);
            }}
          >
            <Icon name={playing ? 'pause' : 'play'} size={16} />
          </button>
          <button
            aria-label={t('下一步', 'Next')}
            className="softbtn"
            disabled={player.atEnd}
            onClick={() => {
              play(false);
              player.next();
            }}
          >
            <Icon name="right" size={16} />
          </button>
          <button
            className="iconbtn"
            aria-label={t('退出回放', 'Exit replay')}
            title={t('退出回放', 'Exit replay')}
            onClick={exit}
          >
            <Icon name="close" />
          </button>
        </div>
      </div>
    </div>
  );
}
