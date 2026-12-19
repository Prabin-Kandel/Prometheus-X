(() => {
  const config = window.PX_SUPABASE_CONFIG || {};
  const createClient = window.supabase?.createClient;

  if (!createClient) {
    window.PX_SUPABASE = null;
    console.error('[Prometheus X] Supabase JS client is unavailable.');
    return;
  }

  if (!config.url || !config.publishableKey) {
    window.PX_SUPABASE = null;
    return;
  }

  window.PX_SUPABASE = createClient(config.url, config.publishableKey, {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
      flowType: 'pkce'
    }
  });
})();
