// Minimal reader for the first worksheet of an .xlsx file. It covers what a
// content plan needs (text, numbers, dates and times) without a dependency.
export type SheetCell = string | number | { date: string | null; time: string | null };

const MAX_ENTRY_BYTES = 20 * 1024 * 1024;
const MAX_ROWS = 1000;
const MAX_COLUMNS = 100;
const INVALID = 'O arquivo não é uma planilha .xlsx válida.';

interface ZipEntry { method: number; compressedSize: number; offset: number }

function readZipDirectory(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  const limit = Math.max(0, end - 0xffff);
  while (end >= limit && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < limit) throw new Error(INVALID);
  const count = view.getUint16(end + 10, true);
  let position = view.getUint32(end + 16, true);
  const entries = new Map<string, ZipEntry>();
  const decoder = new TextDecoder();
  for (let index = 0; index < count; index++) {
    if (position + 46 > bytes.length || view.getUint32(position, true) !== 0x02014b50) throw new Error(INVALID);
    const nameLength = view.getUint16(position + 28, true);
    const name = decoder.decode(bytes.subarray(position + 46, position + 46 + nameLength));
    entries.set(name.replace(/^\//, ''), {
      method: view.getUint16(position + 10, true),
      compressedSize: view.getUint32(position + 20, true),
      offset: view.getUint32(position + 42, true),
    });
    position += 46 + nameLength + view.getUint16(position + 30, true) + view.getUint16(position + 32, true);
  }
  return { view, entries };
}

async function inflate(data: Uint8Array) {
  const stream = new Blob([data.slice()]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    // The compressed size says nothing about the real one, so stop while reading.
    if (total > MAX_ENTRY_BYTES) {
      await reader.cancel();
      throw new Error('A planilha é grande demais para importar.');
    }
    chunks.push(value);
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.length; }
  return output;
}

function decodeXml(value: string) {
  return value.replace(/&(?:#x([\da-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (match, hex, decimal, name) => {
    if (name) return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[String(name).toLowerCase()] ?? match;
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

function attribute(tag: string, name: string) {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag);
  return match ? decodeXml(match[1] ?? match[2]) : null;
}

function plainText(xml: string) {
  // Phonetic hints repeat the text in another script and are not cell content.
  const visible = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  return [...visible.matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((match) => decodeXml(match[1] ?? '')).join('');
}

function dateStyles(styles: string) {
  const custom = new Map<number, string>();
  for (const [tag] of styles.matchAll(/<numFmt\b[^>]*>/g)) {
    custom.set(Number(attribute(tag, 'numFmtId')), attribute(tag, 'formatCode') ?? '');
  }
  const cellFormats = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? '';
  return [...cellFormats.matchAll(/<xf\b[^>]*>/g)].map(([tag]) => {
    const id = Number(attribute(tag, 'numFmtId'));
    if ((id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 45 && id <= 47) || (id >= 50 && id <= 58)) return true;
    // Quoted literals, colours and escapes may contain letters that look like dates.
    const code = (custom.get(id) ?? '').replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '');
    return /[dmyhs]/i.test(code) && !/general/i.test(code);
  });
}

export function serialToDateTime(serial: number, date1904 = false): Exclude<SheetCell, string | number> {
  const minutes = Math.round(serial * 24 * 60);
  const days = Math.floor(minutes / 1440);
  const rest = minutes - days * 1440;
  const time = `${String(Math.floor(rest / 60)).padStart(2, '0')}:${String(rest % 60).padStart(2, '0')}`;
  if (days < 1) return { date: null, time };
  const date = new Date((date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30)) + days * 86_400_000);
  return { date: Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : null, time: rest ? time : null };
}

function columnIndex(reference: string) {
  let index = 0;
  for (const letter of /^[A-Z]+/i.exec(reference)?.[0].toUpperCase() ?? '') index = index * 26 + letter.charCodeAt(0) - 64;
  return index - 1;
}

export async function readXlsxRows(input: ArrayBuffer | Uint8Array): Promise<SheetCell[][]> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 22) throw new Error(INVALID);
  const { view, entries } = readZipDirectory(bytes);

  async function readText(name: string) {
    const entry = entries.get(name);
    if (!entry) return null;
    if (entry.offset + 30 > bytes.length || view.getUint32(entry.offset, true) !== 0x04034b50) throw new Error(INVALID);
    const start = entry.offset + 30 + view.getUint16(entry.offset + 26, true) + view.getUint16(entry.offset + 28, true);
    const data = bytes.subarray(start, start + entry.compressedSize);
    if (entry.method !== 0 && entry.method !== 8) throw new Error(INVALID);
    if (entry.method === 0 && data.length > MAX_ENTRY_BYTES) throw new Error('A planilha é grande demais para importar.');
    const text = new TextDecoder().decode(entry.method === 8 ? await inflate(data) : data);
    // Some generators prefix every element (<x:row>); drop it to read one shape.
    return text.replace(/<(\/?)[A-Za-z_][\w.-]*:(?=[A-Za-z])/g, '<$1');
  }

  const workbook = await readText('xl/workbook.xml');
  if (!workbook) throw new Error(INVALID);
  const relationId = /<sheet\b[^>]*>/.exec(workbook)?.[0].match(/\s(?:\w+:)?id\s*=\s*["']([^"']+)["']/)?.[1];
  const relations = (await readText('xl/_rels/workbook.xml.rels')) ?? '';
  const relation = [...relations.matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) => tag).find((tag) => attribute(tag, 'Id') === relationId);
  const target = (relation && attribute(relation, 'Target')) || 'worksheets/sheet1.xml';
  const sheet = await readText(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  if (!sheet) throw new Error(INVALID);
  const date1904 = /<workbookPr\b[^>]*\bdate1904\s*=\s*["'](?:1|true)["']/.test(workbook);
  const shared = [...((await readText('xl/sharedStrings.xml')) ?? '').matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((match) => plainText(match[1] ?? ''));
  const isDate = dateStyles((await readText('xl/styles.xml')) ?? '');

  const rows: SheetCell[][] = [];
  for (const rowMatch of sheet.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const rowIndex = Number(attribute(rowMatch[1], 'r') ?? rows.length + 1) - 1;
    if (!Number.isInteger(rowIndex) || rowIndex < rows.length) continue;
    const cells: SheetCell[] = [];
    for (const cellMatch of (rowMatch[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const reference = attribute(cellMatch[1], 'r');
      const column = reference ? columnIndex(reference) : cells.length;
      if (column < cells.length || column >= MAX_COLUMNS) continue;
      const type = attribute(cellMatch[1], 't') ?? 'n';
      const raw = decodeXml(/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cellMatch[2] ?? '')?.[1] ?? '');
      let value: SheetCell;
      if (type === 's') value = shared[Number(raw)] ?? '';
      else if (type === 'inlineStr') value = plainText(cellMatch[2] ?? '');
      else if (type === 'n' && raw !== '' && Number.isFinite(Number(raw))) {
        value = isDate[Number(attribute(cellMatch[1], 's') ?? 0)] ? serialToDateTime(Number(raw), date1904) : Number(raw);
      } else value = type === 'e' ? '' : raw;
      while (cells.length < column) cells.push('');
      cells.push(value);
    }
    if (!cells.some((cell) => cell !== '')) continue;
    if (rowIndex >= MAX_ROWS) throw new Error(`A planilha pode ter até ${MAX_ROWS} linhas.`);
    while (rows.length < rowIndex) rows.push([]);
    rows.push(cells);
  }
  return rows;
}

export function parseCsvRows(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, '');
  // Excel in Brazil saves CSV with semicolons; pick whichever the title row uses.
  const firstLine = source.split(/\r?\n/, 1)[0];
  const count = (separator: string) => firstLine.split(separator).length;
  const separator = [';', '\t', ','].reduce((best, candidate) => count(candidate) > count(best) ? candidate : best);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') { cell += '"'; index++; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === '') quoted = true;
    else if (char === separator) { row.push(cell); cell = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += char;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  if (rows.length > MAX_ROWS) throw new Error(`A planilha pode ter até ${MAX_ROWS} linhas.`);
  return rows;
}

export function decodeCsv(bytes: ArrayBuffer | Uint8Array) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  // Older Excel versions save accents as Windows-1252 instead of UTF-8.
  catch { return new TextDecoder('windows-1252').decode(bytes); }
}
