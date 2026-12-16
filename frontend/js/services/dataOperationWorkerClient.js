export async function runDataOperation(message) {
  const worker = new Worker(new URL('./dataOperationWorker.js', import.meta.url), { type: 'module' });
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = event => {
        if (event.data.error) reject(new Error(event.data.error));
        else resolve(event.data);
      };
      worker.onerror = event => reject(new Error(event.message || 'No se pudo completar el análisis de datos.'));
      worker.onmessageerror = () => reject(new Error('No se pudo recibir el resultado del análisis de datos.'));
      worker.postMessage(message);
    });
  } finally {
    worker.terminate();
  }
}
