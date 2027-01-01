'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import { Activity, CalendarDays, ChartNoAxesCombined, Check, ChevronsUpDown, CircleCheck, FileUp, House, Link2, Menu, PanelLeftClose, PanelLeftOpen, Plus, Radar, ShieldCheck, Sparkles, Users, X, type LucideIcon } from 'lucide-react';
import { switchWorkspaceAction } from '@/src/app/actions/workspaceActions';
import { useSchedulerStore } from '@/src/store/useSchedulerStore';
import BrandLogo, { BrandMark } from './BrandLogo';
import InstallApp from './InstallApp';
import SignOutButton from './SignOutButton';
import ThemeToggle from './ThemeToggle';

const CreatePostModal = dynamic(() => import('./CreatePostModal'));

export interface ShellAccount {
  email: string;
  workspaceName: string;
  workspaces: { id: string; name: string; active: boolean }[];
  canCreate: boolean;
  canReview: boolean;
  approvals: number;
  attention: number;
}
interface NavItem {
  href: string;
  label: string;
  Icon: LucideIcon;
  needs?: 'canCreate' | 'canReview';
  badge?: { count: 'approvals' | 'attention'; one: string; many: string };
}

const groups: { label?: string; items: NavItem[] }[] = [
  { items: [
    { href: '/', label: 'Início', Icon: House },
    { href: '/calendar', label: 'Calendário', Icon: CalendarDays },
    { href: '/approvals', label: 'Aprovações', Icon: CircleCheck, needs: 'canReview', badge: { count: 'approvals', one: 'publicação aguardando', many: 'publicações aguardando' } },
    { href: '/import', label: 'Importar em lote', Icon: FileUp, needs: 'canCreate' },
  ] },
  { label: 'Resultados', items: [
    { href: '/analytics', label: 'Estatísticas', Icon: ChartNoAxesCombined },
    { href: '/competitors', label: 'Concorrentes', Icon: Radar },
    { href: '/monitoring', label: 'Monitoramento', Icon: Activity, badge: { count: 'attention', one: 'publicação precisa de atenção', many: 'publicações precisam de atenção' } },
  ] },
  { label: 'Configurações', items: [
    { href: '/settings/accounts', label: 'Contas sociais', Icon: Link2 },
    { href: '/settings/automation', label: 'Automação', Icon: Sparkles },
    { href: '/settings/team', label: 'Equipe', Icon: Users },
  ] },
];

const PUBLIC_PATHS = ['/login', '/about', '/privacy', '/terms', '/terms-service', '/support', '/data-deletion', '/forgot-password', '/reset-password', '/verify-email', '/join'];
const isWithin = (pathname: string, href: string) => pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));

function subscribeSidebar(onChange: () => void) {
  window.addEventListener('arcsync-sidebar-change', onChange);
  return () => window.removeEventListener('arcsync-sidebar-change', onChange);
}
function toggleSidebar() {
  const next = document.documentElement.dataset.sidebar === 'collapsed' ? 'expanded' : 'collapsed';
  document.documentElement.dataset.sidebar = next;
  try { localStorage.setItem('arcsync-sidebar', next); } catch { /* Keep the choice for this visit. */ }
  window.dispatchEvent(new Event('arcsync-sidebar-change'));
}

function NavItems({ account, pathname, onNavigate }: { account: ShellAccount | null; pathname: string; onNavigate?: () => void }) {
  return groups.map(({ label, items }) => <div className="nav-group" key={label ?? 'main'}>
    {label && <p className="nav-group-label"><span>{label}</span></p>}
    <ul>{items.filter(({ needs }) => !needs || !account || account[needs]).map(({ href, label: text, Icon, badge }) => {
      const count = badge && account ? account[badge.count] : 0;
      return <li key={href}><Link href={href} className="nav-item" data-tip={text} aria-current={isWithin(pathname, href) ? 'page' : undefined} onClick={onNavigate}>
        <Icon size={18} strokeWidth={1.75} aria-hidden="true"/><span className="nav-text">{text}</span>
        {badge && count > 0 && <span className="nav-badge" data-tone={badge.count}><span aria-hidden="true">{count > 99 ? '99+' : count}</span><span className="sr-only">, {count} {count === 1 ? badge.one : badge.many}</span></span>}
      </Link></li>;
    })}</ul>
  </div>);
}

function AccountPanel({ account, signedIn, onNavigate }: { account: ShellAccount | null; signedIn: boolean; onNavigate?: () => void }) {
  const [switching, startSwitch] = useTransition();
  return <div className="account-panel">
    {account && account.workspaces.length > 1 && <div role="group" aria-label="Trocar de workspace" className="account-section">
      <p className="nav-group-label">Workspaces</p>
      {account.workspaces.map(({ id, name, active }) => <button type="button" key={id} className="nav-item" aria-pressed={active} disabled={switching} onClick={() => {
        if (!active) startSwitch(() => switchWorkspaceAction(id));
        onNavigate?.();
      }}>
        <span className="workspace-avatar" aria-hidden="true">{name.charAt(0)}</span><span className="nav-text">{name}</span>{active && <Check size={16} aria-hidden="true"/>}
      </button>)}
    </div>}
    <div className="account-section account-theme"><span>Aparência</span><ThemeToggle/></div>
    <div className="account-section">
      <InstallApp/>
      <Link href="/settings/privacy" className="nav-item" onClick={onNavigate}><ShieldCheck size={18} strokeWidth={1.75} aria-hidden="true"/><span className="nav-text">Privacidade</span></Link>
      {signedIn && <SignOutButton/>}
    </div>
    <p className="account-credit">Arcsync, uma criação NexuSync</p>
  </div>;
}

function PublicHeader({ signedIn }: { signedIn: boolean }) {
  return <header className="public-header">
    <a className="skip-link" href="#page-content">Pular para o conteúdo</a>
    <div className="brand-lockup"><Link href="/" aria-label="Arcsync, início"><BrandLogo/></Link><span className="brand-family">Uma criação<b>NexuSync</b></span></div>
    <div className="public-header-tools">{signedIn && <Link href="/" className="dashboard-link">Voltar ao painel</Link>}<ThemeToggle/></div>
  </header>;
}

function Workspace({ account, signedIn, pathname }: { account: ShellAccount | null; signedIn: boolean; pathname: string }) {
  const collapsed = useSyncExternalStore(subscribeSidebar, () => document.documentElement.dataset.sidebar === 'collapsed', () => false);
  const openModal = useSchedulerStore((state) => state.openModal);
  const closeModal = useSchedulerStore((state) => state.closeModal);
  const accountMenu = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const [tip, setTip] = useState<{ text: string; top: number } | null>(null);

  // Leaving a page by any route, including the back button, closes what was open over it.
  useEffect(() => () => closeModal(), [pathname, closeModal]);

  const closeSheet = () => sheet.current?.close();
  const closeAccountMenu = () => accountMenu.current?.hidePopover();
  const create = () => { closeSheet(); openModal(new Date()); };
  const showTip = (target: EventTarget) => {
    const item = (target as Element).closest<HTMLElement>('[data-tip]');
    if (!item) return setTip(null);
    const box = item.getBoundingClientRect();
    setTip({ text: item.dataset.tip!, top: box.top + box.height / 2 });
  };
  const canCreate = account ? account.canCreate : true;
  const canReview = account ? account.canReview : true;
  const waiting = account ? account.approvals : 0;
  const second = canReview ? groups[0].items[2] : groups[1].items[0];
  const tabs = [groups[0].items[0], groups[0].items[1], second];
  const tab = ({ href, label, Icon, badge }: NavItem) => <Link key={href} href={href} className="tab-item" aria-current={isWithin(pathname, href) ? 'page' : undefined}>
    <span className="tab-icon"><Icon size={21} strokeWidth={1.75} aria-hidden="true"/>{badge?.count === 'approvals' && waiting > 0 && <i className="tab-dot" aria-hidden="true"/>}</span>{label}
    {badge?.count === 'approvals' && waiting > 0 && <span className="sr-only">, {waiting} {waiting === 1 ? badge.one : badge.many}</span>}
  </Link>;

  return <>
    <a className="skip-link" href="#page-content">Pular para o conteúdo</a>
    <aside className="sidebar" aria-label="Menu do Arcsync" onMouseOver={(event) => showTip(event.target)} onMouseLeave={() => setTip(null)} onFocus={(event) => showTip(event.target)} onBlur={() => setTip(null)} onKeyDown={(event) => { if (event.key === 'Escape') setTip(null); }}>
      <div className="sidebar-brand">
        <Link href="/" aria-label="Arcsync, início" className="sidebar-logo"><BrandLogo/><BrandMark/></Link>
        <button type="button" className="icon-button" onClick={toggleSidebar} aria-expanded={!collapsed} aria-controls="sidebar-nav" aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'} data-tip="Expandir menu">{collapsed ? <PanelLeftOpen size={18} strokeWidth={1.75} aria-hidden="true"/> : <PanelLeftClose size={18} strokeWidth={1.75} aria-hidden="true"/>}</button>
      </div>
      {canCreate && <button type="button" className="sidebar-create" onClick={create} disabled={!account} data-tip="Nova publicação"><Plus size={18} aria-hidden="true"/><span className="nav-text">Nova publicação</span></button>}
      <nav id="sidebar-nav" aria-label="Navegação principal" className="custom-scrollbar" onScroll={() => setTip(null)}><NavItems account={account} pathname={pathname}/></nav>
      <button type="button" className="account-button" popoverTarget="account-menu" data-tip="Conta e workspace" aria-label={account ? `Conta e workspace: ${account.workspaceName}` : 'Conta e workspace'}>
        <span className="workspace-avatar" aria-hidden="true">{account?.workspaceName.charAt(0)}</span>
        <span className="nav-text account-identity"><b>{account?.workspaceName ?? 'Sua conta'}</b><small>{account?.email}</small></span>
        <ChevronsUpDown size={15} className="nav-text" aria-hidden="true"/>
      </button>
      {tip && <span className="nav-tip" style={{ top: tip.top }} aria-hidden="true">{tip.text}</span>}
    </aside>
    <div id="account-menu" popover="auto" ref={accountMenu} className="account-menu" role="group" aria-label="Conta e workspace"><AccountPanel account={account} signedIn={signedIn} onNavigate={closeAccountMenu}/></div>

    <header className="mobile-header"><Link href="/" aria-label="Arcsync, início"><BrandLogo/></Link>{account && <span>{account.workspaceName}</span>}</header>
    <nav className="tab-bar" aria-label="Navegação rápida">
      {tabs.slice(0, 2).map(tab)}
      {canCreate && <button type="button" className="tab-create" onClick={create} disabled={!account} aria-label="Nova publicação"><Plus size={24} aria-hidden="true"/></button>}
      {tab(tabs[2])}
      <button type="button" className="tab-item" aria-haspopup="dialog" onClick={() => sheet.current?.showModal()}><span className="tab-icon"><Menu size={21} strokeWidth={1.75} aria-hidden="true"/>{Boolean(account?.attention) && <i className="tab-dot" data-tone="attention" aria-hidden="true"/>}</span>Menu</button>
    </nav>
    <dialog ref={sheet} className="menu-sheet" aria-label="Menu" onClick={(event) => { if (event.target === event.currentTarget) closeSheet(); }}>
      <div className="menu-sheet-body">
        <div className="menu-sheet-head"><span className="account-identity"><b>{account?.workspaceName ?? 'Menu'}</b><small>{account?.email}</small></span><button type="button" className="icon-button" onClick={closeSheet} aria-label="Fechar menu"><X size={20} aria-hidden="true"/></button></div>
        <nav aria-label="Todas as páginas"><NavItems account={account} pathname={pathname} onNavigate={closeSheet}/></nav>
        <AccountPanel account={account} signedIn={signedIn} onNavigate={closeSheet}/>
      </div>
    </dialog>
    {account?.canCreate && <CreatePostModal/>}
  </>;
}

export default function AppShell({ account, signedIn = false }: { account: ShellAccount | null; signedIn?: boolean }) {
  const pathname = usePathname();
  return PUBLIC_PATHS.some((path) => isWithin(pathname, path))
    ? <PublicHeader signedIn={signedIn}/>
    : <Workspace account={account} signedIn={signedIn} pathname={pathname}/>;
}
