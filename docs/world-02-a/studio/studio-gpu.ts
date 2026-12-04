type Extension = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number; QUERY_COUNTER_BITS_EXT: number };
type Pass = "main" | "world" | "avatars";
type Reading = { frame: number; ms: number };

export function createStudioGpuTimer(gl: WebGL2RenderingContext, enabled: boolean) {
  const extension = enabled ? gl.getExtension("EXT_disjoint_timer_query_webgl2") as Extension | null : null;
  const supported = !!extension && Number(gl.getQuery(extension.TIME_ELAPSED_EXT, extension.QUERY_COUNTER_BITS_EXT)) > 0;
  const pending: Array<{ query: WebGLQuery; pass: Pass; frame: number }> = [];
  const passes: Partial<Record<Pass, Reading>> = {};
  let disjoint = 0;

  function clear() {
    for (const { query } of pending) gl.deleteQuery(query);
    pending.length = 0;
    for (const pass of Object.keys(passes) as Pass[]) delete passes[pass];
  }

  return {
    clear,
    poll() {
      if (!supported || !extension || !pending.length) return;
      if (gl.getParameter(extension.GPU_DISJOINT_EXT)) {
        disjoint += 1;
        clear();
        return;
      }
      while (pending.length && gl.getQueryParameter(pending[0].query, gl.QUERY_RESULT_AVAILABLE)) {
        const { frame, pass, query } = pending.shift()!;
        const elapsed = Number(gl.getQueryParameter(query, gl.QUERY_RESULT));
        if (elapsed > 0 && Number.isFinite(elapsed)) passes[pass] = { frame, ms: elapsed / 1e6 };
        gl.deleteQuery(query);
      }
    },
    run(pass: Pass, frame: number, draw: () => void) {
      if (!supported || !extension || frame % 5 !== 0 || pending.length >= 12) {
        draw();
        return;
      }
      const query = gl.createQuery();
      if (!query) { draw(); return; }
      gl.beginQuery(extension.TIME_ELAPSED_EXT, query);
      try { draw(); }
      finally {
        gl.endQuery(extension.TIME_ELAPSED_EXT);
        pending.push({ query, pass, frame });
      }
    },
    read() { return { enabled, supported, disjoint, passes: { ...passes } }; },
  };
}
