export async function yieldToMain() {
  const taskScheduler = globalThis.scheduler;
  if (taskScheduler && typeof taskScheduler.yield === 'function') {
    await taskScheduler.yield();
    return;
  }
  await new Promise(resolve => setTimeout(resolve, 0));
}

export async function mapInChunks(items, mapItem, budget = 40) {
  const mapped = new Array(items.length);
  let deadline = performance.now() + budget;
  for (let index = 0; index < items.length; index++) {
    mapped[index] = mapItem(items[index], index);
    if ((index & 63) === 0 && performance.now() >= deadline) {
      await yieldToMain();
      deadline = performance.now() + budget;
    }
  }
  return mapped;
}
