// Optional Linux microbenchmark. Run from repository root with node test/bench-sheets.js.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Worker } = require('node:worker_threads');
const [mode, file] = process.argv.slice(2);
if (!mode) {
  const XLSX = require('xlsx');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'sheets-'));
  const target = path.join(dir, 'bench.xlsx');
  try {
    const book = XLSX.utils.book_new();
    for (let i = 0; i < 12; i++) {
      const rows = Array.from({ length: 2000 }, (_, r) => Array.from({ length: 10 }, (_, c) => i + r * 10 + c));
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'S' + i);
    }
    XLSX.writeFile(book, target, { compression: true });
    for (let i = 0; i < 3; i++) for (const strategy of ['bulk', 'single', 'two']) {
      const result = spawnSync(process.execPath, [__filename, strategy, target], { stdio: 'inherit' });
      if (result.status !== 0) throw Error('Benchmark failed');
    }
  } finally { fs.rmSync(dir, { recursive: true }); }
} else {
  const bytes = fs.readFileSync(file);
  const cache = new Map();
  const ms = [];
  function load(index, list) {
    const bulk = mode === 'bulk';
    return new Promise((resolve, reject) => {
      const worker = new Worker(bulk ?
        "const {parentPort,workerData}=require('node:worker_threads');parentPort.postMessage({data:require('./src/parse').parse(workerData.bytes,false)})" :
        path.resolve('src/worker.js'), {
        eval: bulk, workerData: { bytes, csv: false, index, list },
        resourceLimits: { maxOldGenerationSizeMb: 256 }
      });
      worker.on('message', msg => {
        if (msg.error) reject(Error(msg.error));
        if (msg.data) msg.data.sheets.forEach((sheet, n) => cache.set(index + n, sheet));
      });
      worker.once('error', reject);
      worker.once('exit', code => code ? reject(Error(String(code))) : resolve());
    });
  }
  (async () => {
    for (const index of [0, 1, 0]) {
      const start = performance.now();
      if (!cache.has(index)) {
        if (mode === 'single') cache.clear();
        await load(index, !ms.length);
      }
      if (!cache.get(index)?.rows.length) throw Error('Missing sheet');
      ms.push(Math.round(performance.now() - start));
    }
    console.log(mode, 'A/B/A ms', ms, 'peak RSS MiB', Math.round(process.resourceUsage().maxRSS / 1024));
  })();
}
