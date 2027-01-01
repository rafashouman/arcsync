import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import AnalyticsConsentCard from '@/src/components/AnalyticsConsentCard';
import PageHeader from '@/src/components/PageHeader';
import { getUserAnalyticsConsent } from '@/src/data/auth';
import { getCurrentUser } from '@/src/libs/authSession';

export const metadata: Metadata = {
  title: 'Privacidade e consentimento | Arcsync',
  description: 'Gerencie suas preferências de privacidade e consentimento de analytics no Arcsync.',
};

async function PrivacySettingsContent() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const consentData = process.env.MONGODB_URI
    ? await getUserAnalyticsConsent(user.uid)
    : null;

  return (
    <main className="page-shell min-h-screen">
      <div className="max-w-4xl">
        <PageHeader title="Privacidade e consentimento" description="Controle suas preferências de coleta de métricas e analytics associadas à sua conta."/>

        <AnalyticsConsentCard
          initialConsent={consentData?.analyticsConsent ?? Boolean(user.analyticsConsent)}
          updatedAt={
            consentData?.analyticsConsentUpdatedAt
              ? consentData.analyticsConsentUpdatedAt.toISOString()
              : null
          }
          userEmail={user.email}
        />
      </div>
    </main>
  );
}

export default function PrivacySettingsPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center text-sm text-muted">
          Carregando preferências de privacidade...
        </main>
      }
    >
      <PrivacySettingsContent />
    </Suspense>
  );
}
