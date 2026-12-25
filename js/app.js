const App = (() => {
  const $ = id => document.getElementById(id);
  const root = document.documentElement;
  const launcher = $('launcher');
  const hero = $('hero');
  const input = $('search-input');
  const list = $('results');
  const home = $('home');
  const hint = $('hint');
  const greetingEl = $('greeting');
  const clockBlock = $('clock-block');
  const timeEl = $('clock-time');
  const dateEl = $('clock-date');
  const enginesEl = $('engines');
  const themeButton = $('theme-button');
  const searchBar = $('search-bar');
  const region = $('results-region');
  const themeMetas = document.querySelectorAll('meta[name="theme-color"]');
  const THEME_COLORS = { dark: '#101216', light: '#eceef0' };

  let rows = [];
  let nodes = [];
  let pool = new Map();
  let marked = null;
  let scrolled = false;
  let selected = 0;
  let hintTimer = null;
  let stale = false;
  let timeFmt = null;
  let dateFmt = null;
  let fmtLang = '';
  let lastMinute = -1;
  let pressTimer = null;
  let lastAutoRead = 0;
  let clockSig = '';
  let hintIndex = 0;
  let engineId = null;
  let chips = [];
  let active = null;
  let chipSig = '';

  const S = () => Store.state.settings;
  const isHome = () => !input.value.trim();

  function applyTheme() {
    const theme = S().theme;
    const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    const next = dark ? 'dark' : 'light';
    if (root.dataset.theme === next) return;
    root.dataset.theme = next;
    for (const m of themeMetas) m.content = THEME_COLORS[next];
  }

  function toggleTheme() {
    S().theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    Store.changed('settings');
  }

  function applyLight() {
    const s = S();
    applyTheme();
    I18n.apply(s.lang);
    launcher.classList.toggle('bar-bottom', s.barBottom);
    launcher.classList.toggle('bar-top', !s.barBottom);
    input.placeholder = I18n.t('hints')[hintIndex] || I18n.t('search');
    document.querySelector('label[for="search-input"]').textContent = I18n.t('search');
    $('panel-button').setAttribute('aria-label', I18n.t('panel'));
    themeButton.setAttribute('aria-label', I18n.t('cmd_theme'));
    themeButton.title = I18n.t('cmd_theme');
    enginesEl.setAttribute('aria-label', I18n.t('search_with'));
    clockBlock.hidden = !s.clock && !s.date;
    timeEl.hidden = !s.clock;
    dateEl.hidden = !s.date;
    greetingEl.hidden = !s.greeting;
    hero.hidden = !s.clock && !s.date && !s.greeting;
    Search.configure({
      strictness: s.strictness, transliterate: s.transliterate, kindOrder: s.kindOrder,
      usage: s.learn ? Store.state.usage : {}
    });
    const sig = [I18n.lang, s.clock, s.date, s.greeting, s.name, s.accent, s.hijri].join('|');
    tick(sig !== clockSig);
    clockSig = sig;
  }

  function reindex() {
    Search.setItems(Compose.buildItems(Store.state));
    stale = false;
  }

  function applySettings() {
    applyLight();
    reindex();
  }

  function greetingText(now) {
    const h = now.getHours();
    const g = I18n.t(h >= 5 && h < 12 ? 'greet_morning' : h >= 12 && h < 17 ? 'greet_afternoon' : 'greet_evening');
    const name = S().name.trim();
    return name ? I18n.t('greet_name', { g, name }) : g;
  }

  function tick(force) {
    const now = new Date();
    const minute = now.getHours() * 60 + now.getMinutes();
    if (!force && minute === lastMinute) return;
    lastMinute = minute;
    Sky.apply(root, now, S().accent);
    greetingEl.textContent = greetingText(now);
    if (!clockBlock.hidden) {
      if (fmtLang !== I18n.lang) {
        timeFmt = new Intl.DateTimeFormat(I18n.lang, { hour: 'numeric', minute: '2-digit' });
        dateFmt = new Intl.DateTimeFormat(I18n.lang, { weekday: 'long', day: 'numeric', month: 'long' });
        fmtLang = I18n.lang;
      }
      const nodes = timeFmt.formatToParts(now).map(part => {
        if (part.type === 'dayPeriod') return UI.el('span', { class: 'period', text: part.value });
        if (part.type === 'literal' && part.value.trim() === ':') return UI.el('span', { class: 'colon', text: ':' });
        return document.createTextNode(part.value);
      });
      timeEl.replaceChildren(...nodes);
      const hijri = S().hijri ? Tools.hijriLong(now, false) : '';
      dateEl.textContent = dateFmt.format(now) + (hijri ? ' · ' + hijri : '');
    }
  }

  function flash(text, ms) {
    hint.textContent = text;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { hint.textContent = ''; }, ms || 1400);
  }

  function announce(text, label, action) {
    clearTimeout(hintTimer);
    hint.replaceChildren(document.createTextNode(text + ' '), UI.el('button', { type: 'button', class: 'hint-action', text: label, onclick: action }));
  }

  function renderChips() {
    const show = chips.length > 0 && !isHome();
    const sig = show ? chips.map(e => e.id).join() + '|' + (active ? active.id : '') : '';
    if (sig === chipSig) return;
    chipSig = sig;
    enginesEl.hidden = !show;
    if (!show) {
      enginesEl.replaceChildren();
      return;
    }
    enginesEl.replaceChildren(...chips.map(e => UI.el('button', {
      type: 'button', class: 'chip', 'data-id': e.id, 'aria-pressed': active && e.id === active.id ? 'true' : 'false',
      'data-priv': e.priv ? '' : undefined, text: e.name, dir: 'auto'
    })));
    enginesEl.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }

  function cycleEngine(dir) {
    if (!chips.length) return false;
    const at = Math.max(0, chips.findIndex(e => active && e.id === active.id));
    const next = chips[(at + dir + chips.length) % chips.length];
    const parsed = Compose.parse(input.value, Store.state);
    if (parsed.scope === 'web') {
      input.value = next.prefix + ' ' + parsed.text;
      engineId = null;
    } else engineId = next.id;
    run();
    Search.flush();
    const target = rows.findIndex(r => r.kind === 'web' && r.engineId === next.id);
    if (target >= 0) selected = target;
    updateSelection(true);
    return true;
  }

  function searchWith(id, newTab) {
    const engine = Store.state.engines.find(e => e.id === id);
    const parsed = Compose.parse(input.value, Store.state);
    if (!engine || !parsed.text) return;
    Store.touch('engine:' + id);
    openUrl(Compose.webRow(engine, parsed.text, Store.state).payload, { flip: newTab, kind: 'search' });
  }

  function updateTitle() {
    const timers = Store.state.timers;
    let title = 'Tacit';
    const finished = timers.find(t => t.done);
    const running = timers.filter(t => !t.done).sort((a, b) => a.end - b.end)[0];
    if (finished) title = '✓ ' + (finished.label || I18n.t('timer_done')) + ' · Tacit';
    else if (running) title = Timers.format(Timers.remaining(running, Date.now())) + ' · Tacit';
    if (document.title !== title) document.title = title;
  }

  function nextPlaceholder() {
    const hints = I18n.t('hints');
    hintIndex = (hintIndex + 1) % hints.length;
    input.placeholder = hints[hintIndex];
  }

  function render() {
    const homeMode = isHome();
    list.classList.toggle('tiles', homeMode);
    const reverse = S().barBottom && !homeMode;
    const nextPool = new Map();
    nodes = rows.map((item, i) => {
      if (homeMode) return renderTile(item, i);
      if (item.kind === 'person') return renderRow(item, i);
      const sign = signature(item);
      const node = pool.get(sign) || renderRow(item, i);
      pool.delete(sign);
      nextPool.set(sign, node);
      node.id = 'r-' + i;
      node.dataset.index = i;
      node.setAttribute('aria-selected', i === selected ? 'true' : 'false');
      return node;
    });
    pool = nextPool;
    list.replaceChildren(...(reverse ? [...nodes].reverse() : nodes));
    if (homeMode) renderHome();
    else home.hidden = true;
    marked = null;
    updateSelection(reverse || scrolled);
    scrolled = false;
  }

  function signature(item) {
    return [item.kind, item.key, item.label, item.sub || '', item.pinned ? 1 : 0, item.done ? 1 : 0, item.swatch || '', item.pigment || ''].join('\u0001');
  }

  function glyphNode(item) {
    const glyph = UI.el('div', { class: 'glyph', 'aria-hidden': 'true' });
    const content = UI.glyphFor(item);
    glyph.append(content);
    if (content.nodeType === 3 && [...content.textContent].length > 1) glyph.classList.add('duo');
    return glyph;
  }

  function renderTile(item, logical) {
    const li = UI.el('li', {
      class: 'tile ' + item.kind + (item.pinned ? ' pinned' : ''), 'data-pigment': item.pigment, role: 'option', id: 'r-' + logical, 'data-index': logical,
      'aria-selected': logical === selected ? 'true' : 'false'
    });
    li.append(glyphNode(item), UI.el('div', { class: 'title', text: item.label, dir: 'auto' }));
    if (logical < 9) li.append(UI.el('kbd', { class: 'num', text: String(logical + 1), 'aria-hidden': 'true' }));
    return li;
  }

  function renderRow(item, logical) {
    const li = UI.el('li', {
      class: 'result ' + item.kind + (item.pinned ? ' pinned' : '') + (item.done ? ' done' : ''), 'data-pigment': item.pigment, role: 'option', id: 'r-' + logical,
      'data-index': logical, 'aria-selected': logical === selected ? 'true' : 'false'
    });
    const texts = UI.el('div', { class: 'texts' },
      UI.el('div', { class: 'title', text: item.label, dir: 'auto' }),
      item.sub ? UI.el('div', { class: 'sub', text: item.sub, dir: 'auto' }) : null
    );
    li.append(glyphNode(item), texts);
    if (item.kind === 'person') li.append(personActions(item));
    return li;
  }

  function blockHead(title, count) {
    return UI.el('div', { class: 'block-head' }, UI.el('h2', { text: title }), count === undefined ? null : UI.el('span', { text: String(count) }));
  }

  function taskNode(task) {
    const t = I18n.t;
    return UI.el('li', { class: 'task' + (task.done ? ' done' : ''), 'data-id': task.id },
      UI.el('button', { type: 'button', class: 'task-check', role: 'checkbox', 'aria-checked': task.done ? 'true' : 'false',
        'aria-label': task.done ? t('task_open') : t('task_finish') }),
      UI.el('span', { class: 'task-text', text: task.text, dir: 'auto' }),
      UI.el('button', { type: 'button', class: 'remove-btn task-remove', 'aria-label': t('task_remove'), title: t('task_remove'), html: UI.icons.close })
    );
  }

  function tasksBlock() {
    const tasks = Store.state.tasks;
    if (!tasks.length) return null;
    const open = tasks.filter(t => !t.done);
    const recent = tasks.filter(t => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)).slice(0, 3);
    return UI.el('section', { class: 'block', 'aria-label': I18n.t('tasks_title') },
      blockHead(I18n.t('tasks_title'), open.length),
      UI.el('ul', { class: 'tasks' }, ...[...open.slice(0, 6), ...recent].map(taskNode)));
  }

  function timerNode(timer, now) {
    const ring = UI.el('span', { html: '<svg class="ring" viewBox="0 0 44 44" aria-hidden="true"><circle class="track" cx="22" cy="22" r="19"/><circle class="prog" cx="22" cy="22" r="19" pathLength="100"/></svg>' });
    const li = UI.el('li', { class: 'timer' + (timer.done ? ' done' : ''), 'data-timer': timer.id },
      ring.firstChild,
      UI.el('div', { class: 'texts' },
        UI.el('div', { class: 'time', text: timer.done ? I18n.t('timer_done') : Timers.format(Timers.remaining(timer, now)) }),
        timer.label ? UI.el('div', { class: 'sub', text: timer.label, dir: 'auto' }) : null),
      UI.el('button', { type: 'button', class: 'remove-btn timer-dismiss', 'aria-label': timer.done ? I18n.t('timer_dismiss') : I18n.t('timer_stop'),
        title: timer.done ? I18n.t('timer_dismiss') : I18n.t('timer_stop'), html: UI.icons.close })
    );
    li.querySelector('.prog').style.strokeDashoffset = timer.done ? 0 : String(100 * (1 - Timers.remaining(timer, now) / timer.total));
    return li;
  }

  function timersBlock(now) {
    const timers = Store.state.timers;
    if (!timers.length) return null;
    return UI.el('section', { class: 'block', 'aria-label': I18n.t('timers_title') },
      blockHead(I18n.t('timers_title'), timers.length), UI.el('ul', { class: 'timers' }, ...timers.map(t => timerNode(t, now))));
  }

  function renderHome() {
    const now = Date.now();
    const blocks = [];
    const tasks = S().homeTasks ? tasksBlock() : null;
    if (tasks) blocks.push(tasks);
    const timers = timersBlock(now);
    if (timers) blocks.push(timers);
    home.replaceChildren(...blocks);
    home.hidden = !blocks.length;
  }

  function updateTimers(now) {
    for (const li of home.querySelectorAll('.timer:not(.done)')) {
      const timer = Store.state.timers.find(t => t.id === li.dataset.timer);
      if (!timer) continue;
      const left = Timers.remaining(timer, now);
      li.querySelector('.time').textContent = Timers.format(left);
      li.querySelector('.prog').style.strokeDashoffset = String(100 * (1 - left / timer.total));
    }
  }

  function addTask(text) {
    const value = String(text).trim();
    if (!value) return false;
    Store.state.tasks.push({ id: Store.uid(), text: value, done: false, created: Date.now() });
    Store.changed('tasks');
    return true;
  }

  function toggleTask(id) {
    const task = Store.state.tasks.find(t => t.id === id);
    if (!task) return;
    task.done = !task.done;
    task.doneAt = task.done ? Date.now() : 0;
    Store.changed('tasks');
  }

  function removeTask(id) {
    Store.state.tasks = Store.state.tasks.filter(t => t.id !== id);
    Store.changed('tasks');
  }

  function clearDone() {
    const before = Store.state.tasks.length;
    Store.state.tasks = Store.state.tasks.filter(t => !t.done);
    if (Store.state.tasks.length !== before) Store.changed('tasks');
    flash(I18n.t('tasks_cleared'));
  }

  function personActions(item) {
    const p = item.person;
    const t = I18n.t;
    const box = UI.el('div', { class: 'actions' });
    const add = (icon, label) => box.append(UI.el('button', {
      type: 'button', class: 'action-btn', 'data-action': icon, 'aria-label': label + ' ' + item.label, title: label, html: UI.icons[icon]
    }));
    if (p.phones?.length) {
      add('call', t('call'));
      add('message', t('message'));
      add('whatsapp', t('whatsapp'));
    }
    if (p.emails?.length) add('email', t('email'));
    return box;
  }

  function personAction(item, action) {
    const p = item.person;
    Store.touch(item.key);
    if (action === 'call') withNumber(p, n => openUrl('tel:' + n));
    else if (action === 'message') withNumber(p, n => openUrl('sms:' + n));
    else if (action === 'whatsapp') withNumber(p, n => openUrl('https://wa.me/' + international(n), { mode: 'new' }));
    else if (action === 'email') openUrl('mailto:' + p.emails[0]);
  }

  function withNumber(person, run) {
    const phones = person.phones || [];
    if (phones.length <= 1) return run(phones[0]);
    const anchor = document.getElementById('r-' + selected) || input;
    UI.menu(person.name, phones.map(n => [n, () => run(n)]), anchor, input);
  }

  function international(num) {
    const digits = num.replace(/[^\d+]/g, '');
    const code = (S().countryCode || '').replace(/\D/g, '');
    if (digits.startsWith('+')) return digits.slice(1);
    if (digits.startsWith('00')) return digits.slice(2);
    if (code && digits.startsWith('0')) return code + digits.slice(1);
    if (code && !digits.startsWith(code)) return code + digits;
    return digits;
  }

  function updateSelection(reveal) {
    const node = nodes[selected] || null;
    if (marked && marked !== node) marked.setAttribute('aria-selected', 'false');
    if (node) {
      node.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', node.id);
      if (reveal) node.scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
    marked = node;
    const pigment = (rows[selected] && rows[selected].pigment) || '';
    if (searchBar.dataset.pigment !== pigment) searchBar.dataset.pigment = pigment;
  }

  function run(keep) {
    if (stale) reindex();
    if (isHome()) engineId = null;
    const parsed = Compose.parse(input.value, Store.state);
    const plan = Compose.plan(parsed, Store.state);
    if (!plan) {
      Search.cancel();
      paint(keep, parsed);
      return;
    }
    const hits = Search.query(plan, found => paint(keep, parsed, found));
    if (hits) paint(keep, parsed, hits);
  }

  function paint(keep, parsed, hits) {
    const composed = Compose.compose(input.value, Store.state, { engineId, parsed, hits });
    rows = composed.rows;
    chips = composed.chips;
    active = composed.active;
    selected = keep ? Math.min(selected, Math.max(0, rows.length - 1)) : 0;
    launcher.classList.toggle('searching', !isHome());
    render();
    renderChips();
  }

  function openUrl(url, opt) {
    if (!Links.safe(url)) {
      flash(I18n.t('blocked_url'), 2600);
      return false;
    }
    const o = opt && typeof opt === 'object' ? opt : { flip: !!opt };
    const newTab = o.mode ? o.mode === 'new' : Links.wantsNewTab(S(), o.kind, o.tab, o.flip);
    if (/^(tel|sms|mailto):/i.test(url)) {
      window.location.href = url;
    } else if (newTab) {
      window.open(url, '_blank', 'noopener');
    } else {
      window.location.href = url;
    }
    afterLeave();
    return true;
  }

  function openSet(urls) {
    let blocked = 0;
    for (const url of urls) {
      if (!Links.safe(url)) continue;
      const w = window.open(url, '_blank');
      if (w) w.opener = null;
      else blocked++;
    }
    if (blocked) flash(I18n.t('set_popup'), 5000);
    else afterLeave();
  }

  let multiPending = null;

  function openMulti(item) {
    const resume = multiPending && multiPending.key === input.value ? multiPending.urls : null;
    const urls = (resume || item.payload.map(p => p.url)).filter(Links.safe);
    const blocked = [];
    for (const url of urls) {
      const w = window.open(url, '_blank');
      if (w) w.opener = null;
      else blocked.push(url);
    }
    for (const p of item.payload) Store.touch('engine:' + p.id);
    if (blocked.length) {
      multiPending = { key: input.value, urls: blocked };
      flash(I18n.t('multi_blocked', { n: blocked.length }), 6000);
    } else {
      multiPending = null;
      afterLeave();
    }
  }

  function afterLeave() {
    if (S().clearAfter) {
      input.value = '';
      run();
    }
  }

  async function copy(text, message) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      const ta = UI.el('textarea', {});
      ta.value = text;
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    flash(message || I18n.t('copied'));
    input.focus({ preventScroll: true });
  }

  function expandSnippet(body, clipboardText) {
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const fmt = (pattern, fallback) => {
      const p = pattern || fallback;
      return p.replace(/yyyy|MM|dd|HH|mm|ss/g, t => ({
        yyyy: now.getFullYear(), MM: pad(now.getMonth() + 1), dd: pad(now.getDate()),
        HH: pad(now.getHours()), mm: pad(now.getMinutes()), ss: pad(now.getSeconds())
      })[t]);
    };
    return body.replace(/\{(date|time|datetime|clipboard)(?::([^}]+))?\}/g, (_, kind, pattern) => {
      if (kind === 'date') return fmt(pattern, 'yyyy-MM-dd');
      if (kind === 'time') return fmt(pattern, 'HH:mm');
      if (kind === 'datetime') return fmt(pattern, 'yyyy-MM-dd HH:mm');
      return clipboardText || '';
    });
  }

  async function activate(item, newTab) {
    if (!item) return;
    if (!item.transient) Store.touch(item.key);
    if (item.engineId) Store.touch('engine:' + item.engineId);
    switch (item.kind) {
      case 'link':
        openUrl(item.payload, { flip: newTab, kind: 'link', tab: item.tab });
        break;
      case 'set':
        openSet(item.payload);
        break;
      case 'web':
        if (item.isEngine) {
          input.value = item.engine.prefix + ' ';
          engineId = null;
          run();
          input.focus();
          break;
        }
        if (item.copyText) copy(item.copyText, I18n.t('paste_hint'));
        if (item.multi) { openMulti(item); break; }
        openUrl(item.payload, item.copyText ? { mode: 'new' } : { flip: newTab, kind: 'search' });
        break;
      case 'action':
        openUrl(item.payload, { flip: newTab, kind: 'link' });
        break;
      case 'tool':
        if (item.payload) copy(item.payload);
        break;
      case 'note-add': {
        const value = String(item.payload).trim();
        if (value) {
          Store.state.notes.push({ id: Store.uid(), text: value, time: Date.now() });
          Store.changed('notes');
          flash(I18n.t('note_added'));
        }
        input.value = S().prefixes.notes;
        run();
        input.focus();
        break;
      }
      case 'note':
        copy(item.payload);
        break;
      case 'person': {
        const p = item.person;
        if (p.phones?.length) withNumber(p, n => openUrl('tel:' + n));
        else if (p.emails?.length) openUrl('mailto:' + p.emails[0]);
        break;
      }
      case 'calc':
        copy(item.payload);
        break;
      case 'color':
        copy(item.payload);
        break;
      case 'snippet': {
        let clip = '';
        let fallback = false;
        if (/\{clipboard/.test(item.payload)) {
          const r = await ClipAccess.read({ mode: 'assist' });
          if (r.ok) clip = r.text;
          else { clip = Store.state.clips[0]?.text || ''; fallback = true; }
        }
        copy(expandSnippet(item.payload, clip), fallback ? I18n.t('clip_fallback') : undefined);
        break;
      }
      case 'clip':
        copy(item.payload);
        break;
      case 'command':
        command(item.payload);
        break;
      case 'task-add':
        if (addTask(item.payload)) flash(I18n.t('task_added'));
        input.value = S().prefixes.tasks + ' ';
        run();
        input.focus();
        break;
      case 'task':
        toggleTask(item.id);
        break;
      case 'timer':
        Timers.start(item.payload);
        flash(I18n.t('timer_started'));
        input.value = '';
        run();
        break;
    }
  }

  function secondary(item, anchor) {
    const entries = [];
    const t = I18n.t;
    const persistent = ['link', 'set', 'person', 'snippet', 'command'].includes(item.kind) || item.isEngine;
    if (persistent) {
      entries.push([t('aliases'), () => editAliases(item)]);
      const pinned = Store.state.pins.includes(item.key);
      entries.push([pinned ? t('unpin') : t('pin'), () => {
        Store.state.pins = pinned ? Store.state.pins.filter(k => k !== item.key) : [...Store.state.pins, item.key];
        Store.changed();
      }]);
    }
    if (item.kind === 'link' || (item.kind === 'web' && !item.isEngine) || (item.kind === 'action' && item.url)) {
      const kind = item.kind === 'web' ? 'search' : 'link';
      const usual = Links.wantsNewTab(S(), kind, item.tab, false);
      entries.push(usual ? [t('openSameTab'), () => openUrl(item.payload, { mode: 'same' })] : [t('openNewTab'), () => openUrl(item.payload, { mode: 'new' })]);
      entries.push([t('copy'), () => copy(item.payload)]);
      const owner = item.kind === 'link' ? Store.state.links.find(l => l.id === item.id) : null;
      if (owner) {
        const want = usual ? 'same' : 'new';
        const fallback = Links.wantsNewTab(S(), 'link', '', false) ? 'new' : 'same';
        entries.push([t(want === 'new' ? 'tab_always_new' : 'tab_always_same'), () => {
          owner.tab = want === fallback ? '' : want;
          Store.changed();
        }]);
      }
    }
    if (item.kind === 'link' && S().stripTrackers) {
      const cleaned = Links.clean(item.payload);
      if (cleaned.removed) entries.push([t('open_clean'), () => openUrl(cleaned.url, { kind: 'link', tab: item.tab })]);
    }
    if (item.kind === 'action' && item.url && !item.payload.startsWith('mailto:')) {
      entries.push([t('saveLink'), () => addLink({ url: item.payload, name: item.label })]);
    }
    if (item.kind === 'person' && item.id && item.id !== 'num') {
      entries.push([t('edit'), () => Panel.open('people', item.id)]);
      for (const n of item.person.phones || []) entries.push([n, () => copy(n)]);
    }
    if (item.kind === 'snippet') entries.push([t('edit'), () => Panel.open('snippets', item.id)]);
    if (item.kind === 'link') entries.push([t('edit'), () => Panel.open('links', item.id)]);
    if (item.kind === 'set') entries.push([t('edit'), () => Panel.open('sets', item.id)]);
    if (item.kind === 'tool' && item.payload) entries.push([t('copy'), () => copy(item.payload)]);
    if (item.alts) for (const [key, make] of item.alts) entries.push([t(key), () => copy(make())]);
    if (item.regen) entries.push([t('gen_again'), () => run(true)]);
    if (item.kind === 'link' || (item.kind === 'action' && item.url && !item.payload.startsWith('mailto:'))) {
      for (const [key, make] of Gen.linkFormats(item.kind === 'link' ? item.label : '', item.payload)) entries.push([t(key), () => copy(make())]);
    }
    if (item.kind === 'set') {
      const pairs = item.payload.map(u => ({ name: u.replace(/^https?:\/\//, '').replace(/\/$/, ''), url: u }));
      entries.push([t('lf_urls'), () => copy(Gen.linksAs('urls', pairs))]);
      entries.push([t('lf_md'), () => copy(Gen.linksAs('md', pairs))]);
    }
    if (item.kind === 'note') {
      entries.push([t('note_task'), () => {
        Store.state.tasks.push({ id: Store.uid(), text: item.payload, done: false, created: Date.now() });
        Store.state.notes = Store.state.notes.filter(n => n.id !== item.id);
        Store.changed('tasks');
        Store.changed('notes');
        flash(t('task_added'));
      }]);
      entries.push([t('saveSnippet'), () => {
        Store.state.snippets.push({ id: Store.uid(), trigger: '', title: '', body: item.payload, aliases: [] });
        Store.state.notes = Store.state.notes.filter(n => n.id !== item.id);
        Store.changed();
        flash(t('saved'));
      }]);
      if (/^https?:\/\/\S+$/i.test(item.payload.trim())) entries.push([t('saveLink'), () => addLink({ url: item.payload.trim(), name: '' })]);
      entries.push([t('copy'), () => copy(item.payload)]);
      entries.push([t('delete'), () => {
        Store.state.notes = Store.state.notes.filter(n => n.id !== item.id);
        Store.changed('notes');
      }]);
    }
    if (item.kind === 'calc' || item.kind === 'color') entries.push([t('copy'), () => copy(item.payload)]);
    if (item.kind === 'web' && !item.isEngine) entries.push([t('copy') + ': ' + item.label, () => copy(item.label)]);
    if (item.kind === 'task') {
      entries.push([item.done ? t('task_open') : t('task_finish'), () => toggleTask(item.id)]);
      entries.push([t('task_remove'), () => removeTask(item.id)]);
    }
    if (item.kind === 'clip') {
      entries.push([t('saveSnippet'), () => {
        Store.state.snippets.push({ id: Store.uid(), trigger: '', title: '', body: item.payload, aliases: [] });
        Store.changed();
        flash(t('saved'));
      }]);
      entries.push([t('delete'), () => {
        Store.state.clips = Store.state.clips.filter(c => c.id !== item.id);
        Store.changed('clips');
      }]);
    }
    UI.menu(item.label, entries, anchor, input);
  }

  function findSource(item) {
    const map = { link: 'links', set: 'sets', person: 'people', snippet: 'snippets' };
    if (item.isEngine) return Store.state.engines.find(e => e.id === item.id);
    if (map[item.kind]) return Store.state[map[item.kind]].find(x => x.id === item.id);
    return null;
  }

  function editAliases(item) {
    const source = findSource(item);
    const current = item.kind === 'command' ? (Store.state.commandAliases[item.id] || []) : (source?.aliases || []);
    UI.dialog(item.label, [{ name: 'aliases', label: I18n.t('col_aliases'), value: current.join(', ') }], v => {
      const aliases = Store.splitList(v.aliases);
      if (item.kind === 'command') Store.state.commandAliases[item.id] = aliases;
      else if (source) source.aliases = aliases;
      Store.changed();
    });
  }

  function withScheme(url) {
    return /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : 'https://' + url;
  }

  function addLink(prefill) {
    const p = prefill || {};
    if (p.url && S().stripTrackers) p.url = Links.clean(p.url).url;
    UI.dialog(I18n.t('cmd_add_link'), [
      { name: 'name', label: I18n.t('col_name'), value: p.name || '' },
      { name: 'url', label: I18n.t('col_url'), value: p.url || '', type: 'url' },
      { name: 'aliases', label: I18n.t('col_aliases') }
    ], v => {
      if (!v.name.trim() || !v.url.trim()) return;
      const url = withScheme(v.url.trim());
      if (!Links.safe(url)) { flash(I18n.t('blocked_url'), 2600); return; }
      Store.state.links.push({ id: Store.uid(), name: v.name.trim(), url, aliases: Store.splitList(v.aliases) });
      Store.changed();
      flash(I18n.t('saved'));
    });
  }

  function addSet() {
    UI.dialog(I18n.t('cmd_add_set'), [
      { name: 'name', label: I18n.t('col_name') },
      { name: 'urls', label: I18n.t('col_urls'), multiline: true },
      { name: 'aliases', label: I18n.t('col_aliases') }
    ], v => {
      const urls = v.urls.split(/\s+/).filter(Boolean).map(withScheme).filter(Links.safe);
      if (!v.name.trim() || !urls.length) return;
      Store.state.sets.push({ id: Store.uid(), name: v.name.trim(), urls, aliases: Store.splitList(v.aliases) });
      Store.changed();
      flash(I18n.t('saved'));
    });
  }

  function addPerson() {
    UI.dialog(I18n.t('cmd_add_person'), [
      { name: 'name', label: I18n.t('col_name') },
      { name: 'phones', label: I18n.t('col_phones'), type: 'tel' },
      { name: 'emails', label: I18n.t('col_emails'), type: 'email' },
      { name: 'aliases', label: I18n.t('col_aliases') }
    ], v => {
      if (!v.name.trim()) return;
      Store.state.people.push({ id: Store.uid(), name: v.name.trim(), phones: Store.splitList(v.phones),
        emails: Store.splitList(v.emails), aliases: Store.splitList(v.aliases) });
      Store.changed();
      flash(I18n.t('saved'));
    });
  }

  function addSnippet(body) {
    UI.dialog(I18n.t('cmd_add_snippet'), [
      { name: 'trigger', label: I18n.t('col_trigger') },
      { name: 'title', label: I18n.t('col_title') },
      { name: 'body', label: I18n.t('col_body') + '  {date} {time} {clipboard}', multiline: true, value: body || '' }
    ], v => {
      if (!v.body) return;
      Store.state.snippets.push({ id: Store.uid(), trigger: v.trigger.trim(), title: v.title.trim(), body: v.body, aliases: [] });
      Store.changed();
      flash(I18n.t('saved'));
    });
  }

  function storeClip(text) {
    const settings = S();
    if (!settings.clipEnabled || !text || !text.trim() || text.length > 100000) return false;
    const kind = Sensitive.classify(text);
    if (kind && settings.sensitivePolicy === 'skip') return false;
    const now = Date.now();
    const clips = Store.state.clips.filter(c => c.text !== text);
    clips.unshift({ id: Store.uid(), text, time: now, hidden: !!kind,
      expires: kind && settings.sensitivePolicy === 'expire' ? now + 60000 : 0 });
    Store.state.clips = prune(clips);
    Store.changed('clips');
    return true;
  }

  function prune(clips) {
    const now = Date.now();
    let out = clips.filter(c => !c.expires || c.expires > now);
    if (S().clipDays > 0) out = out.filter(c => now - c.time < S().clipDays * 86400000);
    if (S().clipMax > 0) out = out.slice(0, S().clipMax);
    return out;
  }

  async function captureClipboard(explicit) {
    const r = await ClipAccess.read({ mode: explicit ? 'manual' : 'auto' });
    if (!r.ok) {
      if (explicit) flash(I18n.t(r.reason === 'unsupported' ? 'clip_unsupported' : 'clip_blocked_help'), 4200);
      return;
    }
    if (!r.text) { if (explicit) flash(I18n.t('clip_empty')); return; }
    if (Store.state.clips[0]?.text === r.text) { if (explicit) flash(I18n.t('saved')); return; }
    if (storeClip(r.text)) flash(I18n.t('saved'));
  }

  function ingestClip(text) {
    if (text && storeClip(text)) flash(I18n.t('saved'));
  }

  function exportAll() {
    UI.download('tacit-backup.json', JSON.stringify({ tacit_backup: 1, ...Store.state }, null, 2), 'application/json');
  }

  function exportEncrypted() {
    if (!Backup.supported()) {
      flash(I18n.t('enc_unsupported'), 4200);
      return;
    }
    UI.dialog(I18n.t('enc_title'), [
      { name: 'pass', label: I18n.t('enc_pass'), type: 'password' },
      { name: 'again', label: I18n.t('enc_again'), type: 'password' }
    ], async v => {
      if (v.pass.length < 8) { flash(I18n.t('enc_short'), 3200); return; }
      if (v.pass !== v.again) { flash(I18n.t('enc_mismatch'), 3200); return; }
      const body = await Backup.encrypt(JSON.stringify({ tacit_backup: 1, ...Store.state }), v.pass);
      UI.download('tacit-backup.enc.json', body, 'application/json');
    });
  }

  function applyImport(data) {
    delete data.tacit_backup;
    Store.replace(data);
    Timers.restore();
    flash(I18n.t('saved'));
  }

  function unlockImport(box) {
    if (!Backup.supported()) {
      flash(I18n.t('enc_unsupported'), 4200);
      return;
    }
    UI.dialog(I18n.t('enc_unlock'), [{ name: 'pass', label: I18n.t('enc_pass'), type: 'password' }], async v => {
      const plain = await Backup.decrypt(box, v.pass);
      if (plain === null) { flash(I18n.t('enc_wrong'), 3600); return; }
      try { applyImport(JSON.parse(plain)); } catch (e) { flash('JSON?'); }
    });
  }

  async function importAll() {
    const text = await UI.pickFile('application/json,.json');
    if (!text) return;
    try {
      const data = JSON.parse(text);
      if (Backup.isEncrypted(data)) unlockImport(data);
      else applyImport(data);
    } catch (e) {
      flash('JSON?');
    }
  }

  async function cleanClipboard() {
    const r = await ClipAccess.read({ mode: 'manual' });
    if (!r.ok) {
      flash(I18n.t(r.reason === 'unsupported' ? 'clip_unsupported' : 'clip_blocked_help'), 4200);
      return;
    }
    const text = (r.text || '').trim();
    if (!/^https?:\/\/\S+$/i.test(text)) { flash(I18n.t('clean_nolink')); return; }
    const out = Links.clean(text);
    if (!out.removed) { flash(I18n.t('clean_none'), 2400); return; }
    copy(out.url, I18n.t('clean_done'));
  }

  function copyLinks() {
    const t = I18n.t;
    const links = Store.state.links.filter(l => l.name && l.url && Links.safe(l.url));
    if (!links.length) { flash(t('links_none')); return; }
    const entries = ['md', 'urls', 'csv', 'json'].map(f => [t('lf_' + f), () => copy(Gen.linksAs(f, links), t('links_copied', { n: links.length }))]);
    entries.push([t('lf_html'), () => {
      UI.download('tacit-links.html', Gen.linksAs('html', links), 'text/html');
      flash(t('links_saved'));
    }]);
    UI.menu(t('cmd_copy_links'), entries, input, input);
  }

  function command(id) {
    switch (id) {
      case 'panel': Panel.open(); break;
      case 'theme': toggleTheme(); break;
      case 'clock': S().clock = !S().clock; Store.changed('settings'); break;
      case 'lang': S().lang = I18n.lang === 'ar' ? 'en' : 'ar'; Store.changed(); break;
      case 'add-link': addLink(); break;
      case 'add-person': addPerson(); break;
      case 'add-snippet': addSnippet(); break;
      case 'add-set': addSet(); break;
      case 'clean-clip': cleanClipboard(); break;
      case 'export-enc': exportEncrypted(); break;
      case 'notes':
        input.value = S().prefixes.notes;
        run();
        input.focus();
        return;
      case 'save-clip': captureClipboard(true); break;
      case 'clear-clip':
        if (confirm(I18n.t('data_clear_clip_confirm'))) { Store.state.clips = []; Store.changed('clips'); }
        break;
      case 'clear-tasks': clearDone(); break;
      case 'uuid': copy(Gen.parse('uuid')[0].payload); break;
      case 'password': copy(Gen.password('')); break;
      case 'copy-links': copyLinks(); break;
      case 'timestamp': copy(String(Math.floor(Date.now() / 1000))); break;
      case 'export': exportAll(); break;
      case 'import': importAll(); break;
      case 'keys': UI.info(I18n.t('keys_title'), UI.keysNode()); break;
    }
    if (id !== 'panel') {
      input.value = '';
      run();
    }
  }

  function move(delta) {
    if (!rows.length) return;
    const visualDelta = S().barBottom ? -delta : delta;
    selected = Math.max(0, Math.min(rows.length - 1, selected + visualDelta));
    updateSelection(true);
  }

  function columns() {
    const tracks = getComputedStyle(list).gridTemplateColumns;
    return tracks && tracks !== 'none' ? tracks.split(' ').length : 1;
  }

  function moveGrid(dx, dy) {
    if (!rows.length) return;
    const flip = root.dir === 'rtl' ? -1 : 1;
    selected = Math.max(0, Math.min(rows.length - 1, selected + dx * flip + dy * columns()));
    updateSelection(true);
  }

  function rowOf(target) {
    const li = target.closest('.result, .tile');
    return li ? { li, index: Number(li.dataset.index) } : null;
  }

  list.addEventListener('click', e => {
    const hit = rowOf(e.target);
    const item = hit && rows[hit.index];
    if (!item) return;
    selected = hit.index;
    const button = e.target.closest('.action-btn');
    if (button) {
      updateSelection();
      personAction(item, button.dataset.action);
      return;
    }
    activate(item, e.ctrlKey || e.metaKey);
  });

  region.addEventListener('scroll', () => { scrolled = true; }, { passive: true });

  list.addEventListener('contextmenu', e => {
    const hit = rowOf(e.target);
    const item = hit && rows[hit.index];
    if (!item) return;
    e.preventDefault();
    selected = hit.index;
    updateSelection();
    secondary(item, hit.li);
  });

  list.addEventListener('touchstart', e => {
    const hit = rowOf(e.target);
    if (!hit) return;
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => {
      const item = rows[hit.index];
      if (!item) return;
      selected = hit.index;
      secondary(item, hit.li);
    }, 550);
  }, { passive: true });

  const cancelPress = () => clearTimeout(pressTimer);
  list.addEventListener('touchend', cancelPress);
  list.addEventListener('touchcancel', cancelPress);
  list.addEventListener('touchmove', cancelPress, { passive: true });

  enginesEl.addEventListener('click', e => {
    const chip = e.target.closest('.chip');
    if (chip) searchWith(chip.dataset.id, e.ctrlKey || e.metaKey);
  });

  enginesEl.addEventListener('mousedown', e => {
    if (e.target.closest('.chip')) e.preventDefault();
  });

  home.addEventListener('click', e => {
    const check = e.target.closest('.task-check');
    if (check) { toggleTask(check.closest('.task').dataset.id); return; }
    const remove = e.target.closest('.task-remove');
    if (remove) { removeTask(remove.closest('.task').dataset.id); return; }
    const stop = e.target.closest('.timer-dismiss');
    if (stop) Timers.dismiss(stop.closest('.timer').dataset.timer);
  });

  input.addEventListener('input', () => run());

  input.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.altKey || e.key === 'Enter' || e.key === 'Tab' || e.key.startsWith('Arrow')) Search.flush();
    const homeMode = isHome();
    if (e.key === 'ArrowDown') { e.preventDefault(); if (homeMode) moveGrid(0, 1); else move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (homeMode) moveGrid(0, -1); else move(-1); }
    else if (homeMode && e.key === 'ArrowRight') { e.preventDefault(); moveGrid(1, 0); }
    else if (homeMode && e.key === 'ArrowLeft') { e.preventDefault(); moveGrid(-1, 0); }
    else if (e.key === 'Enter' && e.altKey) {
      e.preventDefault();
      if (rows[selected]) secondary(rows[selected], document.getElementById('r-' + selected) || input);
    }
    else if (e.key === 'Enter') { e.preventDefault(); activate(rows[selected], e.ctrlKey || e.metaKey); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      if (!homeMode && chips.length) cycleEngine(e.shiftKey ? -1 : 1);
      else if (rows[selected]) secondary(rows[selected], document.getElementById('r-' + selected) || input);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (input.value) { input.value = ''; run(); }
      else input.blur();
    } else if (e.altKey && /^[1-9]$/.test(e.key)) {
      e.preventDefault();
      const i = Number(e.key) - 1;
      if (rows[i]) { selected = i; activate(rows[i], e.ctrlKey || e.metaKey); }
    }
  });

  searchBar.addEventListener('submit', e => e.preventDefault());
  $('panel-button').addEventListener('click', () => Panel.open());
  themeButton.addEventListener('click', () => { toggleTheme(); input.focus({ preventScroll: true }); });

  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === ',') { e.preventDefault(); Panel.toggle(); return; }
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyT') { e.preventDefault(); toggleTheme(); return; }
    const typing = e.target.closest('input, textarea, select, [contenteditable]');
    if (Panel.isOpen() || UI.menuOpen || document.querySelector('.dialog-backdrop')) return;
    if (!typing && e.key === '/') { e.preventDefault(); input.focus(); return; }
    if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) {
      input.focus();
    }
  });

  window.addEventListener('focus', () => {
    if (!S().clipEnabled || !S().clipCaptureOnFocus || Panel.isOpen()) return;
    const now = Date.now();
    if (now - lastAutoRead < 3000) return;
    lastAutoRead = now;
    captureClipboard(false);
  });

  window.addEventListener('pageshow', e => {
    if (!e.persisted) return;
    tick(true);
    input.focus({ preventScroll: true });
  });

  document.addEventListener('copy', () => {
    if (!S().clipEnabled) return;
    const text = String(window.getSelection() || '');
    if (text) storeClip(text);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    tick();
    updateTimers(Date.now());
    updateTitle();
    if (!Panel.isOpen()) input.focus({ preventScroll: true });
  });

  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

  Store.onChange(scope => {
    if (scope === 'tasks' || scope === 'timers' || scope === 'notes') {
      if (isHome()) renderHome();
      else if (!Panel.isOpen()) {
        const current = Compose.parse(input.value, Store.state).scope;
        if ((scope === 'tasks' && current === 'task') || (scope === 'notes' && current === 'note')) run(true);
      }
      updateTitle();
      return;
    }
    applyLight();
    if (scope === 'settings') return;
    if (scope === 'all') stale = true;
    if (!Panel.isOpen()) run();
  });

  function handleUrlQuery() {
    const params = new URLSearchParams(location.search);
    const q = params.get('q');
    if (q === null) return false;
    input.value = q;
    run();
    Search.flush();
    history.replaceState(null, '', location.pathname + location.hash);
    if (params.get('go') === '1' && rows[0]) activate(rows[0], false);
    return true;
  }

  function init() {
    Store.state.clips = prune(Store.state.clips);
    Store.pruneUsage();
    Timers.on({
      tick: now => { updateTimers(now); updateTitle(); },
      finish: timer => flash(I18n.t('timer_done') + (timer.label ? ': ' + timer.label : ''), 6000)
    });
    applySettings();
    Timers.restore();
    if (!handleUrlQuery()) run();
    updateTitle();
    input.focus({ preventScroll: true });
    const unlock = () => { if (Timers.running().length) Timers.unlock(); };
    document.addEventListener('pointerdown', unlock, { once: true, capture: true });
    document.addEventListener('keydown', unlock, { once: true, capture: true });
    setInterval(() => { if (!document.hidden) tick(); }, 15000);
    setInterval(() => { if (!document.hidden && !input.value) nextPlaceholder(); }, 7000);
    const idle = window.requestIdleCallback || (fn => setTimeout(fn, 1));
    idle(() => Search.start(), { timeout: 300 });
    if (document.readyState === 'complete') idle(settleIn);
    else window.addEventListener('load', () => idle(settleIn), { once: true });
  }

  function settleIn() {
    Panel.warm();
    if ('serviceWorker' in navigator && window.isSecureContext) {
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register('sw.js').catch(() => {});
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (hadController) announce(I18n.t('update_ready'), I18n.t('update_reload'), () => location.reload());
      });
    }
  }

  return { init, run, refresh: run, command, copy, flash, addLink, addPerson, addSnippet, exportAll, exportEncrypted, importAll, captureClipboard, ingestClip, applySettings,
    get input() { return input; } };
})();
