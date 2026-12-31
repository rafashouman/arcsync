import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { connection } from 'next/server';
import { redirect } from 'next/navigation';
import { CompetitorForm, RefreshCompetitors, RemoveCompetitor } from '@/src/components/CompetitorControls';
import SignOutButton from '@/src/components/SignOutButton';
import { getWorkspaceAutomation } from '@/src/data/automation';
import { getCompetitorAccess, listCompetitors, readCompetitor, type CompetitorSummary, type Reading } from '@/src/data/competitors';
import { getWorkspaceContext } from '@/src/data/workspaces';
import { getCurrentUser } from '@/src/libs/authSession';
import { analyzeInstagram, competitorInsights, PERIOD_DAYS, type InstagramAnalysis, type InstagramProfile } from '@/src/libs/competitorMetrics';
import { canCreateWorkspacePosts } from '@/src/libs/workspacePermissions';

export const metadata: Metadata = { title: 'Concorrentes · Arcsync' };

const whole = (value: number | null) => value === null ? '—' : Math.round(value).toLocaleString('pt-BR');
const compact = (value: number | null) => value === null ? '—' : value.toLocaleString('pt-BR', value < 10_000 ? {} : { notation: 'compact', maximumFractionDigits: 1 });
const decimal = (value: number | null, unit = '') => value === null ? '—' : `${value.toLocaleString('pt-BR', { maximumFractionDigits: value < 1 ? 2 : 1 })}${unit}`;
const dayMonth = (date: string) => date.split('-').slice(1).reverse().join('/');
const moment = (iso: string, timeZone: string) => new Intl.DateTimeFormat('pt-BR', { timeZone, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

function ReadingNote({ reading, timeZone }: { reading: Reading<unknown>; timeZone: string }) {
  if (!reading.checkedAt) return null;
  return <p className="mt-4 border-t border-line pt-3 text-xs text-muted">Consultado em {moment(reading.checkedAt, timeZone)}.{reading.error && <span className="text-warning"> Não atualizou agora: {reading.error}</span>}</p>;
}

function Figure({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex min-w-0 flex-col justify-between"><dt className="text-xs text-muted">{label}</dt><dd className="mt-1 text-lg font-semibold text-heading">{children}</dd></div>;
}

function PostsPerDay({ days }: { days: InstagramAnalysis['days'] }) {
  const highest = Math.max(...days.map(({ count }) => count));
  if (!highest) return <p className="mt-5 text-sm text-muted">Nenhum post nos últimos {PERIOD_DAYS} dias.</p>;
  const peak = days.findLastIndex(({ count }) => count === highest);
  return <figure className="mt-5">
    <figcaption className="text-xs text-muted">Posts por dia, últimos {PERIOD_DAYS} dias</figcaption>
    <div className="mt-2 flex h-24 items-end gap-0.5 border-b border-line pt-5" aria-hidden="true">
      {days.map(({ date, count }, index) => <div key={date} className="group relative flex h-full flex-1 items-end justify-center">
        {count > 0 && <span className="relative w-full max-w-6 rounded-t bg-brand-400 transition-opacity group-hover:opacity-75" style={{ height: `${count / highest * 100}%` }}>
          {index === peak && <span className="absolute inset-x-0 -top-4 text-center text-[11px] leading-none text-foreground group-hover:invisible">{count}</span>}
        </span>}
        <span className={`pointer-events-none absolute -top-1 z-10 hidden whitespace-nowrap rounded-md border border-line bg-raised px-2 py-1 text-xs text-heading group-hover:block ${index < 5 ? 'left-0' : index > 22 ? 'right-0' : ''}`}>{dayMonth(date)}: {count} {count === 1 ? 'post' : 'posts'}</span>
      </div>)}
    </div>
    <div className="mt-1 flex justify-between text-[11px] text-muted" aria-hidden="true"><span>{dayMonth(days[0].date)}</span><span>hoje</span></div>
    <p className="sr-only">{days.filter(({ count }) => count > 0).map(({ date, count }) => `${dayMonth(date)}: ${count}`).join('; ')}</p>
  </figure>;
}

function InstagramCard({ competitor, reading, analysis, timeZone, canEdit }: { competitor: CompetitorSummary; reading: Reading<InstagramProfile>; analysis: InstagramAnalysis | null; timeZone: string; canEdit: boolean }) {
  const { data: profile } = reading;
  const handle = `@${competitor.externalId}`;
  return <li className="dashboard-panel">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h3 className="break-words font-semibold"><a href={`https://www.instagram.com/${competitor.externalId}/`} target="_blank" rel="noreferrer" className="hover:underline">{handle}</a></h3>
        {profile?.name && <p className="mt-0.5 break-words text-xs text-muted">{profile.name}</p>}
      </div>
      {canEdit && <RemoveCompetitor id={competitor.id} name={handle}/>}
    </div>
    {!profile || !analysis ? <p className="mt-3 text-sm text-warning">{reading.error}</p> : <>
      <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Figure label="Curtidas por post">{whole(analysis.averageLikes)}</Figure>
        <Figure label="Comentários por post">{whole(analysis.averageComments)}</Figure>
        <Figure label="Visualizações por vídeo">{compact(analysis.averageViews)}</Figure>
        <Figure label="Último post">{analysis.lastPostAt ? moment(analysis.lastPostAt, timeZone).split(',')[0] : '—'}</Figure>
      </dl>
      <PostsPerDay days={analysis.days}/>
      {!profile.complete && <p className="mt-2 text-xs text-warning">Este perfil publica muito: contamos só os {profile.posts.length} posts mais recentes.</p>}
      {(analysis.usualWeekday || analysis.usualTime) && <p className="mt-4 text-sm">Publica mais <strong className="text-heading">{[analysis.usualWeekday, analysis.usualTime].filter(Boolean).join(' e ')}</strong>.</p>}
      {analysis.formats.length > 0 && <div className="mt-4 overflow-x-auto"><table className="w-full text-left text-sm">
        <thead><tr className="text-xs text-muted"><th scope="col" className="pb-1 pr-3 font-normal">Formato</th><th scope="col" className="pb-1 pr-3 text-right font-normal">Posts</th><th scope="col" className="pb-1 text-right font-normal">Interações por post</th></tr></thead>
        <tbody className="tabular-nums">{analysis.formats.map(({ format, count, averageInteractions }) => <tr key={format} className="border-t border-line"><th scope="row" className="py-1.5 pr-3 font-normal">{format}</th><td className="py-1.5 pr-3 text-right">{count}</td><td className="py-1.5 text-right">{whole(averageInteractions)}</td></tr>)}</tbody>
      </table></div>}
      {analysis.topPosts.length > 0 && <div className="mt-5">
        <h4 className="text-xs text-muted">Posts com mais interação no período</h4>
        <ol className="mt-1">{analysis.topPosts.map((post) => <li key={post.id} className="border-t border-line py-2 text-sm first:border-t-0">
          <p className="break-words">{post.link ? <a href={post.link} target="_blank" rel="noreferrer" className="text-heading hover:underline">{post.caption || 'Post sem legenda'}</a> : post.caption || 'Post sem legenda'}</p>
          <p className="mt-0.5 text-xs text-muted">{post.format} · {moment(post.at, timeZone)} · {whole(post.likes)} curtidas · {whole(post.comments)} comentários{post.views !== null && ` · ${compact(post.views)} visualizações`}</p>
        </li>)}</ol>
      </div>}
      <ReadingNote reading={reading} timeZone={timeZone}/>
    </>}
  </li>;
}

async function InstagramResults({ workspaceId, competitors, ownUsername, timeZone, canEdit }: { workspaceId: string; competitors: CompetitorSummary[]; ownUsername: string | null; timeZone: string; canEdit: boolean }) {
  if (!competitors.length) return <p className="mt-4 text-sm text-muted">Adicione o primeiro perfil para comparar com o seu.</p>;
  const load = async (username: string) => {
    const reading = await readCompetitor(workspaceId, 'instagram', username);
    return { reading, analysis: reading.data && analyzeInstagram(reading.data, timeZone) };
  };
  const others = competitors.filter(({ externalId }) => externalId !== ownUsername);
  const [own, ...results] = await Promise.all([ownUsername ? load(ownUsername) : null, ...others.map(({ externalId }) => load(externalId))]);
  const analyzed = (result: Awaited<ReturnType<typeof load>> | null) => result?.reading.data && result.analysis ? [{ profile: result.reading.data, analysis: result.analysis }] : [];
  const mine = analyzed(own)[0] ?? null;
  const theirs = results.flatMap(analyzed);
  const insights = competitorInsights(mine, theirs);
  const table = [...(mine ? [{ ...mine, isOwn: true }] : []), ...theirs.map((entry) => ({ ...entry, isOwn: false })).sort((a, b) => b.profile.followers - a.profile.followers)];
  return <>
    {insights.length > 0 && <ul className="mt-5 space-y-1.5 text-sm">{insights.map((insight) => <li key={insight}>{insight}</li>)}</ul>}
    {table.length > 0 && <div className="custom-scrollbar mt-5 overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm">
      <caption className="sr-only">Comparação dos perfis nos últimos {PERIOD_DAYS} dias</caption>
      <thead><tr className="text-xs text-muted">{['Perfil', 'Seguidores', 'Posts em 7 dias', 'Posts por semana', 'Interações por post', 'Engajamento'].map((label, index) => <th key={label} scope="col" className={`pb-2 font-normal ${index ? 'pl-4 text-right' : ''}`}>{label}</th>)}</tr></thead>
      <tbody className="tabular-nums">{table.map(({ profile, analysis, isOwn }) => <tr key={profile.username} className={`border-t border-line ${isOwn ? 'bg-raised' : ''}`}>
        <th scope="row" className="py-2.5 pl-2 font-semibold text-heading">@{profile.username}{isOwn && <span className="ml-2 text-xs font-normal text-accent">você</span>}</th>
        <td className="py-2.5 pl-4 text-right">{compact(profile.followers)}</td>
        <td className="py-2.5 pl-4 text-right">{analysis.last7}</td>
        <td className="py-2.5 pl-4 text-right">{decimal(analysis.perWeek)}</td>
        <td className="py-2.5 pl-4 text-right">{whole(analysis.averageInteractions)}</td>
        <td className="py-2.5 pl-4 pr-2 text-right">{decimal(analysis.engagementRate, '%')}</td>
      </tr>)}</tbody>
    </table></div>}
    {own?.reading.error && !mine && <p className="mt-3 text-xs text-warning">Não foi possível ler o seu perfil: {own.reading.error}</p>}
    <p className="mt-3 text-xs text-muted">Interações são curtidas mais comentários públicos. Engajamento é a média de interações por post dividida pelos seguidores. Período: últimos {PERIOD_DAYS} dias.</p>
    <ul className="mt-6 grid gap-4 lg:grid-cols-2">{others.map((competitor, index) => <InstagramCard key={competitor.id} competitor={competitor} reading={results[index]!.reading} analysis={results[index]!.analysis} timeZone={timeZone} canEdit={canEdit}/>)}</ul>
  </>;
}

async function YouTubeResults({ workspaceId, competitors, timeZone, canEdit }: { workspaceId: string; competitors: CompetitorSummary[]; timeZone: string; canEdit: boolean }) {
  if (!competitors.length) return <p className="mt-4 text-sm text-muted">Busque um canal pelo nome ou pelo assunto, como “confeitaria”.</p>;
  const readings = await Promise.all(competitors.map(({ externalId }) => readCompetitor(workspaceId, 'youtube', externalId)));
  return <ul className="mt-6 grid gap-4 lg:grid-cols-2">{competitors.map((competitor, index) => {
    const { data: channel, error } = readings[index];
    const name = channel?.title ?? 'Canal do YouTube';
    return <li key={competitor.id} className="dashboard-panel">
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 break-words font-semibold"><a href={`https://www.youtube.com/channel/${competitor.externalId}`} target="_blank" rel="noreferrer" className="hover:underline">{name}</a></h3>
        {canEdit && <RemoveCompetitor id={competitor.id} name={name}/>}
      </div>
      {!channel ? <p className="mt-3 text-sm text-warning">{error}</p> : <>
        <dl className="mt-4 grid grid-cols-3 gap-4">
          <Figure label="Inscritos">{channel.subscribers === null ? 'Oculto' : compact(channel.subscribers)}</Figure>
          <Figure label="Vídeos">{compact(channel.totalVideos)}</Figure>
          <Figure label="Visualizações">{compact(channel.totalViews)}</Figure>
        </dl>
        <h4 className="mt-5 text-xs text-muted">Vídeos mais recentes</h4>
        {channel.videos.length ? <ol className="mt-1">{channel.videos.map((video) => <li key={video.id} className="border-t border-line py-2 text-sm first:border-t-0">
          <a href={`https://www.youtube.com/watch?v=${video.id}`} target="_blank" rel="noreferrer" className="break-words text-heading hover:underline">{video.title}</a>
          <p className="mt-0.5 text-xs text-muted">{moment(video.at, timeZone)} · {compact(video.views)} visualizações · {compact(video.likes)} marcações “Gostei” · {compact(video.comments)} comentários</p>
        </li>)}</ol> : <p className="mt-1 text-sm text-muted">Nenhum vídeo público.</p>}
        <ReadingNote reading={readings[index]} timeZone={timeZone}/>
      </>}
    </li>;
  })}</ul>;
}

function Unavailable({ message }: { message: string }) {
  return <p className="mt-4 text-sm text-warning">{message}{message.includes('Contas sociais') && <> <Link href="/settings/accounts" className="font-semibold underline">Abrir Contas sociais</Link></>}</p>;
}

async function CompetitorsContent() {
  await connection();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const workspace = await getWorkspaceContext(user.uid, user.email);
  const { workspaceId } = workspace;
  const [competitors, access, { queue }] = await Promise.all([listCompetitors(workspaceId), getCompetitorAccess(workspaceId), getWorkspaceAutomation(workspaceId)]);
  const timeZone = queue?.timeZone ?? 'America/Sao_Paulo';
  const canEdit = canCreateWorkspacePosts(workspace.role);
  const of = (platform: CompetitorSummary['platform']) => competitors.filter((competitor) => competitor.platform === platform);
  const loading = <p className="mt-4 text-sm text-muted">Consultando os perfis…</p>;
  return <>
    <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold">Concorrentes</h1>
        <p className="mt-0.5 text-xs text-muted">{workspace.workspaceName}</p>
      </div>
      <SignOutButton email={user.email}/>
    </header>
    <p className="mb-6 max-w-[65ch] text-sm text-muted">Acompanhe os números públicos de outros perfis.</p>
    {canEdit && competitors.length > 0 && <div className="mb-4"><RefreshCompetitors/></div>}
    <section className="mb-10" aria-labelledby="competitors-instagram">
      <h2 id="competitors-instagram" className="text-lg font-semibold">Instagram</h2>
      {access.instagram ? <Unavailable message={access.instagram}/> : <>
        {canEdit && <CompetitorForm platform="instagram"/>}
        <Suspense fallback={loading}><InstagramResults workspaceId={workspaceId} competitors={of('instagram')} ownUsername={access.ownUsername} timeZone={timeZone} canEdit={canEdit}/></Suspense>
      </>}
    </section>
    <section aria-labelledby="competitors-youtube">
      <h2 id="competitors-youtube" className="text-lg font-semibold">YouTube</h2>
      <p className="mt-1 max-w-[65ch] text-xs text-muted">Números originais do YouTube, sem médias nem contagens nossas, como pedem as regras dele. Uso sujeito aos <a className="underline" href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">Termos do YouTube</a>.</p>
      {access.youtube ? <Unavailable message={access.youtube}/> : <>
        {canEdit && <CompetitorForm platform="youtube"/>}
        <Suspense fallback={loading}><YouTubeResults workspaceId={workspaceId} competitors={of('youtube')} timeZone={timeZone} canEdit={canEdit}/></Suspense>
      </>}
    </section>
  </>;
}

export default function CompetitorsPage() {
  return <main className="page-shell min-h-screen">
    <Suspense fallback={<p className="dashboard-muted text-sm">Carregando os concorrentes…</p>}><CompetitorsContent/></Suspense>
  </main>;
}
