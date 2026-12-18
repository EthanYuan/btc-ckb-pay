import { lazy, Suspense, useEffect, useState } from 'react';
import { parseRoute, routeLink, translate, type Route } from './mode';
import { Header } from './Header';
const Testnet = lazy(() => import('./Testnet').then((m) => ({ default: m.Testnet })));

const Playground =
  import.meta.env.MODE === 'testnet3' ? null : lazy(() => import('./playground/Playground'));

export function App({ initial }: { initial?: Route }) {
  const [route, setRoute] = useState(() => initial ?? parseRoute(location.search));
  const t = translate(route.lang);
  const pageTitle =
    route.mode === 'playground'
      ? t('练习场', 'Playground')
      : route.network === 'mainnet'
        ? t('主网', 'Mainnet')
        : t('测试网', 'Testnet');
  useEffect(() => {
    document.documentElement.lang = route.lang;
    document.documentElement.dataset.theme = route.theme;
    document.title = 'Pay with Bitcoin · ' + pageTitle;
    const url = routeLink(route);
    if (location.search !== url) history.replaceState(null, '', url);
  }, [route, pageTitle]);
  const props = { route, setRoute };
  return (
    <div data-mode={route.mode}>
      {Playground && route.mode === 'playground' ? (
        <Suspense
          fallback={
            <p className="loading" role="status">
              {t('正在加载练习场…', 'Loading Playground…')}
            </p>
          }
        >
          <Playground {...props} />
        </Suspense>
      ) : (
        <>
          <Header {...props} onView={(view) => setRoute({ ...route, view })} />
          <Suspense
            fallback={
              <p className="loading" role="status">
                {t('正在加载网络配置…', 'Loading network profile…')}
              </p>
            }
          >
            <Testnet key={route.network} route={route} />
          </Suspense>
        </>
      )}
    </div>
  );
}
