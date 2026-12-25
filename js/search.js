const Search = (() => {
  const PATIENCE = 60;
  const MAX_MISSES = 3;

  let worker = null;
  let retired = false;
  let ready = false;
  let generation = 0;
  let sequence = 0;
  let misses = 0;
  let source = [];
  let config = {};
  let sentUsage = -1;
  let waiting = null;
  let timer = 0;
  let last = null;

  const keyOf = plan => plan.text + '\u0001' + plan.limit + '\u0001' + (plan.kinds || []).join();
  const local = plan => Engine.search(plan.text, plan.limit, plan.kinds ? new Set(plan.kinds) : null);

  function sendItems() {
    ready = false;
    worker.postMessage({
      generation,
      config,
      items: source.map((it, i) => ({ i, key: it.key, kind: it.kind, label: it.label, extra: it.extra, aliases: it.aliases, pinned: it.pinned }))
    });
    sentUsage = Store.usageRev;
  }

  function resolve(hits) {
    const job = waiting;
    cancel();
    last = { key: keyOf(job.plan), hits };
    job.done(hits);
  }

  function retire() {
    retired = true;
    ready = false;
    if (worker) worker.terminate();
    worker = null;
    flush();
  }

  function receive({ data }) {
    if (data.ready !== undefined) {
      if (data.ready === generation) ready = true;
      return;
    }
    if (!waiting || data.id !== waiting.id || data.generation !== generation) return;
    misses = 0;
    resolve(data.hits.map(([i, raw]) => ({ item: source[i], raw })));
  }

  function start() {
    if (worker || retired) return;
    try {
      worker = new Worker('js/search-worker.js');
      worker.onmessage = receive;
      worker.onerror = retire;
      worker.onmessageerror = retire;
      sendItems();
    } catch (e) {
      retire();
    }
  }

  function setItems(list) {
    cancel();
    source = list;
    generation++;
    last = null;
    Engine.setItems(list);
    if (worker) sendItems();
  }

  function configure(options) {
    config = options;
    last = null;
    Engine.configure(options);
    if (!worker) return;
    worker.postMessage({ config });
    sentUsage = Store.usageRev;
  }

  function query(plan, done) {
    cancel();
    if (sentUsage !== Store.usageRev) {
      last = null;
      if (worker) worker.postMessage({ config: { usage: config.usage } });
      sentUsage = Store.usageRev;
    }
    const key = keyOf(plan);
    if (last && last.key === key) return last.hits;
    if (!ready) {
      const hits = local(plan);
      last = { key, hits };
      return hits;
    }
    waiting = { id: ++sequence, plan, done };
    worker.postMessage({ id: waiting.id, generation, text: plan.text, limit: plan.limit, kinds: plan.kinds });
    timer = setTimeout(() => {
      if (++misses >= MAX_MISSES) retire();
      else flush();
    }, PATIENCE);
    return null;
  }

  function flush() {
    if (waiting) resolve(local(waiting.plan));
  }

  function cancel() {
    clearTimeout(timer);
    waiting = null;
  }

  return { start, retire, setItems, configure, query, flush, cancel, get ready() { return ready; } };
})();
