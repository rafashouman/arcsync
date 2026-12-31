import type { Metadata } from 'next';
import { Suspense } from 'react';
import { connection } from 'next/server';
import { redirect } from 'next/navigation';
import { listPostAccounts } from '../actions/destinationActions';
import BatchImporter from '@/src/components/BatchImporter';
import SignOutButton from '@/src/components/SignOutButton';
import { getCurrentUser } from '@/src/libs/authSession';
import { getGooglePickerConfig } from '@/src/libs/googlePickerConfig';
import { getWorkspaceContext } from '@/src/data/workspaces';
import { canCreateWorkspacePosts, requiresPostApproval } from '@/src/libs/workspacePermissions';

export const metadata: Metadata = { title: 'Importar publicações · Arcsync' };

async function ImportContent() {
  await connection();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const [workspace, connections] = await Promise.all([getWorkspaceContext(user.uid, user.email), listPostAccounts()]);
  return <>
    <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold">Importar publicações</h1>
        <p className="mt-0.5 text-xs text-muted">{workspace.workspaceName}</p>
      </div>
      <SignOutButton email={user.email}/>
    </header>
    {canCreateWorkspacePosts(workspace.role)
      ? <BatchImporter accounts={connections.accounts} accountsError={connections.error} needsApproval={requiresPostApproval(workspace.role)} drive={getGooglePickerConfig()}/>
      : <p className="dashboard-panel dashboard-muted text-sm">Seu papel nesta equipe não permite criar publicações.</p>}
  </>;
}

export default function ImportPage() {
  return <main className="page-shell min-h-screen">
    <Suspense fallback={<p className="dashboard-muted text-sm">Carregando a importação…</p>}><ImportContent/></Suspense>
  </main>;
}
