import type { Network } from './networks';
export type Language = 'zh-CN' | 'en';
export type View = 'art' | 'request';
export type Replay = { id: string; step?: string };
export type Route = {
  network?: Network;
  mode: 'testnet' | 'playground';
  lang: Language;
  theme: 'dark' | 'light';
  view: View;
  replay?: Replay;
};

export function parseRoute(search: string): Route {
  const q = new URLSearchParams(search);
  const modes = q.getAll('mode');
  const playground = import.meta.env.MODE !== 'testnet3' && modes.length === 1 && modes[0] === 'playground';
  const ns = q.getAll('network');
  const id = q.get('replay') ?? q.get('scenario');
  return {
    network: ns.length === 1 && (ns[0] === 'mainnet' || ns[0] === 'testnet4') ? ns[0] : 'testnet',
    mode: playground ? 'playground' : 'testnet',
    lang: q.get('lang') === 'en' ? 'en' : 'zh-CN',
    theme: q.get('theme') === 'light' ? 'light' : 'dark',
    view: q.get('view') === 'request' ? 'request' : 'art',
    replay: playground && id ? { id, step: q.get('step') ?? undefined } : undefined,
  };
}

// Carry display preferences only. Never forward wallet, order or redirect parameters.
export function routeLink(route: Route) {
  const q = new URLSearchParams();
  if (route.mode === 'playground') q.set('mode', 'playground');
  if (route.network && route.network !== 'testnet') q.set('network', route.network);
  q.set('lang', route.lang);
  if (route.theme === 'light') q.set('theme', 'light');
  if (route.view === 'request') q.set('view', 'request');
  if (route.mode === 'playground' && route.replay) {
    q.set('replay', route.replay.id);
    if (route.replay.step) q.set('step', route.replay.step);
  }
  return '?' + q;
}

export const translate = (lang: Language) => (zh: string, en: string) => (lang === 'en' ? en : zh);
