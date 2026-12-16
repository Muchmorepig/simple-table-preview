const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const XLSX = require('xlsx');
const { parse } = require('../src/parse');
const { selectRows } = require('../src/table');

function fixture() {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, {
    A1: { t: 's', v: 'start' }, GR5001: { t: 'n', v: 1 }, '!ref': 'A1:GR5001'
  }, 'wide');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ['gene', 'p'], ['Mp1', 0.03], ['Mp2', 0.01], ['Mp3', 0.7]
  ]), '差异基因');
  XLSX.utils.book_append_sheet(book, {}, 'empty');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx', bookSST: true });
}

function read(bytes, index, list = false) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, '../src/worker.js'), {
      workerData: { bytes, index, list, csv: false, language: 'en' },
      resourceLimits: { maxOldGenerationSizeMb: 256 }
    });
    const messages = [];
    worker.on('message', msg => messages.push(msg));
    worker.once('error', reject);
    worker.once('exit', code => code ? reject(new Error(String(code))) : resolve(messages));
  });
}

test('a full first sheet does not consume the next request’s budget', { timeout: 15000 }, async () => {
  const bytes = fixture();
  const [catalog, first] = await read(bytes, 0, true);
  assert.deepEqual(catalog, { names: ['wide', '差异基因', 'empty'] });
  assert.equal(first.data.sheets.length, 1);
  const wide = first.data.sheets[0];
  assert.equal(wide.columns * wide.rows.length, 1000000);
  assert.equal(wide.truncated, true);
  const [next] = await read(bytes, 1);
  assert.equal(next.data.sheets.length, 1);
  const sheet = next.data.sheets[0];
  assert.equal(sheet.name, '差异基因');
  assert.equal(sheet.truncated, false);
  assert.deepEqual(sheet.rows[2], ['Mp2', 0.01]);
  assert.deepEqual(selectRows(sheet.rows, true, ['', '<0.05'], { column: 1, direction: 1 }), [2, 1]);
  const [empty] = await read(bytes, 2);
  assert.deepEqual(empty.data.sheets[0].rows, []);
});

test('SheetJS materializes only the requested worksheet', t => {
  const bytes = fixture();
  const original = XLSX.read;
  const spy = t.mock.method(XLSX, 'read', original);
  parse(bytes, false, 'utf-8', undefined, 1);
  assert.deepEqual(Object.keys(spy.mock.calls[0].result.Sheets), ['差异基因']);
  assert.throws(() => parse(bytes, false, 'utf-8', undefined, 3), RangeError);
});
