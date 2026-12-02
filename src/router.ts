// Tiny screen router on top of browser history, so the phone's Back button moves between
// screens instead of leaving the app.
import { useCallback, useEffect, useState } from 'react';

export type Route =
  | { name: 'library' }
  | { name: 'camera'; docId?: string }
  | { name: 'crop'; docId: string; pageId: string; fromCamera?: boolean }
  | { name: 'doc'; docId: string }
  | { name: 'page'; docId: string; pageId: string }
  | { name: 'annotate'; docId: string; pageId: string }
  | { name: 'tools' };

export type Nav = {
  go: (r: Route, opts?: { replace?: boolean }) => void;
  back: () => void;
  /** Go back one screen and show `r` there instead (e.g. camera → crop → "Done" → document). */
  backTo: (r: Route) => void;
};

const HOME: Route = { name: 'library' };

export function useRouter(): [Route, Nav] {
  const [route, setRoute] = useState<Route>(() => {
    const r = (history.state?.route as Route | undefined) ?? HOME;
    history.replaceState({ route: r, depth: history.state?.depth ?? 0 }, '');
    return r;
  });

  useEffect(() => {
    const onPop = (e: PopStateEvent) => setRoute((e.state?.route as Route) ?? HOME);
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, []);

  const go = useCallback((r: Route, opts?: { replace?: boolean }) => {
    const depth = (history.state?.depth ?? 0) + (opts?.replace ? 0 : 1);
    if (opts?.replace) history.replaceState({ route: r, depth }, '');
    else history.pushState({ route: r, depth }, '');
    setRoute(r);
    scrollTo(0, 0);
  }, []);

  const back = useCallback(() => {
    if ((history.state?.depth ?? 0) > 0) history.back();
    else go(HOME, { replace: true });
  }, [go]);

  const backTo = useCallback(
    (r: Route) => {
      if ((history.state?.depth ?? 0) === 0) return go(r, { replace: true });
      const once = () => {
        removeEventListener('popstate', once);
        go(r, { replace: true });
      };
      addEventListener('popstate', once);
      history.back();
    },
    [go],
  );

  return [route, { go, back, backTo }];
}
