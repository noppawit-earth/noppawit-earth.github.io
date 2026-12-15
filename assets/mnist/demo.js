// Drawing canvas -> MNIST-style 28x28 input -> 12 CNNs in a Web Worker -> averaged probabilities.
(function () {
  "use strict";
  var MEAN = 0.13099172711372375, STD = 0.3085159957408905, SIZE = 420, BRUSH = 27;
  var root = document.getElementById("md");
  if (!root || !window.Worker) return;
  var cv = root.querySelector(".md-canvas"), ctx = cv.getContext("2d", { willReadFrequently: true });
  var digitEl = root.querySelector(".md-digit"), confEl = root.querySelector(".md-conf"), statusEl = root.querySelector(".md-status");
  var bars = root.querySelector(".md-bars"), seen = root.querySelector(".md-seen").getContext("2d"), votesEl = root.querySelector(".md-votes");
  var worker = null, loaded = false, busy = false, pending = null, reqId = 0, drawing = false, last = null;

  for (var d = 0; d < 10; d++) bars.insertAdjacentHTML("beforeend",
    '<div class="md-col"><span class="md-val"></span><span class="md-track"><i></i></span><span class="md-lab">' + d + "</span></div>");
  var cols = bars.querySelectorAll(".md-col");

  function clear() {
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, SIZE, SIZE);
    seen.fillStyle = "#000"; seen.fillRect(0, 0, 28, 28);
    show(null);
  }

  function boot() {
    if (worker) return;
    worker = new Worker("/assets/mnist/worker.js");
    statusEl.textContent = "Loading the 12 networks (11 MB, once)…";
    worker.onmessage = function (e) {
      var m = e.data;
      if (m.type === "ready") { loaded = true; statusEl.textContent = "Ready. Draw a digit."; if (pending) send(); }
      else if (m.type === "error") statusEl.textContent = "Could not load the model: " + m.message;
      else if (m.type === "result") {
        busy = false;
        if (m.id === reqId) show(m);
        if (pending) send();
      }
    };
  }

  function pos(e) { var r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * SIZE / r.width, (e.clientY - r.top) * SIZE / r.height]; }
  function dot(p) { ctx.beginPath(); ctx.arc(p[0], p[1], BRUSH / 2, 0, 2 * Math.PI); ctx.fill(); }
  cv.addEventListener("pointerdown", function (e) {
    boot(); drawing = true; last = pos(e); cv.setPointerCapture(e.pointerId);
    ctx.fillStyle = ctx.strokeStyle = "#fff"; ctx.lineWidth = BRUSH; ctx.lineCap = ctx.lineJoin = "round"; dot(last);
    e.preventDefault();
  });
  cv.addEventListener("pointermove", function (e) {
    if (!drawing) return;
    var p = pos(e); ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(p[0], p[1]); ctx.stroke(); last = p;
  });
  function end() { if (!drawing) return; drawing = false; predict(); }
  cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
  root.querySelector(".md-clear").addEventListener("click", function () { reqId++; pending = null; clear(); });

  function predict() {
    var px = ctx.getImageData(0, 0, SIZE, SIZE).data, gray = new Float32Array(SIZE * SIZE);
    for (var i = 0; i < gray.length; i++) gray[i] = Math.max(px[4 * i], px[4 * i + 1], px[4 * i + 2]);
    var img = MnistPre.centerDigit(gray, SIZE, SIZE);
    if (!img) { reqId++; pending = null; show(null); return; }
    var im = seen.createImageData(28, 28);
    for (i = 0; i < 784; i++) { var v = Math.min(255, Math.max(0, Math.floor(img[i]))); im.data[4 * i] = im.data[4 * i + 1] = im.data[4 * i + 2] = v; im.data[4 * i + 3] = 255; }
    seen.putImageData(im, 0, 0);
    pending = { id: ++reqId, img: MnistPre.normalize(img, MEAN, STD) };
    if (!loaded) return;
    statusEl.textContent = "Thinking…";
    send();
  }
  function send() { if (busy || !pending) return; busy = true; worker.postMessage(pending); pending = null; }

  function pct(p) { return (p * 100).toFixed(p >= 0.995 || p < 0.1 ? 1 : 0) + "%"; }
  function show(m) {
    var top = -1;
    if (m) top = m.probs.indexOf(Math.max.apply(null, m.probs));
    digitEl.textContent = m ? top : "?"; digitEl.classList.toggle("empty", !m);
    confEl.textContent = m ? "Confidence " + (m.probs[top] * 100).toFixed(1) + "%" : "Draw a digit in the black box";
    for (var d = 0; d < 10; d++) {
      var p = m ? m.probs[d] : 0;
      cols[d].classList.toggle("on", d === top);
      cols[d].querySelector("i").style.height = (p * 100).toFixed(1) + "%";
      cols[d].querySelector(".md-val").textContent = p >= 0.02 ? Math.round(p * 100) + "%" : "";
    }
    root.classList.toggle("unsure", !!m && m.probs[top] < 0.6);
    votesEl.innerHTML = m ? m.votes.map(function (v) {
      var k = v.probs.indexOf(Math.max.apply(null, v.probs)), parts = v.name.split("_s"), fam = parts[0] === "vgg" ? "VGG" : "ResNet";
      return '<li class="' + (k === top ? "" : "odd") + '" title="' + fam + ", seed " + parts[1] + ": " + pct(v.probs[k]) + '"><b>' + k + "</b><span>" + fam + " " + parts[1] + "</span></li>";
    }).join("") : "";
    if (m) statusEl.textContent = "12 networks ran on your device in " + Math.round(m.ms) + " ms.";
    else if (loaded) statusEl.textContent = "Ready. Draw a digit.";
  }

  clear();
  statusEl.textContent = "The networks load when you start drawing.";
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (es) { if (es.some(function (x) { return x.isIntersecting; })) { boot(); io.disconnect(); } }, { rootMargin: "200px" });
    io.observe(root);
  }
})();
