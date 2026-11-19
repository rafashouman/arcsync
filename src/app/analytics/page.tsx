import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { ArrowLeft, BarChart3 } from 'lucide-react';
import SignOutButton from '@/src/components/SignOutButton';
import { listPostsForWorkspace } from '@/src/data/posts';
import { getWorkspaceContext } from '@/src/data/workspaces';
import { getCurrentUser } from '@/src/libs/authSession';
import {
  getYouTubeAnalytics,
  type YouTubeAnalyticsResult,
} from '@/src/libs/youtubeAnalytics';
import { SocialBadges } from '@/src/components/PublicationDetails';
import type { PostRecord, SocialPlatform } from '@/src/types/post';

export const metadata: Metadata = {
  title: 'Estatísticas | ArcSync',
  description: 'Acompanhe publicações e métricas disponíveis no Arcsync.',
};

const platforms: {
  id: SocialPlatform;
  label: string;
  unavailableMessage: string;
}[] = [
  {
    id: 'instagram',
    label: 'Instagram',
    unavailableMessage:
      'Métricas nativas exigem a permissão instagram_business_manage_insights, ainda não solicitada pelo app.',
  },
  {
    id: 'tiktok',
    label: 'TikTok',
    unavailableMessage:
      'Métricas nativas exigem a permissão video.list, ainda não solicitada pelo app.',
  },
];

function isPublishedOnPlatform(post: PostRecord, platform: SocialPlatform) {
  if (post.platformStatuses?.some(
    (status) => status.platform === platform && status.state === 'published',
  )) {
    return true;
  }
  return post.status === 'published' && !post.platformStatuses?.length &&
    post.platforms.includes(platform);
}

function PlatformActivity({
  posts,
  platform,
  label,
}: {
  posts: PostRecord[];
  platform: SocialPlatform;
  label: string;
}) {
  const published = posts.filter((post) =>
    isPublishedOnPlatform(post, platform),
  ).length;
  const scheduled = posts.filter(
    (post) =>
      post.status === 'pending' &&
      post.approvalStatus !== 'pending' &&
      post.approvalStatus !== 'rejected' &&
      post.platforms.includes(platform) &&
      !post.platformStatuses?.some(
        (status) => status.platform === platform && status.state === 'published',
      ),
  ).length;
  const failed = posts.filter(
    (post) =>
      post.platformStatuses?.some(
        (status) => status.platform === platform && status.state === 'failed',
      ) ||
      (post.status === 'failed' &&
        !post.platformStatuses?.length &&
        post.platforms.includes(platform)),
  ).length;

  return (
    <article className="rounded-2xl border border-line bg-surface p-5">
      <h2 className="flex items-center gap-3 font-semibold text-heading"><SocialBadges post={{ platforms: [platform] }}/>{label}</h2>
      <dl className="mt-4 grid grid-cols-3 gap-3">
        <div>
          <dt className="text-[11px] text-muted">Publicados</dt>
          <dd className="mt-1 text-xl font-semibold text-positive">{published}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted">Agendados</dt>
          <dd className="mt-1 text-xl font-semibold text-brand-200">{scheduled}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted">Falhas</dt>
          <dd className="mt-1 text-xl font-semibold text-negative">{failed}</dd>
        </div>
      </dl>
      <div className="activity-bar" aria-label={`${published} publicados, ${scheduled} agendados, ${failed} falhas`}>
        {published + scheduled + failed > 0 ? <><span style={{ flex: published }} className="bg-emerald-400"/><span style={{ flex: scheduled }} className="bg-brand-400"/><span style={{ flex: failed }} className="bg-rose-400"/></> : <span className="bg-slate-600 flex-1"/>}
      </div>
      <p className="mt-4 border-t border-line pt-3 text-xs leading-5 text-muted">
        Contagem das publicações registradas pelo Arcsync; não representa alcance
        ou engajamento.
      </p>
    </article>
  );
}

function YouTubePerformance({ analytics }: { analytics: YouTubeAnalyticsResult }) {
  if (analytics.state !== 'ready') {
    return (
      <article className="rounded-2xl border border-line bg-surface p-5">
        <h2 className="font-semibold text-heading">YouTube · métricas nativas</h2>
        <p className="mt-3 text-sm leading-6 text-warning">{analytics.message}</p>
        <Link
          href="/settings/accounts"
          className="mt-4 inline-flex text-xs font-medium text-brand-300 transition hover:text-brand-200"
        >
          Ver contas sociais
        </Link>
      </article>
    );
  }

  const { totals } = analytics;
  const number = (value: number | null) =>
    value === null
      ? '—'
      : new Intl.NumberFormat('pt-BR').format(value);

  return (
    <article className="rounded-2xl border border-red-400/10 bg-gradient-to-br from-red-400/[0.05] to-[#11151f] p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold text-heading">YouTube · métricas nativas</h2>
          <p className="mt-1 text-xs text-muted">
            {analytics.trackedVideoCount === 0
              ? 'Nenhum vídeo publicado pelo Arcsync para consultar.'
              : `Dados atuais de ${totals.videoCount} de até ${analytics.trackedVideoCount} vídeos do Arcsync.`}
          </p>
        </div>
        <BarChart3 size={18} className="text-negative" />
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div>
          <dt className="text-[11px] text-muted">Visualizações</dt>
          <dd className="mt-1 text-xl font-semibold text-heading">{number(totals.views)}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted">Gostei</dt>
          <dd className="mt-1 text-xl font-semibold text-heading">{number(totals.likes)}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted">Comentários</dt>
          <dd className="mt-1 text-xl font-semibold text-heading">{number(totals.comments)}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted">Vídeos com dados</dt>
          <dd className="mt-1 text-xl font-semibold text-heading">{number(totals.videoCount)}</dd>
        </div>
      </dl>
      <p className="mt-4 border-t border-line pt-3 text-xs leading-5 text-muted">
        Totais acumulados atuais, atualizados ao abrir esta página. Não são
        métricas de um período específico; o YouTube pode ocultar contagens de
        gostei ou comentários.
      </p>
    </article>
  );
}

async function AnalyticsContent() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const workspace = await getWorkspaceContext(user.uid, user.email);
  const [posts, youtubeAnalytics] = await Promise.all([
    listPostsForWorkspace(workspace.workspaceId),
    getYouTubeAnalytics(workspace.workspaceId),
  ]);
  const scheduledCount = posts.filter(
    (post) =>
      post.status === 'pending' &&
      post.approvalStatus !== 'pending' &&
      post.approvalStatus !== 'rejected',
  ).length;
  const publishedCount = posts.filter((post) => post.status === 'published').length;
  const failedCount = posts.filter((post) => post.status === 'failed').length;

  return (
    <main className="page-shell min-h-screen">
      <div>
        <header className="mb-8 flex items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm text-muted transition hover:text-heading"
          >
            <ArrowLeft size={16} />
            Voltar ao início
          </Link>
          <SignOutButton email={user.email} />
        </header>

        <div className="mb-7">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-300">
            {workspace.workspaceName}
          </p>
          <h1 className="mt-2 text-2xl font-semibold text-heading">Estatísticas</h1>
          <p className="mt-2 text-sm text-muted">
            Atividade do calendário e métricas de desempenho liberadas pelas
            contas conectadas.
          </p>
        </div>

        <section
          aria-label="Resumo das publicações"
          className="mb-6 grid gap-3 sm:grid-cols-3"
        >
          <div className="rounded-2xl border border-brand-400/15 bg-brand-400/[0.04] p-4">
            <p className="text-xs text-muted">Agendados</p>
            <p className="mt-1 text-2xl font-semibold text-brand-100">{scheduledCount}</p>
          </div>
          <div className="rounded-2xl border border-emerald-400/15 bg-emerald-400/[0.04] p-4">
            <p className="text-xs text-muted">Publicados</p>
            <p className="mt-1 text-2xl font-semibold text-positive">{publishedCount}</p>
          </div>
          <div className="rounded-2xl border border-rose-400/15 bg-rose-400/[0.04] p-4">
            <p className="text-xs text-muted">Com falha</p>
            <p className="mt-1 text-2xl font-semibold text-negative">{failedCount}</p>
          </div>
        </section>

        <section className="dashboard-panel mb-6" aria-labelledby="attention-title">
          <h2 id="attention-title" className="text-lg font-semibold">O que precisa da sua atenção</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <Link href="/approvals" className="dashboard-link">{posts.filter(post => post.approvalStatus === 'pending').length} aguardando aprovação →</Link>
            <Link href="/calendar" className="dashboard-link">{posts.filter(post => post.status === 'draft').length} rascunhos para planejar →</Link>
            <Link href="/monitoring" className="dashboard-link">{failedCount} falhas para revisar →</Link>
          </div>
        </section>
        <h2 className="mb-4 text-lg font-semibold text-heading">Atividade por rede social</h2>
        <section aria-label="Atividade por rede social" className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {platforms.map((platform) => (
            <PlatformActivity
              key={platform.id}
              posts={posts}
              platform={platform.id}
              label={platform.label}
            />
          ))}
          <PlatformActivity posts={posts} platform="youtube" label="YouTube" />
          <PlatformActivity posts={posts} platform="facebook" label="Facebook" />
        </section>

        <section aria-labelledby="performance-title" className="mt-8 space-y-4">
          <div>
            <h2 id="performance-title" className="text-lg font-semibold text-heading">
              Desempenho nas plataformas
            </h2>
            <p className="mt-1 text-xs leading-5 text-muted">
              Os dados são limitados às permissões aprovadas para cada API; o
              Arcsync não estima métricas ausentes.
            </p>
          </div>
          <YouTubePerformance analytics={youtubeAnalytics} />
          <div className="grid gap-4 md:grid-cols-2">
            {platforms.map((platform) => (
              <article
                key={platform.id}
                className="rounded-2xl border border-line bg-surface p-5"
              >
                <h3 className="font-semibold text-heading">{platform.label} · métricas nativas</h3>
                <p className="mt-3 text-sm leading-6 text-muted">
                  {platform.unavailableMessage}
                </p>
              </article>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}

export default function AnalyticsPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center text-sm text-muted">
          Carregando estatísticas...
        </main>
      }
    >
      <AnalyticsContent />
    </Suspense>
  );
}
