import { ImageIcon, Film } from 'lucide-react';
import { PlatformBadges, StatusBadge } from './CalendarBadges';
import type { PostRecord } from '@/src/types/post';
import { formatZonedDate, formatZonedTime, isValidTimeZone } from '@/src/libs/timeZones';

export default function PostSummary({post, names, when}: {post: PostRecord; names: Record<string,string>; when?: string}) {
  const media = post.mediaUrls[0] || post.destinations?.find(d => d.mediaUrls?.length)?.mediaUrls?.[0];
  const zone = isValidTimeZone(post.timeZone) ? post.timeZone : 'UTC';
  const planned = post.scheduledFor ?? post.suggestedFor;
  const profiles = post.destinations?.map(d => names[d.accountId] || 'Perfil indisponível').join(' · ');
  return <div className="post-summary">
    <div className="post-art" aria-hidden="true">{!media ? <ImageIcon/> : /\.(mp4|mov|webm|m4v)(?:[?#]|$)/i.test(media) ? <Film/> :
      /* eslint-disable-next-line @next/next/no-img-element */
      <img src={media} loading="lazy" alt=""/>}</div>
    <div className="min-w-0 space-y-1.5">
      {when ? <p className="dashboard-muted text-xs">{when}</p> : planned && <time dateTime={planned} className="dashboard-muted text-xs">{!post.scheduledFor && 'Data sugerida: '}{formatZonedDate(planned, zone)} · {formatZonedTime(planned, zone)} ({zone})</time>}
      <p className="line-clamp-2 break-words font-semibold">{post.caption || post.destinations?.find(d => d.caption)?.caption || 'Publicação sem legenda'}</p>
      <div className="flex flex-wrap items-center gap-2"><PlatformBadges platforms={post.platforms} statuses={post.platformStatuses}/><span className="dashboard-muted break-all text-xs">{profiles || 'Perfil padrão'}</span><StatusBadge post={post}/></div>
      {post.errorLog && <p className="text-xs">{post.publishMayHaveSucceeded && 'Resultado incerto · '}{post.errorLog}</p>}
    </div>
  </div>;
}
