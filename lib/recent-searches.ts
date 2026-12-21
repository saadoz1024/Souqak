const limit = 5;
const empty: readonly string[] = [];

export function emptyRecentSearches() {
  return empty;
}

export function createRecentSearches() {
  let terms = empty;
  const listeners = new Set<() => void>();

  function set(next: readonly string[]) {
    if (next === terms) return;
    terms = next;
    for (const listener of listeners) listener();
  }

  return {
    getSnapshot: () => terms,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    record(value: string) {
      const term = value.trim();
      if (!term || terms[0] === term) return;
      set([term, ...terms.filter((entry) => entry !== term)].slice(0, limit));
    },
    clear() {
      set(empty);
    },
  };
}
