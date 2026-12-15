// The app's preprocessing (mnist_digit/preprocess.py), ported: crop the ink, scale the longest side
// to 20 px with a Lanczos filter, centre by mass in a 28x28 frame, standardise.
(function (root) {
  "use strict";
  var SIDE = 28, BOX = 20, INK = 50, MIN_INK = 20;

  function lanczos(x) {
    if (x === 0) return 1;
    if (x <= -3 || x >= 3) return 0;
    var px = Math.PI * x;
    return (Math.sin(px) / px) * (Math.sin(px / 3) / (px / 3));
  }

  // One resampling pass along a line, as Pillow does it (filter widened by the scale when shrinking).
  function weights(inSize, outSize) {
    var scale = inSize / outSize, fs = Math.max(scale, 1), support = 3 * fs, out = [];
    for (var o = 0; o < outSize; o++) {
      var centre = (o + 0.5) * scale, lo = Math.max(0, Math.floor(centre - support + 0.5)),
          hi = Math.min(inSize, Math.floor(centre + support + 0.5)), w = [], sum = 0;
      for (var i = lo; i < hi; i++) { var v = lanczos((i - centre + 0.5) / fs); w.push(v); sum += v; }
      for (var j = 0; j < w.length; j++) w[j] = sum ? w[j] / sum : 0;
      out.push({ lo: lo, w: w });
    }
    return out;
  }
  function roundHalfEven(v) { var r = Math.round(v); return (Math.abs(v % 1) === 0.5 && r % 2) ? r - 1 : r; } // Python round()
  function clip8(v) { v = Math.round(v); return v < 0 ? 0 : v > 255 ? 255 : v; }

  function resize(src, w, h, nw, nh) { // horizontal pass, then vertical, rounding to 8 bits between
    var wx = weights(w, nw), wy = weights(h, nh), tmp = new Float32Array(nw * h), dst = new Float32Array(nw * nh);
    for (var y = 0; y < h; y++) for (var x = 0; x < nw; x++) {
      var k = wx[x], s = 0; for (var i = 0; i < k.w.length; i++) s += src[y * w + k.lo + i] * k.w[i];
      tmp[y * nw + x] = clip8(s);
    }
    for (y = 0; y < nh; y++) for (x = 0; x < nw; x++) {
      var q = wy[y], t = 0; for (i = 0; i < q.w.length; i++) t += tmp[(q.lo + i) * nw + x] * q.w[i];
      dst[y * nw + x] = clip8(t);
    }
    return dst;
  }

  // gray: Float32Array (w*h), white ink on black, 0-255. Returns a 28x28 Float32Array (0-255) or null.
  function centerDigit(gray, w, h) {
    var x0 = w, x1 = -1, y0 = h, y1 = -1, n = 0, mx = 0;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var v = gray[y * w + x]; if (v > mx) mx = v;
      if (v > INK) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (mx < 10 || n < MIN_INK) return null;
    var cw = x1 - x0 + 1, ch = y1 - y0 + 1, crop = new Float32Array(cw * ch);
    for (y = 0; y < ch; y++) for (x = 0; x < cw; x++) crop[y * cw + x] = Math.round(gray[(y + y0) * w + x + x0]);
    var scale = BOX / Math.max(cw, ch), nw = Math.max(1, roundHalfEven(cw * scale)), nh = Math.max(1, roundHalfEven(ch * scale));
    var small = resize(crop, cw, ch, nw, nh), canvas = new Float32Array(SIDE * SIDE);
    var top = Math.floor((SIDE - nh) / 2), left = Math.floor((SIDE - nw) / 2);
    for (y = 0; y < nh; y++) for (x = 0; x < nw; x++) canvas[(top + y) * SIDE + left + x] = small[y * nw + x];
    var m = 0, cy = 0, cx = 0;
    for (y = 0; y < SIDE; y++) for (x = 0; x < SIDE; x++) { var p = canvas[y * SIDE + x]; m += p; cy += p * y; cx += p * x; }
    var dy = roundHalfEven(SIDE / 2 - cy / m), dx = roundHalfEven(SIDE / 2 - cx / m), out = new Float32Array(SIDE * SIDE);
    for (y = 0; y < SIDE; y++) for (x = 0; x < SIDE; x++) {
      var sy = y - dy, sx = x - dx;
      if (sy >= 0 && sy < SIDE && sx >= 0 && sx < SIDE) out[y * SIDE + x] = canvas[sy * SIDE + sx];
    }
    return out;
  }

  function normalize(img, mean, std) {
    var out = new Float32Array(img.length);
    for (var i = 0; i < img.length; i++) out[i] = (Math.min(255, Math.max(0, Math.floor(img[i]))) / 255 - mean) / (std + 1e-7);
    return out;
  }

  root.MnistPre = { centerDigit: centerDigit, normalize: normalize };
})(typeof self !== "undefined" ? self : globalThis);
