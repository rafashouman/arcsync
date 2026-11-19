'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  LoaderCircle,
  LockKeyhole,
  Mail,
} from 'lucide-react';
import { applyAnalyticsConsent } from '@/src/libs/analyticsConsent';

export default function AuthForm({ redirectTo = '/' }: { redirectTo?: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [verificationPending, setVerificationPending] = useState(false);
  const [verificationMessage, setVerificationMessage] = useState('');
  const [isResendingVerification, setIsResendingVerification] = useState(false);
  const [analyticsConsent, setAnalyticsConsent] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    setIsSubmitting(true);
    setErrorMessage('');
    setVerificationMessage('');

    try {
      const response = await fetch(
        mode === 'register' ? '/api/auth/register' : '/api/auth/session',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            mode === 'register'
              ? { email: email.trim(), password, analyticsConsent }
              : { email: email.trim(), password },
          ),
          cache: 'no-store',
        },
      );

      let result: unknown = null;
      try {
        result = await response.json();
      } catch {
        result = null;
      }

      if (!response.ok) {
        const verificationRequired =
          result &&
          typeof result === 'object' &&
          'code' in result &&
          result.code === 'EMAIL_NOT_VERIFIED';
        if (verificationRequired) {
          setVerificationPending(true);
          setVerificationMessage(
            'Enviaremos um novo link para o e-mail informado, se a conta ainda precisar de confirmação.',
          );
        }
        const message =
          result &&
          typeof result === 'object' &&
          'error' in result &&
          typeof result.error === 'string' &&
          result.error.trim().length > 0
            ? result.error
            : 'Não foi possível autenticar. Tente novamente.';

        setErrorMessage(message);
        return;
      }

      const verificationRequired =
        mode === 'register' &&
        result &&
        typeof result === 'object' &&
        'verificationRequired' in result &&
        result.verificationRequired === true;
      if (mode === 'register') {
        applyAnalyticsConsent(analyticsConsent);
      }
      if (verificationRequired) {
        setVerificationPending(true);
        setVerificationMessage(
          'Cadastro iniciado. Confira sua caixa de entrada e clique no link para confirmar o e-mail antes de entrar.',
        );
        return;
      }

      router.replace(redirectTo);
      router.refresh();
    } catch {
      setErrorMessage(
        'Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const resendVerification = async () => {
    if (isResendingVerification) return;

    setIsResendingVerification(true);
    setErrorMessage('');
    setVerificationMessage('');
    try {
      const response = await fetch('/api/auth/verify-email/resend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
        cache: 'no-store',
      });
      let result: unknown = null;
      try {
        result = await response.json();
      } catch {
        result = null;
      }
      if (!response.ok) {
        const message =
          result &&
          typeof result === 'object' &&
          'error' in result &&
          typeof result.error === 'string'
            ? result.error
            : 'Não foi possível solicitar outro link.';
        setErrorMessage(message);
        return;
      }
      setVerificationMessage(
        'Se os dados corresponderem a uma conta ainda não confirmada, enviaremos um novo link. Verifique também a pasta de spam.',
      );
    } catch {
      setErrorMessage(
        'Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.',
      );
    } finally {
      setIsResendingVerification(false);
    }
  };

  return (
    <div className="auth-panel w-full rounded-2xl p-6 sm:p-8">
      <div className="mb-7">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-300">
          {mode === 'login' ? 'Bem-vindo de volta' : 'Comece a organizar'}
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-heading">
          {mode === 'login' ? 'Entre no Arcsync' : 'Crie sua conta'}
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          Planeje seus conteúdos para Instagram, TikTok e YouTube em um só lugar.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-foreground">E-mail</span>
          <span className="relative block">
            <Mail
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              type="email"
              name="email"
              autoComplete="email"
              required
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="voce@empresa.com"
              className="h-11 w-full rounded-xl border border-line bg-background pl-10 pr-3 text-sm text-foreground outline-none transition placeholder:text-muted focus:border-brand-400/50 focus:ring-2 focus:ring-brand-400/10"
            />
          </span>
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-foreground">Senha</span>
          <span className="relative block">
            <LockKeyhole
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              type="password"
              name="password"
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              required
              minLength={mode === 'register' ? 12 : 1}
              maxLength={128}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={
                mode === 'register' ? 'Mínimo de 12 caracteres' : 'Sua senha'
              }
              className="h-11 w-full rounded-xl border border-line bg-background pl-10 pr-3 text-sm text-foreground outline-none transition placeholder:text-muted focus:border-brand-400/50 focus:ring-2 focus:ring-brand-400/10"
            />
          </span>
        </label>

        {mode === 'register' && (
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-background/70 p-3 text-xs leading-5 text-foreground">
            <input
              type="checkbox"
              name="analyticsConsent"
              checked={analyticsConsent}
              onChange={(event) => setAnalyticsConsent(event.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-line bg-background text-brand-500 focus:ring-2 focus:ring-brand-400/30"
            />
            <span>
              Concordo com o uso de cookies e analytics (Google Analytics) para medir o uso e melhorar o Arcsync, conforme a{' '}
              <Link href="/privacy" className="text-brand-300 underline hover:text-brand-200">
                Política de Privacidade
              </Link>
              . (Opcional)
            </span>
          </label>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-3 text-xs leading-5 text-negative"
          >
            <AlertCircle size={15} className="mt-0.5 shrink-0" />
            {errorMessage}
          </div>
        )}

        <button
          type="submit"
          disabled={isSubmitting}
          className="button-primary w-full disabled:cursor-not-allowed"
        >
          {isSubmitting ? (
            <LoaderCircle size={17} className="animate-spin" />
          ) : (
            <>
              {mode === 'login' ? 'Entrar' : 'Criar conta'}
              <ArrowRight size={16} />
            </>
          )}
        </button>
      </form>

      <p className="mt-6 text-center text-xs text-muted">
        {mode === 'login' ? 'Ainda não tem uma conta?' : 'Já tem uma conta?'}{' '}
        <button
          type="button"
          onClick={() => {
            setMode((current) =>
              current === 'login' ? 'register' : 'login',
            );
            setErrorMessage('');
            setVerificationPending(false);
            setVerificationMessage('');
            setAnalyticsConsent(false);
          }}
          className="font-medium text-brand-300 transition hover:text-brand-200"
        >
          {mode === 'login' ? 'Criar conta' : 'Entrar'}
        </button>
      </p>
      {verificationPending && (
        <div className="mt-4 space-y-3">
          {verificationMessage && (
            <p role="status" className="rounded-xl border border-emerald-400/20 bg-emerald-400/[0.06] p-3 text-xs leading-5 text-positive">
              {verificationMessage}
            </p>
          )}
          <button
            type="button"
            onClick={resendVerification}
            disabled={isResendingVerification}
            className="w-full text-center text-xs font-medium text-brand-300 transition hover:text-brand-200 disabled:opacity-50"
          >
            {isResendingVerification ? 'Enviando...' : 'Reenviar e-mail de confirmação'}
          </button>
        </div>
      )}
      {mode === 'login' && (
        <Link
          href="/forgot-password"
          className="mt-4 block text-center text-xs font-medium text-brand-300 transition hover:text-brand-200"
        >
          Esqueceu sua senha?
        </Link>
      )}
      <p className="mt-4 text-center text-[11px] leading-5 text-muted">
        As senhas são armazenadas com hash scrypt.
      </p>
    </div>
  );
}
