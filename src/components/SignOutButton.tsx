'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { LogOut, LoaderCircle } from 'lucide-react';

export default function SignOutButton() {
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

  return <>
    <button type="button" className="nav-item" onClick={() => void signOut()} disabled={isSigningOut}>
      {isSigningOut ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true"/> : <LogOut size={18} strokeWidth={1.75} aria-hidden="true"/>}
      <span className="nav-text">Sair da conta</span>
    </button>
    {errorMessage && <p role="alert" className="px-3 text-xs text-negative">{errorMessage}</p>}
  </>;
}
