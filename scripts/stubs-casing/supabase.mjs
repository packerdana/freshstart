// Test-only FUNCTIONAL supabase stub for the casing replay in
// scripts/test-casing-timer.mjs. Unlike scripts/stubs/supabase
// .mjs (a null-resolving chain, enough for the break store), the
// casing service does real reads and writes against
// operation_codes: insert a block, find the open one, end it,
// re-attach it at Start Route. This stub keeps an in-memory
// table and runs the filter chains for real, so the pin replays
// the service's actual behavior: what lands in the row is what
// the test asserts on. Nothing here is imported by the app.

const tables = { operation_codes: [] };
let seq = 0;

export const __tables = tables;

const likeToRegex = (pattern) => new RegExp(
  '^' + pattern
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/%/g, '.*')
    .replace(/_/g, '.') + '$'
);

class Query {
  constructor(table) {
    this.table = table;
    this.filters = [];
    this.op = 'select';
    this.payload = null;
    this.orderSpec = null;
    this.limitN = null;
  }

  select() { return this; }
  insert(payload) { this.op = 'insert'; this.payload = payload; return this; }
  update(payload) { this.op = 'update'; this.payload = payload; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(col, val) { this.filters.push((r) => r[col] === val); return this; }
  like(col, pattern) { const re = likeToRegex(pattern); this.filters.push((r) => typeof r[col] === 'string' && re.test(r[col])); return this; }
  in(col, vals) { this.filters.push((r) => vals.includes(r[col])); return this; }
  is(col, val) { this.filters.push((r) => (r[col] ?? null) === val); return this; }
  gte(col, val) { this.filters.push((r) => r[col] >= val); return this; }
  order(col, { ascending = true } = {}) { this.orderSpec = { col, ascending }; return this; }
  limit(n) { this.limitN = n; return this; }

  _matched() {
    let rows = tables[this.table].filter((r) => this.filters.every((f) => f(r)));
    if (this.orderSpec) {
      const { col, ascending } = this.orderSpec;
      rows = [...rows].sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * (ascending ? 1 : -1));
    }
    if (this.limitN != null) rows = rows.slice(0, this.limitN);
    return rows;
  }

  _exec() {
    if (this.op === 'insert') {
      const row = { id: `row-${++seq}`, ...this.payload };
      tables[this.table].push(row);
      return { data: row, error: null };
    }
    if (this.op === 'update') {
      const rows = this._matched();
      for (const row of rows) Object.assign(row, this.payload);
      return { data: rows, error: null };
    }
    if (this.op === 'delete') {
      const doomed = new Set(this._matched());
      const arr = tables[this.table];
      for (let i = arr.length - 1; i >= 0; i--) {
        if (doomed.has(arr[i])) arr.splice(i, 1);
      }
      return { data: null, error: null };
    }
    return { data: this._matched(), error: null };
  }

  _promise() {
    if (!this._p) this._p = Promise.resolve().then(() => this._exec());
    return this._p;
  }

  then(...args) { return this._promise().then(...args); }
  catch(...args) { return this._promise().catch(...args); }
  finally(...args) { return this._promise().finally(...args); }

  single() {
    return this._promise().then(({ data, error }) => {
      if (error) return { data: null, error };
      if (Array.isArray(data)) return { data: data[0] ?? null, error: null };
      return { data, error: null };
    });
  }

  maybeSingle() {
    return this.single();
  }
}

const user = { id: 'user-1', email: 'carrier@example.com' };

export const supabase = {
  auth: {
    getSession: async () => ({ data: { session: { user } } }),
    getUser: async () => ({ data: { user } }),
  },
  from: (table) => new Query(table),
};
