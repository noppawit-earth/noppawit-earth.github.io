// Runs the 12 networks off the main thread so drawing stays smooth.
importScripts("net.js");
var ready = Promise.all([
  fetch("model.json").then(function (r) { return r.json(); }),
  fetch("weights.bin").then(function (r) { return r.arrayBuffer(); })
]).then(function (a) { var m = MnistNet.readArrays(a[0], a[1]); postMessage({ type: "ready" }); return m; })
  .catch(function (e) { postMessage({ type: "error", message: String(e) }); });

onmessage = function (e) {
  ready.then(function (model) {
    if (!model) return;
    var t0 = performance.now(), avg = new Float64Array(10), votes = [];
    model.members.forEach(function (mem) {
      var p = MnistNet.runMember(mem, e.data.img);
      for (var k = 0; k < 10; k++) avg[k] += p[k] / model.members.length;
      votes.push({ name: mem.name, probs: Array.from(p) });
    });
    postMessage({ type: "result", id: e.data.id, probs: Array.from(avg), votes: votes, ms: performance.now() - t0 });
  });
};
