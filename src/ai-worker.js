const { workerData, parentPort } = require('worker_threads');
const { generateAi } = require('./ai');
const { encodePng } = require('./image');

// ask the main process (and the user) which base drawing to keep; -1 means draw new ones
const pickBase = (images, round) =>
  new Promise((resolve) => {
    parentPort.postMessage({
      type: 'pick',
      round,
      images: images.map((img) => 'data:image/png;base64,' + encodePng(img).toString('base64')),
    });
    parentPort.once('message', (m) => resolve(m.index));
  });

generateAi({
  ...workerData,
  pickBase: workerData.interactive ? pickBase : null,
  onProgress: (done, total, label) => parentPort.postMessage({ type: 'progress', done, total, label }),
})
  .then(() => parentPort.postMessage({ type: 'done' }))
  .catch((e) => parentPort.postMessage({ type: 'error', message: e.message }));
