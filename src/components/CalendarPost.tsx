'use client';

import { AlertCircle, Film } from 'lucide-react';
import type { PostRecord } from '@/src/types/post';
import { PlatformBadges, StatusBadge, platformDetails } from './CalendarBadges';
import { plannedFor } from '@/src/libs/calendarSummary';
import { formatZonedTime, isValidTimeZone } from '@/src/libs/timeZones';
import styles from './Calendar.module.css';

const isVideo = (url: string) => /\.(mp4|mov|webm|m4v)(?:[?#]|$)/i.test(url);
const needsCare = (post: PostRecord) => post.status === 'failed' || post.publishMayHaveSucceeded || post.approvalStatus === 'rejected';

function Media({ url, compact }: { url?: string; compact?: boolean }) {
  if (!url) return null;
  if (!isVideo(url)) {
    // eslint-disable-next-line @next/next/no-img-element -- private media served by our own route
    return <span className={styles.media}><img src={url} alt="" loading="lazy" decoding="async" draggable={false}/></span>;
  }
  return <span className={styles.media}>{!compact && <video src={`${url}#t=0.1`} preload="metadata" muted playsInline tabIndex={-1}/>}<Film size={compact ? 12 : 16} aria-hidden="true"/></span>;
}

export default function CalendarPost({ post, compact, movable, moving, onOpen, onDragStart, onDragEnd }: {
  post: PostRecord;
  compact?: boolean;
  movable: boolean;
  moving: boolean;
  onOpen: (post: PostRecord) => void;
  onDragStart: (post: PostRecord) => void;
  onDragEnd: () => void;
}) {
  const at = plannedFor(post);
  const time = at ? formatZonedTime(at, isValidTimeZone(post.timeZone) ? post.timeZone : 'UTC') : '';
  const media = post.mediaUrls[0] || post.destinations?.find((destination) => destination.mediaUrls?.length)?.mediaUrls?.[0];
  const caption = post.caption || post.destinations?.find((destination) => destination.caption)?.caption || 'Sem legenda';
  const [first, ...others] = post.platforms;
  const FirstIcon = first && platformDetails[first].icon;
  // Not a <button>: Firefox does not start a drag from one.
  return <div role="button" tabIndex={0} className={`${styles.post} ${compact ? styles.compact : ''}`} data-status={needsCare(post) ? 'attention' : post.status} data-moving={moving || undefined}
    draggable={movable} title={compact ? caption : undefined}
    onClick={() => onOpen(post)}
    onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(post); } }}
    onDragStart={(event) => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', post._id); onDragStart(post); }}
    onDragEnd={onDragEnd}>
    <Media url={media} compact={compact}/>
    {compact ? <>
      <time dateTime={at ?? undefined}>{time}</time>
      <span className={styles.compactCaption}>{caption}</span>
      {needsCare(post) ? <AlertCircle size={13} role="img" aria-label="Precisa de atenção"/> : FirstIcon && <span className={styles.compactNetwork} role="img" aria-label={post.platforms.map((platform) => platformDetails[platform].label).join(', ')}><FirstIcon size={12}/>{others.length > 0 && `+${others.length}`}</span>}
    </> : <div className={styles.postBody}>
      <div className={styles.postTop}><time dateTime={at ?? undefined}>{time}</time><PlatformBadges platforms={post.platforms} statuses={post.platformStatuses}/></div>
      <p>{caption}</p>
      {(post.status !== 'pending' || ['pending', 'rejected'].includes(post.approvalStatus ?? '')) && <StatusBadge post={post}/>}
    </div>}
  </div>;
}
