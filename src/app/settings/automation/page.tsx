import type { Metadata } from 'next';
import { Suspense } from 'react';
import { connection } from 'next/server';
import { redirect } from 'next/navigation';
import AutomationSettings from '@/src/components/AutomationSettings';
import SignOutButton from '@/src/components/SignOutButton';
import { getWorkspaceAutomation } from '@/src/data/automation';
import { getWorkspaceContext } from '@/src/data/workspaces';
import { getCurrentUser } from '@/src/libs/authSession';
import { canManageWorkspace } from '@/src/libs/workspacePermissions';

export const metadata: Metadata = { title: 'Automação · Arcsync' };

async function AutomationContent({ searchParams }: PageProps<'/settings/automation'>) {
  await connection();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const workspace = await getWorkspaceContext(user.uid, user.email);
  const [automation, { ai: status }] = await Promise.all([getWorkspaceAutomation(workspace.workspaceId), searchParams]);
  return <>
    <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold">Automação</h1>
        <p className="mt-0.5 text-xs text-muted">{workspace.workspaceName}</p>
      </div>
      <SignOutButton email={user.email}/>
    </header>
    <AutomationSettings key={workspace.workspaceId} {...automation} canManage={canManageWorkspace(workspace.role)} status={typeof status === 'string' ? status : undefined}/>
  </>;
}

export default function AutomationPage(props: PageProps<'/settings/automation'>) {
  return <main className="page-shell min-h-screen">
    <Suspense fallback={<p className="dashboard-muted text-sm">Carregando a automação…</p>}><AutomationContent {...props}/></Suspense>
  </main>;
}
