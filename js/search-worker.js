importScripts('normalize.js', 'engine.js');

self.onmessage = ({ data }) => {
  if (data.config) Engine.configure(data.config);
  if (data.items) {
    Engine.setItems(data.items);
    Engine.warm();
    self.postMessage({ ready: data.generation });
  }
  if (data.id) {
    const hits = Engine.search(data.text, data.limit, data.kinds ? new Set(data.kinds) : null);
    self.postMessage({ id: data.id, generation: data.generation, hits: hits.map(h => [h.item.i, h.raw]) });
  }
};
