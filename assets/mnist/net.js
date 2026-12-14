// A tiny CNN runtime for the MNIST demo: runs the exported Keras members (Conv2D, BatchNorm,
// ReLU, Add, Flatten, global average pooling, Dense) in plain JavaScript. Tensors are
// height x width x channels in one Float32Array, the same layout Keras uses.
(function (root) {
  "use strict";

  function f16(bits) { // IEEE half -> float
    var s = bits & 0x8000 ? -1 : 1, e = (bits >> 10) & 0x1f, m = bits & 0x3ff;
    if (e === 0) return s * m * 5.960464477539063e-8;
    if (e === 31) return m ? NaN : s * Infinity;
    return s * (1 + m / 1024) * Math.pow(2, e - 15);
  }

  function readArrays(manifest, buffer) {
    var u16 = new Uint16Array(buffer), table = new Float32Array(65536), i;
    for (i = 0; i < 65536; i++) table[i] = f16(i);
    function get(ref) {
      var off = ref[0], n = ref[1], out = new Float32Array(n);
      if (ref[2] === "f32") out.set(new Float32Array(buffer, off, n));
      else for (i = 0; i < n; i++) out[i] = table[u16[off / 2 + i]];
      return out;
    }
    manifest.members.forEach(function (mem) {
      mem.ops.forEach(function (op) {
        ["w", "b", "scale", "shift"].forEach(function (k) { if (op[k]) op[k] = get(op[k]); });
      });
    });
    return manifest;
  }

  function T(h, w, c, data) { return { h: h, w: w, c: c, data: data || new Float32Array(h * w * c) }; }

  function conv(x, op) {
    var kh = op.k[0], kw = op.k[1], cin = op.k[2], cout = op.k[3], s = op.stride, oh, ow, pt = 0, pl = 0;
    if (op.pad === "same") { // TensorFlow's SAME padding: extra row/column goes after
      oh = Math.ceil(x.h / s); ow = Math.ceil(x.w / s);
      pt = Math.floor(Math.max((oh - 1) * s + kh - x.h, 0) / 2);
      pl = Math.floor(Math.max((ow - 1) * s + kw - x.w, 0) / 2);
    } else { oh = Math.floor((x.h - kh) / s) + 1; ow = Math.floor((x.w - kw) / s) + 1; }
    var y = T(oh, ow, cout), W = op.w, X = x.data, Y = y.data, B = op.b, relu = op.act === "relu";
    var acc = new Float32Array(cout);
    for (var oy = 0; oy < oh; oy++) for (var ox = 0; ox < ow; ox++) {
      acc.set(B);
      for (var ky = 0; ky < kh; ky++) {
        var iy = oy * s + ky - pt; if (iy < 0 || iy >= x.h) continue;
        for (var kx = 0; kx < kw; kx++) {
          var ix = ox * s + kx - pl; if (ix < 0 || ix >= x.w) continue;
          var xo = (iy * x.w + ix) * cin, wo = (ky * kw + kx) * cin * cout;
          for (var ci = 0; ci < cin; ci++) {
            var v = X[xo + ci]; if (v === 0) continue;
            var wb = wo + ci * cout;
            for (var co = 0; co < cout; co++) acc[co] += v * W[wb + co];
          }
        }
      }
      var yo = (oy * ow + ox) * cout;
      for (var c = 0; c < cout; c++) Y[yo + c] = relu && acc[c] < 0 ? 0 : acc[c];
    }
    return y;
  }

  function affine(x, op) {
    var y = T(x.h, x.w, x.c), n = x.h * x.w, c = x.c, S = op.scale, H = op.shift;
    for (var p = 0; p < n; p++) for (var k = 0; k < c; k++) y.data[p * c + k] = x.data[p * c + k] * S[k] + H[k];
    return y;
  }

  function relu(x) { var y = T(x.h, x.w, x.c); for (var i = 0; i < x.data.length; i++) y.data[i] = x.data[i] > 0 ? x.data[i] : 0; return y; }
  function add(a, b) { var y = T(a.h, a.w, a.c); for (var i = 0; i < a.data.length; i++) y.data[i] = a.data[i] + b.data[i]; return y; }
  function gap(x) {
    var y = T(1, 1, x.c), n = x.h * x.w;
    for (var p = 0; p < n; p++) for (var k = 0; k < x.c; k++) y.data[k] += x.data[p * x.c + k];
    for (k = 0; k < x.c; k++) y.data[k] /= n;
    return y;
  }
  function dense(x, op) {
    var nin = op.k[0], nout = op.k[1], y = T(1, 1, nout), W = op.w;
    y.data.set(op.b);
    for (var i = 0; i < nin; i++) { var v = x.data[i]; if (v === 0) continue; for (var o = 0; o < nout; o++) y.data[o] += v * W[i * nout + o]; }
    if (op.act === "softmax") {
      var mx = -Infinity, sum = 0;
      for (o = 0; o < nout; o++) mx = Math.max(mx, y.data[o]);
      for (o = 0; o < nout; o++) { y.data[o] = Math.exp(y.data[o] - mx); sum += y.data[o]; }
      for (o = 0; o < nout; o++) y.data[o] /= sum;
    } else if (op.act === "relu") y = relu(y);
    return y;
  }

  // Runs one member on a 28x28 standardised image. `keep` (optional) collects named outputs.
  function runMember(mem, img, keep) {
    var out = {};
    mem.ops.forEach(function (op) {
      var a = out[op.in[0]], r;
      switch (op.type) {
        case "Input": r = T(28, 28, 1, img); break;
        case "Conv2D": r = conv(a, op); break;
        case "BatchNormalization": r = affine(a, op); break;
        case "Activation": r = op.act === "relu" ? relu(a) : a; break;
        case "Add": r = add(a, out[op.in[1]]); break;
        case "GlobalAveragePooling2D": r = gap(a); break;
        case "Flatten": r = T(1, 1, a.data.length, a.data); break;
        case "Identity": r = a; break;
        case "Dense": r = dense(a, op); break;
        default: throw new Error("op " + op.type);
      }
      out[op.name] = r;
    });
    if (keep) keep[mem.name] = out;
    return out[mem.ops[mem.ops.length - 1].name].data;
  }

  root.MnistNet = { readArrays: readArrays, runMember: runMember };
})(typeof self !== "undefined" ? self : globalThis);
