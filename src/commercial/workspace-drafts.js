export function draftQueue(namespace) {
  const key = 'pdr-editor-drafts:' + namespace;
  let pending;
  try { pending = JSON.parse(localStorage.getItem(key)) ?? {}; }
  catch { pending = {}; }
  function persist() {
    try {
      if (Object.keys(pending).length) localStorage.setItem(key, JSON.stringify(pending));
      else localStorage.removeItem(key);
    } catch { /* The pending edits can still synchronize from memory. */ }
  }
  return {
    change(scope, field, value) {
      (pending[scope] ??= {})[field] = { value, id: crypto.randomUUID(), editedAt: Date.now() };
      persist();
    },
    receipt(scope, saved) { return { ...saved[scope], ...pending[scope] }; },
    snapshot() { return structuredClone(pending); },
    get dirty() { return Object.keys(pending).length > 0; },
    acknowledge(patches) {
      for (const [scope, fields] of Object.entries(patches)) {
        for (const [name, entry] of Object.entries(fields)) {
          if (pending[scope]?.[name]?.id === entry.id) delete pending[scope][name];
        }
        if (!Object.keys(pending[scope] ?? {}).length) delete pending[scope];
      }
      persist();
    },
  };
}
