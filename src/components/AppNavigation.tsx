'use client';

import Link from 'next/link';
import { Suspense } from 'react';
import { usePathname } from 'next/navigation';
import { Activity, CalendarDays, ChartNoAxesCombined, CircleCheck, FileUp, House, Link2, Radar, ShieldCheck, Sparkles, Users } from 'lucide-react';
import BrandLogo from './BrandLogo';
import InstallApp from './InstallApp';
import ThemeToggle from './ThemeToggle';

const links = [
  { href: '/', label: 'Início', Icon: House },
  { href: '/calendar', label: 'Calendário', Icon: CalendarDays },
  { href: '/import', label: 'Importar', Icon: FileUp },
  { href: '/approvals', label: 'Aprovações', Icon: CircleCheck },
  { href: '/analytics', label: 'Estatísticas', Icon: ChartNoAxesCombined },
  { href: '/competitors', label: 'Concorrentes', Icon: Radar },
  { href: '/monitoring', label: 'Monitoramento', Icon: Activity },
  { href: '/settings/accounts', label: 'Contas sociais', Icon: Link2 },
  { href: '/settings/automation', label: 'Automação', Icon: Sparkles },
  { href: '/settings/team', label: 'Equipe', Icon: Users },
  { href: '/settings/privacy', label: 'Privacidade', Icon: ShieldCheck },
];
function NavigationLinks({ pathname }: { pathname?: string }) {
  return <nav aria-label="Navegação principal">{links.map(({ href, label, Icon }) => <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined}><Icon size={14} aria-hidden="true" />{label}</Link>)}</nav>;
}
function ActiveNavigation() { return <NavigationLinks pathname={usePathname()}/>; }
export default function AppNavigation() {
  return <header className="app-navigation">
    <a className="skip-link" href="#page-content">Pular para o conteúdo</a>
    <div className="app-navigation-top"><div className="brand-lockup"><Link href="/" aria-label="Arcsync - início"><BrandLogo /></Link><span className="brand-family">Uma criação<b>NexuSync</b></span></div><div className="app-navigation-tools"><InstallApp /><ThemeToggle /></div></div>
    <Suspense fallback={<NavigationLinks/>}><ActiveNavigation/></Suspense>
  </header>;
}
