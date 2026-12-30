import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildImportRows, destinationFormat, importFileIssue, parseDateText, parseFileName, parseTimeText,
  readSheetEntries, schedulingIssues, toPostInput,
} from '../src/libs/batchImport.ts';
import { validatePostInput } from '../src/libs/postValidation.ts';

const today = '2026-12-30';
const options = { platforms: ['instagram'], time: '12:00', today };
const file = (name, type = '', size = 100) => ({ id: name, name, type, size });
const zone = 'America/Sao_Paulo';
const accountIds = { instagram: '1'.repeat(24), facebook: '2'.repeat(24), tiktok: '3'.repeat(24), youtube: '4'.repeat(24) };
const context = { timeZone: zone, now: Date.parse('2026-12-30T12:00:00Z'), accountIds };

test('reads the documented file name', () => {
  assert.deepEqual(parseFileName('2027-01-15_1830_ig+tt_reel_promo-pizza.mp4', today), {
    base: '2027-01-15_1830_ig+tt_reel_promo-pizza', order: null, date: '2027-01-15', time: '18:30',
    platforms: ['instagram', 'tiktok'], format: 'reel', theme: 'Promo pizza',
  });
});

test('reads Brazilian dates and leaves everyday words in the theme', () => {
  const info = parseFileName('15-01-2027 18h30 bastidores da cozinha.jpg', today);
  assert.equal(info.date, '2027-01-15');
  assert.equal(info.time, '18:30');
  assert.equal(info.theme, 'Bastidores da cozinha');
  assert.equal(parseFileName('post de natal.jpg', today).theme, 'Post de natal');
  assert.equal(parseFileName('aberto 24-7.jpg', today).date, null);
  assert.equal(parseFileName('retrospectiva 2026.jpg', today).time, null);
});

test('does not take a camera timestamp for a publishing date', () => {
  for (const name of ['IMG_20261120_183000.jpg', 'VID-20261120-WA0001.mp4', 'PXL_20261120_183000123.jpg', '20261120_183000.jpg', 'WhatsApp Image 2026-11-20 at 18.30.00.jpeg', 'IMG_1234.jpg']) {
    const info = parseFileName(name, today);
    assert.deepEqual([info.date, info.time, info.theme, info.order], [null, null, '', null], name);
  }
});

test('reads dates and times the way people type them', () => {
  assert.equal(parseDateText('15/01/2027', today), '2027-01-15');
  assert.equal(parseDateText('15/1/27', today), '2027-01-15');
  assert.equal(parseDateText('31/12', today), '2026-12-31');
  assert.equal(parseDateText('15/01', today), '2027-01-15');
  assert.equal(parseDateText('31/02/2027', today), null);
  assert.equal(parseTimeText('18h'), '18:00');
  assert.equal(parseTimeText('9:05'), '09:05');
  assert.equal(parseTimeText('18:30:00'), '18:30');
  assert.equal(parseTimeText('25:00'), null);
  assert.equal(parseTimeText('1830'), null);
});

test('joins numbered files into one carousel, in number order', () => {
  const files = [file('promo_10.jpg'), file('promo_2.jpg'), file('promo_1.jpg'), file('outra.jpg')];
  const rows = buildImportRows(files, [], options);
  assert.deepEqual(rows.map((row) => row.fileIds), [['promo_1.jpg', 'promo_2.jpg', 'promo_10.jpg'], ['outra.jpg']]);
  assert.equal(destinationFormat('instagram', null, files.slice(0, 3)), 'carousel');
  const separated = buildImportRows(files, [], { ...options, separated: new Set([rows[0].groupKey]) });
  assert.equal(separated.length, 4);
});

test('the spreadsheet wins over the file name, which fills the gaps', () => {
  const { entries, ignoredColumns } = readSheetEntries([
    ['Plano de janeiro'],
    ['Arquivo', 'Data', 'Hora', 'Redes', 'Formato', 'Legenda', 'Hashtags', 'Responsável'],
    ['2027-01-15_1830_ig_promo.mp4', '20/01/2027', '', 'Instagram e Facebook', 'Reels', 'Olá', 'pizza, #promo', 'Ana'],
    [],
    ['nao-existe.jpg', { date: '2027-01-21', time: null }, { date: null, time: '09:00' }, 'orkut', '', 'Oi', '', ''],
  ], today);
  assert.deepEqual(ignoredColumns, ['Responsável']);
  const [first, second, third] = buildImportRows([file('2027-01-15_1830_ig_promo.mp4'), file('solta.jpg')], entries, options);
  assert.deepEqual([first.date, first.time, first.platforms, first.format, first.caption, first.captionFromName],
    ['2027-01-20', '18:30', ['instagram', 'facebook'], 'reel', 'Olá\n\n#pizza #promo', false]);
  assert.deepEqual(second.notes.map((note) => note.text), ['Rede não reconhecida: orkut.', 'Arquivo "nao-existe.jpg" não está entre os enviados.']);
  assert.deepEqual([second.date, second.time], ['2027-01-21', '09:00']);
  assert.deepEqual(third.fileIds, ['solta.jpg']);
});

test('a spreadsheet row finds files without extension and whole carousels', () => {
  const { entries } = readSheetEntries([['arquivo', 'legenda'], ['promo', 'A'], ['x.jpg; y.jpg', 'B']], today);
  const rows = buildImportRows(['promo_1.jpg', 'promo_2.jpg', 'x.jpg', 'y.jpg'].map((name) => file(name)), entries, options);
  assert.deepEqual(rows.map((row) => row.fileIds), [['promo_1.jpg', 'promo_2.jpg'], ['x.jpg', 'y.jpg']]);
});

test('explains a spreadsheet without column titles', () => {
  assert.throws(() => readSheetEntries([['foto.jpg', '15/01/2027']], today), /títulos das colunas/);
});

test('only complete rows can be scheduled', () => {
  const [row] = buildImportRows([file('2027-01-15_1830_ig_promo.png')], [], options);
  assert.deepEqual(schedulingIssues(row, [file('promo.png')], context), ['A legenda veio do nome do arquivo. Revise o texto.']);
  const ready = { ...row, caption: 'Promoção de hoje', captionFromName: false };
  assert.deepEqual(schedulingIssues(ready, [file('promo.png')], context), []);
  assert.match(schedulingIssues({ ...ready, date: '2026-12-01' }, [file('promo.png')], context).join(), /já passaram/);
  assert.match(schedulingIssues({ ...ready, date: '' }, [file('promo.png')], context).join(), /Escolha a data/);
  assert.match(schedulingIssues({ ...ready, platforms: ['tiktok'] }, [file('v.mp4')], context).join(), /consentimento/);
  assert.match(schedulingIssues(ready, [file('promo.png')], { ...context, accountIds: {} }).join(), /Conecte uma conta do Instagram/);
  assert.match(schedulingIssues({ ...ready, format: 'reel' }, [file('promo.png')], context).join(), /Reel exige/);
});

test('blocks files the upload would refuse', () => {
  assert.equal(importFileIssue([file('a.mov')]), null);
  assert.match(importFileIssue([file('a.psd')]), /não suportado/);
  assert.match(importFileIssue([file('a.mp4', 'video/mp4', 96 * 1024 * 1024)]), /95 MB/);
  assert.match(importFileIssue(Array.from({ length: 11 }, (_, index) => file(`${index}.jpg`))), /10 arquivos/);
});

test('drafts keep the suggested date and scheduled posts get the real one', () => {
  const owner = 'a'.repeat(64);
  const media = [`/api/media/${owner}/123e4567-e89b-42d3-a456-426614174000.jpg`];
  const files = [file('promo.jpg')];
  const row = { ...buildImportRows([file('2027-01-15_1830_ig_promo.jpg')], [], options)[0], caption: 'Oi', captionFromName: false };
  const draft = validatePostInput(toPostInput(row, files, media, { timeZone: zone, accountIds: {}, schedule: false }), owner, true, context.now);
  assert.equal(typeof draft, 'object', String(draft));
  assert.deepEqual([draft.scheduledFor, draft.suggestedFor], [null, '2027-01-15T21:30:00.000Z']);
  const scheduled = validatePostInput(toPostInput(row, files, media, { timeZone: zone, accountIds, schedule: true }), owner, false, context.now);
  assert.equal(typeof scheduled, 'object', String(scheduled));
  assert.deepEqual([scheduled.scheduledFor, scheduled.suggestedFor], ['2027-01-15T21:30:00.000Z', null]);
  assert.equal(validatePostInput({ ...toPostInput(row, files, media, { timeZone: zone, accountIds, schedule: false }), suggestedFor: 'amanhã' }, owner, true), 'A data sugerida do rascunho é inválida.');
});
