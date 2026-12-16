import { findDuplicateIndexes } from './duplicateService.js';
import { distinctValuesFromValues } from './filterService.js';
import { sortIndexes } from './sortService.js';

self.onmessage = event => {
  try {
    const { type } = event.data;
    if (type === 'duplicates') {
      self.postMessage(findDuplicateIndexes(event.data.values, event.data.options));
    } else if (type === 'distinct-values') {
      self.postMessage(distinctValuesFromValues(event.data.values));
    } else if (type === 'sort') {
      self.postMessage(sortIndexes(event.data.values, event.data.direction));
    } else {
      throw new Error(`Operación de datos desconocida: ${type}`);
    }
  } catch (error) {
    self.postMessage({ error: error.message || 'No se pudo completar el análisis de datos.' });
  }
};
