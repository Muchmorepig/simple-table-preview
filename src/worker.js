const { parentPort, workerData } = require('node:worker_threads');
const { parse } = require('./parse');
const { createTranslator } = require('./i18n');
const t = createTranslator(workerData.language);
try {
  const { bytes, csv, encoding, separator, index = 0 } = workerData;
  if (!csv && workerData.list) {
    const { SheetNames } = require('xlsx').read(bytes, { type: 'buffer', bookSheets: true });
    parentPort.postMessage({ names: SheetNames });
    if (!SheetNames.length) return;
  }
  parentPort.postMessage({ data: parse(bytes, csv, encoding, separator, csv ? undefined : index) });
} catch (error) {
  parentPort.postMessage({ error: t('Cannot read the file: {error}. For CSV/TSV, try a different encoding. For XLSX, check that the file is not encrypted or damaged.', { error: error.message }) });
}
