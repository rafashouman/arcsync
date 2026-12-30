import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import test from 'node:test';
import xlsxReader from '../src/libs/xlsxReader.ts';

const { decodeCsv, parseCsvRows, readXlsxRows, serialToDateTime } = xlsxReader;

function zip(files) {
  const parts = [];
  const directory = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = Buffer.from(name);
    const data = deflateRawSync(Buffer.from(content));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    parts.push(local, nameBytes, data);
    directory.push(central, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, central, end]);
}

const workbook = {
  'xl/workbook.xml': '<workbook><sheets><sheet name="Plano" sheetId="1" r:id="rId7"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId7" Target="worksheets/plano.xml"/></Relationships>',
  'xl/styles.xml': '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="0&quot;dias&quot;"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="20"/><xf numFmtId="165"/></cellXfs></styleSheet>',
  'xl/sharedStrings.xml': '<sst><si><t>arquivo</t></si><si><r><t>Promo</t></r><r><t xml:space="preserve"> &amp; caf&#233;</t></r></si></sst>',
};

test('reads text, dates, times and gaps from the first worksheet', async () => {
  const rows = await readXlsxRows(zip({
    ...workbook,
    'xl/worksheets/plano.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>data</t></is></c></row>'
      + '<row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" s="1"><v>46402</v></c><c r="C3" s="2"><v>0.7708333333333334</v></c><c r="D3" s="3"><v>5</v></c><c r="E3" s="1"/></row></sheetData></worksheet>',
  }));
  assert.deepEqual(rows, [
    ['arquivo', '', 'data'],
    [],
    ['Promo & café', { date: '2027-01-15', time: null }, { date: null, time: '18:30' }, 5, ''],
  ]);
});

test('reads elements that carry a namespace prefix', async () => {
  const rows = await readXlsxRows(zip({
    ...workbook,
    'xl/worksheets/plano.xml': '<x:worksheet><x:sheetData><x:row r="1"><x:c r="A1"><x:v>7</x:v></x:c></x:row></x:sheetData></x:worksheet>',
  }));
  assert.deepEqual(rows, [[7]]);
});

test('rejects files that are not spreadsheets and ones that expand too much', async () => {
  await assert.rejects(readXlsxRows(Buffer.from('arquivo;data\nfoto.jpg;15/01/2027')), /não é uma planilha/);
  await assert.rejects(readXlsxRows(zip({ 'word/document.xml': '<w/>' })), /não é uma planilha/);
  await assert.rejects(readXlsxRows(zip({ ...workbook, 'xl/worksheets/plano.xml': ' '.repeat(21 * 1024 * 1024) })), /grande demais/);
  await assert.rejects(readXlsxRows(zip({ ...workbook, 'xl/worksheets/plano.xml': '<row r="900000"><c r="A900000"><v>1</v></c></row>' })), /até 1000 linhas/);
});

test('converts Excel day counts, including the 1904 calendar', () => {
  assert.deepEqual(serialToDateTime(46402.5), { date: '2027-01-15', time: '12:00' });
  assert.deepEqual(serialToDateTime(44940, true), { date: '2027-01-15', time: null });
});

test('reads CSV from Excel and Google Sheets', () => {
  assert.deepEqual(parseCsvRows('\uFEFFarquivo;legenda\r\na.jpg;"Oi; ""tudo"" bem?\nSim"\r\n'), [['arquivo', 'legenda'], ['a.jpg', 'Oi; "tudo" bem?\nSim']]);
  assert.deepEqual(parseCsvRows('arquivo,legenda\na.jpg,Oi'), [['arquivo', 'legenda'], ['a.jpg', 'Oi']]);
  assert.equal(decodeCsv(Buffer.from('promoção', 'latin1')), 'promoção');
  assert.equal(decodeCsv(Buffer.from('promoção')), 'promoção');
});
