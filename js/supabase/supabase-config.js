(() => {
  // Public browser key only. Must point to the same Supabase project as px-admin-auth.
  // Never put a service-role/secret key in browser code.
  window.PX_SUPABASE_CONFIG = Object.freeze({
    url: 'https://ailhdbbzwuoeqgxymubj.supabase.co',
    publishableKey: 'sb_publishable_GeKGLBYQYfN9WSP4g-6snQ_iGODJkRs'
  });
})();
