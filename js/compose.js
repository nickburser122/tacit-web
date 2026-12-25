const Compose = (() => {
  const commands = [
    { id: 'panel', key: 'cmd_panel', extra: ['settings', 'preferences', 'options', 'الإعدادات'] },
    { id: 'theme', key: 'cmd_theme', extra: ['dark mode', 'light mode', 'black', 'white'] },
    { id: 'clock', key: 'cmd_clock', extra: ['time', 'date'] },
    { id: 'lang', key: 'cmd_lang', extra: ['arabic', 'english', 'العربية'] },
    { id: 'add-link', key: 'cmd_add_link', extra: ['bookmark', 'new link'] },
    { id: 'add-person', key: 'cmd_add_person', extra: ['contact', 'new contact'] },
    { id: 'add-snippet', key: 'cmd_add_snippet', extra: ['new snippet', 'text'] },
    { id: 'add-set', key: 'cmd_add_set', extra: ['launch set', 'group', 'workspace', 'new set'] },
    { id: 'notes', key: 'cmd_notes', extra: ['note', 'jot', 'inbox', 'ملاحظات'] },
    { id: 'clean-clip', key: 'cmd_clean_clip', extra: ['tracking', 'utm', 'clean link', 'strip'] },
    { id: 'clear-tasks', key: 'cmd_clear_tasks', extra: ['done', 'completed', 'todo', 'tasks'] },
    { id: 'uuid', key: 'cmd_uuid', extra: ['guid', 'random', 'id'] },
    { id: 'password', key: 'cmd_password', extra: ['pass', 'secure', 'random', 'generator'] },
    { id: 'timestamp', key: 'cmd_timestamp', extra: ['unix', 'epoch', 'time'] },
    { id: 'save-clip', key: 'cmd_save_clip', extra: ['paste', 'clipboard'] },
    { id: 'clear-clip', key: 'cmd_clear_clip', extra: ['clipboard', 'wipe'] },
    { id: 'copy-links', key: 'cmd_copy_links', extra: ['export links', 'markdown', 'bookmarks', 'convert links', 'csv'] },
    { id: 'export', key: 'cmd_export', extra: ['backup', 'json'] },
    { id: 'export-enc', key: 'cmd_export_enc', extra: ['encrypt', 'backup', 'password', 'passphrase'] },
    { id: 'import', key: 'cmd_import', extra: ['restore', 'json'] },
    { id: 'keys', key: 'cmd_keys', extra: ['shortcuts', 'help', 'keyboard'] }
  ];

  function buildItems(state) {
    const pins = new Set(state.pins);
    const items = [];
    for (const l of state.links) {
      if (!l.name || !l.url || !Links.safe(l.url)) continue;
      let host = '';
      try { host = new URL(l.url).hostname.replace(/^www\./, ''); } catch (e) { host = l.url; }
      const desc = l.desc ? l.desc[I18n.lang === 'ar' ? 1 : 0] : '';
      items.push({ key: 'link:' + l.id, id: l.id, kind: 'link', label: l.name, sub: desc || host, extra: l.names ? [host.split('.')[0], ...l.names] : [host.split('.')[0]],
        payload: l.url, tab: l.tab, pigment: Catalog.pigment(l.ck, host, l.name), aliases: l.aliases, pinned: pins.has('link:' + l.id) });
    }
    for (const st of state.sets) {
      if (!st.name || !st.urls.length) continue;
      items.push({ key: 'set:' + st.id, id: st.id, kind: 'set', label: st.name, sub: I18n.t('set_count', { n: st.urls.length }),
        payload: st.urls, aliases: st.aliases, pinned: pins.has('set:' + st.id) });
    }
    for (const p of state.people) {
      if (!p.name) continue;
      items.push({ key: 'person:' + p.id, id: p.id, kind: 'person', label: p.name, sub: (p.phones[0] || p.emails[0] || ''),
        extra: [...(p.phones || [])], person: p, pigment: Catalog.pigment('', '', p.name), aliases: p.aliases, pinned: pins.has('person:' + p.id) });
    }
    for (const s of state.snippets) {
      if (!s.body) continue;
      const label = s.title || s.body.split('\n')[0].slice(0, 60);
      items.push({ key: 'snippet:' + s.id, id: s.id, kind: 'snippet', label, sub: s.body.replace(/\n/g, ' ').slice(0, 80),
        extra: s.trigger ? [s.trigger] : [], payload: s.body, aliases: s.aliases, pinned: pins.has('snippet:' + s.id) });
    }
    for (const c of commands) {
      items.push({ key: 'command:' + c.id, id: c.id, kind: 'command', label: I18n.t(c.key), sub: 'Tacit',
        extra: [I18n.tables.en[c.key], ...c.extra], payload: c.id, aliases: state.commandAliases[c.id] || [],
        pinned: pins.has('command:' + c.id) });
    }
    for (const e of state.engines) {
      if (!e.name || !Providers.usable(e)) continue;
      items.push({ key: 'engine:' + e.id, id: e.id, kind: 'web', label: e.name, sub: e.prefix ? e.prefix + ' ⎵' : '',
        extra: [], payload: e.url, engine: e, aliases: e.aliases, pinned: pins.has('engine:' + e.id), isEngine: true });
    }
    return items;
  }

  function homeItems(max) {
    const hits = Engine.search('', max).map(h => h.item);
    const seen = new Set(hits.map(i => i.key));
    const least = Math.min(max, 8);
    if (hits.length < least) {
      for (const it of Engine.all()) {
        if (it.kind !== 'link' || seen.has(it.key)) continue;
        hits.push(it);
        seen.add(it.key);
        if (hits.length >= least) break;
      }
    }
    return hits;
  }

  function parse(raw, state) {
    const p = state.settings.prefixes;
    const trimmed = raw.replace(/^\s+/, '');
    const scoped = [
      [p.clip, 'clip'], [p.calc, 'calc'], [p.people, 'person'], [p.snippets, 'snippet'], [p.commands, 'command'], [p.tasks, 'task'], [p.notes, 'note']
    ].filter(([prefix]) => prefix).sort((a, b) => b[0].length - a[0].length);
    for (const [prefix, scope] of scoped) {
      if (!trimmed.toLowerCase().startsWith(prefix.toLowerCase())) continue;
      if (scope === 'task' && /[\d.(]/.test(trimmed.charAt(prefix.length))) continue;
      return { scope, text: trimmed.slice(prefix.length).trim() };
    }
    const engine = Providers.parseScoped(trimmed, state);
    if (engine) return engine;
    return { scope: 'all', text: raw.trim() };
  }

  function recognize(text) {
    const v = text.trim();
    if (!v) return null;
    const norm = Norm.normalize(v);
    if (/^\+?[0-9][0-9 ()\-]{5,}$/.test(norm)) {
      const d = Norm.digits(v);
      if (d.replace('+', '').length >= 6) return { type: 'phone', value: d };
    }
    if (v.includes(' ')) return null;
    if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v)) return { type: 'email', value: v };
    if (/^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(:\d+)?(\/\S*)?$/i.test(v) && !v.endsWith('.')) {
      return { type: 'url', value: /^https?:\/\//i.test(v) ? v : 'https://' + v };
    }
    if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/\S*)?$/i.test(v)) return { type: 'url', value: 'http://' + v };
    return null;
  }

  function colorRows(c) {
    return [['HEX', c.hex], ['RGB', c.rgb], ['HSL', c.hsl]].map(([name, value]) => ({
      key: 'color:' + name, kind: 'color', label: value, sub: name, payload: value, swatch: c.hex, transient: true
    }));
  }

  function chipList(text, state, pin, ranked) {
    const max = Math.max(3, Math.min(40, state.settings.chipMax | 0 || 10));
    const all = ranked || Providers.rank(text, state);
    if (all.length <= max) return all;
    const out = all.slice(0, max);
    if (pin && !out.includes(pin)) out[max - 1] = pin;
    return out;
  }

  function engineUrl(engine, text, opts) {
    return Providers.build(engine, text, opts);
  }

  function webRow(engine, text, state, to) {
    const arrow = Providers.wantsTarget(engine) ? ' → ' + Providers.targets(text, state, to) : '';
    return { key: 'web:' + engine.id, kind: 'web', label: text, sub: engine.name + arrow, engineId: engine.id,
      payload: engineUrl(engine, text, { state, to }), transient: true, copyText: engine.paste ? text : '' };
  }

  function engineHomeRow(engine) {
    return { key: 'web-home:' + engine.id, kind: 'web', label: engine.name, sub: I18n.t('web_type'), engineId: engine.id,
      payload: Providers.home(engine), transient: true };
  }

  function phoneRows(num) {
    return [{ key: 'num', kind: 'person', label: num, sub: I18n.t('kind_action'), transient: true,
      person: { id: 'num', name: num, phones: [num], emails: [] } }];
  }

  function clipRows(state, text) {
    const needle = Norm.normalize(text);
    return state.clips
      .filter(c => !needle || Norm.normalize(c.text).includes(needle))
      .map(c => ({
        key: 'clip:' + c.id, id: c.id, kind: 'clip', transient: true,
        label: c.hidden ? '••••••' : c.text.replace(/\s+/g, ' ').slice(0, 140),
        sub: c.hidden ? I18n.t('clip_hidden') : relative(c.time), payload: c.text, hidden: c.hidden
      }));
  }

  function taskRows(state, text) {
    const needle = Norm.normalize(text);
    const open = state.tasks.filter(t => !t.done);
    const done = state.tasks.filter(t => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
    const rows = [...open, ...done]
      .filter(t => !needle || Norm.normalize(t.text).includes(needle))
      .map(t => ({ key: 'task:' + t.id, id: t.id, kind: 'task', label: t.text, sub: t.done ? I18n.t('task_done') : '', done: !!t.done, transient: true }));
    if (text) rows.unshift({ key: 'task-add', kind: 'task-add', label: text, sub: I18n.t('task_add'), payload: text, transient: true });
    return rows;
  }

  function noteRows(state, text) {
    const needle = Norm.normalize(text);
    const rows = [...state.notes]
      .sort((a, b) => b.time - a.time)
      .filter(n => !needle || Norm.normalize(n.text).includes(needle))
      .map(n => ({ key: 'note:' + n.id, id: n.id, kind: 'note', transient: true,
        label: n.text.replace(/\s+/g, ' ').slice(0, 140), sub: relative(n.time), payload: n.text }));
    if (text) rows.unshift({ key: 'note-add', kind: 'note-add', label: text, sub: I18n.t('note_add'), payload: text, transient: true });
    return rows;
  }

  function timerRow(spec) {
    const sub = spec.label || (spec.focus ? I18n.t('timer_focus') : I18n.t('timer_start'));
    return { key: 'timer', kind: 'timer', label: Timers.format(spec.seconds), sub, payload: { seconds: spec.seconds, label: spec.label || (spec.focus ? I18n.t('timer_focus') : '') }, transient: true };
  }

  let rtf = null;
  let rtfLang = '';

  function relative(time) {
    const s = Math.round((Date.now() - time) / 1000);
    if (!rtf || rtfLang !== I18n.lang) {
      rtf = new Intl.RelativeTimeFormat(I18n.lang, { numeric: 'auto' });
      rtfLang = I18n.lang;
    }
    if (s < 60) return rtf.format(-s, 'second');
    if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute');
    if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
    return rtf.format(-Math.round(s / 86400), 'day');
  }

  const limitOf = state => Math.max(3, Math.min(30, state.settings.results | 0 || 8));

  function plan(parsed, state) {
    if (!parsed.text) return null;
    const kinds = parsed.scope === 'all' ? null : [parsed.scope];
    if (kinds && !['person', 'snippet', 'command'].includes(parsed.scope)) return null;
    return { text: parsed.text, limit: limitOf(state), kinds };
  }

  function compose(raw, state, opts) {
    const o = opts || {};
    const limit = limitOf(state);
    const parsed = o.parsed || parse(raw, state);
    const text = parsed.text;
    const rows = [];
    let chips = [];
    let active = null;
    const calcRow = t => {
      const r = Calc.evaluate(t);
      return r ? { key: 'calc', kind: 'calc', label: r.display, sub: t, payload: r.copy, transient: true } : null;
    };
    switch (parsed.scope) {
      case 'calc': { const r = calcRow(text); if (r) rows.push(r); break; }
      case 'web':
        if (text) {
          if (parsed.engines) {
            const list = parsed.engines.map(e => webRow(e, text, state));
            rows.push({ key: 'web-all', kind: 'web', multi: true, label: text,
              sub: I18n.t('web_all', { n: list.length, names: parsed.engines.map(e => e.name).join(' · ') }),
              payload: list.map(r => ({ id: r.engineId, url: r.payload })), transient: true,
              copyText: parsed.engines.some(e => e.paste) ? text : '' });
            rows.push(...list);
          } else rows.push(webRow(parsed.engine, text, state, parsed.to));
          chips = chipList(text, state, parsed.engine);
          active = parsed.engine;
        } else rows.push(engineHomeRow(parsed.engine));
        break;
      case 'clip': rows.push(...clipRows(state, text).slice(0, limit * 4)); break;
      case 'task': rows.push(...taskRows(state, text).slice(0, limit * 4)); break;
      case 'note': rows.push(...noteRows(state, text).slice(0, limit * 4)); break;
      case 'person': case 'snippet': case 'command':
        rows.push(...(o.hits || Engine.search(text, limit, new Set([parsed.scope]))).map(h => h.item));
        break;
      default: {
        if (!text) {
          rows.push(...homeItems(8));
          break;
        }
        const timer = Timers.parse(text);
        if (timer) rows.push(timerRow(timer));
        const color = Color.parse(text);
        if (color) rows.push(...colorRows(color));
        const rec = recognize(text);
        const calc = !rec && !timer && !color && Calc.looksLikeMath(text) ? calcRow(text) : null;
        const hits = o.hits || Engine.search(text, limit);
        const exactAlias = hits.length && Engine.tierOf(hits[0].raw) >= Engine.Tier.ALIAS_EXACT;
        if (calc && !exactAlias) rows.push(calc);
        if (rec?.type === 'phone') rows.push(...phoneRows(rec.value));
        if (rec?.type === 'url') {
          const cleaned = state.settings.stripTrackers ? Links.clean(rec.value) : { url: rec.value, removed: 0 };
          rows.push({ key: 'url', kind: 'action', label: cleaned.url.replace(/^https?:\/\//, ''),
            sub: cleaned.removed ? I18n.t('open_clean', { n: cleaned.removed }) : I18n.t('open'), payload: cleaned.url, transient: true, url: true });
        }
        if (rec?.type === 'email') rows.push({ key: 'mail', kind: 'action', label: rec.value, sub: I18n.t('email'), payload: 'mailto:' + rec.value, transient: true, url: true });
        rows.push(...Gen.parse(text));
        rows.push(...Tools.parse(text, state));
        rows.push(...Providers.direct(text, state));
        for (const h of hits) if (rows.length < limit) rows.push(h.item);
        if (calc && exactAlias) rows.splice(1, 0, calc);
        const ranked = Providers.rank(text, state);
        const forced = ranked.find(e => e.id === o.engineId);
        chips = chipList(text, state, forced, ranked);
        active = forced || chips[0] || null;
        if (active) rows.push(webRow(active, text, state));
      }
    }
    return { rows, parsed, chips, active };
  }

  return { buildItems, compose, plan, parse, recognize, engineUrl, webRow, commands };
})();
