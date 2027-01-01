'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** Keeps the home page true while it stays open: posts go out and the day changes. */
export default function HomeRefresh() {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') router.refresh(); };
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [router]);
  return null;
}
