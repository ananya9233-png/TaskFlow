const tables = {};
const fake = {
  collection(name) {
    const t = (tables[name] ??= new Map());
    function doc(id = crypto.randomUUID()) {
      const ref = {
        id,
        set: (v) => t.set(id, v),
        get: () => ({ id, exists: t.has(id), ref, data: () => t.get(id) }),
        update: (v) => Object.assign(t.get(id), v),
        delete: () => t.delete(id),
      };
      return ref;
    }
    return {
      doc,
      select() {
        return {
          get: () => ({ docs: [...t.keys()].map((id) => doc(id).get()) }),
        };
      },
      add(v) {
        const r = doc();
        r.set(v);
        return r;
      },
      where(k, op, v) {
        return {
          limit() {
            return this;
          },
          get() {
            const docs = Array.from(t)
              .filter(([, d]) =>
                op === "<=" ? d[k] != null && d[k] <= v : d[k] === v,
              )
              .map(([id]) => doc(id).get());
            return { docs, size: docs.length, empty: !docs.length };
          },
        };
      },
    };
  },
  runTransaction(fn) {
    return fn({
      ...this.batch(),
      get: (r) => r.get(),
      set: (r, d) => r.set(d),
    });
  },
  batch() {
    return {
      delete: (r) => r.delete(),
      create: (r, d) => r.set(d),
      update: (r, d) => r.update(d),
      commit() {},
    };
  },
};
module.exports = fake;
