'use client';

import { useState, useTransition } from 'react';
import { LoaderCircle, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { addCompetitorAction, refreshCompetitorsAction, removeCompetitorAction, searchChannelsAction } from '@/src/app/actions/competitorActions';
import { parseYouTubeChannel, type CompetitorPlatform } from '@/src/libs/competitorMetrics';
import type { ChannelResult } from '@/src/libs/competitorSources';

/** Adds by @ or link. On YouTube, any other text searches channels by name or subject. */
export function CompetitorForm({ platform }: { platform: CompetitorPlatform }) {
  const [text, setText] = useState('');
  const [channels, setChannels] = useState<ChannelResult[] | null>(null);
  const [notice, setNotice] = useState({ text: '', failed: false });
  const [isPending, startTransition] = useTransition();
  const isSearch = platform === 'youtube' && text.trim() !== '' && !parseYouTubeChannel(text);

  function add(value: string) {
    startTransition(async () => {
      const result = await addCompetitorAction(platform, value);
      setNotice(result.success ? { text: `${result.name} entrou na lista.`, failed: false } : { text: result.error, failed: true });
      if (result.success) { setText(''); setChannels(null); }
    });
  }

  function submit() {
    if (!text.trim() || isPending) return;
    setNotice({ text: '', failed: false });
    if (!isSearch) return add(text);
    startTransition(async () => {
      const result = await searchChannelsAction(text);
      setChannels(result.success ? result.channels : null);
      if (!result.success) setNotice({ text: result.error, failed: true });
      else if (!result.channels.length) setNotice({ text: 'Nenhum canal encontrado.', failed: true });
    });
  }

  return <div className="mt-4">
    <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <label className="min-w-0 flex-1 basis-64">
        <span className="sr-only">{platform === 'instagram' ? 'Perfil do Instagram' : 'Canal do YouTube'}</span>
        <input value={text} maxLength={200} onChange={(event) => { setText(event.target.value); setChannels(null); }} autoCapitalize="none" autoCorrect="off" spellCheck={false}
          placeholder={platform === 'instagram' ? '@perfil ou link' : '@canal, link, nome ou assunto'}
          className="min-h-[44px] w-full rounded-lg border border-line bg-background px-3 text-sm text-foreground"/>
      </label>
      <button type="submit" className="button-primary" disabled={isPending || !text.trim()}>
        {isPending ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true"/> : isSearch ? <Search size={16} aria-hidden="true"/> : <Plus size={16} aria-hidden="true"/>}
        {isSearch ? 'Buscar canais' : 'Adicionar'}</button>
    </form>
    <p role="status" className={notice.text ? `mt-2 text-sm ${notice.failed ? 'text-warning' : 'text-positive'}` : 'sr-only'}>{notice.text}</p>
    {channels && channels.length > 0 && <ul className="mt-3 divide-y divide-line rounded-xl border border-line">
      {channels.map((channel) => <li key={channel.id} className="flex items-center justify-between gap-4 p-3">
        <div className="min-w-0">
          <a href={`https://www.youtube.com/channel/${channel.id}`} target="_blank" rel="noreferrer" className="break-words text-sm font-semibold text-heading hover:underline">{channel.title}</a>
          {channel.description && <p className="mt-0.5 break-words text-xs text-muted">{channel.description}</p>}
        </div>
        <button type="button" className="dashboard-link shrink-0" disabled={isPending} onClick={() => add(channel.id)}><Plus size={15} aria-hidden="true"/>Adicionar<span className="sr-only"> {channel.title}</span></button>
      </li>)}
    </ul>}
  </div>;
}

export function RemoveCompetitor({ id, name }: { id: string; name: string }) {
  const [error, setError] = useState('');
  const [isPending, startTransition] = useTransition();
  return <>
    <button type="button" disabled={isPending} aria-label={`Parar de acompanhar ${name}`} title="Parar de acompanhar"
      onClick={() => startTransition(async () => { const result = await removeCompetitorAction(id); setError(result.success ? '' : result.error); })}
      className="grid min-h-[44px] min-w-[44px] shrink-0 place-items-center rounded-lg text-muted transition hover:bg-raised hover:text-heading disabled:opacity-60">
      {isPending ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true"/> : <Trash2 size={16} aria-hidden="true"/>}</button>
    {error && <p role="alert" className="text-xs text-warning">{error}</p>}
  </>;
}

export function RefreshCompetitors() {
  const [error, setError] = useState('');
  const [isPending, startTransition] = useTransition();
  return <div className="flex flex-wrap items-center gap-3">
    <button type="button" className="dashboard-link disabled:opacity-60" disabled={isPending} onClick={() => startTransition(async () => { const result = await refreshCompetitorsAction(); setError(result.success ? '' : result.error); })}>
      <RefreshCw size={15} className={isPending ? 'animate-spin' : ''} aria-hidden="true"/>Atualizar números</button>
    <span role="status" className="text-xs text-muted">{error}</span>
  </div>;
}
