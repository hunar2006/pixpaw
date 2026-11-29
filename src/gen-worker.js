const { workerData, parentPort } = require('worker_threads');
const { generate } = require('./generator');

try {
  generate(workerData.file, workerData.dir, workerData.name);
  parentPort.postMessage({ ok: true });
} catch (e) {
  parentPort.postMessage({ ok: false, error: e.message });
}
