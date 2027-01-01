import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import PageHeader from '@/src/components/PageHeader';
import WorkspaceTeamPanel from '@/src/components/WorkspaceTeamPanel';
import {
  getWorkspaceContext,
  listWorkspaceInvitations,
  listWorkspaceMembers,
  listWorkspaceMemberships,
} from '@/src/data/workspaces';
import { getCurrentUser } from '@/src/libs/authSession';
import { canManageWorkspace } from '@/src/libs/workspacePermissions';

export const metadata: Metadata = {
  title: 'Equipe | Arcsync',
  description: 'Gerencie os membros e papéis do seu workspace Arcsync.',
};

async function TeamContent() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const workspace = await getWorkspaceContext(user.uid, user.email);
  const [memberships, members, invitations] = await Promise.all([
    listWorkspaceMemberships(user.uid, workspace.workspaceId),
    listWorkspaceMembers(workspace.workspaceId),
    canManageWorkspace(workspace.role)
      ? listWorkspaceInvitations(workspace.workspaceId)
      : Promise.resolve([]),
  ]);

  return (
    <main className="page-shell min-h-screen">
      <div className="max-w-4xl">
        <PageHeader title="Equipe e permissões" description="Convide pessoas e defina quem cria, revisa e gerencia contas sociais."/>
        <WorkspaceTeamPanel
          workspaceName={workspace.workspaceName}
          currentUserId={user.uid}
          role={workspace.role}
          memberships={memberships}
          members={members}
          invitations={invitations}
        />
      </div>
    </main>
  );
}

export default function TeamPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center text-sm text-muted">
          Carregando equipe...
        </main>
      }
    >
      <TeamContent />
    </Suspense>
  );
}
