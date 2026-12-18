import { StrictMode, useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { parseRoute, routeLink } from '../mode';
import PracticeDesk from './PracticeDesk';
import '../styles.css';
export function PracticeApp() {
  const [route, setRoute] = useState(() => parseRoute(location.search));
  useEffect(() => {
    document.documentElement.lang = route.lang;
    document.documentElement.dataset.theme = route.theme;
    document.title = route.lang === 'en' ? 'Pay · Playground' : 'Pay · 练习场';
    history.replaceState(null, '', routeLink(route));
  }, [route]);
  return <PracticeDesk route={route} setRoute={setRoute} />;
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PracticeApp />
  </StrictMode>,
);
