'use client';
import {useEffect, useTransition} from 'react';
import {useRouter} from 'next/navigation';
export default function MonitorRefresh() {
 const router = useRouter(); const [pending,startTransition] = useTransition();
 useEffect(() => { const timer = setInterval(() => {if(document.visibilityState === 'visible') startTransition(() => router.refresh());},30000); return () => clearInterval(timer); },[router]);
 return <button type="button" disabled={pending} onClick={() => startTransition(() => router.refresh())} className="min-h-11 rounded-[10px] border border-line px-4 text-[13px] font-semibold text-heading transition hover:bg-raised disabled:opacity-60" title="A página também se atualiza sozinha a cada 30 segundos">{pending ? 'Atualizando…' : 'Atualizar agora'}</button>;
}
