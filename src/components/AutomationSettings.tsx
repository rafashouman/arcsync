'use client';

import { useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { CalendarClock, KeyRound, LoaderCircle, PenLine, Plus, Sparkles, Trash2, Unplug } from 'lucide-react';
import {
  connectAnthropicAction, disconnectAiAction, saveCaptionGuideAction, savePostingQueueAction, updateAiModelAction,
} from '@/src/app/actions/automationActions';
import type { AiConnectionSummary } from '@/src/data/automation';
import { AI_MODELS, AI_PROVIDER_LABELS } from '@/src/libs/aiModels';
import { MAX_CAPTION_GUIDE } from '@/src/libs/captionPrompt';
import { MAX_POSTING_SLOTS, type PostingQueue, type PostingSlot } from '@/src/libs/postingQueue';
import { COMMON_TIME_ZONES, getDeviceTimeZone } from '@/src/libs/timeZones';

type Message = { tone: 'success' | 'error'; text: string };
const FIELD = 'rounded-lg border border-line bg-background px-3 py-2 text-sm text-foreground disabled:opacity-60';
const DAYS = [['Seg', 'segunda'], ['Ter', 'terça'], ['Qua', 'quarta'], ['Qui', 'quinta'], ['Sex', 'sexta'], ['Sáb', 'sábado'], ['Dom', 'domingo']];
const KEY_PAGES = { openrouter: 'https://openrouter.ai/settings/keys', anthropic: 'https://platform.claude.com/settings/keys' };
const STATUS: Record<string, Message> = {
  connected: { tone: 'success', text: 'Conta conectada. Os botões de IA já funcionam no editor e na importação.' },
  cancelled: { tone: 'error', text: 'A conexão foi cancelada no OpenRouter.' },
  expired: { tone: 'error', text: 'A conexão demorou demais ou começou em outra janela. Tente de novo.' },
  permission: { tone: 'error', text: 'Só o proprietário e os administradores podem conectar a IA.' },
  configuration: { tone: 'error', text: 'O servidor ainda não tem a chave de criptografia configurada.' },
  error: { tone: 'error', text: 'Não foi possível conectar ao OpenRouter agora. Tente de novo.' },
};

function useSaver(initial: Message | null = null) {
  const [message, setMessage] = useState<Message | null>(initial);
  const [isPending, startTransition] = useTransition();
  function save(action: () => Promise<{ success: true } | { success: false; error: string }>, done: string, after?: () => void) {
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await action();
        setMessage(result.success ? { tone: 'success', text: done } : { tone: 'error', text: result.error });
        if (result.success) after?.();
      } catch {
        setMessage({ tone: 'error', text: 'A conexão falhou. Tente de novo.' });
      }
    });
  }
  return { message, isPending, save };
}

function Card({ id, Icon, title, description, message, children }: { id: string; Icon: typeof Sparkles; title: string; description: string; message: Message | null; children: ReactNode }) {
  return <section className="dashboard-panel" aria-labelledby={id}>
    <div className="flex items-start gap-3">
      <span className="dashboard-icon"><Icon size={18} aria-hidden="true"/></span>
      <div><h2 id={id} className="text-base font-semibold">{title}</h2><p className="mt-1 text-sm leading-6 text-muted">{description}</p></div>
    </div>
    <div className="mt-5">{children}</div>
    <p role="status" className={`mt-4 text-sm empty:hidden ${message?.tone === 'error' ? 'text-negative' : 'text-positive'}`}>{message?.text}</p>
  </section>;
}

export default function AutomationSettings({ queue, captionGuide, ai, canManage, status }: {
  queue: PostingQueue | null; captionGuide: string; ai: AiConnectionSummary | null; canManage: boolean; status?: string;
}) {
  return <div className="space-y-5">
    {!canManage && <p className="dashboard-muted text-sm">Só o proprietário e os administradores do workspace podem mudar estas opções.</p>}
    <QueueCard queue={queue} canManage={canManage}/>
    <AiCard key={ai?.provider ?? 'none'} ai={ai} canManage={canManage} initial={status && Boolean(ai) === (status === 'connected') ? STATUS[status] ?? null : null}/>
    <GuideCard captionGuide={captionGuide} canManage={canManage}/>
  </div>;
}

function QueueCard({ queue, canManage }: { queue: PostingQueue | null; canManage: boolean }) {
  const [slots, setSlots] = useState<PostingSlot[]>(queue?.slots ?? []);
  const [timeZone, setTimeZone] = useState(() => queue?.timeZone ?? getDeviceTimeZone());
  const { message, isPending, save } = useSaver();
  const change = (index: number, slot: PostingSlot) => setSlots(slots.map((item, position) => position === index ? slot : item));

  return <Card id="queue-title" Icon={CalendarClock} title="Fila de horários" message={message}
    description="Defina os dias e horários em que você costuma publicar. No editor e na importação, cada post pega o próximo horário livre.">
    <fieldset disabled={!canManage || isPending} className="min-w-0 space-y-4">
      <legend className="sr-only">Horários da fila</legend>
      {!slots.length && <p className="text-sm text-muted">Nenhum horário ainda.</p>}
      <ul className="space-y-3">{slots.map((slot, index) => <li key={index} className="flex flex-wrap items-center gap-2 rounded-xl border border-line p-3">
        <input type="time" aria-label={`Hora ${index + 1}`} value={slot.time} onChange={(event) => event.target.value && change(index, { ...slot, time: event.target.value })} className={FIELD}/>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Dias do horário ${slot.time}`}>{DAYS.map(([short, name], position) => {
          const day = (position + 1) % 7;
          const active = slot.days.includes(day);
          return <button key={day} type="button" aria-pressed={active} aria-label={name} onClick={() => change(index, { ...slot, days: active ? slot.days.filter((item) => item !== day) : [...slot.days, day] })}
            className={`min-h-[38px] min-w-[44px] rounded-lg border px-2 text-xs font-medium transition disabled:opacity-60 ${active ? 'border-brand-400 bg-brand-400/15 text-heading' : 'border-line text-muted hover:text-heading'}`}>{short}</button>;
        })}</div>
        <button type="button" aria-label={`Remover o horário ${slot.time}`} title="Remover" onClick={() => setSlots(slots.filter((_, position) => position !== index))} className="ml-auto rounded-md p-2 text-muted transition hover:bg-raised hover:text-heading disabled:opacity-50"><Trash2 size={16}/></button>
      </li>)}</ul>
      <button type="button" className="dashboard-link disabled:opacity-60" disabled={slots.length >= MAX_POSTING_SLOTS} onClick={() => setSlots([...slots, { time: slots.length ? '12:00' : '18:00', days: [1, 3, 5] }])}><Plus size={15} aria-hidden="true"/>Adicionar horário</button>
      <div className="flex flex-wrap items-end justify-between gap-3 border-t border-line pt-4">
        <label className="text-xs text-muted">Fuso horário<select value={timeZone} onChange={(event) => setTimeZone(event.target.value)} className={`${FIELD} mt-1.5 block`}>
          {[...new Set([timeZone, ...COMMON_TIME_ZONES])].map((zone) => <option key={zone}>{zone}</option>)}
        </select></label>
        <button type="button" className="button-primary" onClick={() => save(() => savePostingQueueAction({ timeZone, slots }), 'Fila salva. Os posts já agendados não mudam.')}>{isPending && <LoaderCircle size={16} className="animate-spin" aria-hidden="true"/>}Salvar fila</button>
      </div>
    </fieldset>
  </Card>;
}

function AiCard({ ai, canManage, initial }: { ai: AiConnectionSummary | null; canManage: boolean; initial: Message | null }) {
  const [key, setKey] = useState('');
  const [model, setModel] = useState(ai?.model ?? '');
  const { message, isPending, save } = useSaver(initial);
  function connect(event: FormEvent) {
    event.preventDefault();
    save(() => connectAnthropicAction(key), 'Conta conectada.', () => setKey(''));
  }

  return <Card id="ai-title" Icon={Sparkles} title="Sua conta de IA" message={message}
    description="A IA olha a foto ou o vídeo e escreve a legenda. O uso é cobrado na conta que você conectar aqui, direto pelo provedor.">
    {ai ? <fieldset disabled={!canManage || isPending} className="min-w-0 space-y-4">
      <legend className="sr-only">Conta conectada</legend>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"><strong className="text-heading">{AI_PROVIDER_LABELS[ai.provider]}</strong><span className="text-muted">chave terminada em {ai.keyHint}</span></p>
      <label className="block text-xs text-muted">Modelo<select value={model} onChange={(event) => { const next = event.target.value; setModel(next); save(() => updateAiModelAction(next), 'Modelo salvo.'); }} className={`${FIELD} mt-1.5 block w-full max-w-md`}>
        {AI_MODELS[ai.provider].map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <button type="button" className="dashboard-link disabled:opacity-60" onClick={() => save(disconnectAiAction, 'Conta desconectada.')}><Unplug size={15} aria-hidden="true"/>Desconectar</button>
        <a className="dashboard-link" href={KEY_PAGES[ai.provider]} target="_blank" rel="noreferrer">Ver gastos e revogar a chave no site</a>
      </div>
    </fieldset> : canManage ? <div className="space-y-5">
      <div>
        {/* A plain link: the route starts a sign-in, so it must never be prefetched. */}
        <a href="/api/ai/openrouter/connect" className="button-primary">Conectar com OpenRouter</a>
        <p className="mt-2 text-xs leading-5 text-muted">Sem copiar chave. Uma conta só dá acesso a Claude, GPT e Gemini, e você define o limite de gasto antes de autorizar.</p>
      </div>
      <details>
        <summary className="dashboard-link">Já tenho uma chave da Anthropic</summary>
        <form onSubmit={connect} className="mt-3 flex flex-wrap items-end gap-3">
          <label className="min-w-0 flex-1 basis-64 text-xs text-muted">Chave de API<input type="password" autoComplete="off" spellCheck={false} required value={key} onChange={(event) => setKey(event.target.value)} placeholder="sk-ant-…" className={`${FIELD} mt-1.5 w-full`}/></label>
          <button className="button-primary" disabled={isPending}>{isPending ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true"/> : <KeyRound size={16} aria-hidden="true"/>}Conectar</button>
        </form>
        <p className="mt-2 text-xs leading-5 text-muted">Crie a chave em <a className="underline" href={KEY_PAGES.anthropic} target="_blank" rel="noreferrer">platform.claude.com</a>. O login do claude.ai ou do ChatGPT não funciona aqui: é preciso ter créditos de API.</p>
      </details>
    </div> : <p className="text-sm text-muted">Nenhuma conta conectada.</p>}
  </Card>;
}

function GuideCard({ captionGuide, canManage }: { captionGuide: string; canManage: boolean }) {
  const [guide, setGuide] = useState(captionGuide);
  const { message, isPending, save } = useSaver();
  return <Card id="guide-title" Icon={PenLine} title="Instruções da marca" message={message}
    description="Entram em toda legenda escrita pela IA. Conte quem é a marca, como ela fala e o que nunca pode aparecer.">
    <fieldset disabled={!canManage || isPending} className="min-w-0">
      <legend className="sr-only">Instruções da marca</legend>
      <textarea aria-labelledby="guide-title" rows={6} maxLength={MAX_CAPTION_GUIDE} value={guide} onChange={(event) => setGuide(event.target.value)} className={`${FIELD} w-full resize-y leading-6`}
        placeholder={'Exemplo: pizzaria de bairro em Campinas, tom próximo e bem-humorado. Termine com "Peça pelo WhatsApp do perfil". Use sempre #PizzaDoZe. Nunca cite preço.'}/>
      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="text-xs text-muted">{guide.length}/{MAX_CAPTION_GUIDE}</span>
        <button type="button" className="button-primary" onClick={() => save(() => saveCaptionGuideAction(guide), 'Instruções salvas.')}>{isPending && <LoaderCircle size={16} className="animate-spin" aria-hidden="true"/>}Salvar instruções</button>
      </div>
    </fieldset>
  </Card>;
}
