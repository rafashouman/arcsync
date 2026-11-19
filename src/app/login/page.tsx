import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import AuthForm from '@/src/components/AuthForm';
import OrbitVisual from '@/src/components/OrbitVisual';
import styles from './login.module.css';

export const metadata: Metadata = {
  title: 'Entrar | Arcsync',
  description: 'Entre ou crie sua conta Arcsync.',
};

interface LoginPageProps {
  searchParams: Promise<{ next?: string }>;
}

async function LoginContent({
  searchParams,
}: LoginPageProps) {
  const { next } = await searchParams;
  const candidate =
    typeof next === 'string' &&
    /^\/(?!\/)/.test(next) &&
    !next.includes('\\') &&
    !/[\u0000-\u001f]/.test(next)
      ? new URL(next, 'https://arcsync.invalid')
      : null;
  const redirectTo =
    candidate?.origin === 'https://arcsync.invalid'
      ? `${candidate.pathname}${candidate.search}${candidate.hash}`
      : '/';

  return (
    <main className={styles.page}>
      <div className={styles.layout}>
        <section className={styles.intro} aria-label="Sua criatividade, conectada">
          <p>Da primeira ideia à próxima publicação</p>
          <h2>Você cria.<br/><span>Nós publicamos.</span></h2>
          <div className={styles.visual}><OrbitVisual /></div>
        </section>
        <div className={styles.content}>
          <AuthForm redirectTo={redirectTo} />
          <nav className="mt-5 flex flex-wrap justify-center gap-4 text-xs text-muted" aria-label="Informações públicas"><Link href="/about">Sobre</Link><Link href="/privacy">Privacidade</Link><Link href="/terms-service">Termos</Link><Link href="/support">Suporte</Link></nav>
          <p className="mt-5 text-center text-[11px] leading-5 text-muted">
            Suas publicações e arquivos são privados e vinculados à sua conta.
          </p>
        </div>
      </div>
    </main>
  );
}

export default function LoginPage(props: LoginPageProps) {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center text-sm text-muted">
          Carregando...
        </main>
      }
    >
      <LoginContent {...props} />
    </Suspense>
  );
}
