'use client';

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { PostRecord } from '@/src/types/post';
import { PlatformBadges, StatusBadge } from './CalendarBadges';
import { InstagramIcon, FacebookIcon, TikTokIcon, YoutubeIcon } from './icons/SocialIcons';
import { plannedFor } from '@/src/libs/calendarSummary';
import { formatZonedDate, formatZonedTime, isValidTimeZone } from '@/src/libs/timeZones';

const icons = { instagram: InstagramIcon, facebook: FacebookIcon, tiktok: TikTokIcon, youtube: YoutubeIcon };
export function SocialBadges({ post }: { post: Pick<PostRecord, 'platforms'> }) {
  return <span className="social-badges">{post.platforms.map(platform => { const Icon = icons[platform]; return <span key={platform} title={platform} aria-label={platform}><Icon size={16}/></span>; })}</span>;
}

/** Read-only view for who cannot open the editor. */
export default function PublicationDetails({ post, onClose }: { post: PostRecord; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const at = plannedFor(post);
  const zone = isValidTimeZone(post.timeZone) ? post.timeZone : 'UTC';
  return <dialog ref={dialog} className="post-dialog" aria-labelledby="post-details-title" onClose={onClose} onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
    <div className="post-dialog-body">
      <div className="flex items-center justify-between gap-3">
        <h2 id="post-details-title" className="text-base font-semibold">{at ? `${formatZonedDate(at, zone)}, ${formatZonedTime(at, zone)}` : 'Sem data'}</h2>
        <button type="button" className="icon-button" onClick={() => dialog.current?.close()} aria-label="Fechar detalhes"><X size={18} aria-hidden="true"/></button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2"><PlatformBadges platforms={post.platforms} statuses={post.platformStatuses}/><StatusBadge post={post}/></div>
      <p className="mt-4 whitespace-pre-wrap break-words text-sm">{post.caption || 'Sem legenda'}</p>
      {post.errorLog && <p className="mt-3 text-sm text-negative">{post.publishMayHaveSucceeded ? 'Resultado incerto: ' : ''}{post.errorLog}</p>}
      <p className="mt-4 text-xs text-muted">Fuso horário: {zone}</p>
    </div>
  </dialog>;
}
