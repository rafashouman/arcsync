import { NextResponse } from 'next/server';
import { getWorkspaceContext } from '@/src/data/workspaces';
import { getCurrentUser } from '@/src/libs/authSession';
import {
  createOpenRouterAuthorization, OPENROUTER_COOKIE_PATH, OPENROUTER_STATE_COOKIE, OPENROUTER_VERIFIER_COOKIE,
} from '@/src/libs/openRouterOAuth';
import { publicUrl } from '@/src/libs/publicUrl';
import { hasSocialTokenEncryptionKey } from '@/src/libs/socialTokenCrypto';
import { canManageWorkspace } from '@/src/libs/workspacePermissions';

export async function GET(request: Request) {
  const back = (status: string) => NextResponse.redirect(publicUrl(`/settings/automation?ai=${status}`, request));
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(publicUrl('/login', request));
  try {
    const workspace = await getWorkspaceContext(user.uid, user.email);
    if (!canManageWorkspace(workspace.role)) return back('permission');
    if (!hasSocialTokenEncryptionKey()) return back('configuration');
    const { url, state, verifier } = createOpenRouterAuthorization(publicUrl('/api/ai/openrouter/callback', request).toString());
    const response = NextResponse.redirect(url);
    const options = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax' as const,
      path: OPENROUTER_COOKIE_PATH,
      maxAge: 10 * 60,
    };
    response.cookies.set(OPENROUTER_STATE_COOKIE, `${state}.${user.uid}:${workspace.workspaceId}`, options);
    response.cookies.set(OPENROUTER_VERIFIER_COOKIE, verifier, options);
    return response;
  } catch (error) {
    console.error('Não foi possível iniciar a conexão com o OpenRouter:', error);
    return back('error');
  }
}
