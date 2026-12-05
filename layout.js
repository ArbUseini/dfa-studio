// Keep expensive graph layouts off the UI thread.
importScripts("viz-global.js");
const ready = Viz.instance();
self.onmessage = async ({data}) => {
  const viz = await ready;
  self.postMessage(viz.renderString(data, { format: "svg" }));
};
