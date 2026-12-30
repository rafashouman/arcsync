import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { saveAiConnection } from '@/src/data/automation';
import { getWorkspaceContext } from '@/src/data/workspaces';
import { getCurrentUser } from '@/src/libs/authSession';
import { isMatchingOAuthState } from '@/src/libs/oauthState';
import {
  exchangeOpenRouterCode, OPENROUTER_COOKIE_PATH, OPENROUTER_STATE_COOKIE, OPENROUTER_VERIFIER_COOKIE,
} from '@/src/libs/openRouterOAuth';
import { publicUrl } from '@/src/libs/publicUrl';
import { canManageWorkspace } from '@/src/libs/workspacePermissions';

export async function GET(request: Request) {
  const finish = (path: string) => {
    const response = NextResponse.redirect(publicUrl(path, request));
    for (const name of [OPENROUTER_STATE_COOKIE, OPENROUTER_VERIFIER_COOKIE]) response.cookies.set(name, '', { httpOnly: true, path: OPENROUTER_COOKIE_PATH, maxAge: 0 });
    return response;
  };
  const back = (status: string) => finish(`/settings/automation?ai=${status}`);
  const user = await getCurrentUser();
  if (!user) return finish('/login');
  try {
    const params = new URL(request.url).searchParams;
    const cookieStore = await cookies();
    const workspace = await getWorkspaceContext(user.uid, user.email);
    if (!canManageWorkspace(workspace.role)) return back('permission');
    const code = params.get('code');
    // Denying access comes back without a code or a state.
    if (!code) return back('cancelled');
    const verifier = cookieStore.get(OPENROUTER_VERIFIER_COOKIE)?.value;
    if (!verifier || code.length > 2048 || !isMatchingOAuthState(cookieStore.get(OPENROUTER_STATE_COOKIE)?.value, params.get('state'), `${user.uid}:${workspace.workspaceId}`)) return back('expired');
    await saveAiConnection(workspace.workspaceId, user.uid, 'openrouter', await exchangeOpenRouterCode(code, verifier));
    return back('connected');
  } catch (error) {
    console.error('Não foi possível concluir a conexão com o OpenRouter:', error);
    return back('error');
  }
}
