const { workerData, parentPort } = require('worker_threads');
const { generateAi } = require('./ai');

generateAi({ ...workerData, onProgress: (done, total, label) => parentPort.postMessage({ type: 'progress', done, total, label }) })
  .then(() => parentPort.postMessage({ type: 'done' }))
  .catch((e) => parentPort.postMessage({ type: 'error', message: e.message }));
