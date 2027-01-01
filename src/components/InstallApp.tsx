'use client';
import { useSyncExternalStore } from 'react';
import { MonitorDown } from 'lucide-react';

type InstallPrompt = Event & { prompt: () => Promise<unknown> };
declare global { interface Window { arcsyncInstall?: InstallPrompt } }

function subscribe(onChange: () => void) {
  window.addEventListener('arcsync-install', onChange);
  return () => window.removeEventListener('arcsync-install', onChange);
}

export default function InstallApp() {
  const prompt = useSyncExternalStore(subscribe, () => window.arcsyncInstall, () => undefined);
  if (!prompt) return null;
  return <button type="button" className="nav-item" aria-label="Instalar o Arcsync como aplicativo" onClick={() => {
    // Each event opens the dialog only once.
    delete window.arcsyncInstall;
    window.dispatchEvent(new Event('arcsync-install'));
    void prompt.prompt();
  }}><MonitorDown size={18} strokeWidth={1.75} aria-hidden="true"/><span className="nav-text">Instalar app</span></button>;
}
