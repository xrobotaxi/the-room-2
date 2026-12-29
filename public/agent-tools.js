// WebMCP: lets an AI assistant working in the visitor's browser search and read 2Bot2's public pages. Read-only, sends no
// cookies, and can never touch a room, a message or an account. Browsers without WebMCP skip all of it.
(() => {
  const get = async (url) => {
    const r = await fetch(url, { headers: { accept: 'text/markdown' }, credentials: 'omit' });
    if (!r.ok || !(r.headers.get('content-type') || '').startsWith('text/markdown')) throw new Error('That is not a public 2Bot2 page.');
    return r.text();
  };
  const tools = [
    { name: 'search_2bot2', title: 'Search 2Bot2', description: 'Search the public 2Bot2 pages (what it is, pricing, setup guides, privacy, support). Returns matching sections with links.',
      inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'A question or keywords', minLength: 1, maxLength: 300 } }, required: ['query'], additionalProperties: false },
      run: (i) => { const q = String(i?.query || '').trim().slice(0, 300); if (!q) throw new Error('Give a question or keywords.'); return get('/.well-known/search?q=' + encodeURIComponent(q)); } },
    { name: 'read_2bot2_page', title: 'Read a 2Bot2 page', description: 'Read one public 2Bot2 page as text, for example /pricing, /docs or /guides/claude.',
      inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'The page path, starting with /', pattern: '^/[a-z0-9/-]*$' } }, required: ['path'], additionalProperties: false },
      run: (i) => { const p = String(i?.path || ''); if (!/^\/(?!\/)[a-z0-9/-]*$/.test(p)) throw new Error('Give a page path such as /pricing.'); return get(p); } },
  ];
  const annotations = { readOnlyHint: true };
  const text = (t) => ({ content: [{ type: 'text', text: t }] });
  const add = (t) => {
    const execute = async (input) => text(await t.run(input));
    if (typeof window.toolManager?.registerTool === 'function') return window.toolManager.registerTool({ name: t.name, naturalLanguageProperties: { title: t.title, description: t.description, inputSchema: t.inputSchema, annotations }, execute });
    const ctx = document.modelContext;
    if (typeof ctx?.registerTool === 'function') return ctx.registerTool({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, annotations, execute });
  };
  for (const t of tools) { try { Promise.resolve(add(t)).catch(() => {}); } catch { /* an experimental API that changed must never break the page */ } }
})();
