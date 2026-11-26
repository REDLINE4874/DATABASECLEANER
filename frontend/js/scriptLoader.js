const pendingScripts = new Map();

export function loadScript(src) {
  const url = String(src);
  if (pendingScripts.has(url)) return pendingScripts.get(url);

  const promise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.async = true;
    script.onload = resolve;
    script.onerror = () => {
      pendingScripts.delete(url);
      reject(new Error(`No se pudo cargar el script ${url}.`));
    };
    document.head.append(script);
  });
  pendingScripts.set(url, promise);
  return promise;
}

export function loadPapaParse() {
  return globalThis.Papa
    ? Promise.resolve()
    : loadScript(new URL('../lib/papaparse.min.js', import.meta.url));
}

export function loadXlsx() {
  return globalThis.XLSX
    ? Promise.resolve()
    : loadScript(new URL('../lib/xlsx.full.min.js', import.meta.url));
}
