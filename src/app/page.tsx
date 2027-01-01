import { Suspense, type ReactNode } from 'react';
import { connection } from 'next/server';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { ArrowUpRight, CalendarDays, ChevronRight, CircleAlert, CircleCheck, Link2, type LucideIcon } from 'lucide-react';
import OrbitVisual from '@/src/components/OrbitVisual';
import styles from './home.module.css';
import HomeRefresh from '@/src/components/HomeRefresh';
import NewPostOnDay from '@/src/components/NewPostOnDay';
import PageHeader from '@/src/components/PageHeader';
import PostButton from '@/src/components/PostButton';
import PostSummary from '@/src/components/PostSummary';
import { PlatformBadges } from '@/src/components/CalendarBadges';
import { listPostAccounts } from './actions/destinationActions';
import { canCreateWorkspacePosts, canManageWorkspace, canReviewWorkspacePosts } from '@/src/libs/workspacePermissions';
import { getCurrentUser } from '@/src/libs/authSession';
import { homeOverview, type AttentionReason } from '@/src/libs/homeOverview';
import { formatZonedDate, formatZonedTime, isValidTimeZone } from '@/src/libs/timeZones';
import { getWorkspaceAutomation } from '@/src/data/automation';
import { getWorkspaceContext } from '@/src/data/workspaces';
import { listPostsForWorkspace } from '@/src/data/posts';
import type { PostRecord } from '@/src/types/post';

const DEFAULT_TIME_ZONE = 'America/Sao_Paulo';
const MAX_ATTENTION = 4;
const MAX_DRAFTS = 3;
const reasons: Record<AttentionReason, string> = {
  uncertain: 'Confira na rede se saiu',
  failed: 'Não foi publicada',
  late: 'Passou do horário e ainda não saiu',
  rejected: 'Voltou com pedido de ajustes',
};
const heldLabels: Partial<Record<NonNullable<PostRecord['approvalStatus']>, string>> = { pending: 'aguarda aprovação', rejected: 'precisa de ajustes' };
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function Notice({ href, Icon, children }: { href: string; Icon: LucideIcon; children: ReactNode }) {
  return <Link href={href} className={styles.notice}><Icon size={18} strokeWidth={1.75} aria-hidden="true"/><span>{children}</span><ChevronRight size={18} aria-hidden="true"/></Link>;
}

function Welcome({ connect, create, message }: { connect: boolean; create: boolean; message: string }) {
  return <section className={styles.hero} aria-labelledby="home-headline">
    <div className={styles.intro}>
      <span className={styles.eyebrow}>Seu conteúdo em movimento</span>
      <h1 id="home-headline">Você cria.<br/><span>Nós publicamos.</span></h1>
      <p>{message}</p>
      <div className={styles.actions}>
        {connect ? <Link className="dashboard-primary" href="/settings/accounts">Conectar uma rede <ArrowUpRight size={16}/></Link> : create ? <PostButton className="dashboard-primary">Criar primeira publicação <ArrowUpRight size={16}/></PostButton> : <Link href="/calendar" className="dashboard-primary">Ver agenda <ArrowUpRight size={16}/></Link>}
        {(connect || create) && <Link href="/calendar" className={styles.calendarLink}><CalendarDays size={15} aria-hidden="true"/> Ver calendário</Link>}
      </div>
    </div>
    <OrbitVisual />
  </section>;
}

async function Dashboard() {
  await connection();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const workspace = await getWorkspaceContext(user.uid, user.email);
  const [posts, connections, { queue }] = await Promise.all([listPostsForWorkspace(workspace.workspaceId), listPostAccounts(), getWorkspaceAutomation(workspace.workspaceId)]);
  const create = canCreateWorkspacePosts(workspace.role);
  const connect = canManageWorkspace(workspace.role) && !connections.accounts.length && !connections.error;
  if (!posts.length) {
    return <div className="dashboard"><Welcome connect={connect} create={create} message={connect ? 'Conecte o primeiro perfil, agende suas postagens e nós cuidamos do resto.' : connections.accounts.length ? `Perfil conectado: ${connections.accounts[0].name}. Sua agenda começa aqui.` : connections.error || 'Acompanhe aqui as publicações da equipe.'}/></div>;
  }

  const timeZone = queue?.timeZone ?? DEFAULT_TIME_ZONE;
  const view = homeOverview(posts, new Date(), timeZone);
  const names = Object.fromEntries(connections.accounts.map((account) => [account.id, account.name]));
  const zoneOf = (post: PostRecord) => isValidTimeZone(post.timeZone) ? post.timeZone : timeZone;
  const timeOf = (post: PostRecord) => formatZonedTime(post.scheduledFor!, zoneOf(post));
  // Returned posts are for who writes them; approvals, for who reviews.
  const attention = view.attention.filter(({ reason }) => create || reason !== 'rejected');
  const approvals = canReviewWorkspacePosts(workspace.role) ? view.awaitingApproval : 0;
  const pendingWork = attention.length > 0 || approvals > 0 || connect || Boolean(connections.error);
  const emptyDays = view.week.filter((day) => !day.posts.length && !day.plannedDrafts).length;
  const entry = (post: PostRecord, when: string) => {
    const summary = <PostSummary post={post} names={names} when={when}/>;
    return create ? <PostButton post={post} className="agenda-entry">{summary}</PostButton> : <div className="agenda-entry">{summary}</div>;
  };

  return <div className="dashboard">
    <HomeRefresh/>
    <PageHeader title={capitalize(view.today.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }))}
      description={view.leavingToday ? `${plural(view.leavingToday, 'publicação ainda sai', 'publicações ainda saem')} hoje.` : 'Nenhuma publicação para sair no restante do dia.'}/>

    {pendingWork ? <section className={`dashboard-panel ${styles.attention}`} aria-labelledby="home-attention">
      <h2 id="home-attention">Precisa de você</h2>
      <div className={styles.notices}>
        {connections.error && <p className="text-sm text-warning">{connections.error}</p>}
        {connect && <Notice href="/settings/accounts" Icon={Link2}>Conecte uma rede social para suas publicações saírem</Notice>}
        {approvals > 0 && <Notice href="/approvals" Icon={CircleCheck}>{plural(approvals, 'publicação espera', 'publicações esperam')} sua aprovação</Notice>}
      </div>
      {attention.length > 0 && <ul>{attention.slice(0, MAX_ATTENTION).map(({ post, reason }) => <li key={post._id}>{entry(post, `${reasons[reason]} · ${post.scheduledFor ? `${formatZonedDate(post.scheduledFor, zoneOf(post))}, ${timeOf(post)}` : 'sem data'}`)}</li>)}</ul>}
      {attention.length > MAX_ATTENTION && <Link href="/monitoring" className="dashboard-link"><CircleAlert size={16} aria-hidden="true"/>Ver todas as {attention.length}</Link>}
    </section> : null}

    <div className={styles.columns}>
      <div className={styles.main}>
        <section className="dashboard-panel" aria-labelledby="home-today">
          <div className={styles.sectionHeading}><h2 id="home-today">Hoje</h2><Link href="/calendar" className="dashboard-link">Ver calendário</Link></div>
          {view.todayPosts.length > 0 ? <ul>{view.todayPosts.map((post) => <li key={post._id}>{entry(post, timeOf(post))}</li>)}</ul>
            : <p className="text-sm text-muted">Nada programado para hoje.</p>}
          {!view.leavingToday && view.next && <div className={styles.next}><h3>A próxima a sair</h3>{entry(view.next, `${formatZonedDate(view.next.scheduledFor!, zoneOf(view.next))}, ${timeOf(view.next)}`)}</div>}
        </section>
        {create && view.drafts.length > 0 && <section className="dashboard-panel" aria-labelledby="home-drafts">
          <div className={styles.sectionHeading}><h2 id="home-drafts">Continue de onde parou</h2><Link href="/calendar?status=draft#calendar" className="dashboard-link">{view.drafts.length > MAX_DRAFTS ? `Ver os ${view.drafts.length} rascunhos` : 'Ver rascunhos'}</Link></div>
          <ul>{view.drafts.slice(0, MAX_DRAFTS).map((post) => <li key={post._id}>{entry(post, post.suggestedFor ? `Planejado para ${formatZonedDate(post.suggestedFor, zoneOf(post))}` : 'Sem data')}</li>)}</ul>
        </section>}
      </div>
      <section className="dashboard-panel" aria-labelledby="home-week">
        <h2 id="home-week">Próximos 7 dias</h2>
        <p className="mt-1 text-sm text-muted">{emptyDays ? `${plural(emptyDays, 'dia ainda vazio', 'dias ainda vazios')}.` : 'Todos os dias têm conteúdo.'}</p>
        <ul className={styles.week}>{view.week.map(({ date, key, posts: items, plannedDrafts }) => {
          const label = date.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
          const empty = !items.length && !plannedDrafts;
          return <li key={key} data-empty={empty || undefined}>
            <span className={styles.date}><span className="sr-only">{label}</span><small aria-hidden="true">{date.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}</small><b aria-hidden="true">{date.getDate()}</b></span>
            <div className={styles.dayContent}>{empty ? <span>Vazio</span> : <>
              {items.slice(0, 2).map((post) => <p key={post._id}><time dateTime={post.scheduledFor!}>{timeOf(post)}</time><span>{post.caption || 'Sem legenda'}{post.status === 'pending' && heldLabels[post.approvalStatus ?? 'not_required'] && <small className={styles.held}>{heldLabels[post.approvalStatus ?? 'not_required']}</small>}</span><PlatformBadges platforms={post.platforms} statuses={post.platformStatuses}/></p>)}
              {items.length > 2 && <small>mais {items.length - 2}</small>}
              {plannedDrafts > 0 && <small>{plural(plannedDrafts, 'rascunho planejado', 'rascunhos planejados')}</small>}
            </>}</div>
            {create && <NewPostOnDay day={key} label={label}/>}
          </li>;
        })}</ul>
      </section>
    </div>
  </div>;
}
export default function Home() {
  return <main><Suspense fallback={<p className="p-8">Carregando seu espaço…</p>}><Dashboard/></Suspense></main>;
}
