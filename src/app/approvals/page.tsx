import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import ApprovalQueue from '@/src/components/ApprovalQueue';
import PageHeader from '@/src/components/PageHeader';
import { listPendingApprovalPosts } from '@/src/data/posts';
import { getWorkspaceContext } from '@/src/data/workspaces';
import { getCurrentUser } from '@/src/libs/authSession';
import { canReviewWorkspacePosts } from '@/src/libs/workspacePermissions';

export const metadata: Metadata = {
  title: 'Aprovações | Arcsync',
  description: 'Revise as publicações da sua equipe antes do envio.',
};

async function ApprovalsContent() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const workspace = await getWorkspaceContext(user.uid, user.email);
  if (!canReviewWorkspacePosts(workspace.role)) redirect('/');
  const posts = await listPendingApprovalPosts(workspace.workspaceId);

  return (
    <main className="page-shell min-h-screen">
      <div className="max-w-4xl">
        <PageHeader title="Aprovações" description="Posts de editores não são publicados até a aprovação. Rejeições exigem um comentário."/>
        <ApprovalQueue posts={posts} />
      </div>
    </main>
  );
}

export default function ApprovalsPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center text-sm text-muted">
          Carregando aprovações...
        </main>
      }
    >
      <ApprovalsContent />
    </Suspense>
  );
}
