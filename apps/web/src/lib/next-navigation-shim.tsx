import { useEffect, useState } from 'react';

const listeners = new Set<() => void>();

export function navigateTo(href: string, options?: { replace?: boolean }): void {
  if (typeof window === 'undefined') return;
  if (options?.replace) {
    window.history.replaceState(null, '', href);
  } else {
    window.history.pushState(null, '', href);
  }
  window.scrollTo(0, 0);
  for (const fn of listeners) fn();
}

export function usePathname(): string {
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/',
  );

  useEffect(() => {
    const sync = () => setPathname(window.location.pathname);
    listeners.add(sync);
    window.addEventListener('popstate', sync);
    return () => {
      listeners.delete(sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);

  return pathname;
}

export function useRouter() {
  return {
    push: (href: string) => navigateTo(href),
    replace: (href: string) => navigateTo(href, { replace: true }),
    back: () => {
      if (typeof window !== 'undefined') window.history.back();
    },
    refresh: () => {
      for (const fn of listeners) fn();
    },
  };
}
