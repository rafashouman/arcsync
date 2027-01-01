'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarCheck, CircleAlert, CircleCheck, FileSpreadsheet, FileUp, Film, HardDriveDownload, ImageIcon, ListPlus, LoaderCircle, Save, Sparkles, X } from 'lucide-react';
import { nextQueueSlotsAction } from '@/src/app/actions/automationActions';
import { createScheduledPost } from '@/src/app/actions/postActions';
import { uploadMediaFiles } from '@/src/app/actions/uploadActions';
import { platformDetails } from './CalendarBadges';
import {
  buildImportRows, importFileIssue, mediaTypeOf, readSheetEntries, schedulingIssues, toPostInput,
  type ImportAccount, type ImportFile, type ImportFormat, type ImportRow, type SheetEntry,
} from '@/src/libs/batchImport';
import { requestCaption } from '@/src/libs/captionClient';
import { downloadFromDrive, pickFromDrive, type DriveDocument } from '@/src/libs/driveImport';
import type { GooglePickerConfig } from '@/src/libs/googlePickerConfig';
import { COMMON_TIME_ZONES, getDateTimeInputValues, getDeviceTimeZone, zonedDateTimeToIso } from '@/src/libs/timeZones';
import { decodeCsv, parseCsvRows, readXlsxRows } from '@/src/libs/xlsxReader';
import { SOCIAL_PLATFORMS, type SocialPlatform } from '@/src/types/post';

type LocalFile = ImportFile & { file: File; previewUrl: string };
type RowState = { step: 'saving' | 'writing' | 'draft' | 'scheduled' } | { step: 'error'; message: string };
type Edit = Partial<Pick<ImportRow, 'date' | 'time' | 'platforms' | 'format' | 'caption' | 'captionFromName' | 'youtubeTitle'>> & { byAi?: boolean };

const MAX_BATCH_FILES = 200;
const PARALLEL_CAPTIONS = 3;
const MAX_SHEET_BYTES = 5 * 1024 * 1024;
const FORMAT_LABELS: Record<ImportFormat, string> = { feed: 'Feed', carousel: 'Carrossel', reel: 'Reel', story: 'Story' };
const TEMPLATE = [
  ['arquivo', 'data', 'hora', 'redes', 'formato', 'legenda', 'hashtags', 'título do YouTube'],
  ['promo-pizza.jpg', '15/01/2027', '18:30', 'Instagram, Facebook', 'feed', 'Hoje tem pizza em dobro.', 'pizza, promoção', ''],
  ['bastidores.mp4', '17/01/2027', '12:00', 'Instagram, YouTube', 'reel', 'Como a massa é feita.', 'bastidores', 'Como fazemos a nossa massa'],
];
const FIELD = 'w-full rounded-lg border border-line bg-background px-2.5 py-2 text-xs text-foreground disabled:opacity-60';

function downloadTemplate() {
  const csv = '\uFEFF' + TEMPLATE.map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'modelo-arcsync.csv';
  link.click();
  URL.revokeObjectURL(url);
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

export default function BatchImporter({ accounts, accountsError, needsApproval, drive }: { accounts: ImportAccount[]; accountsError: string; needsApproval: boolean; drive: GooglePickerConfig | null }) {
  const [files, setFiles] = useState<LocalFile[]>([]);
  const [sheet, setSheet] = useState<{ name: string; entries: SheetEntry[]; ignoredColumns: string[] } | null>(null);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [separated, setSeparated] = useState<ReadonlySet<string>>(new Set());
  const [states, setStates] = useState<Record<string, RowState>>({});
  const [platforms, setPlatforms] = useState<SocialPlatform[]>(() => {
    // TikTok and YouTube always need a manual step, so they start switched off.
    const connected = (['instagram', 'facebook'] as const).filter((platform) => accounts.some((account) => account.platform === platform));
    return connected.length ? connected : ['instagram'];
  });
  const [chosenAccounts, setChosenAccounts] = useState<Partial<Record<SocialPlatform, string>>>({});
  const [time, setTime] = useState('12:00');
  const [timeZone, setTimeZone] = useState(getDeviceTimeZone);
  const [now, setNow] = useState(() => Date.now());
  const [notice, setNotice] = useState({ text: '', automation: false });
  const say = (text: string, automation = false) => setNotice({ text, automation });
  const [isReading, setIsReading] = useState(false);
  const [isPlanning, setIsPlanning] = useState(false);
  const [progress, setProgress] = useState<{ action: 'Salvando' | 'Escrevendo a legenda' | 'Baixando do Drive'; done: number; total: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isOpeningDrive, setIsOpeningDrive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);
  const previews = useRef(new Set<string>());
  const uploaded = useRef(new Map<string, string[]>());
  const stopRequested = useRef(false);
  const driveAttempt = useRef<AbortController>(null);
  const receiveFromDrive = useRef<(documents: DriveDocument[], signal: AbortSignal) => Promise<void>>(null);

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30_000);
    const urls = previews.current;
    return () => { clearInterval(interval); driveAttempt.current?.abort(); urls.forEach((url) => URL.revokeObjectURL(url)); urls.clear(); };
  }, []);

  const isBusy = progress !== null;
  const isDownloading = progress?.action === 'Baixando do Drive';
  useEffect(() => {
    if (!isBusy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isBusy]);

  const accountIds = useMemo(() => Object.fromEntries(SOCIAL_PLATFORMS.flatMap((platform) => {
    const options = accounts.filter((account) => account.platform === platform);
    const account = options.find(({ id }) => id === chosenAccounts[platform]) ?? options.find(({ isDefault }) => isDefault) ?? options[0];
    return account ? [[platform, account.id]] : [];
  })) as Partial<Record<SocialPlatform, string>>, [accounts, chosenAccounts]);

  const today = getDateTimeInputValues(new Date(now), timeZone).date;
  const rows = useMemo(() => buildImportRows(files, sheet?.entries ?? [], { platforms, time, today, separated })
    .filter((row) => !removed.has(row.key))
    .map((row) => {
      const members = row.fileIds.flatMap((id) => files.find((file) => file.id === id) ?? []);
      const change = edits[row.key];
      const edited: ImportRow = { ...row, ...change, notes: row.notes.filter(({ field }) => !change || !(field in change)) };
      return {
        // A carousel that gains a photo after being saved is a different post.
        id: `${row.key}|${row.fileIds.join(',')}`,
        row: edited,
        byAi: Boolean(change?.byAi),
        members,
        blocked: importFileIssue(members) ?? (!members.length && !edited.caption.trim() && !edited.platforms.length ? 'Linha sem arquivo e sem legenda.' : null),
        issues: schedulingIssues(edited, members, { timeZone, now, accountIds }),
      };
    }), [files, sheet, platforms, time, today, separated, removed, edits, timeZone, now, accountIds]);
  type Item = (typeof rows)[number];

  const isSaved = (item: Item) => ['draft', 'scheduled'].includes(states[item.id]?.step ?? '');
  const open = rows.filter((item) => !isSaved(item));
  const undated = open.filter((item) => !item.blocked && !item.row.date);
  const uncaptioned = open.filter((item) => !item.blocked && (item.row.captionFromName || !item.row.caption.trim()) && item.row.format !== 'story');
  const ready = open.filter((item) => !item.blocked && !item.issues.length);
  const savable = open.filter((item) => !item.blocked);
  const drafted = Object.values(states).filter(({ step }) => step === 'draft').length;
  const scheduled = Object.values(states).filter(({ step }) => step === 'scheduled').length;

  async function addFiles(list: FileList | null) {
    if (!list?.length || isBusy || isReading) return;
    say('');
    await takeFiles([...list], []);
  }

  async function takeFiles(incoming: File[], messages: string[]) {
    const sheets = incoming.filter((file) => /\.(xlsx|csv)$/i.test(file.name));
    const media = incoming.filter((file) => !/\.(xlsx|xls|csv)$/i.test(file.name));

    const known = new Set(files.map(({ file }) => `${file.name}|${file.size}|${file.lastModified}`));
    const fresh = media.filter((file) => !known.has(`${file.name}|${file.size}|${file.lastModified}`));
    const accepted = fresh.slice(0, Math.max(0, MAX_BATCH_FILES - files.length));
    if (fresh.length > accepted.length) messages.push(`Cada importação aceita até ${MAX_BATCH_FILES} arquivos. ${fresh.length - accepted.length} ficaram de fora.`);
    if (accepted.length) {
      const added = accepted.map((file) => {
        const previewUrl = URL.createObjectURL(file);
        previews.current.add(previewUrl);
        return { id: String(nextId.current++), name: file.name, type: file.type, size: file.size, file, previewUrl };
      });
      setFiles((current) => [...current, ...added]);
    }

    if (incoming.some((file) => /\.xls$/i.test(file.name))) messages.push('Salve a planilha .xls como .xlsx ou .csv e envie de novo.');
    if (sheets.length > 1) messages.push(`Só uma planilha por importação. Usei "${sheets[0].name}".`);
    if (sheets[0] && drafted + scheduled > 0) {
      messages.push('Já há publicações salvas nesta importação. Clique em "Nova importação" para usar outra planilha.');
    } else if (sheets[0]) {
      setIsReading(true);
      try {
        if (sheets[0].size > MAX_SHEET_BYTES) throw new Error('A planilha pode ter até 5 MB.');
        const bytes = await sheets[0].arrayBuffer();
        const cells = /\.csv$/i.test(sheets[0].name) ? parseCsvRows(decodeCsv(bytes)) : await readXlsxRows(bytes);
        const read = readSheetEntries(cells, today);
        if (!read.entries.length) throw new Error('A planilha não tem linhas preenchidas.');
        const forget = <T,>(current: Record<string, T>) => Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith('sheet:')));
        // Row numbers mean something else in a new spreadsheet.
        setEdits(forget);
        setStates(forget);
        setRemoved((current) => new Set([...current].filter((key) => !key.startsWith('sheet:'))));
        setSheet({ name: sheets[0].name, ...read });
      } catch (error) {
        messages.push(error instanceof Error ? error.message : 'Não foi possível ler a planilha.');
      } finally {
        setIsReading(false);
      }
    }
    say(messages.join(' '));
  }

  async function openDrive() {
    if (!drive) return;
    // Clicking again starts over, in case the Google window got lost behind another one.
    driveAttempt.current?.abort();
    const attempt = new AbortController();
    driveAttempt.current = attempt;
    say('');
    setIsOpeningDrive(true);
    try {
      const documents = await pickFromDrive(drive, MAX_BATCH_FILES + 1, attempt.signal);
      if (documents) await receiveFromDrive.current?.(documents, attempt.signal);
    } catch (error) {
      if (!attempt.signal.aborted) say(error instanceof Error ? error.message : 'Não foi possível abrir o Google Drive.');
    } finally {
      if (driveAttempt.current === attempt) setIsOpeningDrive(false);
    }
  }

  // Choosing files can take minutes, so the import continues with the list as it is by then.
  useEffect(() => {
    receiveFromDrive.current = async (documents, signal) => {
      if (isBusy || isReading) return say('Espere a tarefa atual terminar e escolha os arquivos do Drive de novo.');
      const total = documents.length;
      setProgress({ action: 'Baixando do Drive', done: 0, total });
      const { files: received, messages } = await downloadFromDrive(documents, signal, (done) => setProgress({ action: 'Baixando do Drive', done, total }));
      setProgress(null);
      await takeFiles(received, messages);
    };
  });

  function edit({ id, row: { key } }: Item, change: Edit) {
    setEdits((current) => ({ ...current, [key]: { ...current[key], ...change } }));
    setStates((current) => current[id]?.step === 'error' ? Object.fromEntries(Object.entries(current).filter(([name]) => name !== id)) : current);
  }

  function toggle<T>(list: T[], value: T) {
    return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
  }

  function reset() {
    previews.current.forEach((url) => URL.revokeObjectURL(url));
    previews.current.clear();
    uploaded.current.clear();
    setFiles([]); setSheet(null); setEdits({}); setRemoved(new Set()); setSeparated(new Set()); setStates({}); say('');
  }

  async function saveRow({ row, members }: Item, schedule: boolean): Promise<RowState> {
    try {
      // A retry after a failed save must not upload the same files again.
      const cacheKey = row.fileIds.join(',');
      let urls = members.length ? uploaded.current.get(cacheKey) : [];
      if (!urls) {
        const data = new FormData();
        for (const { file } of members) data.append('files', new File([file], file.name, { type: mediaTypeOf(file.name, file.type) }));
        const result = await uploadMediaFiles(data);
        if (!result.success || !result.urls) return { step: 'error', message: result.error ?? 'Não foi possível enviar os arquivos.' };
        urls = result.urls;
        uploaded.current.set(cacheKey, urls);
      }
      const saved = await createScheduledPost(toPostInput(row, members, urls, { timeZone, accountIds, schedule }), !schedule);
      return saved.success ? { step: schedule ? 'scheduled' : 'draft' } : { step: 'error', message: saved.error };
    } catch {
      return { step: 'error', message: 'A conexão caiu durante o envio. Confira no calendário se a publicação já foi criada antes de tentar de novo.' };
    }
  }

  async function saveAll(items: Item[], schedule: boolean) {
    if (isBusy || !items.length) return;
    stopRequested.current = false;
    say('');
    setProgress({ action: 'Salvando', done: 0, total: items.length });
    let failures = 0;
    for (const [index, item] of items.entries()) {
      if (stopRequested.current) break;
      setStates((current) => ({ ...current, [item.id]: { step: 'saving' } }));
      const state = await saveRow(item, schedule);
      if (state.step === 'error') failures++;
      setStates((current) => ({ ...current, [item.id]: state }));
      setProgress({ action: 'Salvando', done: index + 1, total: items.length });
    }
    setProgress(null);
    if (failures) say(`${plural(failures, 'publicação não foi salva', 'publicações não foram salvas')}. O motivo está em cada linha.`);
  }

  async function fillFromQueue() {
    if (isBusy || isPlanning) return;
    say('');
    setIsPlanning(true);
    try {
      const alsoTaken = open.flatMap(({ row }) => (row.date && zonedDateTimeToIso(row.date, row.time, timeZone)) || []);
      const result = await nextQueueSlotsAction(undated.length, alsoTaken);
      if (!result.success) return say(result.error, true);
      result.slots.forEach((iso, index) => edit(undated[index], getDateTimeInputValues(iso, timeZone)));
      if (result.slots.length < undated.length) say(`A fila só tinha ${plural(result.slots.length, 'horário livre', 'horários livres')} nos próximos 12 meses.`, true);
    } catch {
      say('Não foi possível consultar a fila. Confira a conexão e tente de novo.');
    } finally {
      setIsPlanning(false);
    }
  }

  async function writeCaptions(items: Item[]) {
    if (isBusy || !items.length) return;
    stopRequested.current = false;
    say('');
    const total = items.length;
    setProgress({ action: 'Escrevendo a legenda', done: 0, total });
    const waiting = [...items];
    let done = 0;
    let halted = false;
    const work = async () => {
      for (let item = waiting.shift(); item && !stopRequested.current && !halted; item = waiting.shift()) {
        const { id, row, members } = item;
        setStates((current) => ({ ...current, [id]: { step: 'writing' } }));
        const result = await requestCaption({
          platforms: row.platforms,
          format: row.format ?? undefined,
          theme: (row.captionFromName ? row.caption : row.youtubeTitle).slice(0, 300),
          text: row.captionFromName ? '' : row.caption,
        }, members.map((file) => ({ url: file.previewUrl, isVideo: mediaTypeOf(file.name, file.type).startsWith('video/') })));
        if (result.success) {
          edit(item, { caption: result.caption, captionFromName: false, byAi: true, ...(row.youtubeTitle ? {} : { youtubeTitle: result.youtubeTitle }) });
          setStates((current) => Object.fromEntries(Object.entries(current).filter(([name]) => name !== id)));
        } else {
          setStates((current) => ({ ...current, [id]: { step: 'error', message: result.error } }));
          if (result.stop && !halted) {
            halted = true;
            say(result.error, true);
          }
        }
        setProgress({ action: 'Escrevendo a legenda', done: ++done, total });
      }
    };
    await Promise.all(Array.from({ length: PARALLEL_CAPTIONS }, work));
    setProgress(null);
  }

  const started = files.length > 0 || sheet !== null;
  const scheduleLabel = needsApproval ? 'Enviar para aprovação' : 'Aprovar e agendar';

  return <div className="space-y-5">
    <section className="dashboard-panel">
      <input ref={inputRef} type="file" multiple hidden accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm,.mov,.xlsx,.csv"
        onChange={(event) => { void addFiles(event.target.files); event.target.value = ''; }}/>
      <button type="button" disabled={isBusy || isReading} onClick={() => inputRef.current?.click()}
        onDragOver={(event) => { event.preventDefault(); setIsDragging(true); }} onDragLeave={() => setIsDragging(false)}
        onDrop={(event) => { event.preventDefault(); setIsDragging(false); void addFiles(event.dataTransfer.files); }}
        className={`flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-6 text-center transition disabled:opacity-60 ${started ? 'min-h-[96px]' : 'min-h-[200px]'} ${isDragging ? 'border-brand-400 bg-brand-400/10' : 'border-line bg-background hover:border-brand-400/50'}`}>
        {isReading ? <LoaderCircle size={24} className="animate-spin text-accent"/> : <FileUp size={24} className="text-accent"/>}
        <span className="text-sm font-semibold text-heading">{started ? 'Adicionar mais arquivos ou trocar a planilha' : 'Arraste fotos, vídeos e a planilha para cá'}</span>
        <span className="text-xs text-muted">JPG, PNG, WEBP, GIF, MP4, MOV, WEBM · planilha .xlsx ou .csv (opcional) · até 95 MB por publicação</span>
      </button>
      {drive && <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        <button type="button" disabled={isBusy || isReading} onClick={() => void openDrive()}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-[10px] border border-line px-4 text-[13px] font-semibold text-heading transition hover:bg-raised disabled:opacity-60">
          {isOpeningDrive ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true"/> : <HardDriveDownload size={16} aria-hidden="true"/>}
          {isDownloading ? `Baixando ${Math.min(progress.done + 1, progress.total)} de ${progress.total}…` : isOpeningDrive ? 'Abrindo o Google Drive…' : 'Importar do Drive'}</button>
        {isDownloading && !rows.length ? <button type="button" className="dashboard-link px-3" onClick={() => driveAttempt.current?.abort()}>Parar</button>
          : <span className="text-xs text-muted">O Arcsync só acessa os arquivos que você escolher.</span>}
      </div>}
      {sheet && <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted"><FileSpreadsheet size={15} className="text-accent" aria-hidden="true"/>
        <span className="break-all">{sheet.name} · {plural(sheet.entries.length, 'linha', 'linhas')}{sheet.ignoredColumns.length > 0 && ` · colunas não usadas: ${sheet.ignoredColumns.join(', ')}`}</span></p>}
      {accountsError && <p className="mt-3 text-xs text-warning">{accountsError}</p>}
      <details className="mt-4 text-sm">
        <summary className="dashboard-link">Como preencher tudo pelo nome do arquivo</summary>
        <div className="mt-2 space-y-2 text-xs leading-5 text-muted">
          <p><code className="break-all rounded bg-raised px-1.5 py-1 text-foreground">2027-01-15_1830_ig+fb_reel_promo-pizza.mp4</code></p>
          <p>Data, hora, redes (ig, fb, tt, yt), formato (feed, reel, story, carrossel) e tema, separados por _ ou espaço. Tudo é opcional.</p>
          <p>Termine com _1, _2, _3 para juntar as fotos em um carrossel: <code className="text-foreground">cardapio_1.jpg</code>, <code className="text-foreground">cardapio_2.jpg</code>.</p>
          <p>Com planilha, o que está nela vale mais que o nome do arquivo.</p>
        </div>
      </details>
      <button type="button" className="dashboard-link" onClick={downloadTemplate}><FileSpreadsheet size={15} aria-hidden="true"/>Baixar planilha modelo</button>
    </section>

    <p role="status" className={notice.text ? 'rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-sm text-warning' : 'sr-only'}>{notice.text}{notice.automation && <> <Link href="/settings/automation" target="_blank" className="font-semibold underline">Abrir Automação</Link></>}</p>

    {started && <section className="dashboard-panel" aria-labelledby="import-defaults">
      <h2 id="import-defaults" className="text-sm font-semibold">Quando o arquivo não diz</h2>
      <div className="mt-3 grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <fieldset disabled={isBusy}>
          <legend className="mb-1.5 text-xs text-muted">Publicar em</legend>
          <PlatformPicker value={platforms} onToggle={(platform) => setPlatforms(toggle(platforms, platform))}/>
        </fieldset>
        <label className="text-xs text-muted">Horário<input type="time" value={time} disabled={isBusy} onChange={(event) => event.target.value && setTime(event.target.value)} className={`${FIELD} mt-1.5`}/></label>
        <label className="text-xs text-muted">Fuso horário<select value={timeZone} disabled={isBusy} onChange={(event) => setTimeZone(event.target.value)} className={`${FIELD} mt-1.5`}>
          {[...new Set([timeZone, ...COMMON_TIME_ZONES])].map((zone) => <option key={zone}>{zone}</option>)}
        </select></label>
        {SOCIAL_PLATFORMS.map((platform) => ({ platform, options: accounts.filter((account) => account.platform === platform) })).filter(({ options }) => options.length > 1).map(({ platform, options }) =>
          <label key={platform} className="text-xs text-muted">Conta do {platformDetails[platform].label}<select value={accountIds[platform]} disabled={isBusy} onChange={(event) => setChosenAccounts((current) => ({ ...current, [platform]: event.target.value }))} className={`${FIELD} mt-1.5`}>
            {options.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </select></label>)}
      </div>
    </section>}

    {rows.length > 0 && <section aria-labelledby="import-review" className="flex flex-col">
      <div className="sticky bottom-[var(--tab-bar)] z-10 order-last mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-4 md:bottom-auto md:top-3 md:order-none md:mb-3 md:mt-0">
        <div>
          <h2 id="import-review" className="text-sm font-semibold">{plural(rows.length, 'publicação', 'publicações')}</h2>
          <p className="mt-0.5 text-xs text-muted" aria-live="polite">{progress ? `${progress.action} ${Math.min(progress.done + 1, progress.total)} de ${progress.total}…`
            : [`${plural(ready.length, 'pronta', 'prontas')}`, `${plural(open.length - ready.length, 'para revisar', 'para revisar')}`, scheduled && `${plural(scheduled, needsApproval ? 'enviada' : 'agendada', needsApproval ? 'enviadas' : 'agendadas')}`, drafted && `${plural(drafted, 'rascunho salvo', 'rascunhos salvos')}`].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isBusy ? <button type="button" className="dashboard-link px-3" onClick={() => { stopRequested.current = true; if (progress.action === 'Baixando do Drive') driveAttempt.current?.abort(); }}>{progress.action === 'Salvando' ? 'Parar depois desta' : 'Parar'}</button> : <>
            {drafted + scheduled > 0 && <><Link href="/calendar" className="dashboard-link px-3">Ver no calendário</Link><button type="button" className={open.length ? 'dashboard-link px-3' : 'button-primary'} onClick={reset}>Nova importação</button></>}
            {savable.length > 0 && <button type="button" className="inline-flex min-h-[44px] items-center gap-2 rounded-[10px] border border-line px-4 text-[13px] font-semibold text-heading transition hover:bg-raised" onClick={() => void saveAll(savable, false)}><Save size={15} aria-hidden="true"/>Salvar {savable.length} como rascunho</button>}
            {open.length > 0 && <button type="button" className="button-primary" disabled={!ready.length} onClick={() => void saveAll(ready, true)}><CalendarCheck size={16} aria-hidden="true"/>{scheduleLabel}{ready.length > 0 && ` (${ready.length})`}</button>}
          </>}
        </div>
      </div>

      {(undated.length > 0 || uncaptioned.length > 0) && <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1">
        {undated.length > 0 && <button type="button" className="dashboard-link disabled:opacity-60" disabled={isBusy || isPlanning} onClick={() => void fillFromQueue()}>
          {isPlanning ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true"/> : <ListPlus size={15} aria-hidden="true"/>}Preencher {plural(undated.length, 'data', 'datas')} com a fila</button>}
        {uncaptioned.length > 0 && <button type="button" className="dashboard-link disabled:opacity-60" disabled={isBusy} onClick={() => void writeCaptions(uncaptioned)}>
          <Sparkles size={15} aria-hidden="true"/>Escrever {plural(uncaptioned.length, 'legenda', 'legendas')} com IA</button>}
      </div>}

      <ul className="space-y-3">{rows.map((item) => <ReviewRow key={item.row.key} item={item} state={states[item.id]} disabled={isBusy || isSaved(item)} needsApproval={needsApproval}
        isSeparated={Boolean(item.row.groupKey && separated.has(item.row.groupKey))}
        onEdit={(change) => edit(item, change)}
        onWrite={() => void writeCaptions([item])}
        onToggleGroup={() => item.row.groupKey && setSeparated((current) => new Set(toggle([...current], item.row.groupKey!)))}
        onRemove={() => setRemoved((current) => new Set(current).add(item.row.key))}/>)}</ul>
    </section>}
  </div>;
}

function PlatformPicker({ value, onToggle, compact }: { value: SocialPlatform[]; onToggle: (platform: SocialPlatform) => void; compact?: boolean }) {
  return <div className="flex flex-wrap gap-2">{SOCIAL_PLATFORMS.map((platform) => {
    const { label, icon: Icon } = platformDetails[platform];
    const active = value.includes(platform);
    return <button key={platform} type="button" aria-pressed={active} aria-label={compact ? label : undefined} title={compact ? label : undefined} onClick={() => onToggle(platform)}
      className={`inline-flex min-h-[36px] items-center gap-2 rounded-lg border px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${active ? 'border-brand-400 bg-brand-400/15 text-heading' : 'border-line text-muted hover:text-heading'}`}>
      <Icon size={15}/>{!compact && label}</button>;
  })}</div>;
}

function ReviewRow({ item: { row, byAi, members, blocked, issues }, state, disabled, needsApproval, isSeparated, onEdit, onWrite, onToggleGroup, onRemove }: {
  item: { row: ImportRow; byAi: boolean; members: LocalFile[]; blocked: string | null; issues: string[] };
  state?: RowState;
  disabled: boolean;
  needsApproval: boolean;
  isSeparated: boolean;
  onEdit: (change: Edit) => void;
  onWrite: () => void;
  onToggleGroup: () => void;
  onRemove: () => void;
}) {
  const cover = members[0];
  const isVideo = cover && mediaTypeOf(cover.name, cover.type).startsWith('video/');
  const name = cover?.name ?? 'Sem arquivo';
  const saved = state?.step === 'draft' || state?.step === 'scheduled';
  return <li className={`rounded-2xl border bg-surface p-4 ${blocked || state?.step === 'error' ? 'border-rose-400/40' : saved ? 'border-emerald-400/40' : 'border-line'}`}>
    <fieldset disabled={disabled} className="grid min-w-0 gap-4 md:grid-cols-[88px_minmax(0,1fr)_250px]">
      <legend className="sr-only">{name}</legend>
      <div className="relative grid h-[88px] w-[88px] place-items-center overflow-hidden rounded-xl bg-raised text-muted">
        {!cover ? <ImageIcon size={22} aria-hidden="true"/> : isVideo ? <><video src={cover.previewUrl} muted playsInline preload="metadata" className="h-full w-full object-cover" aria-hidden="true"/><span className="absolute bottom-1 left-1 rounded bg-black/75 p-1 text-white"><Film size={12} aria-hidden="true"/></span></>
          /* eslint-disable-next-line @next/next/no-img-element */
          : <img src={cover.previewUrl} alt="" loading="lazy" className="h-full w-full object-cover"/>}
        {members.length > 1 && <span className="absolute right-1 top-1 rounded bg-black/75 px-1.5 py-0.5 text-[11px] font-semibold text-white">{members.length}</span>}
      </div>
      <div className="min-w-0">
        <div className="mb-1.5 flex items-start justify-between gap-2">
          <p className="break-all text-xs text-muted">{name}{members.length > 1 && ` e mais ${members.length - 1}`}</p>
          {row.groupKey && (members.length > 1 || isSeparated) && <button type="button" className="shrink-0 text-xs text-accent hover:underline" onClick={onToggleGroup}>{isSeparated ? 'Juntar em carrossel' : 'Separar'}</button>}
        </div>
        <textarea aria-label={`Legenda de ${name}`} rows={3} maxLength={5000} value={row.caption} placeholder="Legenda" onChange={(event) => onEdit({ caption: event.target.value, captionFromName: false, byAi: false })} className={`${FIELD} resize-y text-sm`}/>
        {!saved && !blocked && <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <button type="button" className="inline-flex items-center gap-1.5 py-1 text-accent hover:underline" onClick={onWrite}><Sparkles size={13} aria-hidden="true"/>{row.caption.trim() && !row.captionFromName ? 'Melhorar com IA' : 'Escrever com IA'}</button>
          {row.captionFromName && <button type="button" className="py-1 text-accent hover:underline" onClick={() => onEdit({ captionFromName: false })}>Usar este texto como legenda</button>}
          {byAi && <span className="text-muted">Escrita pela IA. Confira antes de agendar.</span>}
        </div>}
        {row.platforms.includes('youtube') && row.youtubeTitle && <p className="mt-1 break-words text-xs text-muted">Título no YouTube: {row.youtubeTitle}</p>}
      </div>
      <div className="min-w-0 space-y-2">
        <div className="grid grid-cols-[1.4fr_1fr] gap-2">
          <input type="date" aria-label={`Data de ${name}`} value={row.date} onChange={(event) => onEdit({ date: event.target.value })} className={FIELD}/>
          <input type="time" aria-label={`Horário de ${name}`} value={row.time} onChange={(event) => event.target.value && onEdit({ time: event.target.value })} className={FIELD}/>
        </div>
        <PlatformPicker compact value={row.platforms} onToggle={(platform) => onEdit({ platforms: row.platforms.includes(platform) ? row.platforms.filter((item) => item !== platform) : [...row.platforms, platform] })}/>
        {row.platforms.includes('instagram') && <select aria-label={`Formato no Instagram de ${name}`} value={row.format ?? ''} onChange={(event) => onEdit({ format: (event.target.value || null) as ImportFormat | null })} className={FIELD}>
          <option value="">Formato automático</option>
          {Object.entries(FORMAT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>}
      </div>
    </fieldset>
    <div className="mt-3 flex items-start justify-between gap-3 border-t border-line pt-3 text-xs">
      <div className="min-w-0" role={state ? 'status' : undefined}>
        {state?.step === 'saving' || state?.step === 'writing' ? <p className="flex items-center gap-2 text-accent"><LoaderCircle size={14} className="animate-spin" aria-hidden="true"/>{state.step === 'saving' ? 'Enviando…' : 'Escrevendo a legenda…'}</p>
          : saved ? <p className="flex items-center gap-2 text-positive"><CircleCheck size={14} aria-hidden="true"/>{state.step === 'draft' ? 'Rascunho salvo' : needsApproval ? 'Enviada para aprovação' : 'Agendada'}</p>
            : state?.step === 'error' ? <p className="flex gap-2 text-negative"><CircleAlert size={14} className="mt-px shrink-0" aria-hidden="true"/>{state.message}</p>
              : blocked ? <p className="flex gap-2 text-negative"><CircleAlert size={14} className="mt-px shrink-0" aria-hidden="true"/>{blocked}</p>
                : issues.length ? <ul className="space-y-1 text-warning">{issues.map((issue) => <li key={issue} className="flex gap-2"><CircleAlert size={14} className="mt-px shrink-0" aria-hidden="true"/>{issue}</li>)}</ul>
                  : <p className="flex items-center gap-2 text-positive"><CircleCheck size={14} aria-hidden="true"/>Pronta</p>}
      </div>
      {!saved && <button type="button" disabled={disabled} aria-label={`Tirar ${name} da importação`} title="Tirar da importação" onClick={onRemove} className="shrink-0 rounded-md p-1.5 text-muted transition hover:bg-raised hover:text-heading disabled:opacity-50"><X size={15}/></button>}
    </div>
  </li>;
}
