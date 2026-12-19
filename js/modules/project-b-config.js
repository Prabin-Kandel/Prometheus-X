/* Project B only. Public project URL and publishable/anon key are safe to expose. Never add service-role keys here. */
window.PX_MODULES_CONFIG = Object.freeze({
  supabaseUrl: 'https://oyskyetdnwfpsorvceqw.supabase.co',
  publishableKey: 'sb_publishable_3AuisfAtLO4ONV1WHC6Taw_CZwbPYH5', // Project B publishable key (public client key).
  // Module login uses Project B Supabase Auth. The deployed registry function
  // validates the resulting access token and authorizes the configured admin UID.
  functionName: 'px-modules-registry',
  telemetryFunctionName: 'px-telemetry-ingest',
  deviceFunctionName: 'px-device-admin',
  authorizedDataFunctionName: 'px-authorized-data'
});
