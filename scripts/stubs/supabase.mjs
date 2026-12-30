// Test-only stub for src/lib/supabase.js. The lunch replay never
// reaches a supabase call (start/cancel lunch write through the
// break service only); this just has to exist with the auth shape
// the store asks for elsewhere.

const chain = () => ({
  select: chain,
  insert: chain,
  update: chain,
  delete: chain,
  eq: chain,
  then: (resolve) => resolve({ data: null, error: null }),
});

export const supabase = {
  auth: {
    getUser: async () => ({ data: { user: null } }),
  },
  from: chain,
};
