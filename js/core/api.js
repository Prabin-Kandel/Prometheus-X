(() => {
  const client = () => window.PX_SUPABASE || null;
  const fail = error => ({ ok: false, data: null, error });
  const success = data => ({ ok: true, data: data ?? [], error: null });
  const message = error => window.PX_AUTH?.friendlyError?.(error) || error?.message || 'Supabase request failed.';

  async function table(tableName, query = '') {
    const db = client();
    if (!db) return fail('Supabase is not configured.');

    const params = new URLSearchParams(query);
    const select = params.get('select') || '*';
    let builder = db.from(tableName).select(select);

    for (const [key, value] of params.entries()) {
      if (key === 'select' || key === 'order') continue;
      if (key.endsWith('.eq')) builder = builder.eq(key.slice(0, -3), value);
      else if (key.endsWith('.neq')) builder = builder.neq(key.slice(0, -4), value);
      else if (key.endsWith('.is')) builder = builder.is(key.slice(0, -3), value === 'null' ? null : value);
      else if (key.endsWith('.in')) builder = builder.in(key.slice(0, -3), value.replace(/^\(|\)$/g, '').split(','));
      else if (key === 'limit') builder = builder.limit(Number(value));
    }

    const order = params.get('order');
    if (order) {
      const [column, direction] = order.split('.');
      builder = builder.order(column, { ascending: direction !== 'desc' });
    }

    const { data, error } = await builder;
    return error ? fail(message(error)) : success(data);
  }

  async function insert(tableName, row) {
    const db = client();
    if (!db) return fail('Supabase is not configured.');
    const { data, error } = await db.from(tableName).insert(row).select();
    return error ? fail(message(error)) : success(data);
  }

  async function update(tableName, query, row) {
    const db = client();
    if (!db) return fail('Supabase is not configured.');
    const params = new URLSearchParams(query || '');
    let builder = db.from(tableName).update(row);
    for (const [key, value] of params.entries()) {
      if (key.endsWith('.eq')) builder = builder.eq(key.slice(0, -3), value);
    }
    const { data, error } = await builder.select();
    return error ? fail(message(error)) : success(data);
  }

  async function remove(tableName, query) {
    const db = client();
    if (!db) return fail('Supabase is not configured.');
    const params = new URLSearchParams(query || '');
    let builder = db.from(tableName).delete();
    for (const [key, value] of params.entries()) {
      if (key.endsWith('.eq')) builder = builder.eq(key.slice(0, -3), value);
    }
    const { data, error } = await builder.select();
    return error ? fail(message(error)) : success(data);
  }

  async function rpc(name, body = {}) {
    const db = client();
    if (!db) return fail('Supabase is not configured.');
    const { data, error } = await db.rpc(name, body);
    return error ? fail(message(error)) : success(data);
  }

  const backend = {
    async summary() {
      const db = client();
      if (!db) return fail('Supabase is not configured.');

      const [users, activeUsers, modules, readings, alerts] = await Promise.all([
        db.from('authorized_users').select('id', { count: 'exact', head: true }),
        db.from('authorized_users').select('id', { count: 'exact', head: true }).eq('status', 'active'),
        db.from('modules').select('id', { count: 'exact', head: true }),
        db.from('sensor_readings').select('id', { count: 'exact', head: true }),
        db.from('alerts').select('id', { count: 'exact', head: true }).eq('status', 'open')
      ]);

      const firstError = [users, activeUsers, modules, readings, alerts].find(item => item.error);
      if (firstError) return fail(message(firstError.error));

      return success({
        authorized_users: users.count || 0,
        active_authorized_users: activeUsers.count || 0,
        registered_modules: modules.count || 0,
        telemetry_records: readings.count || 0,
        open_alerts: alerts.count || 0
      });
    },

    async latestReadings(moduleId = null) {
      const db = client();
      if (!db) return fail('Supabase is not configured.');
      let query = db.from('sensor_readings').select('*').order('recorded_at', { ascending: false }).limit(1);
      if (moduleId) query = query.eq('module_id', moduleId);
      const { data, error } = await query;
      return error ? fail(message(error)) : success(data);
    },

    async readings(moduleId = null, limit = 100) {
      const db = client();
      if (!db) return fail('Supabase is not configured.');
      let query = db.from('sensor_readings').select('*').order('recorded_at', { ascending: false }).limit(Math.min(Math.max(Number(limit) || 100, 1), 500));
      if (moduleId) query = query.eq('module_id', moduleId);
      const { data, error } = await query;
      return error ? fail(message(error)) : success(data);
    },

    async alerts(status = null, limit = 100) {
      const db = client();
      if (!db) return fail('Supabase is not configured.');
      let query = db.from('alerts').select('*').order('occurred_at', { ascending: false }).limit(Math.min(Math.max(Number(limit) || 100, 1), 500));
      if (status) query = query.eq('status', status);
      const { data, error } = await query;
      return error ? fail(message(error)) : success(data);
    },

    async audit(action, targetTable = null, targetId = null, status = 'success', metadata = {}) {
      return rpc('write_admin_audit_log', {
        p_action: action,
        p_target_table: targetTable,
        p_target_id: targetId,
        p_status: status,
        p_metadata: metadata
      });
    },

    subscribe(tableName, callback) {
      const db = client();
      if (!db) return null;
      return db.channel(`px-${tableName}-realtime-${Date.now()}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: tableName }, payload => callback?.(payload))
        .subscribe();
    },

    unsubscribe(channel) {
      const db = client();
      return db && channel ? db.removeChannel(channel) : Promise.resolve();
    }
  };

  window.PX_API = { table, insert, update, remove, rpc, backend, auth: {
    getSession: () => window.PX_AUTH?.getSession?.(),
    getUser: () => window.PX_AUTH?.getUser?.(),
    getProfile: () => window.PX_AUTH?.getProfile?.(),
    signOut: () => window.PX_AUTH?.signOut?.()
  }};
})();
