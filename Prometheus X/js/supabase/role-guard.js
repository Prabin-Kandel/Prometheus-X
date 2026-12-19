(() => {
  window.PX_ROLE_GUARD = Object.freeze({
    async require(role) {
      const access = await window.PX_AUTH?.requireRole?.(role);

      if (!access) {
        throw new Error('Access denied.');
      }

      return access;
    }
  });
})();
