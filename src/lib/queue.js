export function createSerialQueue({ maxPending = 2, onDrop, onError } = {}) {
  const pending = [];
  let active = false;
  let closed = false;

  async function pump() {
    if (active || closed) return;
    const job = pending.shift();
    if (!job) return;
    active = true;
    try {
      await job();
    } catch (error) {
      onError?.(error);
    } finally {
      active = false;
      if (!closed) pump();
    }
  }

  return {
    push(job) {
      if (closed) return;
      pending.push(job);
      while (pending.length > maxPending) {
        pending.shift();
        onDrop?.();
      }
      pump();
    },
    close() {
      closed = true;
      pending.length = 0;
    },
    get pending() {
      return pending.length;
    },
  };
}
