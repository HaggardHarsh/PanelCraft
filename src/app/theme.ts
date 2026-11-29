import { useEffect, useState } from 'react';

export type ThemeSetting = 'system' | 'light' | 'dark';
const KEY = 'panelcraft.theme';

function resolve(t: ThemeSetting): 'light' | 'dark' {
  if (t !== 'system') return t;
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

/** Theme preference, defaulting to the system setting and following it live. */
export function useTheme(): [ThemeSetting, (t: ThemeSetting) => void] {
  const [setting, setSetting] = useState<ThemeSetting>(() => (localStorage.getItem(KEY) as ThemeSetting) || 'system');
  useEffect(() => {
    const apply = () => document.documentElement.setAttribute('data-theme', resolve(setting));
    apply();
    const mq = window.matchMedia?.('(prefers-color-scheme: light)');
    mq?.addEventListener('change', apply);
    return () => mq?.removeEventListener('change', apply);
  }, [setting]);
  return [
    setting,
    (t) => {
      localStorage.setItem(KEY, t);
      setSetting(t);
    },
  ];
}
