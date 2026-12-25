const Catalog = (() => {
  const REV = 3;
  const LEGACY_ENGINES = ['ddg', 'b', 'sp', 'mj', 'sx', 'g', 'w', 'd', 'tr', 'gh', 'cg', 'mdn', 'r', 'yt', 'map'];
  const HIDDEN = ['tacit'];
  const PIGMENTS = ['lapis', 'madder', 'malachite', 'orpiment', 'tyrian', 'verdigris', 'bone', 'indigo'];
  const GROUPS = Fihrist.groups.map(g => [g.id, g.en, g.ar]);

  const HOST_PIGMENTS = {
    'mail.google.com': 'madder', 'youtube.com': 'tyrian', 'web.whatsapp.com': 'malachite', 'calendar.google.com': 'lapis',
    'drive.google.com': 'orpiment', 'openstreetmap.org': 'verdigris', 'lingva.ml': 'indigo', 'wikipedia.org': 'bone',
    'github.com': 'indigo', 'f-droid.org': 'lapis'
  };

  const MOVED_KEYS = {
    'a:plan-maker': 'a:mishwar', 'a:plan-maker:full': 'a:plan-maker', 'a:solver': 'a:solver:alt', 'a:reaction-time': 'a:reaction-time:full'
  };

  const MOVED_URLS = {
    'https://platen-2zj1.vercel.app/#/t/python/values-types/assignment/a': 'https://platen-five.vercel.app/'
  };

  const OLD_NAMES = {
    'https://rushed-plan.vercel.app/': 'Planner',
    'https://plan-maker-tan.vercel.app/': 'Planner · Full',
    'https://alt-plan-maker.vercel.app/': 'Planner · Alt',
    'https://solver-clone.vercel.app/': 'Solver',
    'https://reaction-time-lovat-mu.vercel.app/': 'Reaction Time',
    'https://power-query-manager.vercel.app/': 'Power Query Manager'
  };

  const engineKey = prefix => 'e:' + prefix;
  const isEngineKey = ck => ck.charCodeAt(0) === 101;
  const normUrl = u => String(u || '').trim().toLowerCase().replace(/\/+$/, '');

  function flatten(tool) {
    const tags = list => (list || []).filter(a => a.length > 1);
    const shared = { g: tool.group, p: tool.pigment };
    if (!tool.variants) {
      return [{ ...shared, k: 'a:' + tool.id, n: tool.en, u: tool.url, al: tags(tool.aliases), names: [tool.ar], a: tool.ar, desc: [tool.den, tool.dar] }];
    }
    return tool.variants.map((v, i) => {
      const main = i === (tool.def || 0);
      const ar = main ? tool.ar : tool.ar + ' · ' + v.ar;
      return {
        ...shared,
        k: 'a:' + tool.id + (main ? '' : ':' + v.id),
        n: main ? tool.en : tool.en + ' · ' + v.en,
        u: v.url,
        al: [...new Set([...(main ? tags(tool.aliases) : []), ...tags(v.aliases)])],
        names: main && v.id !== 'main' ? [ar, v.en, v.ar] : [ar],
        a: ar,
        desc: [v.den || tool.den, v.dar || tool.dar]
      };
    });
  }

  const APPS = Fihrist.tools.filter(tool => !HIDDEN.includes(tool.id)).flatMap(flatten);
  const BY_KEY = new Map(APPS.map(a => [a.k, a]));

  function pigment(ck, host, label) {
    const app = ck && BY_KEY.get(ck);
    if (app) return app.p;
    if (HOST_PIGMENTS[host]) return HOST_PIGMENTS[host];
    let h = 0;
    for (let i = 0; i < label.length; i++) h = (h * 31 + label.charCodeAt(i)) >>> 0;
    return PIGMENTS[h % PIGMENTS.length];
  }

  function makeLink(a, uid) {
    return { id: uid(), name: a.n, url: a.u, aliases: a.al.slice(), pinned: false, ck: a.k, names: a.names, desc: a.desc, grp: a.g };
  }

  function readMeta(state) {
    const meta = state.catalog;
    if (!meta || typeof meta !== 'object' || !Array.isArray(meta.dropped)) return null;
    return { rev: Number(meta.rev) || 0, dropped: meta.dropped.filter(k => typeof k === 'string') };
  }

  function adopt(links) {
    const byUrl = new Map(APPS.map(a => [normUrl(a.u), a]));
    const known = new Set(APPS.flatMap(a => a.al));
    for (const row of links) {
      if (!row.ck || isEngineKey(row.ck)) continue;
      row.url = MOVED_URLS[row.url] || row.url;
      const app = byUrl.get(normUrl(row.url));
      if (!app) {
        row.ck = MOVED_KEYS[row.ck] || row.ck;
        continue;
      }
      if (row.name === OLD_NAMES[row.url]) {
        row.name = app.n;
        row.aliases = [...new Set([...app.al, ...(row.aliases || []).filter(a => !known.has(a))])];
      }
      Object.assign(row, { ck: app.k, names: app.names, desc: app.desc, grp: app.g });
    }
  }

  function sync(state, uid, fresh) {
    const meta = readMeta(state);
    if (meta && meta.rev >= REV) {
      state.catalog = meta;
      return;
    }
    const dropped = new Set(meta ? meta.dropped.map(k => MOVED_KEYS[k] || k) : []);
    const known = !!meta;
    const byPrefix = new Map();
    for (const e of state.engines) byPrefix.set(String(e.prefix || '').toLowerCase(), e);
    for (const d of Providers.defaults()) {
      const ck = engineKey(d.prefix);
      const have = byPrefix.get(d.prefix);
      if (have) {
        if (!have.ck) have.ck = ck;
        continue;
      }
      if (dropped.has(ck)) continue;
      if (!fresh && !known && LEGACY_ENGINES.includes(d.prefix)) {
        dropped.add(ck);
        continue;
      }
      const row = { id: uid(), aliases: [], ...d, ck };
      state.engines.push(row);
      byPrefix.set(d.prefix, row);
    }
    if (known) adopt(state.links);
    const byUrl = new Map();
    const keys = new Set();
    for (const l of state.links) {
      byUrl.set(normUrl(l.url), l);
      if (l.ck) keys.add(l.ck);
    }
    for (const a of APPS) {
      if (dropped.has(a.k) || keys.has(a.k)) continue;
      const have = byUrl.get(normUrl(a.u));
      if (have) {
        if (!have.ck) have.ck = a.k;
        continue;
      }
      state.links.push(makeLink(a, uid));
    }
    state.catalog = { rev: REV, dropped: [...dropped] };
  }

  function engineEntries() {
    return Providers.defaults().map(d => ({ ck: engineKey(d.prefix), name: d.name, group: d.cat, tag: d.prefix, priv: !!d.priv }));
  }

  function appEntries() {
    return APPS.map(a => ({ ck: a.k, name: a.n, alt: a.a, group: a.g, pigment: a.p }));
  }

  function present(state) {
    const out = new Set();
    for (const e of state.engines) if (e.ck) out.add(e.ck);
    for (const l of state.links) if (l.ck) out.add(l.ck);
    return out;
  }

  function markDropped(state, ck) {
    if (!ck) return;
    const meta = readMeta(state) || { rev: REV, dropped: [] };
    if (!meta.dropped.includes(ck)) meta.dropped.push(ck);
    state.catalog = meta;
  }

  function unmark(state, ck) {
    const meta = readMeta(state);
    if (!meta) return;
    meta.dropped = meta.dropped.filter(k => k !== ck);
    state.catalog = meta;
  }

  function remove(state, ck) {
    const engine = isEngineKey(ck);
    const list = engine ? state.engines : state.links;
    const at = list.findIndex(r => r.ck === ck);
    if (at >= 0) {
      const row = list.splice(at, 1)[0];
      const pin = (engine ? 'engine:' : 'link:') + row.id;
      state.pins = state.pins.filter(k => k !== pin);
    }
    markDropped(state, ck);
  }

  function restore(state, ck, uid) {
    if (isEngineKey(ck)) {
      const d = Providers.defaults().find(x => engineKey(x.prefix) === ck);
      if (!d) return false;
      if (state.engines.some(e => e.ck === ck || String(e.prefix || '').toLowerCase() === d.prefix)) return false;
      state.engines.push({ id: uid(), aliases: [], ...d, ck });
      unmark(state, ck);
      return true;
    }
    const a = BY_KEY.get(ck);
    if (!a || state.links.some(l => l.ck === ck)) return false;
    state.links.push(makeLink(a, uid));
    unmark(state, ck);
    return true;
  }

  function removeAll(state, keys) {
    for (const ck of keys) remove(state, ck);
  }

  function restoreAll(state, keys, uid) {
    let n = 0;
    for (const ck of keys) if (restore(state, ck, uid)) n++;
    return n;
  }

  return { REV, GROUPS, APPS, PIGMENTS, pigment, sync, engineEntries, appEntries, present, remove, restore, removeAll, restoreAll, markDropped };
})();
