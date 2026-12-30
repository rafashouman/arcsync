import { formatIssue } from '@/src/libs/postFormats';
import { getPublishingIssue } from '@/src/libs/postValidation';
import { zonedDateTimeToIso } from '@/src/libs/timeZones';
import { serialToDateTime, type SheetCell } from '@/src/libs/xlsxReader';
import { SOCIAL_PLATFORMS, type PostDestination, type SchedulePostInput, type SocialPlatform } from '@/src/types/post';

export type ImportFormat = 'feed' | 'carousel' | 'reel' | 'story';
export interface ImportFile { id: string; name: string; type: string; size: number }
export interface ImportAccount { id: string; name: string; platform: SocialPlatform; isDefault?: boolean }
/** A cell that could not be used. Filling that field on screen settles it. */
export interface ImportNote { field: 'file' | 'date' | 'time' | 'platforms' | 'format'; text: string }
export interface SheetEntry {
  row: number;
  files: string[];
  date: string | null;
  time: string | null;
  platforms: SocialPlatform[];
  format: ImportFormat | null;
  caption: string;
  youtubeTitle: string;
  notes: ImportNote[];
}
export interface ImportRow {
  key: string;
  fileIds: string[];
  date: string;
  time: string;
  platforms: SocialPlatform[];
  format: ImportFormat | null;
  caption: string;
  youtubeTitle: string;
  /** The caption is only the file name in words, so nobody has written it yet. */
  captionFromName: boolean;
  /** Set when numbered files can be joined into, or split out of, one carousel. */
  groupKey?: string;
  notes: ImportNote[];
}

export const MAX_FILES_PER_POST = 10;
export const MAX_POST_BYTES = 95 * 1024 * 1024;
const PLATFORM_LABELS: Record<SocialPlatform, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube' };
const PLATFORM_ALIASES: Record<string, SocialPlatform> = {
  ig: 'instagram', insta: 'instagram', instagram: 'instagram',
  fb: 'facebook', face: 'facebook', facebook: 'facebook',
  tt: 'tiktok', tiktok: 'tiktok', 'tik tok': 'tiktok',
  yt: 'youtube', youtube: 'youtube', shorts: 'youtube',
};
const FORMAT_ALIASES: Record<string, ImportFormat> = {
  feed: 'feed', reel: 'reel', reels: 'reel', story: 'story', stories: 'story', carrossel: 'carousel', carousel: 'carousel',
};
// Spreadsheet cells name a format on purpose; in a file name these are everyday words.
const SHEET_FORMAT_ALIASES: Record<string, ImportFormat | null> = { ...FORMAT_ALIASES, post: 'feed', foto: 'feed', imagem: 'feed', video: null, shorts: null };
const MEDIA_TYPES: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
};
// PNG and WEBP become JPG on upload, so they are checked as what will be stored.
const STORED_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'jpg', 'image/webp': 'jpg', 'image/gif': 'gif',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm',
};
const HEADERS: Record<string, string> = {
  arquivo: 'file', arquivos: 'file', 'nome do arquivo': 'file', midia: 'file', midias: 'file', file: 'file',
  data: 'date', dia: 'date', date: 'date',
  hora: 'time', horario: 'time', time: 'time',
  rede: 'platforms', redes: 'platforms', 'redes sociais': 'platforms', 'rede social': 'platforms', plataforma: 'platforms', plataformas: 'platforms', canal: 'platforms', canais: 'platforms',
  formato: 'format', tipo: 'format',
  legenda: 'caption', texto: 'caption', descricao: 'caption', caption: 'caption',
  hashtags: 'hashtags', hashtag: 'hashtags',
  titulo: 'title', 'titulo youtube': 'title', 'titulo do youtube': 'title',
};

function normalize(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[_\s]+/g, ' ').trim();
}

/** Browsers leave the type empty for some extensions, .mov on Windows included. */
export function mediaTypeOf(name: string, type: string) {
  if (STORED_EXTENSIONS[type]) return type;
  return MEDIA_TYPES[name.split('.').pop()?.toLowerCase() ?? ''] ?? type;
}

function calendarDate(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day));
  return year >= 2000 && year < 2100 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date.toISOString().slice(0, 10)
    : null;
}

export function parseDateText(value: string, today: string): string | null {
  const text = value.trim();
  let match = /^(\d{4})([-./]?)(\d{1,2})\2(\d{1,2})$/.exec(text);
  if (match && (match[2] || text.length === 8)) {
    const date = calendarDate(Number(match[1]), Number(match[3]), Number(match[4]));
    if (date) return date;
  }
  match = /^(\d{1,2})([-./]?)(\d{1,2})\2(\d{4}|\d{2})$/.exec(text);
  if (match && (match[2] || text.length === 8)) {
    return calendarDate(Number(match[4]) + (match[4].length === 2 ? 2000 : 0), Number(match[3]), Number(match[1]));
  }
  match = /^(\d{1,2})[-./](\d{1,2})$/.exec(text);
  if (!match) return null;
  const year = Number(today.slice(0, 4));
  const date = calendarDate(year, Number(match[2]), Number(match[1]));
  // Without a year, a day that has already gone by means next year's.
  return date && date < today ? calendarDate(year + 1, Number(match[2]), Number(match[1])) : date;
}

export function parseTimeText(value: string, allowCompact = false): string | null {
  const text = value.trim().toLowerCase();
  const match = /^(\d{1,2})\s*(?:[:.h]\s*(\d{2})|h(?:s|rs)?)(?::\d{2})?\s*(?:h|hs|hrs|m|min)?$/.exec(text)
    ?? (allowCompact ? /^(\d{1,2})(\d{2})$/.exec(text) : null);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  return hour < 24 && minute < 60 ? `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}` : null;
}

function parsePlatforms(value: string): { platforms: SocialPlatform[]; unknown: string[] } {
  const names = value.split(/[+,;&/|\n]|\s+e\s+/i).map(normalize).filter(Boolean)
    // "ig tt" separates with spaces, while "tik tok" is a single name.
    .flatMap((name) => PLATFORM_ALIASES[name] || !name.split(' ').every((word) => PLATFORM_ALIASES[word]) ? [name] : name.split(' '));
  if (names.length === 1 && ['todas', 'todos', 'all'].includes(names[0])) return { platforms: [...SOCIAL_PLATFORMS], unknown: [] };
  return {
    platforms: [...new Set(names.flatMap((name) => PLATFORM_ALIASES[name] ?? []))],
    unknown: names.filter((name) => !PLATFORM_ALIASES[name]),
  };
}

export function parseFileName(name: string, today: string) {
  const full = name.replace(/\.[^.]+$/, '');
  const empty = { base: full, order: null, date: null, time: null, platforms: [] as SocialPlatform[], format: null, theme: '' };
  // Cameras and messengers stamp when a file was made, not when it should go out.
  if (/^(img|vid|pxl|mvimg|dscn?|dji|gopr|whatsapp|screenshot|captura|screen)([\s_-]|\d)/i.test(full) || /^\d{8}_\d{6}/.test(full)) return empty;
  const numbered = /^(.+)_(\d{1,2})$/.exec(full);
  const base = numbered ? numbered[1] : full;
  let date: string | null = null;
  let time: string | null = null;
  let format: ImportFormat | null = null;
  let platforms: SocialPlatform[] = [];
  let afterDate = false;
  const theme: string[] = [];
  for (const token of base.split(/[_\s]+/).filter(Boolean)) {
    const wasAfterDate = afterDate;
    afterDate = false;
    // Without a year, only a clear "15-01" is a date; "24-7" is probably a slogan.
    const ambiguous = /^\d{1,2}[-.]\d{1,2}$/.test(token) && token.length < 5;
    const parsedDate: string | null = date || ambiguous ? null : parseDateText(token, today);
    if (parsedDate) { date = parsedDate; afterDate = true; continue; }
    // Four loose digits may be a year, so they count as a time only after the date.
    const parsedTime: string | null = time ? null : parseTimeText(token, wasAfterDate && token.length === 4);
    if (parsedTime) { time = parsedTime; continue; }
    const networks = parsePlatforms(token);
    if (!platforms.length && networks.platforms.length && !networks.unknown.length) { platforms = networks.platforms; continue; }
    const parsedFormat = FORMAT_ALIASES[normalize(token)];
    if (!format && parsedFormat) { format = parsedFormat; continue; }
    theme.push(token);
  }
  const words = theme.join(' ').replace(/-+/g, ' ').trim();
  return { base, order: numbered ? Number(numbered[2]) : null, date, time, platforms, format, theme: words && words[0].toLocaleUpperCase('pt-BR') + words.slice(1) };
}

function cellText(cell: SheetCell | undefined) {
  if (cell === undefined) return '';
  if (typeof cell === 'object') return [cell.date, cell.time].filter(Boolean).join(' ');
  return String(cell).trim();
}

export function readSheetEntries(rows: SheetCell[][], today: string): { entries: SheetEntry[]; ignoredColumns: string[] } {
  const headerIndex = rows.slice(0, 10).findIndex((row) => new Set(row.flatMap((cell) => HEADERS[normalize(cellText(cell))] ?? [])).size >= 2);
  if (headerIndex < 0) throw new Error('Não encontrei os títulos das colunas. Use, por exemplo: arquivo, data, hora, redes, formato, legenda.');
  const header = rows[headerIndex].map(cellText);
  const columns = new Map<string, number>();
  const ignoredColumns: string[] = [];
  header.forEach((title, index) => {
    const field = HEADERS[normalize(title)];
    if (field && !columns.has(field)) columns.set(field, index);
    else if (title) ignoredColumns.push(title);
  });

  const entries: SheetEntry[] = [];
  rows.slice(headerIndex + 1).forEach((cells, offset) => {
    const cell = (field: string) => { const index = columns.get(field); return index === undefined ? undefined : cells[index]; };
    const text = (field: string) => cellText(cell(field));
    if (![...columns.keys()].some((field) => text(field))) return;
    const notes: ImportNote[] = [];

    const dateCell = cell('date');
    const [dateText = '', ...dateRest] = text('date').split(/\s+(?:às?\s+)?/);
    // A date in a cell formatted as a plain number arrives as Excel's day count.
    const date = typeof dateCell === 'object' ? dateCell.date
      : typeof dateCell === 'number' && dateCell > 36_526 && dateCell < 73_050 ? serialToDateTime(dateCell).date
        : dateText ? parseDateText(dateText, today) : null;
    if (text('date') && !date) notes.push({ field: 'date', text: `Data "${text('date')}" não reconhecida.` });

    const timeCell = cell('time');
    let time: string | null = null;
    if (typeof timeCell === 'object') time = timeCell.time ?? '00:00';
    else if (typeof timeCell === 'number' && timeCell > 0 && timeCell < 1) {
      const minutes = Math.round(timeCell * 1440);
      time = parseTimeText(`${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`);
    } else if (text('time')) time = parseTimeText(text('time'), text('time').length > 2) ?? (/^\d{1,2}$/.test(text('time')) ? parseTimeText(`${text('time')}h`) : null);
    else if (typeof dateCell === 'object') time = dateCell.time;
    else if (dateRest.length) time = parseTimeText(dateRest.join(''));
    if (text('time') && !time) notes.push({ field: 'time', text: `Hora "${text('time')}" não reconhecida.` });

    const networks = parsePlatforms(text('platforms'));
    if (networks.unknown.length) notes.push({ field: 'platforms', text: `Rede não reconhecida: ${networks.unknown.join(', ')}.` });
    const formatText = normalize(text('format'));
    const format = SHEET_FORMAT_ALIASES[formatText] ?? null;
    if (formatText && !(formatText in SHEET_FORMAT_ALIASES)) notes.push({ field: 'format', text: `Formato "${text('format')}" não reconhecido.` });
    const hashtags = text('hashtags').split(/[\s,;]+/).filter(Boolean).map((tag) => tag.startsWith('#') ? tag : `#${tag}`).join(' ');
    entries.push({
      row: headerIndex + offset + 2,
      files: text('file').split(/[;|\n]/).map((name) => name.trim()).filter(Boolean),
      date, time, format, notes,
      platforms: networks.platforms,
      caption: [text('caption'), hashtags].filter(Boolean).join('\n\n'),
      youtubeTitle: text('title'),
    });
  });
  return { entries, ignoredColumns };
}

export function buildImportRows(
  files: ImportFile[],
  entries: SheetEntry[],
  options: { platforms: SocialPlatform[]; time: string; today: string; separated?: ReadonlySet<string> },
): ImportRow[] {
  const parsed = files.map((file) => ({ file, info: parseFileName(file.name, options.today) }));
  type Parsed = (typeof parsed)[number];
  const byOrder = (a: Parsed, b: Parsed) => (a.info.order ?? 0) - (b.info.order ?? 0) || a.file.name.localeCompare(b.file.name, 'pt-BR', { numeric: true });
  const used = new Set<string>();

  function find(name: string): Parsed[] {
    const wanted = normalize(name);
    const exact = parsed.filter(({ file }) => normalize(file.name) === wanted);
    if (exact.length) return exact.slice(0, 1);
    const withoutExtension = parsed.filter(({ file }) => normalize(file.name.replace(/\.[^.]+$/, '')) === wanted);
    if (withoutExtension.length) return withoutExtension.slice(0, 1);
    return parsed.filter(({ info }) => info.order !== null && normalize(info.base) === wanted).sort(byOrder);
  }

  function networksFor(explicit: SocialPlatform[], members: Parsed[], format: ImportFormat | null) {
    if (explicit.length) return explicit;
    // Default networks are a convenience, so skip the ones that would refuse this media.
    const singleVideo = members.length === 1 && mediaTypeOf(members[0].file.name, members[0].file.type).startsWith('video/');
    return options.platforms.filter((platform) => {
      if (platform === 'facebook') return members.length <= 1 && format !== 'story';
      return platform === 'instagram' || singleVideo;
    });
  }

  const rows: ImportRow[] = entries.map((entry) => {
    const notes = [...entry.notes];
    const members = [...new Set(entry.files.flatMap((name) => {
      const found = find(name);
      if (!found.length) notes.push({ field: 'file', text: `Arquivo "${name}" não está entre os enviados.` });
      return found;
    }))];
    members.forEach(({ file }) => used.add(file.id));
    const info = members[0]?.info;
    return {
      key: `sheet:${entry.row}`,
      fileIds: members.map(({ file }) => file.id),
      date: entry.date ?? info?.date ?? '',
      time: entry.time ?? info?.time ?? options.time,
      platforms: networksFor(entry.platforms.length ? entry.platforms : info?.platforms ?? [], members, entry.format ?? info?.format ?? null),
      format: entry.format ?? info?.format ?? null,
      caption: entry.caption || info?.theme || '',
      captionFromName: !entry.caption && Boolean(info?.theme),
      youtubeTitle: entry.youtubeTitle,
      notes,
    };
  });

  const groups = new Map<string, Parsed[]>();
  for (const item of parsed) {
    if (used.has(item.file.id)) continue;
    const groupKey = `group:${normalize(item.info.base)}`;
    const key = item.info.order === null || options.separated?.has(groupKey) ? `file:${item.file.id}` : groupKey;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  for (const [key, members] of groups) {
    members.sort(byOrder);
    const { info } = members[0];
    rows.push({
      key,
      fileIds: members.map(({ file }) => file.id),
      date: info.date ?? '',
      time: info.time ?? options.time,
      platforms: networksFor(info.platforms, members, info.format),
      format: info.format,
      caption: info.theme,
      captionFromName: Boolean(info.theme),
      groupKey: info.order === null ? undefined : `group:${normalize(info.base)}`,
      youtubeTitle: '',
      notes: [],
    });
  }
  return rows;
}

export function destinationFormat(platform: SocialPlatform, requested: ImportFormat | null, files: Pick<ImportFile, 'name' | 'type'>[]): PostDestination['format'] {
  const types = files.map((file) => mediaTypeOf(file.name, file.type));
  if (platform === 'facebook') return types.length === 1 && types[0].startsWith('video/') ? 'video' : 'feed';
  if (platform !== 'instagram') return 'video';
  if (requested && requested !== 'feed') return requested;
  // "Feed" is how people say "a normal post", whatever the media turns it into.
  if (types.length > 1) return 'carousel';
  return types[0]?.startsWith('video/') ? 'reel' : 'feed';
}

/** Problems that stop the media from being stored at all. */
export function importFileIssue(files: ImportFile[]): string | null {
  const unsupported = files.find((file) => !STORED_EXTENSIONS[mediaTypeOf(file.name, file.type)]);
  if (unsupported) return `"${unsupported.name}" tem um formato não suportado. Use JPG, PNG, WEBP, GIF, MP4, MOV ou WEBM.`;
  const empty = files.find((file) => file.size === 0);
  if (empty) return `"${empty.name}" está vazio.`;
  if (files.length > MAX_FILES_PER_POST) return `Cada publicação aceita até ${MAX_FILES_PER_POST} arquivos.`;
  if (files.reduce((total, file) => total + file.size, 0) > MAX_POST_BYTES) return 'Os arquivos de uma publicação podem somar até 95 MB.';
  return null;
}

/** Everything a person still has to settle before the row can be scheduled. */
export function schedulingIssues(
  row: ImportRow,
  files: ImportFile[],
  options: { timeZone: string; now: number; accountIds: Partial<Record<SocialPlatform, string>> },
): string[] {
  const issues = row.notes.map((note) => note.text);
  if (!row.date) issues.push('Escolha a data.');
  else {
    const iso = zonedDateTimeToIso(row.date, row.time, options.timeZone);
    if (!iso) issues.push('Data ou horário inválido neste fuso.');
    else if (Date.parse(iso) <= options.now) issues.push('A data e o horário já passaram.');
  }
  if (!row.platforms.length) issues.push('Escolha ao menos uma rede.');
  if (row.captionFromName) issues.push('A legenda veio do nome do arquivo. Revise o texto.');
  else if (!row.caption.trim() && row.format !== 'story') issues.push('Escreva a legenda.');
  const media = files.map((file, index) => `${index}.${STORED_EXTENSIONS[mediaTypeOf(file.name, file.type)] ?? 'desconhecido'}`);
  for (const platform of row.platforms) {
    const label = PLATFORM_LABELS[platform];
    const caption = destinationCaption(platform, row) ?? row.caption;
    const issue = getPublishingIssue(platform, caption, media) ?? formatIssue(platform, destinationFormat(platform, row.format, files), media);
    if (issue) issues.push(issue.includes(label) ? issue : `${label}: ${issue}`);
    if (!options.accountIds[platform]) issues.push(`Conecte uma conta do ${label}.`);
    if (platform === 'facebook' && row.format === 'story') issues.push('Facebook: Stories ainda não estão disponíveis. Remova a rede ou mude o formato.');
    if (platform === 'tiktok') issues.push('TikTok: abra o rascunho para escolher a privacidade e dar o consentimento.');
    if (platform === 'youtube') issues.push('YouTube: abra o rascunho para definir a visibilidade e o público.');
  }
  return issues;
}

function destinationCaption(platform: SocialPlatform, row: ImportRow) {
  return platform === 'youtube' && row.youtubeTitle ? `${row.youtubeTitle}\n${row.caption}`.trim() : undefined;
}

export function toPostInput(
  row: ImportRow,
  files: ImportFile[],
  mediaUrls: string[],
  options: { timeZone: string; accountIds: Partial<Record<SocialPlatform, string>>; schedule: boolean },
): SchedulePostInput {
  const date = row.date ? zonedDateTimeToIso(row.date, row.time, options.timeZone) : null;
  return {
    caption: row.caption,
    platforms: row.platforms,
    destinations: row.platforms.map((platform) => ({
      platform,
      accountId: options.accountIds[platform] ?? '',
      format: destinationFormat(platform, row.format, files),
      caption: destinationCaption(platform, row),
    })),
    scheduledFor: options.schedule ? date : null,
    suggestedFor: options.schedule ? null : date,
    timeZone: options.timeZone,
    mediaUrls,
  };
}
