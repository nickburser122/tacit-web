const Panel = (() => {
  let loading = null;
  let view = null;

  function inject(tag, attrs) {
    return new Promise((resolve, reject) => {
      const node = Object.assign(document.createElement(tag), attrs);
      node.onload = resolve;
      node.onerror = () => {
        node.remove();
        reject(new Error('load'));
      };
      document.head.append(node);
    });
  }

  function load() {
    if (!loading) {
      loading = Promise.all([
        inject('link', { rel: 'stylesheet', href: 'css/panel.css' }),
        inject('script', { src: 'js/panel.js' })
      ]).then(() => { view = PanelView; });
      loading.catch(() => { loading = null; });
    }
    return loading;
  }

  function open(tab, rowId) {
    if (view) view.open(tab, rowId);
    else load().then(() => view.open(tab, rowId), () => App.flash(I18n.t('panel_failed'), 3200));
  }

  return {
    open,
    warm: () => load().catch(() => {}),
    toggle: () => (view ? view.toggle() : open()),
    isOpen: () => !!view && view.isOpen()
  };
})();
