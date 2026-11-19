'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { CheckCircle2, LoaderCircle, ShieldCheck } from 'lucide-react';
import { updateAnalyticsConsentAction } from '@/src/app/actions/privacyActions';
import { applyAnalyticsConsent } from '@/src/libs/analyticsConsent';

interface AnalyticsConsentCardProps {
  initialConsent: boolean;
  updatedAt?: string | null;
  userEmail: string;
}

export default function AnalyticsConsentCard({
  initialConsent,
  updatedAt,
  userEmail,
}: AnalyticsConsentCardProps) {
  const [consent, setConsent] = useState(initialConsent);
  const [lastUpdated, setLastUpdated] = useState<string | null>(updatedAt ?? null);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isPending, startTransition] = useTransition();

  const handleToggle = (nextValue: boolean) => {
    setErrorMessage('');
    setStatusMessage('');

    startTransition(async () => {
      try {
        const result = await updateAnalyticsConsentAction(nextValue);
        setConsent(result.analyticsConsent);
        setLastUpdated(result.updatedAt);
        applyAnalyticsConsent(result.analyticsConsent);
        setStatusMessage(
          result.analyticsConsent
            ? 'Consentimento de analytics ativado.'
            : 'Consentimento de analytics revogado.',
        );
      } catch {
        setErrorMessage('Não foi possível atualizar sua preferência de privacidade.');
      }
    });
  };

  return (
    <section
      aria-labelledby="analytics-consent-heading"
      className="rounded-2xl border border-line bg-surface p-6 shadow-xl shadow-black/20"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-400/10 text-brand-300">
            <ShieldCheck size={20} />
          </span>
          <div>
            <h2
              id="analytics-consent-heading"
              className="text-base font-semibold text-heading"
            >
              Consentimento de analytics e cookies
            </h2>
            <p className="mt-1 text-xs text-muted">
              Conta: <span className="text-foreground">{userEmail}</span>
            </p>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-foreground">
              Permite o uso do Google Analytics para medir o uso do Arcsync e melhorar o produto. Você pode ativar ou revogar este consentimento a qualquer momento.
            </p>
            <p className="mt-2 text-xs text-muted">
              Status atual:{' '}
              <span
                className={
                  consent
                    ? 'font-medium text-positive'
                    : 'font-medium text-foreground'
                }
              >
                {consent ? 'Ativado' : 'Desativado'}
              </span>
              {lastUpdated && (
                <>
                  {' '}
                  • Atualizado em{' '}
                  {new Date(lastUpdated).toLocaleString('pt-BR')}
                </>
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={consent}
          disabled={isPending}
          onClick={() => handleToggle(!consent)}
          className={`inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
            consent
              ? 'border border-emerald-400/30 bg-emerald-400/10 text-positive hover:bg-emerald-400/20'
              : 'bg-brand-500 text-white hover:bg-brand-600'
          }`}
        >
          {isPending ? (
            <LoaderCircle size={15} className="animate-spin" />
          ) : consent ? (
            'Revogar consentimento'
          ) : (
            'Permitir analytics'
          )}
        </button>
      </div>

      {statusMessage && (
        <p
          role="status"
          className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-400/20 bg-emerald-400/[0.06] px-3 py-2 text-xs text-positive"
        >
          <CheckCircle2 size={15} className="shrink-0" />
          {statusMessage}
        </p>
      )}

      {errorMessage && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-rose-400/20 bg-rose-400/[0.06] px-3 py-2 text-xs text-negative"
        >
          {errorMessage}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-4 border-t border-line pt-4 text-xs text-muted">
        <Link href="/privacy" className="text-brand-300 underline hover:text-brand-200">
          Política de Privacidade
        </Link>
        <Link href="/data-deletion" className="text-brand-300 underline hover:text-brand-200">
          Solicitar exclusão de dados
        </Link>
      </div>
    </section>
  );
}
