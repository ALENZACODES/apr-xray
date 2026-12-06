// Decides when the optional model files may be written to the offline cache.
// A model that has loaded is cached even if an earlier attempt settled as a failure.

export function shouldCacheModel(modelLoaded) {
  return !!modelLoaded;
}

/**
 * One load attempt. ready(isLoaded) treats a model that is loaded now as cacheable,
 * including after a previous finish(false). isLoaded is read when the attempt settles,
 * not only at the moment ready() was called.
 */
export function createModelGate() {
  let settled = null;
  let waiters = [];
  return {
    begin() { settled = null; },
    finish(ok) {
      settled = !!ok;
      const pending = waiters;
      waiters = [];
      for (const w of pending) w();
    },
    ready(isLoaded) {
      const loaded = () => !!isLoaded();
      if (loaded()) return Promise.resolve(true);
      if (settled !== null) return Promise.resolve(false);
      return new Promise((resolve) => { waiters.push(() => resolve(loaded())); });
    },
  };
}
