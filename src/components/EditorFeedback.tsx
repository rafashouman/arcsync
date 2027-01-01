'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { AlertCircle, Check, LoaderCircle } from 'lucide-react';
import { FacebookIcon, InstagramIcon, TikTokIcon, YoutubeIcon } from '@/src/components/icons/SocialIcons';
import { platformNames, type IssueField, type PostIssue } from '@/src/libs/postIssues';
import type { AutosaveStatus } from '@/src/components/useDraftAutosave';
import type { SocialPlatform } from '@/src/types/post';

const icons = { instagram: InstagramIcon, facebook: FacebookIcon, tiktok: TikTokIcon, youtube: YoutubeIcon };

/** What is wrong with one field, network by network. `target` narrows it to one control. */
export function FieldIssues({ id, issues, field, platform, target }: { id?: string; issues: PostIssue[]; field: IssueField; platform?: SocialPlatform; target?: string }) {
  const own = issues.filter((issue) => issue.field === field && (!platform || issue.platform === platform) && issue.target === target);
  if (!own.length) return null;
  return <ul id={id} className="studio-issues">
    {own.map((issue) => {
      const Icon = issue.platform ? icons[issue.platform] : AlertCircle;
      return <li key={`${issue.platform}:${issue.message}`}><Icon size={14} aria-hidden="true"/><span>{issue.platform && !issue.message.includes(platformNames[issue.platform]) && `${platformNames[issue.platform]}: `}{issue.message}</span></li>;
    })}
  </ul>;
}

export function SaveStatus({ status, autosaves, pending, unsaved }: { status: AutosaveStatus; autosaves: boolean; pending: boolean; unsaved: boolean }) {
  let content: ReactNode = null;
  if (!autosaves) content = unsaved ? 'Alterações ainda não salvas' : null;
  else if (status.state === 'error') content = <span className="text-negative">{status.message}</span>;
  else if (status.state === 'saving' || pending) content = <><LoaderCircle size={13} className="animate-spin" aria-hidden="true"/> Salvando…</>;
  else if (status.state === 'saved') content = <><Check size={13} className="text-positive" aria-hidden="true"/> Rascunho salvo às {status.at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</>;
  else content = 'O rascunho é salvo sozinho';
  return <p role="status" className="studio-save-status">{content}</p>;
}

/** A question inside the editor; the focus starts on the first button. */
export function EditorConfirm({ title, children, actions }: { title: string; children: ReactNode; actions: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    const previous = document.activeElement;
    box.current?.querySelector('button')?.focus();
    return () => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  return <div className="studio-confirm">
    <div ref={box} role="alertdialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={`${id}-text`}>
      <h3 id={`${id}-title`}>{title}</h3>
      <div id={`${id}-text`} className="studio-confirm-text">{children}</div>
      <div className="studio-confirm-actions">{actions}</div>
    </div>
  </div>;
}
