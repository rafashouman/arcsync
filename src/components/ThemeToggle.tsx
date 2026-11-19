'use client';
import { useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';

function currentTheme() {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

function subscribe(onChange: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key !== 'arcsync-theme') return;
    document.documentElement.dataset.theme = event.newValue === 'light' ? 'light' : 'dark';
    onChange();
  }
  window.addEventListener('arcsync-theme-change', onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener('arcsync-theme-change', onChange);
    window.removeEventListener('storage', onStorage);
  };
}

export default function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, currentTheme, () => 'dark');
  function choose(theme: 'dark' | 'light') {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('arcsync-theme', theme); } catch { /* Keep the choice for this visit. */ }
    window.dispatchEvent(new Event('arcsync-theme-change'));
  }
  return <div className="theme-switch" role="group" aria-label="Aparência"><button type="button" aria-pressed={theme === 'light'} onClick={() => choose('light')} aria-label="Usar modo claro"><Sun size={14} aria-hidden="true"/> Claro</button><button type="button" aria-pressed={theme === 'dark'} onClick={() => choose('dark')} aria-label="Usar modo escuro"><Moon size={14} aria-hidden="true"/> Escuro</button></div>;
}
