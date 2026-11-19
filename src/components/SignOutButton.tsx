'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { LogOut, LoaderCircle } from 'lucide-react';

export default function SignOutButton({ email }: { email: string | null }) {
  const router = useRouter();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const signOut = async () => {
    setIsSigningOut(true);
    setErrorMessage('');
    try {
      const response = await fetch('/api/auth/session', {
        method: 'DELETE',
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error('O servidor não encerrou a sessão.');
      }
      router.replace('/login');
      router.refresh();
    } catch (error) {
      console.error('Erro ao encerrar sessão:', error);
      setErrorMessage('Não foi possível sair. Tente novamente.');
      setIsSigningOut(false);
    }
  };

  return (
    <div className="flex items-center gap-3">
      <span className="hidden max-w-[220px] truncate text-xs text-muted sm:inline">
        {email ?? 'Conta Arcsync'}
      </span>
      {errorMessage && (
        <span role="alert" className="text-[11px] text-negative">
          {errorMessage}
        </span>
      )}
      <button
        type="button"
        onClick={() => void signOut()}
        disabled={isSigningOut}
        aria-label="Sair da conta"
        className="inline-flex h-9 items-center gap-2 rounded-lg border border-line px-3 text-xs font-medium text-foreground transition hover:border-line hover:bg-raised hover:text-heading disabled:opacity-50"
      >
        {isSigningOut ? (
          <LoaderCircle size={14} className="animate-spin" />
        ) : (
          <LogOut size={14} />
        )}
        Sair
      </button>
    </div>
  );
}
