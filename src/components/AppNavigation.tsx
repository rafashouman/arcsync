import { Suspense } from 'react';
import AppShell, { type ShellAccount } from './AppShell';
import { countPostsNeedingAction } from '@/src/data/posts';
import { getWorkspaceContext, listWorkspaceMemberships } from '@/src/data/workspaces';
import { getCurrentUser } from '@/src/libs/authSession';
import { canCreateWorkspacePosts, canReviewWorkspacePosts } from '@/src/libs/workspacePermissions';

async function loadAccount(user: { uid: string; email: string }): Promise<ShellAccount | null> {
  try {
    const workspace = await getWorkspaceContext(user.uid, user.email);
    const [memberships, counts] = await Promise.all([
      listWorkspaceMemberships(user.uid, workspace.workspaceId),
      countPostsNeedingAction(workspace.workspaceId),
    ]);
    return {
      email: user.email,
      workspaceName: workspace.workspaceName,
      workspaces: memberships.map(({ workspaceId, workspaceName, active }) => ({ id: workspaceId, name: workspaceName, active })),
      canCreate: canCreateWorkspacePosts(workspace.role),
      canReview: canReviewWorkspacePosts(workspace.role),
      ...counts,
    };
  } catch (error) {
    // The page reports its own failure; the menu must stay usable around it.
    console.error('Erro ao carregar o menu:', error);
    return null;
  }
}

async function AccountShell() {
  const user = await getCurrentUser();
  return <AppShell account={user ? await loadAccount(user) : null} signedIn={Boolean(user)}/>;
}

export default function AppNavigation() {
  // The outer boundary covers routes whose pathname is only known at request time.
  return <Suspense fallback={null}>
    <Suspense fallback={<AppShell account={null}/>}><AccountShell/></Suspense>
  </Suspense>;
}
