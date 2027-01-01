'use client';

import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight, Plus, Search, X } from 'lucide-react';
import CalendarPost from './CalendarPost';
import PostSummary from './PostSummary';
import PublicationDetails from './PublicationDetails';
import { platformDetails } from './CalendarBadges';
import styles from './Calendar.module.css';
import { processDuePostsAction, reschedulePostToDay } from '@/src/app/actions/postActions';
import { useSchedulerStore } from '@/src/store/useSchedulerStore';
import { dateKey, groupByDay, monthGrid, plannedFor, weekOf } from '@/src/libs/calendarSummary';
import { formatZonedTime, getDateTimeInputValues, getDeviceTimeZone, isValidTimeZone, rescheduleIsoToCalendarDay } from '@/src/libs/timeZones';
import { SOCIAL_PLATFORMS, type PostRecord, type SocialPlatform } from '@/src/types/post';

type View = 'week' | 'month' | 'list';
const views: { id: View; label: string }[] = [{ id: 'week', label: 'Semana' }, { id: 'month', label: 'Mês' }, { id: 'list', label: 'Lista' }];
const MAX_IN_MONTH_CELL = 3;
const TOAST_MS = 8000;

const statusFilters: { id: string; label: string; match: (post: PostRecord) => boolean }[] = [
  { id: 'all', label: 'Tudo', match: () => true },
  { id: 'pending', label: 'Agendados', match: (post) => post.status === 'pending' },
  { id: 'draft', label: 'Rascunhos', match: (post) => post.status === 'draft' },
  { id: 'processing', label: 'Publicando', match: (post) => post.status === 'processing' },
  { id: 'published', label: 'Publicados', match: (post) => post.status === 'published' },
  { id: 'attention', label: 'Precisam de atenção', match: (post) => post.status === 'failed' || Boolean(post.publishMayHaveSucceeded) },
];
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const fromKey = (key: string) => new Date(`${key}T12:00:00`);
const longDay = (date: Date) => date.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

function periodTitle(view: View, cursor: Date) {
  const month = (date: Date) => date.toLocaleDateString('pt-BR', { month: 'long' });
  if (view !== 'week') return capitalize(`${month(cursor)} de ${cursor.getFullYear()}`);
  const days = weekOf(cursor);
  const [first, last] = [days[0], days[6]];
  const start = first.getMonth() === last.getMonth() ? `${first.getDate()}` : `${first.getDate()} de ${month(first)}`;
  return `${start} a ${last.getDate()} de ${month(last)}`;
}

export default function SchedulingCalendar({ initialFilter, names, posts: savedPosts = [], canCreatePosts = true }: {
  initialFilter: string;
  names: Record<string, string>;
  posts?: PostRecord[];
  canCreatePosts?: boolean;
}) {
  const router = useRouter();
  const openModal = useSchedulerStore((state) => state.openModal);
  const [posts, movePost] = useOptimistic(savedPosts, (current, moved: { id: string; scheduledFor: string }) =>
    current.map((post) => post._id === moved.id ? { ...post, scheduledFor: moved.scheduledFor } : post));
  const [isMoving, startMove] = useTransition();
  const [now, setNow] = useState(() => new Date());
  const [cursor, setCursor] = useState(() => new Date());
  // Unknown until the browser answers: dates depend on its time zone and the view on its storage.
  const [view, setViewState] = useState<View | null>(null);
  const [platform, setPlatform] = useState<SocialPlatform | 'all'>('all');
  const [status, setStatus] = useState(initialFilter);
  const [query, setQuery] = useState('');
  const [dragged, setDragged] = useState<PostRecord | null>(null);
  const [dropKey, setDropKey] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; failed?: boolean; undo?: { post: PostRecord; day: string } } | null>(null);
  const [details, setDetails] = useState<PostRecord | null>(null);
  const focusDay = useRef<string | null>(null);

  useEffect(() => {
    let stored: string | null = null;
    try { stored = localStorage.getItem('arcsync-calendar-view'); } catch { /* Use the default view. */ }
    const initial: View = initialFilter !== 'all' || stored === 'list' ? 'list' : stored === 'month' || stored === 'calendar' ? 'month' : 'week';
    const frame = requestAnimationFrame(() => setViewState(initial));
    return () => cancelAnimationFrame(frame);
  }, [initialFilter]);

  useEffect(() => {
    let active = true;
    const runDueCheck = async () => {
      setNow(new Date());
      const hasDueOrProcessing = savedPosts.some((post) => post.status === 'processing' ||
        (post.status === 'pending' && post.approvalStatus !== 'pending' && post.approvalStatus !== 'rejected' && typeof post.scheduledFor === 'string' && Date.parse(post.scheduledFor) <= Date.now()));
      if (!hasDueOrProcessing) return;
      const result = await processDuePostsAction().catch(() => ({ processed: 0 }));
      if (active && result.processed > 0) router.refresh();
    };
    void runDueCheck();
    const timer = window.setInterval(() => void runDueCheck(), 20_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [savedPosts, router]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // From a month cell or the Hoje button, show the day even where the week is a long column.
  useEffect(() => {
    if (view !== 'week' || !focusDay.current) return;
    const day = document.getElementById(`day-${focusDay.current}`);
    focusDay.current = null;
    day?.scrollIntoView({ block: 'nearest' });
    day?.focus({ preventScroll: true });
  }, [view, cursor]);

  const zoneOf = (post: PostRecord) => isValidTimeZone(post.timeZone) ? post.timeZone : getDeviceTimeZone();
  const searched = useMemo(() => {
    const text = query.trim().toLocaleLowerCase('pt-BR');
    return posts.filter((post) => (platform === 'all' || post.platforms.includes(platform)) &&
      (!text || [post.caption, ...post.platforms.map((item) => platformDetails[item].label)].join(' ').toLocaleLowerCase('pt-BR').includes(text)));
  }, [posts, platform, query]);
  const visible = useMemo(() => searched.filter(statusFilters.find(({ id }) => id === status)?.match ?? (() => true)), [searched, status]);
  const byDay = useMemo(() => groupByDay(visible, getDeviceTimeZone()), [visible]);
  const undated = visible.filter((post) => !plannedFor(post));
  const todayKey = dateKey(now);
  const filtering = platform !== 'all' || status !== 'all' || query.trim() !== '';
  const monthPrefix = dateKey(cursor).slice(0, 8);
  // A status chosen in the list answers "which ones?", so it is not limited to one month.
  const allDates = view === 'list' && status !== 'all';
  const listDays = [...byDay.keys()].sort().filter((key) => allDates || key.startsWith(monthPrefix));
  const shownDays = view === 'week' ? weekOf(cursor).map(dateKey) : listDays;
  const shownCount = view === 'month' || (view === 'list' && !allDates)
    ? [...byDay].reduce((total, [key, items]) => total + (key.startsWith(monthPrefix) ? items.length : 0), 0)
    : shownDays.reduce((total, key) => total + (byDay.get(key)?.length ?? 0), allDates ? undated.length : 0);

  function setView(next: View) {
    setViewState(next);
    try { localStorage.setItem('arcsync-calendar-view', next); } catch { /* Keep the choice for this visit. */ }
  }
  function step(amount: number) {
    setCursor((current) => view === 'week'
      ? new Date(current.getFullYear(), current.getMonth(), current.getDate() + amount * 7)
      : new Date(current.getFullYear(), current.getMonth() + amount, 1));
  }
  function open(post: PostRecord) {
    if (!canCreatePosts) return setDetails(post);
    openModal(new Date(plannedFor(post) ?? now), post);
  }
  function clearFilters() { setPlatform('all'); setStatus('all'); setQuery(''); }

  function move(post: PostRecord, day: string, undoing = false) {
    if (!canCreatePosts || isMoving || post.status !== 'pending' || !post.scheduledFor) return;
    const scheduledFor = rescheduleIsoToCalendarDay(post.scheduledFor, day, zoneOf(post));
    if (scheduledFor === post.scheduledFor) return;
    if (!scheduledFor) return setToast({ failed: true, text: 'Esse horário não existe nesse dia, por causa do fuso horário.' });
    if (Date.parse(scheduledFor) <= now.getTime()) return setToast({ failed: true, text: 'Esse horário já passou nesse dia. Abra a publicação para escolher outro.' });
    const previousDay = getDateTimeInputValues(post.scheduledFor, zoneOf(post)).date;
    setToast(null);
    startMove(async () => {
      movePost({ id: post._id, scheduledFor });
      const result = await reschedulePostToDay(post._id, day).catch(() => ({ success: false as const, error: 'Não foi possível mover a publicação. Tente de novo.' }));
      setToast(result.success
        ? { text: undoing ? 'Publicação de volta ao dia anterior.' : `Movida para ${longDay(fromKey(day))}, no mesmo horário.`, undo: undoing ? undefined : { post: { ...post, scheduledFor }, day: previousDay } }
        : { failed: true, text: result.error });
    });
  }

  const dropProps = (key: string) => !canCreatePosts ? {} : {
    'data-drop': dragged && dropKey === key ? true : undefined,
    onDragOver: (event: React.DragEvent) => { if (!dragged || key < todayKey) return; event.preventDefault(); setDropKey(key); },
    onDragLeave: (event: React.DragEvent) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropKey(null); },
    onDrop: (event: React.DragEvent) => { event.preventDefault(); if (dragged) move(dragged, key); setDragged(null); setDropKey(null); },
  };
  const createButton = (date: Date, key: string) => canCreatePosts && key >= todayKey &&
    <button type="button" className={styles.add} aria-label={`Criar publicação para ${longDay(date)}`} onClick={() => openModal(date)}><Plus size={16} aria-hidden="true"/></button>;
  const postCard = (post: PostRecord, compact = false) => <CalendarPost key={post._id} post={post} compact={compact} movable={canCreatePosts && post.status === 'pending' && !isMoving} moving={dragged?._id === post._id}
    onOpen={open} onDragStart={setDragged} onDragEnd={() => { setDragged(null); setDropKey(null); }}/>;
  const whenOf = (post: PostRecord) => {
    const at = plannedFor(post);
    const zone = zoneOf(post);
    return at ? `${post.status === 'draft' ? 'Planejado para ' : ''}${formatZonedTime(at, zone)}${zone === getDeviceTimeZone() ? '' : ` (${zone})`}` : 'Sem data';
  };
  const listEntry = (post: PostRecord) => <li key={post._id}><button type="button" className="agenda-entry" onClick={() => open(post)}><PostSummary post={post} names={names} when={whenOf(post)}/></button></li>;

  return <section id="calendar" aria-label="Calendário de publicações">
    <div className={styles.filters}>
      <div className={styles.statuses} role="group" aria-label="Filtrar por situação">
        {statusFilters.map(({ id, label, match }) => {
          const count = searched.filter(match).length;
          if (id === 'processing' && !count && status !== id) return null;
          return <button type="button" key={id} aria-pressed={status === id} data-alert={id === 'attention' && count > 0 || undefined} onClick={() => setStatus(id)}>{label}<span>{count}</span></button>;
        })}
      </div>
      <div className={styles.search}>
        <label><Search size={16} aria-hidden="true"/><input type="search" aria-label="Buscar publicações por legenda ou rede" placeholder="Buscar" value={query} onChange={(event) => setQuery(event.target.value)}/></label>
        <select aria-label="Filtrar por rede social" value={platform} onChange={(event) => setPlatform(event.target.value as SocialPlatform | 'all')}>
          <option value="all">Todas as redes</option>
          {SOCIAL_PLATFORMS.map((item) => <option key={item} value={item}>{platformDetails[item].label}</option>)}
        </select>
      </div>
    </div>

    <div className={styles.board}>
      <div className={styles.toolbar}>
        <div className={styles.period}>
          <h2 aria-live="polite">{!view ? 'Carregando…' : allDates ? 'Todas as datas' : periodTitle(view, cursor)}</h2>
          {view && <p>{plural(shownCount, 'publicação', 'publicações')}</p>}
        </div>
        <div className={styles.controls}>
          {!allDates && <div className={styles.stepper}>
            <button type="button" className="icon-button" onClick={() => step(-1)} aria-label={view === 'week' ? 'Semana anterior' : 'Mês anterior'}><ChevronLeft size={18} aria-hidden="true"/></button>
            <button type="button" className={styles.todayButton} onClick={() => { focusDay.current = todayKey; setCursor(new Date()); }}>Hoje</button>
            <button type="button" className="icon-button" onClick={() => step(1)} aria-label={view === 'week' ? 'Próxima semana' : 'Próximo mês'}><ChevronRight size={18} aria-hidden="true"/></button>
          </div>}
          <div className={styles.views} role="group" aria-label="Visualização">{views.map(({ id, label }) => <button type="button" key={id} aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>)}</div>
        </div>
      </div>

      {view === 'week' && <div className={styles.week}>{weekOf(cursor).map((date) => {
        const key = dateKey(date);
        const items = byDay.get(key) ?? [];
        return <section key={key} id={`day-${key}`} tabIndex={-1} className={styles.day} aria-label={longDay(date)} data-today={key === todayKey || undefined} data-past={key < todayKey || undefined} data-empty={!items.length || undefined} {...dropProps(key)}>
          <header><h3><span>{date.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}</span><b>{date.getDate()}</b></h3>{createButton(date, key)}</header>
          {items.map((post) => postCard(post))}
          {!items.length && <p className={styles.empty}>Vazio</p>}
        </section>;
      })}</div>}

      {view === 'month' && <div className={styles.month}>
        <div className={styles.weekdays} aria-hidden="true">{weekOf(cursor).map((date) => <span key={date.getDay()}>{date.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}</span>)}</div>
        <div className={styles.grid}>{monthGrid(cursor).map((date) => {
          const key = dateKey(date);
          const items = byDay.get(key) ?? [];
          const shown = items.length > MAX_IN_MONTH_CELL ? MAX_IN_MONTH_CELL - 1 : items.length;
          const showDay = () => { focusDay.current = key; setCursor(date); setView('week'); };
          return <div key={key} className={styles.cell} data-outside={date.getMonth() !== cursor.getMonth() || undefined} data-today={key === todayKey || undefined} {...dropProps(key)}>
            <header><button type="button" className={styles.dayNumber} aria-label={`Ver ${longDay(date)}, ${plural(items.length, 'publicação', 'publicações')}`} onClick={showDay}>
              <b>{date.getDate()}</b><span className={styles.dots} aria-hidden="true">{items.slice(0, 3).map((post) => <i key={post._id}/>)}</span>
            </button>{createButton(date, key)}</header>
            <div className={styles.cellPosts}>{items.slice(0, shown).map((post) => postCard(post, true))}
              {items.length > shown && <button type="button" className={styles.more} onClick={showDay}>mais {items.length - shown}</button>}</div>
          </div>;
        })}</div>
      </div>}

      {view === 'list' && <div className={styles.list}>
        {listDays.map((key) => <section key={key} className="agenda-day"><h3>{key === todayKey ? `Hoje, ${longDay(fromKey(key))}` : longDay(fromKey(key))}{key.slice(0, 4) !== todayKey.slice(0, 4) && ` de ${key.slice(0, 4)}`}</h3><ul>{byDay.get(key)!.map(listEntry)}</ul></section>)}
        {allDates && undated.length > 0 && <section className="agenda-day"><h3>Sem data</h3><ul>{undated.map(listEntry)}</ul></section>}
        {!listDays.length && !(allDates && undated.length) && <p className={styles.nothing}>{filtering ? 'Nenhuma publicação com esses filtros.' : 'Nenhuma publicação neste mês.'}</p>}
      </div>}

      {view && <div className={styles.footer}>
        {filtering && <button type="button" className="dashboard-link" onClick={clearFilters}>Limpar filtros</button>}
        {!allDates && undated.length > 0 && <button type="button" className="dashboard-link" onClick={() => { setStatus('draft'); setView('list'); }}>{plural(undated.length, 'rascunho sem data', 'rascunhos sem data')}</button>}
        {view !== 'list' && canCreatePosts && <p className={styles.hint}>Arraste uma publicação agendada para mudar o dia. O horário continua o mesmo.</p>}
      </div>}
    </div>

    <div role="status" className={styles.toastArea}>{toast && <div className={styles.toast} data-failed={toast.failed || undefined}>
      <span>{toast.text}</span>
      {toast.undo && <button type="button" className={styles.undo} disabled={isMoving} onClick={() => move(toast.undo!.post, toast.undo!.day, true)}>Desfazer</button>}
      <button type="button" className="icon-button" onClick={() => setToast(null)} aria-label="Fechar aviso"><X size={16} aria-hidden="true"/></button>
    </div>}</div>
    {details && <PublicationDetails post={details} onClose={() => setDetails(null)}/>}
  </section>;
}
