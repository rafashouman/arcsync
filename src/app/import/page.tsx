import type { Metadata } from 'next';
import { Suspense } from 'react';
import { connection } from 'next/server';
import { redirect } from 'next/navigation';
import { listPostAccounts } from '../actions/destinationActions';
import BatchImporter from '@/src/components/BatchImporter';
import PageHeader from '@/src/components/PageHeader';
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
    <PageHeader title="Importar publicações" description="Suba fotos, vídeos e planilha de uma vez e agende tudo junto."/>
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
