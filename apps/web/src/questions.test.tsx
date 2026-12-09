import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Header } from './Header';
import { PayQuestions } from './PayQuestions';
import { parseRoute } from './mode';

describe.each(['en', 'zh-CN'] as const)('payment questions in %s', (lang) => {
  const label = lang === 'en' ? 'Q&A' : '玩法问答';
  it.each(['', '&network=testnet4', '&network=mainnet', '&mode=playground'])(
    'opens from the same header without showing a dialog on arrival (%s)',
    (search) => {
      const route = parseRoute('?lang=' + lang + search);
      const noop = () => {};
      const practice = route.mode === 'playground' ? { pause: noop, reset: noop, replays: noop } : undefined;
      const header = renderToStaticMarkup(<Header route={route} setRoute={noop} onView={noop} practice={practice} />);
      expect(header.match(/class="questions-trigger"/g)).toHaveLength(1);
      expect(header).toContain(label.replace('&', '&amp;'));
      expect(header).not.toContain('<dialog');
    },
  );
  it('answers delivery, public competition and recovery in the chosen language', () => {
    const html = renderToStaticMarkup(<PayQuestions lang={lang} close={() => {}} />);
    expect(html).toContain('<dialog');
    expect(html.match(/<details/g)?.length).toBeGreaterThanOrEqual(7);
    expect(html).not.toContain('<details open');
    for (const phrase of (lang === 'en'
      ? ['receipt', '210,000', 'same Bitcoin output', 'secret', 'first CKB']
      : ['回执', '210,000', '同一枚 Bitcoin 输出', '秘密', '第一笔 CKB'])) expect(html).toContain(phrase);
  });
});
