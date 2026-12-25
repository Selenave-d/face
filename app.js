/* 纸上的小人 —— 程序手绘的纸面小人
 * 零依赖，双击即跑。一个种子推出一个人，三层结构：
 *   基因 —— 这个人"是谁"：一个 seed 推出的所有稳定特征（颅骨、五官、发型、身材、姓名）
 *   神态 —— 他"正在做什么"：转头看指针、眨眼、呼吸、嘟囔
 *   笔触 —— "画成什么样"：填充式笔尖带、双线套印、8fps 线条沸腾
 *
 * 做法：
 *   颅骨是一个参数化 3D 壳（超椭球 + 鼓包 + 方感），每帧只做旋转+投影，
 *   轮廓是从点云按角度分桶取最远距离再平滑得到的剪影；
 *   五官贴在壳面上的局部切平面坐标系（feld）里，转头时自然透视变形；
 *   线条不是 ctx.stroke，而是沿法向抖动、两端收尖的填充色带；
 *   身体与头共用同一套笔和同一盘淡色，肩、袖、裤、鞋都是细线淡填。
 */
'use strict';

/* ================= 随机数 ================= */

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// 字符串标签混入种子（FNV），让"眼睛大小"和"头发形状"走各自的流
function labelSeed(seed, label) {
  let h = 2166136261;
  for (let i = 0; i < label.length; i++) {
    h ^= label.charCodeAt(i); h = Math.imul(h, 16777619);
  }
  return (seed ^ (h >>> 0)) >>> 0;
}
// 随机流：整数种子先做 splitmix 式强散列（相邻种子也不相关），
// 再扔掉 8 个值拉开差距，提供 range/int/pick/chance/weighted
function strom(seed, label) {
  let a = label !== undefined ? labelSeed(seed, label) : seed;
  a = Math.imul(a ^ (a >>> 16), 2246822519);
  a = Math.imul(a ^ (a >>> 13), 3266489917);
  a = (a ^ (a >>> 16)) >>> 0;
  const r = mulberry32(a * 2654435761 % 4294967296);
  for (let i = 0; i < 8; i++) r();
  return {
    n: r,
    range: (a, b) => a + r() * (b - a),
    int: (a, b) => Math.floor(r() * (b - a + 1)),
    pick: (arr) => arr[Math.floor(r() * arr.length)],
    chance: (p) => r() < p,
    weighted: (pairs) => {
      let sum = 0;
      for (const p of pairs) sum += p[1];
      let x = r() * sum;
      for (const p of pairs) { x -= p[1]; if (x <= 0) return p[0]; }
      return pairs[pairs.length - 1][0];
    },
  };
}
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };

/* ================= 调色板：OKLCH ================= */

function oklch(l, c, h) {
  const hr = (h % 360 + 360) % 360 * Math.PI / 180;
  const a = c * Math.cos(hr), b = c * Math.sin(hr);
  const L = l + 0.3963377774 * a + 0.2158037573 * b;
  const M = l - 0.1055613458 * a - 0.0638541728 * b;
  const S = l - 0.0894841775 * a - 1.291485548 * b;
  const l3 = L * L * L, m3 = M * M * M, s3 = S * S * S;
  const gam = (v) => v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  const q = (v) => Math.round(clamp(gam(v), 0, 1) * 255);
  return `rgb(${q(4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3)},${q(-1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3)},${q(-0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3)})`;
}

// 发色分布贴合日常街头：黑与深棕为主，灰白/浅棕少量，亮彩色罕见
// （分段取色：50% 近黑、30% 深棕、17% 灰白浅棕、3% 亮色）
const HAAR_SCHWARZ = [[.24, .02, 300], [.27, .025, 292], [.3, .03, 285]];
const HAAR_BRAUN = [[.34, .07, 58], [.38, .08, 50], [.42, .09, 46], [.46, .1, 40]];
const HAAR_HELL = [[.62, .012, 280], [.72, .08, 76], [.78, .01, 90]];
const HAAR_BUNT = [[.7, .115, 355], [.63, .12, 305], [.72, .095, 190], [.6, .11, 252]];
// 服装色池：莫兰迪式低饱和（米白/燕麦/雾蓝/灰粉/鼠尾草绿/灰紫），大面积色块不抢线
const STOFF_POOL = [[.86, .02, 90], [.82, .035, 75], [.78, .035, 230], [.8, .03, 15], [.8, .03, 150], [.78, .025, 300]];
const pickIdx = (t, arr) => arr[Math.min(arr.length - 1, Math.floor(t * arr.length))];
function haarFarbe(t) {
  if (t < .5) return pickIdx(t / .5, HAAR_SCHWARZ);
  if (t < .8) return pickIdx((t - .5) / .3, HAAR_BRAUN);
  if (t < .97) return pickIdx((t - .8) / .17, HAAR_HELL);
  return pickIdx((t - .97) / .03, HAAR_BUNT);
}

function makePalette(p) {
  // 东亚暖白/浅米肤色：暖色相、极低的彩度，个体间只有细微差别
  const hautH = 62 + p.hautT * 26;
  const haar = haarFarbe(p.haarT);
  const stoff = pickIdx(p.akzentT, STOFF_POOL);
  const tinteL = .25 + p.tinteT * .05;
  return {
    tinte: oklch(tinteL, .03, 282),
    tinteWeich: oklch(tinteL + .28, .02, 282),
    haut: oklch(.955, .011, hautH),
    hautTief: oklch(.905, .02, hautH),
    schatten: 'rgba(40,30,60,0.075)',
    akzent: oklch(.72, .115, 28),
    haar: oklch(haar[0], haar[1], haar[2]),
    haarDunkel: haar[0] < .5,
    stoff: oklch(stoff[0], stoff[1], stoff[2]),
    stoffTief: oklch(stoff[0] - .2, stoff[1] * 1.05, stoff[2]),
    // 裤子明度略低但仍低饱和，不要纯黑深棕大色块
    hose: oklch(Math.max(.56, stoff[0] - .24), Math.min(.045, stoff[1] * 1.1), stoff[2]),
    schuh: oklch(.42, .035, 50),
    pflaster: oklch(.93, .03, 80),
  };
}
const PAPIER = oklch(.972, .006, 84);
const PAPIER_DUNKEL = oklch(.86, .01, 84);

/* ================= 笔触：填充色带式的笔 =================
 * 一条"线"= 沿路径法向抖动、两端按 spitz 收尖的填充多边形；
 * 默认再叠一遍半宽、抖得更厉害、透明度 0.32 的套印。
 * 噪声表按 spur（笔画名）缓存，混入按 8fps 量化的 tick —— 线条在沸腾。
 */

const STIFT_GROB = 12, STIFT_FEIN = 40, STIFT_N = 52;

function stiftNoise(fnv) {
  // 52 个随机节点：前 12 个低频、后 40 个高频
  const arr = new Float32Array(STIFT_N);
  for (let i = 0; i < STIFT_N; i++) arr[i] = fnv() * 2 - 1;
  return arr;
}
// Catmull-Rom 在节点数组上取值（低频段 + 0.35 高频段）
function noiseAt(arr, u) {
  const seg = (off, n, t) => {
    const x = t * (n - 3), i = Math.floor(x), f = x - i;
    const g = (k) => arr[off + clamp(k, 0, n - 1)];
    const p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2);
    return .5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f);
  };
  return seg(0, STIFT_GROB, u) + .35 * seg(STIFT_GROB, STIFT_FEIN, u);
}

// 去重 → （可选）Catmull-Rom 平滑 → 按弧长 0.028 重采样
function stiftResample(pts, closed, glatt) {
  let src = pts;
  if (!closed) {
    src = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(pts[i].x - src[src.length - 1].x, pts[i].y - src[src.length - 1].y);
      if (d > 1e-7) src.push(pts[i]);
    }
  }
  if (src.length < 2) return src;
  if (glatt && src.length > 2) {
    const n = src.length, at = (i) => closed ? src[(i % n + n) % n] : src[clamp(i, 0, n - 1)];
    const sm = [], last = closed ? n : n - 1;
    for (let i = 0; i < last; i++) {
      const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
      for (let k = 0; k < 6; k++) {
        const t = k / 6, t2 = t * t, t3 = t2 * t;
        sm.push({
          x: .5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
          y: .5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
        });
      }
    }
    if (!closed) sm.push(src[n - 1]);
    src = sm;
  }
  let total = 0;
  const segs = closed ? src.length : src.length - 1;
  for (let i = 0; i < segs; i++) {
    const a = src[i], b = src[(i + 1) % src.length];
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  if (total < 1e-6) return src;
  const count = Math.max(6, Math.min(140, Math.round(total / .028)));
  const step = total / count, out = [src[0]];
  let carry = 0;
  for (let i = 0; i < segs; i++) {
    const a = src[i], b = src[(i + 1) % src.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-9) continue;
    let t0 = 0;
    while (carry + (1 - t0) * len >= step) {
      t0 += (step - carry) / len;
      out.push({ x: a.x + (b.x - a.x) * t0, y: a.y + (b.y - a.y) * t0 });
      carry = 0;
    }
    carry += (1 - t0) * len;
  }
  if (!closed) {
    const lastP = src[src.length - 1], tail = out[out.length - 1];
    if (Math.hypot(lastP.x - tail.x, lastP.y - tail.y) > step * .5) out.push(lastP); else out[out.length - 1] = lastP;
  } else {
    // 闭合路径首尾重叠一小段，接缝处的笔尖压力才连续
    const wrap = Math.max(2, Math.round(out.length * .035));
    for (let i = 0; i < wrap; i++) out.push(out[i % out.length]);
  }
  return out;
}

function pathNormals(pts) {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
    return { x: -dy / len, y: dx / len };
  });
}
function fillPoly(ctx, pts, color, alpha) {
  ctx.save();
  ctx.globalAlpha *= alpha;   // 乘法：吃外层已设的透明（侧滑旧人末段淡出要罩住全部笔画）；无外层时 *=1 行为不变
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
function scaleAround(pts, k, dx = 0, dy = 0) {
  let cx = 0, cy = 0;
  for (const p of pts) { cx += p.x; cy += p.y; }
  cx /= pts.length; cy /= pts.length;
  return pts.map((p) => ({ x: cx + (p.x - cx) * k + dx, y: cy + (p.y - cy) * k + dy }));
}

function makeStift(ctx, seed, tinte, breitenSkala, tick) {
  const cache = new Map();
  const tickMix = Math.imul(tick | 0, 2654435761) >>> 0;
  // 每条 spur 两张噪声表：稳的 + 随 tick 沸腾的，按路径长短混合
  const noiseFor = (spur, ruhigGrad) => {
    const key = ruhigGrad <= 0 ? spur + '!' : ruhigGrad >= 1 ? spur : spur + '#' + Math.round(ruhigGrad * 8);
    let hit = cache.get(key);
    if (hit) return hit;
    const base = labelSeed(seed, spur);
    const still = stiftNoise(mulberry32(base));
    let arr;
    if (ruhigGrad <= 0) arr = still;
    else {
      const lively = new Float32Array(STIFT_N);
      const r1 = mulberry32(base), r2 = mulberry32((base ^ tickMix) >>> 0);
      for (let i = 0; i < 6; i++) { r1(); r2(); }
      for (let i = 0; i < STIFT_N; i++) lively[i] = (r1() * 2 - 1) * .62 + (r2() * 2 - 1) * .5;
      arr = new Float32Array(STIFT_N);
      for (let i = 0; i < STIFT_N; i++) arr[i] = still[i] * (1 - ruhigGrad) + lively[i] * ruhigGrad;
    }
    cache.set(key, arr);
    return arr;
  };
  // 套印错位：每颗头固定的微小平移/缩放
  const reg = noiseFor('register', 0);
  const regA = reg[0] * Math.PI, regD = .008 + Math.abs(reg[1]) * .008;
  const register = { dx: Math.cos(regA) * regD, dy: Math.sin(regA) * regD, skal: 1 + reg[2] * .015 };

  // 色带：中心线沿法向抖动，半宽按 sin(πu)^.35 收尖
  function band(pts, w, wackel, noise, spitz) {
    const nrm = pathNormals(pts), n = pts.length - 1, left = [], right = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const off = noiseAt(noise, u) * wackel;
      const druck = Math.min(1, Math.pow(Math.sin(Math.PI * clamp(u, 0, 1)), .35));
      const halb = w * ((1 - spitz + spitz * druck) * (.9 + .1 * noiseAt(noise, (u + .37) % 1))) / 2;
      const nx = nrm[i].x, ny = nrm[i].y;
      const mx = pts[i].x + nx * off, my = pts[i].y + ny * off;
      left.push({ x: mx + nx * halb, y: my + ny * halb });
      right.push({ x: mx - nx * halb, y: my - ny * halb });
    }
    right.reverse();
    return left.concat(right);
  }

  function zug(roh, opt = {}) {
    if (roh.length < 2) return;
    const pts = roh.map((p) => ({ x: p.x, y: p.y }));
    const w = (opt.w ?? .024) * breitenSkala;
    const farbe = opt.farbe ?? tinte;
    const deckung = opt.deckung ?? .9;
    const closed = !!opt.geschlossen;
    const pts2 = stiftResample(pts, closed, !opt.eckig);
    if (pts2.length < 2) return;
    let len = 0;
    for (let i = 1; i < pts2.length; i++) len += Math.hypot(pts2[i].x - pts2[i - 1].x, pts2[i].y - pts2[i - 1].y);
    const wackel = (opt.wackel ?? .007) * Math.max(.5, Math.min(1, len / .5));
    const ruhigGrad = opt.ruhig ? 0 : clamp((len - .4) / .8, 0, 1);
    const spitz = opt.spitz ?? .75;
    fillPoly(ctx, band(pts2, w, wackel, noiseFor(opt.spur || '?', ruhigGrad), spitz), farbe, deckung);
    if (!opt.einlagig) {
      fillPoly(ctx, band(pts2, w * .5, wackel * 1.7 + .004, noiseFor((opt.spur || '?') + '~', ruhigGrad), spitz), farbe, deckung * .32);
    }
  }

  function flaeche(roh, opt = {}) {
    if (roh.length < 3) return;
    const pts = roh.map((p) => ({ x: p.x, y: p.y }));
    let rs = stiftResample(pts, true, !opt.eckig);
    if (opt.spur) {
      const noise = noiseFor(opt.spur, 0), nrm = pathNormals(rs), amp = opt.wackel ?? .006;
      rs = rs.map((p, i) => ({ x: p.x + nrm[i].x * noiseAt(noise, i / (rs.length - 1)) * amp, y: p.y + nrm[i].y * noiseAt(noise, i / (rs.length - 1)) * amp }));
    }
    const deckung = opt.deckung ?? 1;
    if (!opt.trocken) {
      const off = scaleAround(rs, register.skal, register.dx, register.dy);
      fillPoly(ctx, scaleAround(off, 1.03), opt.farbe, deckung * .14);
    }
    fillPoly(ctx, rs, opt.farbe, deckung);
  }

  // 圆点：其实是 wobbly 的小多边形，可选沿壳面切向压扁
  function punkt(p, radius, farbe, opt = {}) {
    if (radius <= 0) return;
    const noise = noiseFor(opt.spur ?? 'punkt', 0);
    const deckung = opt.deckung ?? 1;
    const streck = opt.streck ?? 1;
    const quetschen = .86 + Math.abs(noise[7]) * .16;
    const dreh = (opt.dreh ?? 0) + noise[6] * .6;
    const cosD = Math.cos(dreh), sinD = Math.sin(dreh);
    const cx = p.x + noise[4] * radius * .07, cy = p.y + noise[5] * radius * .07;
    const fx = opt.feld?.ex ?? { x: 1, y: 0 }, fy = opt.feld?.ey ?? { x: 0, y: 1 };
    const fsx = opt.feld?.fx ?? 1, fsy = opt.feld?.fy ?? 1;
    const anz = Math.max(8, Math.min(24, Math.round(6.2832 * radius / .028)));
    const pts = [];
    for (let i = 0; i < anz; i++) {
      const a = i / anz * 6.2832;
      const ex = Math.cos(a) * radius * streck, ey = Math.sin(a) * radius * quetschen;
      const rx = ex * cosD - ey * sinD, ry = ex * sinD + ey * cosD;
      pts.push({ x: cx + fx.x * rx * fsx + fy.x * ry * fsy, y: cy + fx.y * rx * fsx + fy.y * ry * fsy });
    }
    const nrm = pathNormals(pts), amp = Math.min(.007, radius * .15);
    const wob = pts.map((q, i) => ({ x: q.x + nrm[i].x * noiseAt(noise, i / (pts.length - 1)) * amp, y: q.y + nrm[i].y * noiseAt(noise, i / (pts.length - 1)) * amp }));
    if (!opt.ohneSaum) fillPoly(ctx, scaleAround(wob, 1.07), farbe, deckung * .16);
    fillPoly(ctx, wob, farbe, deckung * .94);
  }

  return { zug, flaeche, punkt };
}

// 线宽随头的大小亚线性缩放：大头不会让线等比变粗
const stiftSkala = (mass) => clamp(Math.pow(95 / Math.max(1, mass), .4), .62, 1.3);

/* 手绘虚线框：按边独立取整地逐段模拟（原 clip.js 就地生长，photo 征集令也要用——收进引擎）。
 * 全部段共用一个 spur——整圈共享同一张噪声表、同相位呼吸，读作一笔画成的一个物；
 * farbe 不传走笔自己的墨色（clip 失物框），传了用指定色（photo 征集令的锈红） */
function gestrichelt(s, x, y, bw, bh, spur, pitch, anteil = .6, farbe) {
  const kanten = [
    [{ x, y }, { x: x + bw, y }], [{ x: x + bw, y }, { x: x + bw, y: y + bh }],
    [{ x: x + bw, y: y + bh }, { x, y: y + bh }], [{ x, y: y + bh }, { x, y }],
  ];
  for (const [a, e] of kanten) {
    const len = Math.hypot(e.x - a.x, e.y - a.y);
    const n = Math.max(2, Math.round(len / pitch));   // 该边段数
    const t = len / n;
    for (let i = 0; i < n; i++) {
      const u0 = i * t, u1 = (i + anteil) * t;        // 实线占节距的 anteil
      s.zug([
        { x: a.x + (e.x - a.x) * u0 / len, y: a.y + (e.y - a.y) * u0 / len },
        { x: a.x + (e.x - a.x) * u1 / len, y: a.y + (e.y - a.y) * u1 / len },
      ], { spur, w: 1.2, deckung: .8, eckig: true, ...(farbe ? { farbe } : {}) });
    }
  }
}

/* ================= 颅骨：参数化壳 + 剪影 ================= */

const KAMERA = 4.2;

// 壳面点：超椭球 + 顶部锥度 + 随机鼓包 + 方感
function schaedelPunkt(u, v, k) {
  const cv = Math.cos(v);
  const s = v / (Math.PI / 2);
  const c1 = (k.scheitelHoch + k.kegel) / 2, c2 = (k.scheitelHoch - k.kegel) / 2;
  let w = 1 + c1 * s + c2 * s * s;
  w *= 1 + k.beule * Math.sin(s * Math.PI + k.beulenPhase) * Math.cos(u + k.beulenPhase * 2.3) * .045;
  const kastig = 1 + k.kastig * .26 * (.5 * Math.sin(2 * v) ** 2 + .5 * (cv * Math.sin(2 * u)) ** 2);
  return { x: k.rx * cv * Math.sin(u) * w * kastig, y: k.ry * Math.sin(v) * kastig, z: k.rz * cv * Math.cos(u) * w * kastig };
}
function schaedelNormale(u, v, k) {
  const e = .012;
  const p = schaedelPunkt(u, v, k), pu = schaedelPunkt(u + e, v, k), pv = schaedelPunkt(u, v + e, k);
  const ax = pu.x - p.x, ay = pu.y - p.y, az = pu.z - p.z;
  const bx = pv.x - p.x, by = pv.y - p.y, bz = pv.z - p.z;
  let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len; ny /= len; nz /= len;
  if (nx * p.x + ny * p.y + nz * p.z < 0) { nx = -nx; ny = -ny; nz = -nz; }
  return { x: nx, y: ny, z: nz };
}
function rotMatrix(pose) {
  const cy = Math.cos(pose.yaw), sy = Math.sin(pose.yaw);
  const cp = Math.cos(pose.pitch), sp = Math.sin(pose.pitch);
  const cr = Math.cos(pose.roll), sr = Math.sin(pose.roll);
  return [
    cr * cy - sr * sp * sy, -sr * cp, cr * sy + sr * sp * cy,
    sr * cy + cr * sp * sy, cr * cp, sr * sy - cr * sp * cy,
    -cp * sy, sp, cp * cy,
  ];
}
function rotPunkt(m, p) {
  return { x: m[0] * p.x + m[1] * p.y + m[2] * p.z, y: m[3] * p.x + m[4] * p.y + m[5] * p.z, z: m[6] * p.x + m[7] * p.y + m[8] * p.z };
}
// 弱透视投影；y 轴翻转到屏幕方向
function projekt(p) {
  const n = KAMERA / (KAMERA - p.z);
  return { x: p.x * n, y: -p.y * n, z: p.z, s: n };
}

// 点云：贵几何只算一次，之后每帧只旋转投影
function wolkeErstellen(k, nu, nv, vVonFn, vBisFn, dickeFn) {
  const xyz = new Float32Array((nu + 1) * (nv + 1) * 3);
  let f = 0;
  for (let i = 0; i <= nu; i++) {
    const u = -Math.PI + (i / nu) * Math.PI * 2;
    const v0 = vVonFn(u), v1 = vBisFn(u);
    if (v1 === v0) continue;
    for (let j = 0; j <= nv; j++) {
      const v = v0 + (v1 - v0) * j / nv;
      const p = schaedelPunkt(u, v, k);
      if (dickeFn) {
        const d = dickeFn(u, v);
        if (d !== 0) {
          const n = schaedelNormale(u, v, k);
          p.x += n.x * d; p.y += n.y * d; p.z += n.z * d;
        }
      }
      xyz[f++] = p.x; xyz[f++] = p.y; xyz[f++] = p.z;
    }
  }
  return { xyz, n: f / 3 };
}

// 剪影：按角度分桶取最远的点，填空、平滑，再按角度重建多边形
function silhouettenGlaettung(radien, bins, passes, von, bis) {
  const tmp = new Float32Array(bins);
  for (let p = 0; p < passes; p++) {
    for (let n = von; n <= bis; n++) {
      const o = (n % bins + bins) % bins;
      let sum = 0, wsum = 0;
      for (let a = -3; a <= 3; a++) {
        const j = n + a;
        if (j < von || j > bis) continue;
        const v = radien[(j % bins + bins) % bins];
        if (v === 0) continue;
        const w = 1 / (1 + a * a);
        sum += v * w; wsum += w;
      }
      tmp[o] = wsum ? sum / wsum : radien[o];
    }
    for (let n = von; n <= bis; n++) {
      const o = (n % bins + bins) % bins;
      radien[o] = tmp[o];
    }
  }
}
function silhouettesAusWolke(wolke, m, opt = {}) {
  const bins = opt.bins ?? 96;
  const r2 = new Float32Array(bins);
  const scale = bins / 6.28318531;
  const { xyz, n } = wolke;
  let hinterR2 = null;
  if (opt.hinter && opt.hinter.length) {
    hinterR2 = new Float32Array(opt.hinter.length);
    for (let i = 0; i < opt.hinter.length; i++) {
      const p = opt.hinter[i];
      hinterR2[i] = p.x * p.x + p.y * p.y;
    }
  }
  const hBins = opt.hinter ? opt.hinter.length / 6.28318531 : 0;
  for (let i = 0, j = 0; i < n; i++, j += 3) {
    const rp = rotPunkt(m, { x: xyz[j], y: xyz[j + 1], z: xyz[j + 2] });
    const f = KAMERA / (KAMERA - rp.z);
    const px = rp.x * f, py = -rp.y * f;
    const rr = px * px + py * py;
    const ang = Math.atan2(py, px) + Math.PI;
    if (hinterR2 && rp.z < -.15) {
      let hb = (ang * hBins) | 0;
      hb = clamp(hb, 0, hinterR2.length - 1);
      if (rr <= hinterR2[hb]) continue;   // 被颅骨挡住的后侧点
    }
    let b = (ang * scale) | 0;
    b = clamp(b, 0, bins - 1);
    if (rr > r2[b]) r2[b] = rr;
  }
  const radien = new Float32Array(bins);
  for (let i = 0; i < bins; i++) radien[i] = Math.sqrt(r2[i]);
  // 空桶插值（只做整圈剪影；头发那种局部弧要靠空桶判断边界，不能填）
  if (opt.bogenUm === undefined) for (let i = 0; i < bins; i++) {
    if (radien[i] > 0) continue;
    let a = i, b = i, guard = 0;
    while (radien[(a - 1 + bins) % bins] === 0 && guard++ < bins) a--;
    guard = 0;
    while (radien[(b + 1) % bins] === 0 && guard++ < bins) b++;
    const va = radien[(a - 1 + bins) % bins], vb = radien[(b + 1) % bins];
    if (va === 0 || vb === 0) continue;
    const span = b - a + 2;
    for (let k = a; k <= b; k++) radien[(k % bins + bins) % bins] = va + (vb - va) * (k - a + 1) / span;
    i = b;
  }
  const emit = (von, bis) => {
    const pts = [];
    for (let i = von; i <= bis; i++) {
      const o = (i % bins + bins) % bins;
      const ang = -Math.PI + (o + .5) / bins * Math.PI * 2;
      pts.push({ x: Math.cos(ang) * radien[o], y: Math.sin(ang) * radien[o] });
    }
    return pts;
  };
  if (opt.bogenUm === undefined) {
    silhouettenGlaettung(radien, bins, opt.glaetten ?? 3, 0, bins - 1);
    return emit(0, bins - 1);
  }
  // 只要围绕某个角度的连续弧（用于头发：头顶那半圈）
  let center = ((opt.bogenUm + Math.PI) * scale | 0);
  center = ((center % bins) + bins) % bins;
  const besetzt = (b) => radien[((b % bins) + bins) % bins] > 0;
  if (!besetzt(center)) {
    for (let d = 1; d < bins; d++) {
      if (besetzt(center + d)) { center = (center + d) % bins; break; }
      if (besetzt(center - d)) { center = ((center - d) + bins) % bins; break; }
    }
  }
  if (!besetzt(center)) return [];
  const luecke = Math.max(2, Math.round(bins / 48));
  const laufe = (dir) => {
    let last = 0, leer = 0;
    for (let i = 1; i < bins; i++) {
      if (besetzt(center + dir * i)) { last = i; leer = 0; }
      else if (++leer > luecke) break;
    }
    return last;
  };
  let links = laufe(-1), rechts = laufe(1);
  if (links + rechts + 1 >= bins) { links = Math.floor((bins - 1) / 2); rechts = bins - 1 - links; }
  for (let d = -links; d <= rechts; d++) {
    const o = ((center + d) % bins + bins) % bins;
    if (!radien[o]) radien[o] = (radien[(o - 1 + bins) % bins] + radien[(o + 1) % bins]) / 2;
  }
  silhouettenGlaettung(radien, bins, opt.glaetten ?? 2, center - links, center + rechts);
  return emit(center - links, center + rechts);
}

// feld：壳面上 (u,v) 处的局部坐标系 —— 五官都贴在这里
function feldAn(u, v, ctx3d) {
  const { kopf, m, refU, refV } = ctx3d;
  const e = .012;
  const p0 = projekt(rotPunkt(m, schaedelPunkt(u, v, kopf)));
  const pu = projekt(rotPunkt(m, schaedelPunkt(u + e, v, kopf)));
  const pv = projekt(rotPunkt(m, schaedelPunkt(u, v + e, kopf)));
  const exx = (pu.x - p0.x) / e, exy = (pu.y - p0.y) / e;
  const eyx = (pv.x - p0.x) / e, eyy = (pv.y - p0.y) / e;
  const du = Math.hypot(exx, exy) || 1e-6, dv = Math.hypot(eyx, eyy) || 1e-6;
  const n3 = rotPunkt(m, schaedelNormale(u, v, kopf));
  const feld = {
    x: p0.x, y: p0.y, z: p0.z,
    ex: { x: exx / du, y: exy / du },
    ey: { x: eyx / dv, y: eyy / dv },
    fx: du / refU, fy: dv / refV,
    nrm: { x: n3.x, y: -n3.y },
    nz: n3.z,
    to(a, b, n) {
      let r = this.x + this.ex.x * a * this.fx + this.ey.x * b * this.fy;
      let s = this.y + this.ex.y * a * this.fx + this.ey.y * b * this.fy;
      if (n) { r += this.nrm.x * n; s += this.nrm.y * n; }
      return { x: r, y: s };
    },
  };
  return feld;
}
// 参考刻度：正面 (0,0) 处的导数长度，用来抵消壳面拉伸
function feldReferenz(kopf) {
  const e = .012, m = rotMatrix({ yaw: 0, pitch: 0, roll: 0 });
  const p0 = projekt(rotPunkt(m, schaedelPunkt(0, 0, kopf)));
  const pu = projekt(rotPunkt(m, schaedelPunkt(e, 0, kopf)));
  const pv = projekt(rotPunkt(m, schaedelPunkt(0, e, kopf)));
  return { refU: Math.hypot(pu.x - p0.x, pu.y - p0.y) / e, refV: Math.hypot(pv.x - p0.x, pv.y - p0.y) / e };
}
// 3D 点直接投影（耳朵、辫子、帽子用）
function punkt3d(x, y, z, ctx3d) {
  const p = projekt(rotPunkt(m0(ctx3d), { x, y, z }));
  return { x: p.x, y: p.y };
}
function m0(c) { return c.m; }

/* ================= 基因：一个 seed 一个人 ================= */
/* 变体目录保持不变，权重调成日常街头的人群分布。 */

// 杏眼/细眼/豆豆眼居多，大圆眶少见，搞怪眼（x_x、星星、涂鸦）极罕见
const AUGEN_W = [['punkt', 1.8], ['knopf', 1.8], ['ring', .5], ['mandel', 2.2], ['strich', 1.4], ['zwinker', .3], ['schlaefrig', 1.2], ['weit', .5], ['offen', .9], ['froh', 1], ['kreuz', .03], ['stern', .03], ['kritzel', .06]];
const NASEN_W = [['haken', 1.4], ['komma', 1.4], ['strich', 1.1], ['welle', .8], ['knopf', 1], ['lang', 1.2], ['punkte', 1]];
const MUENDER_W = [['strich', 1], ['laecheln', 2], ['klein', 1], ['welle', .8], ['offen', .8], ['lippen', .9], ['grinsen', 1.2], ['zaehne', .8], ['hasenzahn', .7], ['schief', 1], ['press', .9], ['zickzack', .6]];
// 常见款为主：侧分/短发/齐刘海/丸子头/辫子；爆炸头与卷发云极罕见
const HAAR_W = [['keine', .9], ['flaum', 1], ['haube', 1.8], ['pony', 1.8], ['locken', .5], ['stacheln', .9], ['antenne', .15], ['seitenscheitel', 2.2], ['lockenwolke', .05], ['igel', .9], ['zoepfe', 1.1], ['dutt', 1.3], ['afro', .05]];
// 帽饰整体少见
const DECKUNG_W = [['keine', 16], ['stirnband', .8], ['kappe', .8], ['hut', .4], ['kopfhoerer', .5]];
// 眼镜常见
const BRILLE_W = [['keine', 6], ['rund', 1.5], ['eckig', 1.2], ['halbmond', .8]];
// 胡须稀少
const BART_W = [['keiner', 30], ['stoppeln', .8], ['schnauz', .4], ['stoppelschnauz', .3]];
// 雀斑少见，红晕清淡地保留
const BACKE_W = [['keine', 2.4], ['rosig', 3], ['punkte', 1.2], ['sommersprossen', .6]];
const BRAUE_W = [['keine', 2], ['duenn', 2], ['dick', 1.2], ['hoch', 1.2], ['schraeg', 1], ['sorge', .8]];
// 表情表：头像页与一墙脸放大视图共用（drawHead 按 head.gesicht 覆写五官选型）
const GESICHT_FORMEN = {
  froh: { auge: 'froh', mund: 'laecheln' },
  boese: { braue: 'schraeg', mund: 'zickzack' },
  traurig: { braue: 'sorge', mund: 'welle' },
  muede: { auge: 'schlaefrig' },
  staune: { auge: 'weit', mund: 'offen', braue: 'hoch' },   // 惊：瞪眼缩瞳 + 小张嘴 + 高挑眉——三件都是现成变体的组合，零新绘制
};
const GESICHT_FOLGE = ['', 'froh', 'boese', 'traurig', 'muede', 'staune'];   // 循环顺序：日常→笑→怒→难过→困→惊
// 表情呼吸律：情绪改呼吸的节律与幅度（周期乘数→速率÷之；实感参考：放松 15-20 次/分、酣睡更慢更深）
const ATEM_MASS = {
  froh: { periode: 1.1, amp: 1.1 },    // 轻快
  boese: { periode: .8, amp: 1.25 },   // 粗重急促
  traurig: { periode: 1.2, amp: .7 },  // 浅而滞
  muede: { periode: 1.6, amp: 1.3 },   // 酣睡：慢而深
  staune: { periode: 1, amp: .1 },     // 屏息：几乎停摆（lerp 自然给出「松一口气」的回弹）
};
const KRAGEN_W = [['keiner', 1.5], ['v', 2], ['rund', 2], ['schal', .7]];
// 肩半宽：肩型档位（schmal .82 / breit 1.14 / 标准 .98）× 颅宽——drawNeck 肩垫与 drawBody 衣片
// 两处逐字同式收编一处（改档位只动这里）
const schulterHW = (ko, rx) => rx * (ko.schulter === 'schmal' ? .82 : ko.schulter === 'breit' ? 1.14 : .98);
const ZEICHEN_W = [['keine', 6], ['augenringe', 1], ['schraffur', 1], ['stirnfalten', 1], ['wangenbogen', 1.4], ['muttermal', 1]];
const ZIERRAT_W = [['keiner', 7], ['ohrring', 1.2], ['pflaster', .8]];
// 这些发型会盖住头顶，发带/便帽/耳机就不出现了
const HOHE_FRISUREN = new Set(['haube', 'pony', 'seitenscheitel', 'lockenwolke', 'igel', 'zoepfe', 'dutt', 'afro']);
// 侧分/刺猬/双辫/丸子：发壳薄、额带箍得住，stirnband 放行（帽仍走原过滤）
const STIRNBAND_OK = new Set(['seitenscheitel', 'igel', 'zoepfe', 'dutt']);

// 中文姓名：常见姓 + 1~2 个名用字
const XING = ['王', '李', '张', '刘', '陈', '杨', '赵', '黄', '周', '吴', '徐', '孙', '马', '朱', '胡', '郭', '何', '林', '罗', '郑', '梁', '谢', '宋', '唐', '许', '韩', '冯', '邓', '曹', '彭'];
const MING_ZI = ['伟', '芳', '娜', '敏', '静', '磊', '洋', '勇', '杰', '涛', '明', '超', '秀', '英', '雪', '晨', '宇', '欣', '怡', '建', '军', '平', '文', '慧', '强', '斌', '婷', '浩', '然', '宁', '晴', '嘉', '子', '小', '晓', '雨', '思', '一', '若'];
const MING_PIAN = ['子涵', '雨桐', '思远', '一诺', '若曦', '嘉怡', '晓峰', '文博', '慧敏', '浩然', '欣怡', '梓萱', '沐宸', '语嫣', '可乐'];

function chinesischerName(r) {
  const nach = r.pick(XING);
  if (r.chance(.45)) return nach + r.pick(MING_PIAN);
  return nach + r.pick(MING_ZI) + (r.chance(.55) ? r.pick(MING_ZI) : '');
}

function makeDNA(seed) {
  const r = strom(seed);
  const lay = strom(seed, 'layout');
  // —— 五官布局：v 向上为正，眼在鼻上、鼻在嘴上 ——
  const augeU = lay.range(.3, .8);
  const nasenV = lay.range(-.36, -.14);
  const spreiz = lay.range(.62, 1.1);
  const skala = lay.range(.78, 1.3);
  const augeV = clamp(nasenV + .26 * spreiz, -.7, .5);
  const mundV = clamp(nasenV - .36 * spreiz, -.86, .06);
  const braueV = augeV + .1 + .1 * spreiz;
  const abstand = Math.max(.04, augeV - mundV);
  const halbVAuge = .34 * abstand / 2, halbVMund = .5 * abstand / 2;
  const naseOben = augeV + halbVAuge, naseUnten = mundV + halbVMund;
  const p = augeU * .45;
  const halbUAuge = Math.max(.03, Math.min(augeU - p, 1.35 - augeU));
  const layout = {
    augeU, augeV, braueV, nasenV, mundV, skala,
    zonen: {
      augeL: { u: -augeU, v: augeV, halbU: halbUAuge, halbV: halbVAuge },
      augeR: { u: augeU, v: augeV, halbU: halbUAuge, halbV: halbVAuge },
      nase: { u: 0, v: (naseOben + naseUnten) / 2, halbU: p, halbV: (naseOben - naseUnten) / 2 },
      mund: { u: 0, v: mundV, halbU: .62, halbV: halbVMund },
    },
    fuellung: clamp(.68 + (skala - .78) * .62, .68, 1),
    ohrV: augeV * .6 + .02,
    augenSkala: Math.max(.7, skala * clamp(augeU / .36, .62, 1)),
    lage: {
      augenAbstand: augeU < .38 ? 'eng' : augeU > .62 ? 'weit' : 'normal',
      gesichtsGroesse: skala < .92 ? 'klein' : skala > 1.12 ? 'gross' : 'normal',
    },
  };
  const kopf = {
    rx: r.range(.6, .86), ry: r.range(.8, 1.08), rz: r.range(.6, .78),
    kegel: r.range(-.34, .34), scheitelHoch: r.range(-.1, .16),
    beule: r.range(0, .5), beulenPhase: r.range(0, 6.28), kastig: r.range(0, 1),
  };
  const pose = { yaw: r.range(-.2, .2), pitch: r.range(-.1, .1), roll: r.range(-.09, .09) };
  const ansatzV = r.range(.34, .66);
  const lage = layout.lage;
  const gewaehlt = {};
  const waehle = (tabelle, key, filter) => {
    let tab = tabelle;
    if (filter) {
      const gefiltert = tabelle.filter(([id]) => !filter.has(id));
      if (gefiltert.length) tab = gefiltert;
    }
    const id = r.weighted(tab);
    gewaehlt[key] = id;
    return id;
  };
  // 眼睛与眼距的亲和：宽眼/圆眼不适合眼距窄
  let augenTab = AUGEN_W;
  if (lage.augenAbstand === 'eng') {
    augenTab = AUGEN_W.filter(([id]) => !['weit', 'ring', 'offen'].includes(id));
  }
  const auge = waehle(augenTab, 'auge');
  const nase = waehle(NASEN_W, 'nase');
  let mundTab = MUENDER_W;
  if (lage.gesichtsGroesse === 'klein') mundTab = MUENDER_W.filter(([id]) => !['offen', 'grinsen', 'zaehne'].includes(id));
  const mund = waehle(mundTab, 'mund');
  const haar = waehle(HAAR_W, 'haar');
  let deckTab = DECKUNG_W;
  if (HOHE_FRISUREN.has(haar)) deckTab = DECKUNG_W.filter(([id]) => id === 'keine' || id === 'hut' || (id === 'stirnband' && STIRNBAND_OK.has(haar)));
  // afro/卷发云是整球发量，帽子落位只认裸颅骨，会整个埋进发球里——直接不戴
  if (haar === 'zoepfe' || haar === 'dutt' || haar === 'afro' || haar === 'lockenwolke') deckTab = deckTab.filter(([id]) => id !== 'hut');
  const kopfbedeckung = waehle(deckTab, 'kopfbedeckung');
  const brille = waehle(BRILLE_W, 'brille');
  const bart = waehle(BART_W, 'bart');
  const braue = waehle(BRAUE_W, 'braue');
  const backe = waehle(BACKE_W, 'backe');
  const kragen = waehle(KRAGEN_W, 'kragen');
  let zeichenTab = ZEICHEN_W;
  if (backe === 'rosig') zeichenTab = ZEICHEN_W.filter(([id]) => id !== 'augenringe');
  if (!['ring', 'weit', 'offen', 'stern', 'knopf'].includes(auge)) zeichenTab = zeichenTab.filter(([id]) => id !== 'wangenbogen');
  const zeichen = waehle(zeichenTab, 'zeichen');
  const zierrat = waehle(ZIERRAT_W, 'zierrat');
  const hand = strom(seed, 'handschrift');
  // 身材：肩宽三档、胖瘦一档、头身比 2.2~2.6，服装/下装/鞋各若干变体
  const koerperR = strom(seed, 'koerper');
  const koerper = {
    ratio: koerperR.range(2.2, 2.6),
    schulter: koerperR.weighted([['schmal', 1], ['normal', 2.2], ['breit', 1.2]]),
    bauch: koerperR.range(.92, 1.14),
    oberteil: koerperR.weighted([['tshirt', 1.4], ['hemd', 1.1], ['hoodie', 1], ['cardigan', .9]]),
    hose: koerperR.weighted([['lang', 3], ['rock', 1.1]]),
    schuhe: koerperR.weighted([['flach', 1.4], ['rund', 1.2], ['stiefel', .7]]),
    armW: koerperR.range(.8, 1.1),
  };
  return {
    seed, kopf, pose, ansatzV, layout, koerper,
    merkmale: { auge, nase, mund, haar, kopfbedeckung, brille, bart, braue, backe, kragen, zeichen, zierrat },
    asym: r.range(-.05, .05),
    palette: { hautT: r.n(), haarT: r.n(), akzentT: r.n(), tinteT: r.n() },
    pupille: r.n(),
    augenJitter: [hand.range(.9, 1.08), hand.range(.9, 1.1)],
    seite: hand.chance(.5) ? -1 : 1,
    taktVersatz: hand.n(),
    bartLage: hand.n(),
    punktMass: hand.range(.85, 1.55),
    name: chinesischerName(strom(seed, 'name')),
  };
}

// 唇部轮廓（"lippen"嘴型）：唇峰缺口的参数化形状
function lippenForm(kerbe) {
  const xs = [-.38, -.32, -.26, -.19, -.12, -.06, 0, .06, .12, .19, .26, .32, .38];
  const pts = xs.map((x) => {
    const n = Math.min(1, Math.abs(x) / .38);
    let y = -.09 - .24 * Math.pow(1 - n * n, .35);
    const i = Math.abs(x) / .22;
    if (i < 1) y += kerbe * .24 * .5 * (1 + Math.cos(Math.PI * i));
    return [x, y];
  });
  pts.push([.26, .21], [0, .31], [-.26, .21]);
  return pts;
}
const MUND_BASIS = {
  strich: [[-.5, -.04], [0, .06], [.5, -.02]],
  laecheln: [[-.5, -.26], [0, .44], [.5, -.22]],
  klein: [[-.26, -.1], [0, .22], [.26, -.08]],
  welle: [[-.5, .1], [-.16, -.18], [.16, .2], [.5, -.1]],
  press: [[-.44, -.1], [0, .12], [.44, -.08]],   // 抿嘴：中间轻轻下压的直线感
};

/* ================= 神态：每个人的活动状态 =================
 * 弹簧转头 + 视线快、头慢 + 眨眼 + 呼吸 + 嘟囔。
 */

const POSE_LIMIT = { yaw: .4, pitch: .26, roll: .14 };
const clampPose = (p) => ({
  yaw: clamp(p.yaw, -POSE_LIMIT.yaw, POSE_LIMIT.yaw),
  pitch: clamp(p.pitch, -POSE_LIMIT.pitch, POSE_LIMIT.pitch),
  roll: clamp(p.roll, -POSE_LIMIT.roll, POSE_LIMIT.roll),
});

class Head {
  constructor(seed) {
    this.dna = makeDNA(seed);
    this.cache = null;            // 壳点云等贵几何，首次绘制时建
    const r = strom(seed, 'feder').n;
    const t0 = 0;
    this.yaw = 0; this.pitch = 0;
    this.vYaw = 0; this.vPitch = 0;
    this.blickX = 0; this.blickY = 0;
    this.wach = 0;
    this.blinzeltBis = 0;
    this.naechsterBlink = t0 + .5 + r() * 5;
    this.steif = 7 + r() * 9;
    this.atemPhase = r() * 6.28;
    this.atemTempo = .5 + r() * .3;
    // 表情呼吸律：系数经 τ600ms 低通往目标缓入缓出；三条相位改累积式（变速不跳相位），null=尚未起振
    this.atemPeriodeMul = 1; this.atemAmpMul = 1;
    this.atemW = null; this.atemW2 = null; this.standW = null;
    this.plappertBis = 0;
    this.naechstesPlappern = t0 + 3 + r() * 14;
    this.plapperTempo = 7 + r() * 4;
    this.wuerfel = r;
    this.cx = 0; this.cy = 0; this.mass = 100;
    // 动作状态：当前动作、切换时刻、上一姿态（过渡插值用）、自动动作计时
    this.akName = 'stand';
    this.akSeit = 0;
    this.akVon = null;
    this.akBis = 0;
    this.akAuto = 15 + this.wuerfel() * 15;
    this.hutDy = 0;   // 帽子惯性：身体 dy 的低通滞后值（帽子只是「放」在头上）
    this.hutDx = 0;   // 帽子横向惯性：身体 dx 的低通滞后值（头只跟 dx，lean 只挪身体）
    this.haarDy = 0;   // 发梢惯性：比帽轻 τ 稍长更飘
    this.haarDx = 0;
    this.manschLag = [{ x: 0, y: 0 }, { x: 0, y: 0 }];   // 袖口惯性：袖口所在关节（短袖=肘、长袖=腕）的世界位移低通
    this.saumLag = [{ x: 0, y: 0 }, { x: 0, y: 0 }];     // 裤脚惯性：踝的世界位移低通
  }

  // 切换动作：先拍下当前混合姿态，再在新旧之间做 0.25s 插值
  setAktion(name, t, dauer = 0) {
    if (!AKTIONEN[name]) return;
    this.akVon = this.motionPose(t);
    this.akName = name;
    this.akSeit = t;
    this.akBis = dauer ? t + dauer : 0;
    if (typeof syncAktionsUI === 'function') syncAktionsUI(name);
  }

  // 当前帧的姿态：动作相位按 12fps 量化（翻页书），过渡插值用真实时间。
  // 相位锚在 akSeit（动作起点，构造器置 0、setAktion 每次更新——两处前提，勿改默认值）而非墙钟：
  // 点「跳跃」从下蹲起手、庆祝按自然周期收尾，不再从随机相位半空进场；
  // akSeit=0 的页面（一墙脸无动作）与墙钟逐帧等价
  motionPose(t) {
    const qt = Math.floor((t - this.akSeit) * 12) / 12;
    let p = AKTIONEN[this.akName].pose(qt, this.dna);
    // 表情呼吸律：stand 的 dy 是纯呼吸正弦，改由累积相位驱动（变速不跳相位、幅度随 ampMul）；
    // 放 akVon 插值之前让 0.25s 动作过渡顺带把新节律平滑进去。只覆写 stand（jump/walk 的 dy 是动作位移，绝不能动）
    if (this.akName === 'stand' && this.standW != null) p.dy = .012 * this.atemAmpMul * Math.sin(this.standW + 1);
    if (this.akVon) {
      const f = smooth((t - this.akSeit) / .25);
      if (f >= 1) this.akVon = null;
      else p = mixPose(this.akVon, p, f);
    }
    return p;
  }

  update(dt, t, pointer) {
    dt = clamp(dt, 0, .05);
    // —— 表情呼吸律：读当前表情（GESICHT_FORMEN 引用恒等反查，crowd/clip 无 gesicht 天然系数 1）→
    // 目标系数低通缓入缓出；三条呼吸相位改累积式（w += dt*速率/周期乘数）——变速不跳相位，首帧按旧式对齐无缝 ——
    const gKey = this.gesicht ? GESICHT_FOLGE.find((g) => g && GESICHT_FORMEN[g] === this.gesicht) : null;
    const ziel = (gKey && ATEM_MASS[gKey]) || { periode: 1, amp: 1 };
    const gA = 1 - Math.exp(-dt / .6);   // τ=600ms：换表情/回神呼吸不跳变（帽惯性同款 dt 式增益）
    this.atemPeriodeMul += (ziel.periode - this.atemPeriodeMul) * gA;
    this.atemAmpMul += (ziel.amp - this.atemAmpMul) * gA;
    if (this.atemW === null) { this.atemW = t * .24 + this.atemPhase; this.atemW2 = t * this.atemTempo + this.atemPhase; this.standW = t * 2.2; }
    this.atemW += dt * .24 / this.atemPeriodeMul;
    this.atemW2 += dt * this.atemTempo / this.atemPeriodeMul;
    this.standW += dt * 2.2 / this.atemPeriodeMul;
    let zYaw = 0, zPitch = 0, zBlickX = 0, zBlickY = 0, zWach = 0;
    if (pointer.active) {
      const reich = 7 * this.mass;
      const ex = (pointer.x - this.cx) / reich, ey = (pointer.y - this.cy) / reich;
      zYaw = clamp(ex, -1, 1) * .4;
      zPitch = clamp(ey, -1, 1) * .4 * .6;
      zBlickX = clamp(ex * 2.1, -1, 1);
      zBlickY = clamp(ey * 2.1, -1, 1);
      zWach = smooth((Math.hypot(pointer.x - this.cx, pointer.y - this.cy) / this.mass - 3.4) / (1.6 - 3.4));
    } else {
      const w = this.atemW;   // 累积相位：情绪变速不跳相位
      zYaw = Math.sin(w) * .4 * .35 * this.atemAmpMul;
      zPitch = Math.sin(w * .61 + 1.7) * .4 * .16 * this.atemAmpMul;
      zBlickX = Math.sin(w * 1.13) * .5;   // 视线行程不随情绪缩放（情绪改的是躯干/头，不是眼球）
      zBlickY = Math.sin(w * .77 + 2.2) * .3;
    }
    // 临界阻尼弹簧：头慢慢甩过去
    const b = 2 * Math.sqrt(this.steif);
    this.vYaw += (this.steif * (zYaw - this.yaw) - b * this.vYaw) * dt;
    this.vPitch += (this.steif * (zPitch - this.pitch) - b * this.vPitch) * dt;
    this.yaw += this.vYaw * dt;
    this.pitch += this.vPitch * dt;
    // 视线快得多
    const gx = 1 - Math.exp(-dt * 12);
    this.blickX += (zBlickX - this.blickX) * gx;
    this.blickY += (zBlickY - this.blickY) * gx;
    this.wach += (zWach - this.wach) * (1 - Math.exp(-dt * 7));
    // 帽子/发梢惯性：dt 式增益与帧率无关——60fps 直绘页与 12fps 换帧精灵页同一节律，不成噪
    const mp = this.motionPose(t);
    this.hutDy += (mp.dy - this.hutDy) * (1 - Math.exp(-dt / .047));   // 帽 τ=47ms：60fps 下每帧约 ×.3
    this.hutDx += (mp.dx - this.hutDx) * (1 - Math.exp(-dt / .047));   // 横向同款：dance 重心倒换时帽尖晚半拍跟上
    this.haarDy += (mp.dy - this.haarDy) * (1 - Math.exp(-dt / .06));  // 发梢 τ=60ms：比帽轻更飘
    this.haarDx += (mp.dx - this.haarDx) * (1 - Math.exp(-dt / .06));
    // 袖口/裤脚惯性：布口包着的那个关节的世界位移（dx+关节偏移，低通线性可合并滤）低通——
    // 布比肢体软，铺开只在动作瞬态出现；τ=75ms 比发梢再软半档。stand 残差 .002u≈.2px 恰压噪声线（严格不动点）
    const gS = 1 - Math.exp(-dt / .075);
    const kurzA = this.dna.koerper.oberteil === 'tshirt';
    for (let i = 0; i < 2; i++) {
      const qx = mp.dx + (kurzA ? mp.arm[i].ex : mp.arm[i].hx);
      const qy = mp.dy + (kurzA ? mp.arm[i].ey : mp.arm[i].hy);
      this.manschLag[i].x += (qx - this.manschLag[i].x) * gS;
      this.manschLag[i].y += (qy - this.manschLag[i].y) * gS;
      const ax = mp.dx + mp.bein[i].fx, ay = mp.dy + mp.bein[i].fy;
      this.saumLag[i].x += (ax - this.saumLag[i].x) * gS;
      this.saumLag[i].y += (ay - this.saumLag[i].y) * gS;
    }
    if (t > this.naechsterBlink) {
      this.blinzeltBis = t + .14;
      this.naechsterBlink = t + (this.wach > .5 ? 1.6 : 3) + this.wuerfel() * 4;
    }
    if (t > this.naechstesPlappern) {
      this.plappertBis = t + 1.2 + this.wuerfel() * 1.8;
      this.naechstesPlappern = this.plappertBis + (this.wach > .5 ? 4 : 10) + this.wuerfel() * 16;
    }
    // 偶尔自己做一个随机动作（只在站立时发起），做完回站立；
    // 一墙脸没有身体、一群人怕挤到邻居，都不发动
    if (!WAND && !CROWD && !CLIP && !AVATAR && this.akName === 'stand' && t > this.akAuto) {
      const wahl = ['wave', 'walk', 'jump', 'dance'][Math.floor(this.wuerfel() * 4)];
      this.akAuto = t + 15 + this.wuerfel() * 15;
      this.setAktion(wahl, t, AKTIONEN[wahl].periode * (1.5 + this.wuerfel()));
    }
    if (this.akBis && t > this.akBis) this.setAktion('stand', t, 0);
  }

  mundOffen(t) {
    if (t >= this.plappertBis) return 0;
    const rest = this.plappertBis - t;
    const huelle = Math.min(1, rest / .3);
    const a = .5 + .5 * Math.sin(t * this.plapperTempo);
    const b = .6 + .4 * Math.sin(t * this.plapperTempo * .37 + 1);
    return Math.max(0, huelle * a * b);
  }

  // 当前动画帧的全部状态
  zustand(t) {
    const atem = Math.sin(this.atemW2 ?? (t * this.atemTempo + this.atemPhase)) * (this.atemAmpMul ?? 1);   // ?? 兜底：update 之前的任何直调边角
    let lider = 0;
  if (t < this.blinzeltBis) lider = Math.sin((1 - (this.blinzeltBis - t) / .14) * Math.PI);
    return {
      pose: clampPose({
        yaw: this.yaw + this.dna.pose.yaw * .5,
        pitch: this.pitch + this.dna.pose.pitch * .5 + atem * .012,
        roll: this.dna.pose.roll + atem * .006,
      }),
      blickX: this.blickX, blickY: this.blickY,
      lider, wach: this.wach, mund: this.mundOffen(t), zeit: t,
    };
  }
}

/* ================= 眼睛（13 种） ================= */

const LID_BREITE = .027;   // 五官线宽基准

function drawEye(stift, feld, size, kind, seite, anim, pupille, pal, spur, sternForm) {
  const d = size * (1 + anim.wach * .08);
  const offen = Math.max(.06, 1 - anim.lider * .94);
  const P = (e, n) => feld.to(e * d, -n * d * offen);
  const m = .7 + pupille * .7;
  // 视线目标点：在眼眶半径与瞳孔半径之差内移动
  const blickPkt = (ringR, pupR) => P((ringR - pupR) * anim.blickX * .78, (ringR - pupR) * anim.blickY * .7);
  const augenFeld = { ex: feld.ex, ey: feld.ey, fx: feld.fx, fy: feld.fy * offen };
  const pupillePkt = (p, r) => stift.punkt(p, r, pal.tinte, { spur: `${spur}-p`, feld: augenFeld });
  const glanz = (p, r) => {
    const ox = -.36 * r, oy = .4 * r;
    stift.punkt({
      x: p.x + feld.ex.x * ox * feld.fx + feld.ey.x * oy * augenFeld.fy,
      y: p.y + feld.ex.y * ox * feld.fx + feld.ey.y * oy * augenFeld.fy,
    }, r * .3, pal.haut, { deckung: .95, spur: `${spur}-g`, streck: 1.25, dreh: -.7, ohneSaum: true, feld: augenFeld });
  };
  const basis = { w: LID_BREITE, wackel: .004 };
  const kreis = (r, anz = 22) => bogen(P, 0, 0, r, 0, 6.2832, anz);

  if (anim.lider > .72) {   // 眨眼压倒一切：一条弯线
    stift.zug([P(-.66, .06), P(0, -.26), P(.66, .06)], { spur: `${spur}-zu`, ...basis });
    return;
  }
  const S = Math.max(.35, offen);
  switch (kind) {
    case 'punkt':
      pupillePkt(blickPkt(.12, 0), d * .36 * m * S);
      break;
    case 'knopf': {
      const r = d * .5 * m * S, c = blickPkt(.1, 0);
      pupillePkt(c, r); glanz(c, r);
      break;
    }
    case 'ring':
      stift.zug(kreis(.56), { spur, ...basis, w: LID_BREITE * .9, geschlossen: true });
      pupillePkt(blickPkt(.56, .24), d * .24 * m * S);
      break;
    case 'weit': {
      stift.zug(kreis(.74), { spur, ...basis, w: LID_BREITE * .85, geschlossen: true });
      const r = d * .2 * m * S, c = blickPkt(.74, .3);
      pupillePkt(c, r); glanz(c, r);
      break;
    }
    case 'offen': {
      stift.zug(bogen(P, 0, .02, .7, Math.PI * 1.06, Math.PI * 1.94), { spur: `${spur}-o`, ...basis });
      stift.zug(bogen(P, 0, -.02, .66, Math.PI * .1, Math.PI * .9), { spur: `${spur}-u`, w: LID_BREITE * .6, wackel: .004, deckung: .45, einlagig: true });
      const r = d * .34 * m * S, c = blickPkt(.62, .3);
      pupillePkt(c, r); glanz(c, r);
      break;
    }
    case 'mandel':
      stift.zug([P(-.66, .02), P(0, -.46), P(.66, .02)], { spur: `${spur}-o`, ...basis });
      stift.zug([P(-.66, .02), P(0, .32), P(.66, .02)], { spur: `${spur}-u`, w: LID_BREITE * .7, wackel: .004 });
      pupillePkt(blickPkt(.34, .06), d * .22 * m * S);
      break;
    case 'froh':
      stift.zug(bogen(P, 0, .16, .66, Math.PI * 1.1, Math.PI * 1.9), { spur, ...basis, w: LID_BREITE * 1.15 });
      break;
    case 'strich':
      stift.zug([P(-.6, 0), P(0, .06), P(.6, 0)], { spur, ...basis });
      break;
    case 'zwinker':
      // 眯哪只眼跟人的惯用侧走（和创可贴/挥手/脸颊弧同一侧），不再恒眨左眼
      if (seite === anim.zwinkerSeite) {
        stift.zug(bogen(P, 0, .16, .6, Math.PI * 1.1, Math.PI * 1.9), { spur, ...basis, w: LID_BREITE * 1.1 });
      } else {
        const r = d * .4 * m * S, c = blickPkt(.1, 0);
        pupillePkt(c, r); glanz(c, r);
      }
      break;
    case 'schlaefrig':
      stift.zug([P(-.66, -.12), P(.05, -.22), P(.66, -.06)], { spur, ...basis });
      stift.zug([P(-.44, -.08), P(0, .28), P(.44, -.04)], { spur: `${spur}-u`, w: LID_BREITE * .65, wackel: .003 });
      pupillePkt(blickPkt(.26, .06), d * .2 * m);
      break;
    case 'kreuz':
      stift.zug([P(-.42, -.42), P(.42, .42)], { spur: `${spur}-a`, ...basis });
      stift.zug([P(-.42, .42), P(.42, -.42)], { spur: `${spur}-b`, ...basis });
      break;
    case 'stern': {
      stift.zug(kreis(.7), { spur, ...basis, w: LID_BREITE * .85, geschlossen: true });
      const c = blickPkt(.7, .36), r = d * .4 * S;
      const dreh = anim.zeit * .5 + seite;
      const zacken = sternForm.zacken, schritt = Math.PI * 2 / zacken, pts = [];
      for (let i = 0; i < zacken; i++) {
        const a1 = dreh + i * schritt + sternForm.versatz[i];
        const r1 = r * sternForm.laengen[i];
        pts.push({ x: c.x + Math.cos(a1) * r1, y: c.y + Math.sin(a1) * r1 });
        const a2 = dreh + (i + .5) * schritt + (sternForm.versatz[i] + sternForm.versatz[(i + 1) % zacken]) / 2;
        pts.push({ x: c.x + Math.cos(a2) * r * sternForm.innen, y: c.y + Math.sin(a2) * r * sternForm.innen });
      }
      stift.flaeche(pts, { farbe: pal.akzent, eckig: true, deckung: .92, spur: `${spur}-stern`, wackel: .004, trocken: true });
      break;
    }
    case 'kritzel': {
      const kr = [[.06, -.08, .6, .3, 4.2], [-.1, .06, .52, 2.4, 6.9], [.08, .1, .66, 1.1, 5.4], [-.04, -.12, .46, 3.6, 8.2]];
      for (let i = 0; i < 4; i++) {
        const [ox, oy, r, a0, a1] = kr[i];
        stift.zug(bogen(P, ox * seite, oy, r, a0, a1, 8), { spur: `${spur}-k${i}`, w: LID_BREITE * .85, wackel: .005 });
      }
      break;
    }
  }
}

// 圆弧采样（在眼的局部坐标里）
function bogen(P, cx, cy, r, a0, a1, anz = 12) {
  const pts = [];
  for (let i = 0; i <= anz; i++) {
    const a = a0 + (a1 - a0) * i / anz;
    pts.push(P(cx + Math.cos(a) * r, cy + Math.sin(a) * r));
  }
  return pts;
}

/* 脸颊弧（wangenbogen）：ring 类大眼睛被脸颊弧线裁掉下半 */
const WANGEN_AUGEN = { ring: { r: .56, sanft: 1 }, weit: { r: .74, sanft: 1 }, offen: { r: .7, sanft: .62 }, stern: { r: .7, sanft: 1 }, knopf: { r: .5, sanft: 1 } };

function drawEyeMitWange(ctx, stift, feld, size, kind, seite, wange, outline, lider, pal, spur, drawEyeFn, formKind) {
  // 弧线是脸的固有特征：参数跟 DNA 眼型（formKind）走，不跟表情眼型走
  const form = WANGEN_AUGEN[formKind ?? kind];
  if (!form || lider > .72) { drawEyeFn(); return; }
  const r = form.r;
  const P = (e, n) => feld.to(e * size, -n * size);
  const bx = size * wange.weit * .1;
  const oben = r, unten = r - r * wange.hoch;
  const a0 = Math.PI * 1.15, a1 = Math.PI * 1.92;
  const streck = 1 / Math.cos(Math.PI * .15);
  const neig = -size * wange.neig;
  const TP = (e, n) => P(bx + e * Math.cos(neig) - n * Math.sin(neig), oben + e * Math.sin(neig) + n * Math.cos(neig));
  const bogenBei = (rad) => {
    const pts = [];
    for (let i = 0; i <= 14; i++) {
      const a = a0 + (a1 - a0) * i / 14;
      pts.push(TP(-size * Math.cos(a) * rad * streck, Math.sin(a) * unten));
    }
    return pts;
  };
  // 找一条完全落在颅骨轮廓内的脸颊弧
  const skaliert = outline.map((p) => ({ x: p.x * .94, y: p.y * .94 }));
  const drin = (p) => punktInPolygon(p, skaliert);
  let rad = r + wange.weit, gefunden = null;
  for (; rad >= r * .85; rad -= .04) {
    const b = bogenBei(rad);
    if (b.every(drin)) { gefunden = b; break; }
  }
  if (!gefunden) { drawEyeFn(); return; }
  if (!WANGEN_AUGEN[kind]) {
    // 表情眼（froh 弯月/schlaefrig 下垂）整体落在弧线的裁剪侧：只描弧、不裁眼——
    // 弧不再随表情消失，弯月眼也不被脸颊吃掉
    drawEyeFn();
  } else {
    // 弧以下裁掉，眼睛像是从脸颊后面探出来
    ctx.save();
    ctx.beginPath();
    const clip = stiftResample(gefunden, false, true)
      .concat([P(bx - size * (rad + 1), 3), P(bx + size * (rad + 1), 3)]);
    ctx.moveTo(clip[0].x, clip[0].y);
    for (const p of clip.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.closePath();
    ctx.clip();
    drawEyeFn();
    ctx.restore();
  }
  stift.zug(gefunden, {
    spur, w: LID_BREITE * wange.dicke * form.sanft, wackel: .004, farbe: pal.tinte,
    spitz: .85, deckung: .9 * (.4 + .6 * form.sanft) * (1 - lider / .72), einlagig: form.sanft < 1,
  });
}
function punktInPolygon(p, poly) {
  let innen = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) innen = !innen;
  }
  return innen;
}

/* ================= 眉毛（6 种） ================= */

function drawBrow(stift, feld, size, kind, seite, wach, pal, spur) {
  if (kind === 'keine') return;
  const lift = -size * .38;
  const P = (e, n) => feld.to(e * size, -(n + lift) * size);
  const w = kind === 'dick' ? LID_BREITE * 1.9 : LID_BREITE * 1.05;
  let pts;
  switch (kind) {
    case 'schraeg': pts = [P(-.7 * seite, .26), P(.7 * seite, -.2)]; break;
    case 'sorge': pts = [P(-.7 * seite, -.24), P(.7 * seite, .16)]; break;
    case 'hoch': pts = [P(-.66, .14), P(0, -.4), P(.66, .1)]; break;
    default: pts = [P(-.7, .04), P(0, -.16), P(.7, .02)];
  }
  stift.zug(pts, { spur, w, wackel: .005, farbe: pal.tinte, spitz: kind === 'dick' ? .5 : .75 });
}

/* ================= 鼻子（7 种） ================= */

function drawNose(stift, feld, size, kind, richtung, yaw, pal) {
  const c = richtung, lean = yaw * .5;
  // 鼻尖随转头偏移，越往下偏得越多
  const P = (e, n) => feld.to((e + lean * (n + .6) * .5) * size, -n * size);
  const opt = { spur: 'nase', w: LID_BREITE * .95, wackel: .004, farbe: pal.tinte };
  switch (kind) {
    case 'haken':
      stift.zug([P(c * .06, -.62), P(c * .32, -.02), P(c * .28, .42), P(-c * .22, .46)], opt);
      break;
    case 'komma':
      stift.zug([P(c * .14, -.26), P(c * .3, .26), P(-c * .1, .4)], opt);
      break;
    case 'strich':
      stift.zug([P(c * .06, -.5), P(c * .14, .42)], opt);
      break;
    case 'welle':
      stift.zug([P(-c * .34, .16), P(0, .42), P(c * .34, .12)], opt);
      break;
    case 'knopf':
      stift.zug(bogen(P, c * .06, .16, .26, 0, 6.2832, 16), { ...opt, geschlossen: true, w: LID_BREITE * .85 });
      break;
    case 'lang':
      stift.zug([P(c * .02, -.74), P(c * .24, .1), P(c * .3, .5), P(-c * .14, .58)], opt);
      break;
    case 'punkte':
      stift.punkt(P(-.26, .34), size * .09, pal.tinte, { deckung: .9, spur: 'nasloch-l', feld });
      stift.punkt(P(.26, .34), size * .09, pal.tinte, { deckung: .9, spur: 'nasloch-r', feld });
      stift.zug(bogen(P, 0, .1, .24, Math.PI * 1.2, Math.PI * 1.8), { ...opt, w: LID_BREITE * .7, deckung: .65 });
      break;
  }
}

/* ================= 嘴（11 种 + 张嘴嘟囔） ================= */

function drawMouth(stift, feld, breite, hoehe, kind, pal, mund, wach, herz) {
  const d = 1 + wach * .22;
  const P = (e, n) => feld.to(e * breite, -n * hoehe * d);
  const basis = { spur: 'mund', w: LID_BREITE * 1.05, wackel: .005, farbe: pal.tinte };
  if (mund > .16) {   // 嘟囔时所有嘴型都让位给一个张开的椭圆
    const t = Math.min(1, (mund - .16) / .84);
    const rx = .28 + t * .08, ry = (.16 + t * .5) * (breite / hoehe) * .5;
    const ell = (cx, cy, ex, ey, anz) => {
      const pts = [];
      for (let i = 0; i < anz; i++) {
        const a = i / anz * 6.2832;
        pts.push(P(cx + Math.cos(a) * ex, cy + Math.sin(a) * ey));
      }
      return pts;
    };
    const o = ell(0, .14, rx, ry, 20);
    stift.flaeche(o, { farbe: pal.tinte, spur: 'mund-o', wackel: .004, deckung: .88, trocken: true });
    if (t > .35) stift.flaeche(ell(0, .14 + ry * .6, rx * .55, ry * .35, 14), { farbe: pal.akzent, spur: 'zunge', wackel: .003, deckung: .85, trocken: true });
    stift.zug(o, { ...basis, spur: 'mund-o-rand', geschlossen: true, w: LID_BREITE * .9 });
    return;
  }
  const basis4 = MUND_BASIS[kind];
  if (basis4) {
    stift.zug(basis4.map(([e, n]) => P(e, n)), basis);
    return;
  }
  switch (kind) {
    case 'grinsen':
      stift.zug([P(-.52, -.26), P(0, .46), P(.52, -.22)], basis);
      stift.zug([P(-.3, .3), P(0, .62), P(.3, .32)], { ...basis, spur: 'unterlippe', w: LID_BREITE * .6, deckung: .45, einlagig: true });
      break;
    case 'zaehne': {
      const oben = (e) => -.18 + e * e * .26, unten = (e) => .36 - e * e * 1.1;
      const pts = [];
      for (const e of [-.55, -.28, 0, .28, .55]) pts.push(P(e, oben(e)));
      for (const e of [.36, 0, -.36]) pts.push(P(e, unten(e)));
      stift.flaeche(pts, { farbe: pal.haut, spur: 'zaehne', wackel: .003, deckung: .95, trocken: true });
      stift.zug(pts, { ...basis, spur: 'zaehne-rand', geschlossen: true });
      [-.3, -.1, .1, .3].forEach((e, i) => {
        stift.zug([P(e, oben(e)), P(e, unten(e))], { ...basis, spur: `zahn${i}`, w: LID_BREITE * .65, deckung: .7, einlagig: true });
      });
      break;
    }
    case 'hasenzahn': {
      const linie = (e) => .16 - e * e * 1.8;
      stift.zug([P(-.42, linie(-.42)), P(0, linie(0)), P(.42, linie(.42))], basis);
      [[-.16, -.02], [.02, .16]].forEach(([a, b], i) => {
        const zahn = [P(a, linie(a)), P(b, linie(b)), P(b, linie(b) + .3), P(a, linie(a) + .3)];
        stift.flaeche(zahn, { farbe: pal.haut, spur: `hasenzahn${i}`, wackel: .002, deckung: .95, eckig: true, trocken: true });
        stift.zug(zahn, { ...basis, spur: `hasenzahn-rand${i}`, geschlossen: true, eckig: true, w: LID_BREITE * .7 });
      });
      break;
    }
    case 'schief':
      stift.zug([P(-.5, .06), P(-.14, .2), P(.24, .02), P(.5, -.34)], basis);
      stift.zug([P(.46, -.3), P(.6, -.5)], { ...basis, spur: 'mund-tick', w: LID_BREITE * .7, deckung: .7, einlagig: true });
      break;
    case 'zickzack': {
      const pts = [];
      for (let i = 0; i <= 5; i++) {
        const t = i / 5;
        pts.push(P(-.5 + t, (i === 0 || i === 5 ? 0 : i % 2 ? -.16 : .16) + .02));
      }
      stift.zug(pts, { ...basis, eckig: true });
      break;
    }
    case 'offen': {
      const pts = [];
      for (let i = 0; i < 20; i++) {
        const a = i / 20 * 6.2832;
        pts.push(P(Math.cos(a) * .3, Math.sin(a) * .55 + .1));
      }
      stift.flaeche(pts, { farbe: pal.tinte, spur: 'mund-o', wackel: .004, deckung: .88, trocken: true });
      stift.zug(pts, { ...basis, spur: 'mund-o-rand', geschlossen: true, w: LID_BREITE * .85 });
      break;
    }
    case 'lippen': {
      const unterlage = MUND_BASIS[herz.unterlage] ?? MUND_BASIS.strich;
      const o = breite * .55;
      const mitte = -unterlage[Math.floor(unterlage.length / 2)][1] * hoehe * d;
      const lippen = lippenForm(herz.kerbe).map(([e, n]) => feld.to(e * o * herz.breite, mitte - n * o * herz.hoehe));
      stift.flaeche(lippen, { farbe: pal.akzent, spur: 'lippen', wackel: .003, deckung: .88 });
      stift.zug(unterlage.map(([e, n]) => P(e, n)), basis);
      break;
    }
  }
}

/* ================= 脸颊（红晕/斑块/雀斑） ================= */

const ROSIG_STRICHE = [[-.5, .8, .1], [-.2, 1.2, -.12], [.1, 1.05, .16], [.4, .75, -.06], [.66, .5, .18]];

function drawCheeks(stift, ctx3d, layout, kind, pal, wach, mass, punktMass) {
  if (kind === 'keine') return;
  const v = Math.min(layout.augeV * .3 + layout.mundV * .7, layout.augeV - .4);
  for (const seite of [-1, 1]) {
    const u = seite * Math.min(.9, layout.augeU + .22);
    const feld = feldAn(u, v, ctx3d);
    if (feld.nz < .1) continue;
    if (kind === 'rosig') {
      ROSIG_STRICHE.forEach(([x, y, z], i) => {
        const hoch = y * mass, halb = x * mass / 2;
        stift.zug([feld.to(-halb + z * mass, -hoch + mass * .04), feld.to(halb + z * mass, -hoch - mass * .04)], {
          spur: `backe${seite}${i}`, w: LID_BREITE * .9, wackel: .006, farbe: pal.akzent,
          deckung: .7 + wach * .3, spitz: 1, einlagig: true,
        });
      });
    } else if (kind === 'punkte') {
      const r = mass * .4 * punktMass, neig = seite * .35, pts = [];
      for (let i = 0; i < 16; i++) {
        const a = i / 16 * 6.2832;
        const ex = Math.cos(a) * r, ey = Math.sin(a) * r * .88;
        pts.push(feld.to(ex * Math.cos(neig) - ey * Math.sin(neig), ex * Math.sin(neig) + ey * Math.cos(neig)));
      }
      stift.flaeche(pts, { farbe: pal.akzent, spur: `punkt${seite}`, wackel: .005, deckung: .55 + wach * .3 });
    } else if (kind === 'sommersprossen') {
      for (let i = 0; i < 7; i++) {
        const a = i * 2.399, r = Math.sqrt((i + .6) / 7);
        stift.punkt(feld.to(Math.cos(a) * r * mass * .62, Math.sin(a) * r * mass * .5), mass * .065, pal.tinte, {
          deckung: .42, spur: `sprosse${seite}${i}`, feld,
        });
      }
    }
  }
}

/* ================= 面部痕迹（眼袋/阴影线/抬头纹） ================= */

function drawZeichen(stift, ctx3d, layout, kind, seite, augenMass, pal) {
  if (kind === 'keine' || kind === 'wangenbogen') return;
  const opt = { w: LID_BREITE * .55, wackel: .003, farbe: pal.tinte, deckung: .4, einlagig: true, ruhig: true };
  if (kind === 'augenringe') {
    for (const s of [-1, 1]) {
      const feld = feldAn(s * layout.augeU, layout.augeV - .02, ctx3d);
      if (feld.nz < .1) continue;
      const P = (e, n) => feld.to(e * augenMass, -n * augenMass);
      for (let i = 0; i < 2; i++) {
        stift.zug(bogen(P, 0, .62 + i * .28, .55 - i * .13, Math.PI * .15, Math.PI * .85, 8), { ...opt, spur: `ring${s}${i}` });
      }
    }
    return;
  }
  if (kind === 'schraffur') {
    for (let i = 0; i < 6; i++) {
      const a = feldAn(seite * (.86 + i * .05), layout.augeV + .34, ctx3d);
      const b = feldAn(seite * (1.02 + i * .05), layout.augeV + .06, ctx3d);
      if (a.nz < .05 || b.nz < .05) continue;
      stift.zug([{ x: a.x, y: a.y }, { x: b.x, y: b.y }], { ...opt, spur: `schraff${i}`, deckung: .36 });
    }
    return;
  }
  if (kind === 'muttermal') {
    // 泪痣：眼下到嘴角之间一颗 2-3px 墨点（feldAn 贴壳滑动；内侧落位绕开 pflaster 的颧骨外区）
    const feld = feldAn(seite * Math.min(.6, layout.augeU * .8), layout.augeV * .35 + layout.mundV * .65, ctx3d);
    if (feld.nz < .1) return;
    stift.punkt({ x: feld.x, y: feld.y }, augenMass * .07, pal.tinte, { deckung: .75, spur: 'muttermal', feld });
    return;
  }
  // stirnfalten
  const basis = layout.braueV + .22;
  for (let i = 0; i < 2; i++) {
    const v = basis + i * .14, pts = [];
    for (let k = 0; k <= 6; k++) {
      const u = -.42 + k / 6 * .84;
      const feld = feldAn(u, v + Math.sin(k * 1.9 + i) * .02, ctx3d);
      pts.push({ x: feld.x, y: feld.y });
    }
    stift.zug(pts, { ...opt, spur: `falte${i}` });
  }
}

/* ================= 胡子（4 种） ================= */

const NASEN_LEN = { haken: .46, komma: .4, strich: .42, welle: .42, knopf: .42, lang: .58, punkte: .43 };

function drawBeard(stift, ctx3d, layout, kind, pal, mundBreit, naseInfo, mundHoch, lage) {
  if (kind === 'keiner') return;
  const oben = layout.zonen.nase.v - (NASEN_LEN[naseInfo.typ] ?? .42) * naseInfo.gross - .03;
  const unten = layout.zonen.mund.v + .18 * mundHoch;
  const mass = Math.min(mundBreit * .4, Math.max(.05, (oben - unten) / .7));
  const mitte = unten + .28 * mass;
  const deckOben = Math.max(mitte, oben - .42 * mass);
  const feld = feldAn(0, mitte + (deckOben - mitte) * lage, ctx3d);
  const P = (e, n) => feld.to(e * mass, -n * mass);
  if (kind === 'schnauz') {
    for (const s of [-1, 1]) {
      const pts = [[.05, -.24], [.42, -.42], [.85, -.36], [1.3, -.1], [1.78, .28], [1.55, .24], [1.15, .1], [.7, .02], [.3, .06], [.05, .14]]
        .map(([e, n]) => P(s * e, n));
      stift.flaeche(pts, { farbe: pal.haar, spur: `schnauz${s}`, wackel: .004 });
      stift.zug(pts, { spur: `schnauz-rand${s}`, w: LID_BREITE * .7, wackel: .004, farbe: pal.tinte, geschlossen: true, deckung: .7 });
    }
    return;
  }
  if (kind === 'stoppelschnauz') {
    for (let i = 0; i < 9; i++) {
      const t = i / 8 * 2 - 1;
      const x = t * 1.45, y = -.02 - (1 - t * t) * .24;
      const len = .34 + .14 * ((i * 7) % 3) / 2, schub = t * .2;
      stift.zug([P(x, y), P(x + schub, y + len)], {
        spur: `stoppelschnauz${i}`, w: LID_BREITE * .85, wackel: .005, farbe: pal.tinte, deckung: .72, spitz: 1, einlagig: true,
      });
    }
    return;
  }
  // stoppeln：黄金角撒点
  for (let i = 0; i < 30; i++) {
    const a = (i * 2.399) % 6.2832, r = Math.sqrt((i + .5) / 30);
    const u = Math.cos(a) * r * .7;
    const v = layout.mundV - .14 - Math.abs(Math.sin(a)) * r * .36;
    const f = feldAn(u, v, ctx3d);
    if (f.nz < .14) continue;
    stift.punkt({ x: f.x, y: f.y }, mundBreit * .035, pal.tinte, { deckung: .4, spur: `stoppel${i}`, feld: f });
  }
}

/* ================= 眼镜 ================= */

function drawGlasses(stift, ctx3d, feldL, feldR, augenMass, kind, pal, kopf, layout) {
  // 镜圈中心取颅骨上的原始 3D 点（先旋转投影会双重变换），并整体抬离壳面一点
  const roh = (u, v) => {
    const p = schaedelPunkt(u, v, kopf);
    return { x: p.x, y: p.y, z: p.z + kopf.rz * .08 };
  };
  const proj = (p) => punkt3d(p.x, p.y, p.z, ctx3d);
  // 与眼睛相同的"收到朝前壳面"修正，保证转头时镜圈贴着眼睛
  const augenU = (s) => {
    let u = s * layout.augeU;
    for (let i = 0; i < 14 && feldAn(u, layout.augeV, ctx3d).nz < .42; i++) u *= .9;
    return u;
  };
  const a = roh(augenU(-1), layout.augeV + ctx3d.dna.asym);
  const b = roh(augenU(1), layout.augeV - ctx3d.dna.asym);
  const dist = (b.x - a.x) / 2;
  const r = Math.min(augenMass * 1.45, dist * .86, kopf.rx * .36);
  const glas = (zentrum, idx) => {
    const pts = [];
    const vol = kind !== 'halbmond';   // 半月老花镜只取上半圈，闭合边正好是平底
    const n = vol ? 24 : 14;
    for (let i = 0; i < n; i++) {
      const w = vol ? i / n * 6.2832 : Math.PI + i / (n - 1) * Math.PI;
      let ex = Math.cos(w), ey = Math.sin(w);
      if (kind === 'eckig') {
        ex = Math.sign(ex) * Math.abs(ex) ** .42;
        ey = Math.sign(ey) * Math.abs(ey) ** .42 * .82;
      }
      if (kind === 'halbmond') ey *= .9;
      pts.push(proj({ x: zentrum.x + ex * r, y: zentrum.y + ey * r, z: zentrum.z }));
    }
    stift.zug(pts, { spur: `glas${idx}`, w: LID_BREITE * .85, wackel: .004, geschlossen: true, farbe: pal.tinte });   // .003→.004：镜圈是 len≈.6-.9 的长闭合主轮廓（短笔减半规则不适用），全脸最硬长线——跟上眼睑档手感
  };
  glas(a, 0); glas(b, 1);
  const steg = [
    proj({ x: a.x + r * .96, y: a.y + r * .08, z: a.z }),
    proj({ x: (a.x + b.x) / 2, y: a.y + r * .34, z: a.z }),
    proj({ x: b.x - r * .96, y: b.y + r * .08, z: b.z }),
  ];
  stift.zug(steg, { spur: 'steg', w: LID_BREITE * .75, wackel: .004, farbe: pal.tinte });
  [-1, 1].forEach((s, i) => {
    if (feldAn(s * 1.48, layout.ohrV, ctx3d).nz < -.05) return;
    const c = s < 0 ? a : b;
    // 短镜腿：从镜圈外缘到耳上一点（同为壳面 3D 点，只投影一次）
    stift.zug([
      proj({ x: c.x + s * r * .98, y: c.y + r * .02, z: c.z }),
      proj(schaedelPunkt(s * 1.42, layout.ohrV + .08, kopf)),
    ], { spur: `buegel${i}`, w: LID_BREITE * .65, wackel: .004, farbe: pal.tinte, deckung: .85, einlagig: true });
  });
}

/* ================= 小装饰（耳环/创可贴） ================= */

function drawZierrat(stift, ctx3d, dna, kind, ohrFelder, seite, pal) {
  if (kind === 'ohrring') {
    ohrFelder.forEach((feld, i) => {
      if (feld.nz < 0) return;   // 只给朝向观察者的耳朵画环：nz∈(-.1,0) 时耳锚点已在轮廓后、耳环圈整个压在脸缘上不被头遮挡
      const basis = feld.to(0, -.11, .02), r = .04, pts = [];
      for (let k = 0; k < 14; k++) {
        const a = k / 14 * 6.2832;
        pts.push({ x: basis.x + Math.cos(a) * r, y: basis.y + r * 1.1 + Math.sin(a) * r });
      }
      stift.zug(pts, { spur: `ohrring${i}`, w: LID_BREITE * .7 * .88, wackel: .003, farbe: pal.akzent, geschlossen: true, deckung: .95 });
      stift.punkt(basis, .012, pal.tinte, { deckung: .7, spur: `zierfuss${i}` });
    });
    return;
  }
  if (kind === 'pflaster') {
    const layout = dna.layout;
    // 戴眼镜时贴布往下挪：避开镜圈下缘，不横穿镜框
    const misch = (dna.merkmale.brille && dna.merkmale.brille !== 'keine') ? [.05, .95] : [.2, .8];
    const feld = feldAn(seite * Math.min(.88, layout.augeU + .3), layout.augeV * misch[0] + layout.mundV * misch[1], ctx3d);
    if (feld.nz < .15) return;
    const platte = (dreh, idx) => {
      const cos = Math.cos(dreh), sin = Math.sin(dreh);
      const pts = [[-.14, -.14 * .28], [.14, .14 * .28 * -1], [.14, .14 * .28], [-.14, .14 * .28]].map(([e, n], k) => {
        const roh = [[-.14, -.0392], [.14, -.0392], [.14, .0392], [-.14, .0392]][k];
        const x = roh[0] * cos - roh[1] * sin, y = -(roh[0] * sin + roh[1] * cos);
        return feld.to(x, y);
      });
      stift.flaeche(pts, { farbe: pal.pflaster, spur: `pflaster${idx}`, wackel: .003, eckig: true, trocken: true });
      stift.zug(pts, { spur: `pflaster-rand${idx}`, w: LID_BREITE * .6, wackel: .003, farbe: pal.tinte, geschlossen: true, deckung: .6, eckig: true });
    };
    platte(.7, 0); platte(-.75, 1);
  }
}

/* ================= 发际线与发壳 =================
 * 发际线 unten(u)：基底是 ansatzV 附近的余弦弧，可带锯齿（zacken）、
 * 波浪（welle）、侧倾（neigung）与颞部下垂；向下被眉眼区钳住。
 */

function machAnsatzklemme(dna) {
  const r = strom(dna.seed, 'ansatzklemme').n();
  const braueV = dna.layout.braueV;
  const n = braueV + .15;
  const basis = n - (n - (dna.layout.augeV - dna.layout.zonen.augeL.halbV)) * r;
  return (u) => {
    const t = clamp((Math.abs(u) - .8) / .32, 0, 1);
    // 颞部加一道眉线上缘的绝对下限：宽眼距（augeU 可达 .8）时眉尾 u 能落到 ~1.03，
    // 颞部下垂 .5 幅度会把发壳填色压到眉线之下、埋掉眉梢——最多贴到眉线上缘
    return Math.max(basis - .62 * t * t * (3 - 2 * t), braueV - .05 * t);
  };
}

function machHaaransatz(dna, opt = {}) {
  const klemme = machAnsatzklemme(dna);
  const tiefe = opt.tiefe ?? 0;
  const braueV = dna.layout.braueV;
  const fallStufe = [0, .5, 1][strom(dna.seed, 'schlaefenfall').int(0, 2)];
  const schlafe = (u) => {
    if (fallStufe === 0) return 0;
    const t = clamp((Math.abs(u) - .72) / .44, 0, 1);
    return fallStufe * .5 * t * t * (3 - 2 * t);
  };
  const neigung = opt.neigung ?? 0;
  // 发际收半距：ansatzV 与 braueV 独立掷点，两人同眉位发际可差 .32v（≈颅高 15%，clip 胸像 ~30px）忽高忽低；
  // 只削「超出眉上地板 .38」的那一半（.38 = 地板 .28 + 中心形状项 -.1），低额原值透传——高额档收进 [braueV+.28, +.44]
  const ansatzMitte = dna.ansatzV + tiefe - Math.max(0, dna.ansatzV + tiefe - braueV - .38) * .5;
  const bogen = (u) => Math.max(
    braueV + .28 - schlafe(u),
    ansatzMitte + Math.cos(u) * -.1 + Math.sin(u * 2) * .025 + neigung * u - schlafe(u)
  );
  if (opt.welle) {
    return (u) => Math.max(klemme(u), bogen(u) - .05 - .05 * Math.sin(u * 5.2 + dna.seed));
  }
  if (!opt.zacken) return (u) => Math.max(klemme(u), bogen(u));
  // 锯齿发际线：2~6 个三角齿，随机一个齿特别长
  const z = strom(dna.seed, 'zacken');
  const zaehne = 2 + Math.floor(z.n() * 5);
  const spitze = Math.max(0, bogen(0) - klemme(0));
  const schnitt = strom(dna.seed, 'ansatzschnitt').n() < .4 ? 1.8 : 1;
  const hoehen = [], breiten = [], spitzen = [];
  let summe = 0;
  for (let i = 0; i < zaehne; i++) {
    hoehen.push((.1 + Math.pow(z.n(), 1.6) * .8) * schnitt);
    const w = .5 + z.n();
    breiten.push(w); summe += w;
    spitzen.push(.25 + z.n() * .5);
  }
  const star = Math.floor(z.n() * zaehne);
  hoehen[star] = Math.max(hoehen[star], (.45 + z.n() * .55) * schnitt);
  if (zaehne >= 3) {
    if (star === 0 || star === zaehne - 1) {
      const ander = 1 + Math.floor(z.n() * (zaehne - 2));
      hoehen[ander] = Math.max(hoehen[ander], hoehen[star]);
    }
    const deckel = spitze > 0 ? Math.min(.5, .24 / spitze) : 0;
    hoehen[0] = Math.min(hoehen[0], deckel);
    hoehen[zaehne - 1] = Math.min(hoehen[zaehne - 1], deckel);
  } else {
    const deckel = spitze > 0 ? Math.min(.5, .22 / spitze) : 0;
    for (let i = 0; i < zaehne; i++) hoehen[i] = Math.min(hoehen[i], deckel);
  }
  const grenzen = [-1.4];
  for (let i = 0; i < zaehne; i++) grenzen.push(grenzen[i] + 2.8 * breiten[i] / summe);
  return (u) => {
    let i = 0;
    while (i < zaehne - 1 && u > grenzen[i + 1]) i++;
    const t = clamp((u - grenzen[i]) / (grenzen[i + 1] - grenzen[i]), 0, 1);
    const sp = spitzen[i];
    const dreieck = t < sp ? t / sp : (1 - t) / (1 - sp);
    return Math.max(klemme(u), bogen(u) - hoehen[i] * spitze * dreieck);
  };
}

// 发壳：颅骨壳沿法向加厚，从发际线到头顶
function haarSchale(dna, dicke, opt = {}) {
  const unten = machHaaransatz(dna, opt);
  return {
    unten, dicke,
    wolke: wolkeErstellen(dna.kopf, 144, 16, unten, () => Math.PI / 2, (u, v) => {
      const t = clamp((v - unten(u)) / .4, 0, 1);
      return dicke * (.28 + .72 * t * t * (3 - 2 * t));
    }),
  };
}

// 发际线可见的 u 范围（法向朝前的部分）
function ansatzSichtbereich(dna, unten, m) {
  const nz = (u) => rotPunkt(m, schaedelNormale(u, unten(u), dna.kopf)).z;
  let best = 0, bestV = -1e9;
  for (let i = 0; i < 96; i++) {
    const u = -Math.PI + i / 96 * Math.PI * 2;
    const v = nz(u);
    if (v > bestV) { bestV = v; best = u; }
  }
  const schritt = Math.PI * 2 / 96;
  const laufe = (dir) => {
    let u = best;
    for (let i = 0; i < 96; i++) {
      const n = u + dir * schritt;
      if (nz(n) <= 0) {
        let a = u, b = n;
        for (let k = 0; k < 14; k++) {
          const mid = (a + b) / 2;
          if (nz(mid) > 0) a = mid; else b = mid;
        }
        return b;
      }
      u = n;
    }
    return u;
  };
  return [laufe(-1), laufe(1)];
}

// 发壳外形：头顶弧剪影 + 发际线弧 → 填充多边形
function haarForm(dna, schale, ctx3d, schaedelUmriss) {
  const aussen = silhouettesAusWolke(schale.wolke, ctx3d.m, { bins: 84, bogenUm: -Math.PI / 2, hinter: schaedelUmriss });
  if (aussen.length < 4) return null;
  const [u0, u1] = ansatzSichtbereich(dna, schale.unten, ctx3d.m);
  const ansatz = [];
  for (let i = 0; i <= 64; i++) {
    const u = u0 + (u1 - u0) * i / 64;
    ansatz.push(punkt3d(...Object.values(schaedelPunkt(u, schale.unten(u), dna.kopf)), ctx3d));
  }
  // ansatz 从左到右；多边形 = 外弧（左→右过顶）+ 发际线（右→左）
  const polygon = aussen.concat([...ansatz].reverse());
  return { aussen, ansatz, polygon };
}

function zeichneHaarSchale(stift, form, pal, spur = 'haar') {
  stift.flaeche(form.polygon, { farbe: pal.haar, spur, wackel: .006 });
  stift.zug(form.aussen, { spur: `${spur}-rand`, w: .024, wackel: .005, farbe: pal.tinte, deckung: .75 });
  stift.zug(form.ansatz, { spur: `${spur}-ansatz`, w: .02, wackel: .004, farbe: pal.tinte, deckung: .7, eckig: true });
}

// 发丝：沿壳面从发际线往头顶走的几条细线
function zeichneStraehnen(stift, dna, schale, ctx3d, pal, us, seed) {
  const r = strom(seed, 'straehnen');
  const sichtbar = (u) => feldAn(u, schale.unten(u) + (1.3 - schale.unten(u)) * .5, ctx3d).nz > .12;
  const strich = (u, von, bis) => {
    const a = schale.unten(u), cosA = Math.max(.25, Math.cos(a)), pts = [];
    for (let i = 0; i <= 5; i++) {
      const t = von + (bis - von) * i / 5;
      const v = a + (1.3 - a) * t;
      pts.push(haarOberflaeche(dna, ctx3d, u + t * .3 * (Math.cos(v) / cosA), v, schale.dicke * .7));
    }
    return pts;
  };
  us.forEach((u, i) => {
    if (!sichtbar(u)) return;
    // 发丝色按发色偏置（不再纯掷硬币）：深发多给亮丝、浅发多给墨丝——纯硬币下 80% 的深发上墨丝隐没、浅发上亮丝隐没
    const hell = r.chance(pal.haarDunkel ? .75 : .15);
    stift.zug(strich(u, 0, 1), {
      spur: `straehne${i}`, w: .018, wackel: .002, farbe: hell ? pal.haut : pal.tinte,
      deckung: hell ? (pal.haarDunkel ? .55 : .5) : .28, einlagig: true, ruhig: true,
    });
    if (r.n() > .72) return;
    const du = (r.chance(.5) ? -1 : 1) * r.range(.035, .085);
    if (sichtbar(u + du)) {
      stift.zug(strich(u + du, r.range(.06, .3), r.range(.72, .95)), {
        spur: `straehne-d${i}`, w: .022, wackel: .002,
        farbe: pal.haarDunkel ? pal.haut : pal.tinte, deckung: pal.haarDunkel ? .55 : .68, spitz: .85, ruhig: true,
      });
    }
  });
}
// 壳面上 (u,v) 处、沿法向抬高 d 的点
function haarOberflaeche(dna, ctx3d, u, v, d) {
  const p = schaedelPunkt(u, v, dna.kopf);
  if (d) {
    const n = schaedelNormale(u, v, dna.kopf);
    p.x += n.x * d; p.y += n.y * d; p.z += n.z * d;
  }
  return punkt3d(p.x, p.y, p.z, ctx3d);
}

/* 螺旋小卷（lockenwolke / afro 的内部纹理） */
function spirale(zentrum, r, dreh, a0, bogenL) {
  const pts = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const a = a0 + dreh * bogenL * t;
    const rr = r * (.45 + .55 * t);
    pts.push({ x: zentrum.x + Math.cos(a) * rr, y: zentrum.y + Math.sin(a) * rr * .85 });
  }
  return pts;
}

/* ================= 头发（13 种 + 后发） ================= */

function afroForm(dna, r) {
  // 6 种爆炸头轮廓参数
  const sorte = r.weighted([['kugel', .26], ['turm', .16], ['wolke', .18], ['kurz', .12], ['dreieck', .14], ['pilz', .14]]);
  switch (sorte) {
    case 'kugel': return { sorte, weite: r.range(1.6, 2), hoch: r.range(.98, 1.08), unrund: r.range(.28, .6), keil: 0, hoeher: r.range(0, .08), tief: r.range(-.86, -.62) };
    case 'turm': return { sorte, weite: r.range(1.15, 1.38), hoch: r.range(1, 1.08), unrund: r.range(.3, .8), keil: 0, hoeher: r.range(.2, .32), tief: r.range(-.55, -.4) };
    case 'wolke': return { sorte, weite: r.range(1.4, 1.62), hoch: r.range(.86, .96), unrund: r.range(.9, 1.35), keil: 0, hoeher: r.range(-.04, .1), tief: r.range(-.46, -.32) };
    case 'dreieck': return { sorte, weite: r.range(1.6, 2), hoch: r.range(1, 1.14), unrund: r.range(.3, .75), keil: r.range(.46, .74), hoeher: r.range(0, .08), tief: r.range(-.9, -.7) };
    case 'pilz': return { sorte, weite: r.range(1.6, 2), hoch: r.range(.94, 1.06), unrund: r.range(.3, .8), keil: r.range(-.7, -.44), hoeher: r.range(.06, .18), tief: r.range(-.72, -.52) };
    default: return { sorte, weite: r.range(1.2, 1.4), hoch: r.range(.9, 1.02), unrund: r.range(.6, 1.1), keil: 0, hoeher: r.range(0, .12), tief: r.range(-.3, -.18) };
  }
}

// 爆炸头壳：以头顶上方的椭球为目标做射线求交，厚度朝发际线渐隐
function afroSchale(dna, form) {
  const unten0 = machHaaransatz(dna, {});
  const k = dna.kopf;
  const basis = Math.min(1.24, Math.max(k.rx, k.rz, k.ry * .86) * form.weite);
  const m = basis * form.hoch, h = basis * form.hoeher;
  const keilFn = (() => {
    if (form.keil === 0) return () => 1;
    const n = Math.max(.5, m);
    return (y) => {
      const i = y / n;
      return form.keil > 0 ? 1 - form.keil * clamp((i - .35) / .6, 0, 1) : 1 + form.keil * clamp((.72 - i) / .95, 0, 1);
    };
  })();
  const ph1 = strom(dna.seed, 'afroBeulen');
  const p1 = ph1.range(0, 6.2832), p2 = ph1.range(0, 6.2832), p3 = ph1.range(0, 6.2832);
  // 侧面比头顶低：从发际线过渡到 tief
  const massen = (u) => {
    const t = smooth((Math.abs(u) - .85) / .5);
    return Math.min(unten0(u), unten0(u) * (1 - t) + form.tief * t);
  };
  const dickeVon = (u, v) => {
    const p = schaedelPunkt(u, v, k), nrm = schaedelNormale(u, v, k);
    const unrund = 1 + form.unrund * (.06 * Math.sin(u * 1.7 + p1) + .045 * Math.sin(v * 2.4 + p2) + .03 * Math.sin(u * 3.1 + v * 2.2 + p3));
    const vert = m * unrund, dy = p.y - h;
    let f = 0;
    for (let it = 0; it < 3; it++) {
      const horiz = basis * unrund * keilFn(p.y + nrm.y * f);
      const a = (nrm.x ** 2 + nrm.z ** 2) / (horiz * horiz) + nrm.y ** 2 / (vert * vert);
      const b = 2 * ((p.x * nrm.x + p.z * nrm.z) / (horiz * horiz) + dy * nrm.y / (vert * vert));
      const c = (p.x ** 2 + p.z ** 2) / (horiz * horiz) + dy * dy / (vert * vert) - 1;
      const disk = b * b - 4 * a * c;
      f = disk > 0 ? (-b + Math.sqrt(disk)) / (2 * a) : 0;
      if (form.keil === 0) break;
    }
    return Math.max(.05, f) * (.55 + .45 * smooth((v - massen(u)) / .3));
  };
  return {
    unten: massen, dickeVon,
    wolke: wolkeErstellen(k, 64, 16, massen, () => Math.PI / 2, dickeVon),
  };
}

// 轮廓粗糙化：三档正弦扰动，像手绘的蓬松边
function rauen(pts, seed, label) {
  const r = strom(seed, label);
  const p1 = r.range(0, 6.2832), p2 = r.range(0, 6.2832), p3 = r.range(0, 6.2832);
  return pts.map((p) => {
    const a = Math.atan2(p.y, p.x);
    const f = 1 + .028 * Math.sin(a * 9 + p1) + .02 * Math.sin(a * 17 + p2) + .013 * Math.sin(a * 29 + p3);
    return { x: p.x * f, y: p.y * f };
  });
}
// 把轮廓点推到颅骨剪影之外（两侧不能被脸吃掉）
function aufSklaeleben(aussen, schaedelUmriss) {
  const n = schaedelUmriss.length;
  if (n < 8) return aussen;
  const schaedelR = (p) => {
    let b = Math.floor((Math.atan2(p.y, p.x) + Math.PI) / 6.283185307 * n);
    b = clamp(b, 0, n - 1);
    return Math.hypot(schaedelUmriss[b].x, schaedelUmriss[b].y);
  };
  return aussen.map((p) => {
    const r = Math.hypot(p.x, p.y), min = schaedelR(p);
    if (r >= min) return p;
    const f = min / (r || 1);
    return { x: p.x * f, y: p.y * f };
  });
}

function drawHairBack(stift, dna, ctx3d, haarInfo, schaedelUmriss, pal, lagX = 0, lagY = 0) {
  const kind = dna.merkmale.haar;
  if (kind === 'afro' && haarInfo.afro) {
    // 光整的后球，垫在头后面
    const aussen = silhouettesAusWolke(haarInfo.afro.wolke, ctx3d.m, { bins: 84, bogenUm: -Math.PI / 2, hinter: schaedelUmriss });
    if (aussen.length >= 6) {
      stift.flaeche(aussen, { farbe: pal.haar, spur: 'afro-kugel', wackel: .006 });
    }
    return;
  }
  if (kind !== 'zoepfe') return;
  // 两条垂辫：头局部坐标里的一串参数曲线，直接投影
  const { rx, ry, rz } = dna.kopf;
  const q = (t) => clamp(t, 0, 1) ** 2 * (3 - 2 * clamp(t, 0, 1));
  for (const seite of [-1, 1]) {
    const z = -rz * .1;
    // 发梢惯性：smoothstep 权重沿链递减（根 0 梢 1，根处导数 0 发根钉死）——
    // 36 段轮廓/编织线/流苏/皮筋全经 lauf 取点自动继承同一弯度不撕裂；projekt 翻 y 故减 lagY
    const w = (t) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };
    const lauf = (t) => ({ x: seite * rx * (.62 + .55 * q(t / .42)) + lagX * w(t), y: ry * (.82 - 1.72 * t) - lagY * w(t) });
    const ende = .84;
    const halb = (t) => rx * (.1 + .03 * Math.sin(Math.PI * Math.min(1, t / ende)) + .022 * Math.abs(Math.sin(Math.PI * 7 * (t / ende))));
    const links = [], rechts = [];
    for (let i = 0; i <= 36; i++) {
      const t = i / 36 * ende, c = lauf(t), w = halb(t);
      links.push(punkt3d(c.x - w, c.y, z, ctx3d));
      rechts.push(punkt3d(c.x + w, c.y, z, ctx3d));
    }
    const flaeche = links.concat([...rechts].reverse());
    stift.flaeche(flaeche, { farbe: pal.haar, spur: `zopf${seite}`, wackel: .005 });
    stift.zug(links, { spur: `zopf-l${seite}`, w: .024, wackel: .005, farbe: pal.tinte, deckung: .8 });
    stift.zug(rechts, { spur: `zopf-r${seite}`, w: .024, wackel: .005, farbe: pal.tinte, deckung: .8 });
    // 编织纹：左右交替的斜线
    for (let i = 0; i < 7; i++) {
      const t0 = (i + .15) / 7 * ende, t1 = (i + .85) / 7 * ende;
      const c0 = lauf(t0), c1 = lauf(t1), w = halb(t0) * .8;
      const ziel = punkt3d(c1.x, c1.y, z, ctx3d);
      stift.zug([punkt3d(c0.x - w, c0.y, z, ctx3d), ziel], { spur: `flecht${seite}${i}l`, w: .016, wackel: .003, farbe: pal.tinte, deckung: .55, einlagig: true, spitz: .3 });
      stift.zug([punkt3d(c0.x + w, c0.y, z, ctx3d), ziel], { spur: `flecht${seite}${i}r`, w: .016, wackel: .003, farbe: pal.tinte, deckung: .55, einlagig: true, spitz: .3 });
    }
    // 辫梢流苏
    const quaste = [];
    for (let i = 0; i <= 8; i++) {
      const t = ende + i / 8 * .16, s = (t - ende) / .16, c = lauf(t);
      quaste.push(punkt3d(c.x - rx * (.07 + .09 * Math.sin(Math.PI * s * .75)) * (1 - s * s), c.y, z, ctx3d));
    }
    for (let i = 8; i >= 0; i--) {
      const t = ende + i / 8 * .16, s = (t - ende) / .16, c = lauf(t);
      quaste.push(punkt3d(c.x + rx * (.07 + .09 * Math.sin(Math.PI * s * .75)) * (1 - s * s), c.y, z, ctx3d));
    }
    stift.flaeche(quaste, { farbe: pal.haar, spur: `quaste${seite}`, wackel: .005 });
    stift.zug(quaste, { spur: `quaste-rand${seite}`, w: .02, wackel: .005, farbe: pal.tinte, geschlossen: true, deckung: .75 });
    const q0 = lauf(ende), q1 = lauf(1);
    for (const dx of [-.05, 0, .05]) {
      stift.zug([punkt3d(q0.x + dx * rx * .6, q0.y, z, ctx3d), punkt3d(q1.x + dx * rx * 1.6, q1.y + ry * .03, z, ctx3d)], {
        spur: `quaste-s${seite}${dx}`, w: .012, wackel: .003, farbe: pal.tinte, deckung: .45, einlagig: true,
      });
    }
    // 彩色皮筋
    const b0 = lauf(ende);
    stift.zug([punkt3d(b0.x - rx * .13, b0.y + ry * .01, z, ctx3d), punkt3d(b0.x + rx * .13, b0.y - ry * .01, z, ctx3d)], {
      spur: `zopfband${seite}`, w: .04, wackel: .003, farbe: pal.akzent, spitz: .15, einlagig: true,
    });
  }
}

function drawHair(stift, dna, ctx3d, haarInfo, schaedelUmriss, pal, lagX = 0, lagY = 0) {
  const kind = dna.merkmale.haar;
  const seed = dna.seed;
  switch (kind) {
    case 'keine': break;
    case 'flaum':
      for (let i = 0; i < 5; i++) {
        const u = -.7 + i * .35, v = 1.15 + (i % 2) * .12;
        stift.zug([haarOberflaeche(dna, ctx3d, u, v, .005), haarOberflaeche(dna, ctx3d, u + .1, v, .12 + (i % 3) * .03)], {
          spur: `flaum${i}`, w: .013, wackel: .006, farbe: pal.haar, spitz: 1,
        });
      }
      break;
    case 'locken':
      for (let i = 0; i < 9; i++) {
        const reihe = i % 2;
        const u = -.95 + Math.floor(i / 2) * .46 + reihe * .22;
        const v = Math.max(machAnsatzklemme(dna)(u) + .42, 1.02 - reihe * .2);
        const zentrum = haarOberflaeche(dna, ctx3d, u, v, .055);
        const r = .05 - reihe * .008, pts = [];
        for (let k = 0; k < 10; k++) {
          const a = k / 10 * 6.2832;
          pts.push({ x: zentrum.x + Math.cos(a) * r, y: zentrum.y + Math.sin(a) * r * .88 });
        }
        stift.zug(pts, { spur: `locke${i}`, w: .014, wackel: .004, farbe: pal.haar, geschlossen: true });
      }
      break;
    case 'stacheln':
      for (let i = 0; i < 9; i++) {
        const u = -1.25 + i / 8 * 2.5;
        const v = machAnsatzklemme(dna)(u) + .22;
        stift.zug([haarOberflaeche(dna, ctx3d, u, v, 0), haarOberflaeche(dna, ctx3d, u + .06, v + .12, .13)], {
          spur: `stachel${i}`, w: .016, wackel: .003, farbe: pal.haar, spitz: 1,
        });
      }
      break;
    case 'antenne': {
      // 头顶短苗：长度钳在颅骨半高的 0.15 倍以内
      const len = Math.min(.42, .15 * dna.kopf.ry);
      const a = haarOberflaeche(dna, ctx3d, .06, 1.32, 0);
      const b = haarOberflaeche(dna, ctx3d, .06, 1.5, len);
      stift.zug([a, { x: (a.x + b.x) / 2 - .03, y: (a.y + b.y) / 2 }, b], { spur: 'antenne', w: .013, wackel: .005, farbe: pal.haar, spitz: .4 });
      stift.punkt(b, Math.min(.036, len * .3), pal.haar, { spur: 'antennenknopf' });
      break;
    }
    case 'igel': {
      if (!haarInfo.schale) break;
      const form = haarForm(dna, haarInfo.schale, ctx3d, schaedelUmriss);
      if (!form) break;
      zeichneHaarSchale(stift, form, pal);
      // 沿轮廓法向的短刺
      const winkel = [];
      for (let i = 0; i < 28; i++) winkel.push(-Math.PI + (i + .5) / 28 * Math.PI * 2);
      const nrm = pathNormals(form.aussen);
      form.aussen.forEach((p, i) => {
        const a = Math.atan2(p.y, p.x);
        let naechste = 1e9;
        for (const w of winkel) naechste = Math.min(naechste, Math.abs(Math.atan2(Math.sin(a - w), Math.cos(a - w))));
        if (naechste > .12) return;
        const len = .08 + (i * 7) % 5 * .018;
        stift.zug([p, { x: p.x + nrm[i].x * len, y: p.y + nrm[i].y * len }], {
          spur: `stachel${i}`, w: .02, wackel: .003, farbe: pal.haar, spitz: 1, einlagig: true,
        });
      });
      break;
    }
    case 'haube': case 'pony': case 'zoepfe': case 'dutt': {
      if (!haarInfo.schale) break;
      const form = haarForm(dna, haarInfo.schale, ctx3d, schaedelUmriss);
      if (!form) break;
      zeichneHaarSchale(stift, form, pal);
      zeichneStraehnen(stift, dna, haarInfo.schale, ctx3d, pal, [-.5, .25], seed);
      if (kind === 'dutt') {
        const { r, flach } = haarInfo.dutt;
        const zentrum = haarOberflaeche(dna, ctx3d, 0, 1.42, haarInfo.schale.dicke + r * .85);
        // 丸子惯性：底钉顶飘——接触底（sin=+1）w=0 钉死发根、顶点 w=1 吃 0.7 倍滞后，
        // 构造性零露缝（整球平移在跳跃段会开 ~6px 白缝）；涡纹取半程视觉中心
        const L = .7;
        const pts = [];
        for (let i = 0; i < 18; i++) {
          const a = i / 18 * 6.2832;
          const w = (1 - Math.sin(a)) / 2 * L;
          pts.push({ x: zentrum.x + Math.cos(a) * r + lagX * w, y: zentrum.y + Math.sin(a) * r * flach + lagY * w });
        }
        stift.flaeche(pts, { farbe: pal.haar, spur: 'dutt', wackel: .005 });
        stift.zug(pts, { spur: 'dutt-rand', w: .022, wackel: .005, farbe: pal.tinte, geschlossen: true, deckung: .75 });
        const kringel = [];
        for (let i = 0; i <= 14; i++) {
          const t = i / 14, a = t * 6.2832 * 1.6;
          kringel.push({ x: zentrum.x + Math.cos(a) * r * .6 * t + lagX * L * .5, y: zentrum.y + Math.sin(a) * r * .55 * t + lagY * L * .5 });
        }
        stift.zug(kringel, { spur: 'dutt-kringel', w: .012, wackel: .003, farbe: pal.haut, deckung: .3, einlagig: true });
      }
      break;
    }
    case 'seitenscheitel': {
      if (!haarInfo.schale) break;
      const form = haarForm(dna, haarInfo.schale, ctx3d, schaedelUmriss);
      if (!form) break;
      zeichneHaarSchale(stift, form, pal);
      const seite = seed % 2 === 0 ? 1 : -1;
      const u0 = seite * .42;
      const v0 = haarInfo.schale.unten(u0);
      const cosV = Math.max(.25, Math.cos(v0));
      const scheitel = (startU, von, bis) => {
        const pts = [];
        for (let i = 0; i <= 6; i++) {
          const t = von + (bis - von) * i / 6;
          const v = v0 + (1.32 - v0) * t;
          pts.push(haarOberflaeche(dna, ctx3d, startU + t * .08 * seite * (Math.cos(v) / cosV), v, haarInfo.schale.dicke * .75));
        }
        return pts;
      };
      stift.zug(scheitel(u0, 0, 1), { spur: 'scheitel', w: .024, wackel: .002, farbe: pal.haut, deckung: .52, einlagig: true, ruhig: true });
      stift.zug(scheitel(u0 + seite * .055, .12, .88), { spur: 'scheitel-d', w: .022, wackel: .002, farbe: pal.tinte, deckung: .68, spitz: .85, ruhig: true });
      zeichneStraehnen(stift, dna, haarInfo.schale, ctx3d, pal, [u0 - seite * .5, u0 - seite * .95], seed);
      break;
    }
    case 'lockenwolke': {
      if (!haarInfo.schale) break;
      const form = haarForm(dna, haarInfo.schale, ctx3d, schaedelUmriss);
      if (!form || form.polygon.length < 4) break;
      // 外轮廓和发际线各走一条"卷边"：周期抖动的波形
      const r = strom(seed, 'locken');
      const kringelRand = lockenKante(form.aussen, r, 1);
      const kringelAnsatz = lockenKante(form.ansatz, r, -1);
      stift.flaeche(kringelRand.concat([...kringelAnsatz].reverse()), { farbe: pal.haar, spur: 'haar', wackel: .006 });
      stift.zug(kringelRand, { spur: 'haar-rand', w: .022, wackel: .004, farbe: pal.tinte, deckung: .75 });
      stift.zug(kringelAnsatz, { spur: 'haar-ansatz', w: .02, wackel: .003, farbe: pal.tinte, deckung: .7 });
      // 内部撒小螺旋
      const dunkel = pal.haarDunkel;
      const opt = { w: .014, wackel: .002, farbe: dunkel ? pal.haut : pal.tinte, deckung: dunkel ? .38 : .6, einlagig: true, ruhig: true };
      const dreh = r.chance(.5) ? 1 : -1;
      for (let i = 0; i < 7; i++) {
        for (let j = 0; j < 3; j++) {
          const u = -1.05 + (i + .5 + r.range(-.3, .3)) / 7 * 2.1;
          const a = haarInfo.schale.unten(u);
          const v = a + (1.5 - a) * ((j + .5 + r.range(-.3, .3)) / 3);
          if (v <= a || v >= 1.5) continue;
          if (feldAn(u, v, ctx3d).nz < .12) continue;
          const zentrum = haarOberflaeche(dna, ctx3d, u, v, haarInfo.schale.dicke * .85);
          stift.zug(spirale(zentrum, .042 * r.range(.55, 1.5), dreh, r.range(0, 6.2832), r.range(4.2, 6.6)), { spur: `ringel${i}-${j}`, ...opt });
        }
      }
      break;
    }
    case 'afro': {
      if (!haarInfo.afro) break;
      let aussen = silhouettesAusWolke(haarInfo.afro.wolke, ctx3d.m, { bins: 96, bogenUm: -Math.PI / 2, hinter: schaedelUmriss });
      if (aussen.length < 6) break;
      aussen = aufSklaeleben(rauen(aussen, seed, 'afroRauung'), schaedelUmriss);
      const [u0, u1] = ansatzSichtbereich(dna, haarInfo.afro.unten, ctx3d.m);
      const ansatz = [];
      for (let i = 0; i <= 64; i++) {
        const u = u0 + (u1 - u0) * i / 64;
        ansatz.push(haarOberflaeche(dna, ctx3d, u, haarInfo.afro.unten(u), 0));
      }
      const polygon = aussen.concat([...ansatz].reverse());
      stift.flaeche(polygon, { farbe: pal.haar, spur: 'haar', wackel: .006 });
      stift.zug(aussen, { spur: 'haar-rand', w: .022, wackel: .004, farbe: pal.tinte, deckung: .75 });
      stift.zug(ansatz, { spur: 'haar-ansatz', w: .02, wackel: .004, farbe: pal.tinte, deckung: .7 });
      // 边缘流苏
      const fr = strom(seed, 'afroFransen');
      const winkel = [];
      for (let i = 0; i < 36; i++) winkel.push(-Math.PI + (i + .5) / 36 * Math.PI * 2);
      const wahl = winkel.map(() => ({ len: fr.range(.022, .055), kipp: fr.range(-.6, .6) }));
      const nrm = pathNormals(aussen);
      aussen.forEach((p, i) => {
        const a = Math.atan2(p.y, p.x);
        let idx = -1, best = 1e9;
        winkel.forEach((w, k) => {
          const d = Math.abs(Math.atan2(Math.sin(a - w), Math.cos(a - w)));
          if (d < best) { best = d; idx = k; }
        });
        if (best > .1 || idx < 0) return;
        const { len, kipp } = wahl[idx];
        const cos = Math.cos(kipp), sin = Math.sin(kipp);
        const nx = nrm[i].x * cos - nrm[i].y * sin, ny = nrm[i].x * sin + nrm[i].y * cos;
        stift.zug([p, { x: p.x + nx * len, y: p.y + ny * len }], { spur: `franse${idx}`, w: .012, wackel: .003, farbe: pal.haar, spitz: 1, einlagig: true });
      });
      // 内部小卷
      const kr = strom(seed, 'afroKringel');
      const dreh = kr.chance(.5) ? 1 : -1;
      const dunkel = pal.haarDunkel;
      const opt = { w: .013, wackel: .002, farbe: dunkel ? pal.haut : pal.tinte, deckung: dunkel ? .34 : .5, einlagig: true, ruhig: true };
      for (let i = 0; i < 15; i++) {
        for (let j = 0; j < 5; j++) {
          const u = -Math.PI + (i + .5 + kr.range(-.35, .35)) / 15 * Math.PI * 2;
          const a = haarInfo.afro.unten(u);
          const v = a + (1.46 - a) * ((j + .5 + kr.range(-.3, .3)) / 5);
          if (v <= a || v >= 1.5) continue;
          if (feldAn(u, v, ctx3d).nz < .12) continue;
          const zentrum = haarOberflaeche(dna, ctx3d, u, v, haarInfo.afro.dickeVon(u, v) * .92);
          stift.zug(spirale(zentrum, .032 * kr.range(.6, 1.4), dreh, kr.range(0, 6.2832), kr.range(3.6, 5.4)), { spur: `kringel${i * 5 + j}`, ...opt });
        }
      }
      break;
    }
  }
}

// 把一条折线变成"卷边"：沿线周期性地向外鼓小包
function lockenKante(pts, r, richtung) {
  if (pts.length < 6) return pts;
  const out = [];
  const teilung = 9;
  const nrm = pathNormals(pts);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const schritte = Math.max(1, Math.round(len / .008));
    for (let k = 0; k < schritte; k++) {
      const t = k / schritte;
      const gi = i + t;
      const welle = Math.sin(gi / teilung * Math.PI * 2);
      const hub = .028 * welle * richtung;
      const ni = Math.min(pts.length - 1, Math.round(gi));
      out.push({ x: a.x + (b.x - a.x) * t + nrm[ni].x * hub, y: a.y + (b.y - a.y) * t + nrm[ni].y * hub });
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/* ================= 头部覆盖物 ================= */

function drawKopfbedeckungBack(stift, dna, ctx3d, pal) {
  if (dna.merkmale.kopfbedeckung === 'kopfhoerer') drawHoerer(stift, dna, ctx3d, pal, 'hinten');
  if (dna.merkmale.kopfbedeckung !== 'hut') return;
  const hut = hutGeo(dna, ctx3d);
  // 帽檐后部（被头挡住一半的那圈）
  stift.flaeche(hut.krempeHinten.concat([...hut.krempeVorn].reverse()), { farbe: pal.stoff, spur: 'krempe', wackel: .004 });
  stift.flaeche(hut.krempeHinten.concat([...hut.krempeHintenUnten].reverse()), { farbe: pal.stoff, spur: 'krempe-hk', wackel: .004, trocken: true });
  stift.zug(hut.krempeHinten, { spur: 'krempe-h', w: .022, wackel: .004, farbe: pal.tinte, deckung: .7 });
  stift.zug(hut.krempeHintenUnten, { spur: 'krempe-hu', w: .014, wackel: .003, farbe: pal.tinte, deckung: .45, einlagig: true });
}

function drawKopfbedeckung(stift, dna, ctx3d, haarInfo, schaedelUmriss, pal) {
  const kind = dna.merkmale.kopfbedeckung;
  if (kind === 'keine') return;
  if (kind === 'stirnband') {
    const v = Math.max(dna.layout.braueV + .3, dna.ansatzV + .02);
    const [u0, u1] = ansatzSichtbereich(dna, () => v, ctx3d.m);
    const rand = (u1 - u0) * .03;
    const oben = [], unten = [];
    for (let i = 0; i <= 24; i++) {
      const u = u0 + rand + (u1 - u0 - 2 * rand) * i / 24;
      oben.push(haarOberflaeche(dna, ctx3d, u, v + .09, 0));
      unten.push(haarOberflaeche(dna, ctx3d, u, v - .07, 0));
    }
    stift.flaeche(oben.concat([...unten].reverse()), { farbe: pal.stoff, spur: 'band', wackel: .004 });
    stift.zug(oben, { spur: 'band-o', w: .012, wackel: .003, farbe: pal.tinte, deckung: .5 });
    stift.zug(unten, { spur: 'band-u', w: .012, wackel: .003, farbe: pal.tinte, deckung: .5 });
    return;
  }
  if (kind === 'kopfhoerer') { drawHoerer(stift, dna, ctx3d, pal, 'vorn'); return; }
  if (kind === 'hut') {
    const hut = hutGeo(dna, ctx3d);
    const f = hut.form;
    stift.flaeche(hut.kroneHuelle, { farbe: pal.stoff, spur: 'krone', wackel: .005, eckig: true });
    stift.zug(hut.kroneHuelle, { spur: 'krone-rand', w: .024, wackel: .005, farbe: pal.tinte, geschlossen: true, deckung: .8, eckig: true });
    stift.zug(hut.kroneObenVorn, { spur: 'krone-oben', w: .016, wackel: .004, farbe: pal.tinte, deckung: .45, einlagig: true });
    hut.fingerDellen.forEach((delle, i) => {
      stift.zug(delle, { spur: `delle${i}`, w: .013, wackel: .004, farbe: pal.tinte, deckung: .4, spitz: .5, einlagig: true });
    });
    stift.flaeche(hut.krempeVorn.concat([...hut.kroneUntenVorn].reverse()), { farbe: pal.stoff, spur: 'krempe-v', wackel: .004 });
    stift.flaeche(hut.krempeVorn.concat([...hut.krempeVornUnten].reverse()), { farbe: pal.stoff, spur: 'krempe-vk', wackel: .004, trocken: true });
    stift.zug(hut.krempeVorn, { spur: 'krempe-v', w: .026, wackel: .004, farbe: pal.tinte, deckung: .85 });
    stift.zug(hut.krempeVornUnten, { spur: 'krempe-vu', w: .016, wackel: .003, farbe: pal.tinte, deckung: .5, einlagig: true });
    stift.zug(hut.kroneUntenVorn, { spur: 'krempe-ansatz', w: .016, wackel: .003, farbe: pal.tinte, deckung: .5, einlagig: true });
    stift.flaeche(hut.bandOben.concat([...hut.bandUnten].reverse()), { farbe: pal.stoffTief, spur: 'hutband', wackel: .003, trocken: true });
    stift.zug(hut.bandOben, { spur: 'hutband-o', w: .016, wackel: .003, farbe: pal.tinte, deckung: .7, einlagig: true });
    stift.zug(hut.bandUnten, { spur: 'hutband-u', w: .016, wackel: .003, farbe: pal.tinte, deckung: .55, einlagig: true });
    return;
  }
  // kappe：便帽 = 一层贴头的壳 + 卷边
  if (!haarInfo.kappe) return;
  const form = haarForm(dna, haarInfo.kappe, ctx3d, schaedelUmriss);
  if (!form || form.polygon.length < 4) return;
  stift.flaeche(form.polygon, { farbe: pal.stoff, spur: 'kappe', wackel: .005 });
  stift.zug(form.aussen, { spur: 'kappe-rand', w: .02, wackel: .004, farbe: pal.tinte, deckung: .6 });
  const [u0, u1] = ansatzSichtbereich(dna, haarInfo.kappe.unten, ctx3d.m);
  const saum = [];
  for (let i = 0; i <= 24; i++) {
    const u = u0 + (u1 - u0) * i / 24;
    saum.push(haarOberflaeche(dna, ctx3d, u, haarInfo.kappe.unten(u), .045));
  }
  stift.zug(saum, { spur: 'saum', w: .034, wackel: .004, farbe: pal.stoff, spitz: .25 });
  stift.zug(saum, { spur: 'saum-l', w: .011, wackel: .004, farbe: pal.tinte, deckung: .45 });
}

/* 耳机：头梁 + 两个耳罩 */
function drawHoerer(stift, dna, ctx3d, pal, seite) {
  const buegelOpt = { w: .05, wackel: .004, farbe: pal.tinte, spitz: .2, deckung: .9 };
  const bogenH = (t) => .1 + 1.25 * Math.sin(Math.PI * t);
  const pts = [], sichtbar = [];
  for (let i = 0; i <= 26; i++) {
    const t = i / 26, u = -1.42 + t * 2.84;
    pts.push(haarOberflaeche(dna, ctx3d, u, bogenH(t), .09));
    sichtbar.push(feldAn(u, bogenH(t), ctx3d).nz > .05);
  }
  // 后梁只画被头挡住的那几段，前梁画可见段 —— 两遍拼成一条带子，不重墨
  const segZeichnen = (will, prefix) => {
    let lauf = [], n = 0;
    const flush = () => { if (lauf.length >= 2) stift.zug(lauf, { spur: `${prefix}${n++}`, ...buegelOpt }); lauf = []; };
    for (let i = 0; i <= 26; i++) {
      if (sichtbar[i] === will) lauf.push(pts[i]); else flush();
    }
    flush();
  };
  if (seite === 'hinten') {
    segZeichnen(false, 'buegel-h');
  } else {
    segZeichnen(true, 'buegel-v');
  }
  for (const s of [-1, 1]) {
    const feld = feldAn(s * 1.44, dna.layout.ohrV, ctx3d);
    if ((feld.nz >= .05) !== (seite === 'vorn')) continue;
    const ring = (off) => {
      const r = [], l = .2;
      for (let i = 0; i < 18; i++) {
        const a = i / 18 * 6.2832;
        r.push(feld.to(Math.cos(a) * l, Math.sin(a) * l * 1.05, off));
      }
      return r;
    };
    const aussen = ring(.02), innen = ring(.15);
    stift.flaeche(aussen.concat([...innen].reverse()), { farbe: pal.tinte, spur: `muschel-k${s}`, wackel: .004, deckung: .92, trocken: true });
    if (seite !== 'hinten') {
      stift.flaeche(innen, { farbe: pal.tinte, spur: `muschel-d${s}`, wackel: .004, trocken: true });
      stift.zug(innen, { spur: `muschel-r${s}`, w: .014, wackel: .003, farbe: pal.haut, geschlossen: true, deckung: .55, einlagig: true });
      if (feld.nz > .35) {
        const kern = [];
        for (let i = 0; i < 14; i++) {
          const a = i / 14 * 6.2832;
          kern.push(feld.to(Math.cos(a) * .1, Math.sin(a) * .105, .15));
        }
        stift.zug(kern, { spur: `muschel-i${s}`, w: .012, wackel: .003, farbe: pal.haut, geschlossen: true, deckung: .6, einlagig: true });
      }
    }
  }
}

/* 帽子：5 种帽型的参数 + 由壳面点搭出的帽檐/帽冠 */
function hutForm(dna) {
  const r = strom(dna.seed, 'hutform');
  const sorte = r.weighted([['fedora', .3], ['trilby', .2], ['sonne', .18], ['zylinder', .14], ['eimer', .18]]);
  const kippe = r.range(-.01, .05), bandBreite = r.range(.05, .11);
  const sitz = r.chance(.3) ? r.range(.1, .26) : r.range(0, .05);
  switch (sorte) {
    case 'trilby': return { sorte, verjuengung: r.range(.84, .9), hoch: r.range(.34, .44), krempeX: r.range(1.16, 1.3), krempeZ: r.range(1.12, 1.24), schwung: r.range(-.04, 0), kippe, delle: r.range(.05, .09), finger: true, bandBreite, sitz };
    case 'sonne': return { sorte, verjuengung: r.range(.9, .98), hoch: r.range(.26, .34), krempeX: r.range(1.75, 2.05), krempeZ: r.range(1.6, 1.85), schwung: r.range(.04, .12), kippe, delle: r.range(0, .03), finger: false, bandBreite, sitz };
    case 'zylinder': return { sorte, verjuengung: r.range(.98, 1.06), hoch: r.range(.72, .92), krempeX: r.range(1.2, 1.34), krempeZ: r.range(1.16, 1.28), schwung: r.range(-.06, -.02), kippe, delle: 0, finger: false, bandBreite: r.range(.08, .14), sitz };
    case 'eimer': return { sorte, verjuengung: r.range(1.02, 1.12), hoch: r.range(.3, .4), krempeX: r.range(1.3, 1.48), krempeZ: r.range(1.26, 1.42), schwung: r.range(.06, .14), kippe: kippe * .5, delle: 0, finger: false, bandBreite, sitz };
    default: return { sorte, verjuengung: r.range(.8, .88), hoch: r.range(.46, .58), krempeX: r.range(1.42, 1.62), krempeZ: r.range(1.34, 1.5), schwung: r.range(0, .05), kippe: kippe + .02, delle: r.range(.07, .12), finger: true, bandBreite, sitz };
  }
}

function hutGeo(dna, ctx3d) {
  const k = dna.kopf, f = hutForm(dna);
  // 帽圈落点：发际线/眉上的最高处 + 帽子下沉量
  const sitzV = Math.min(Math.max(dna.layout.braueV + .36, dna.ansatzV + .12) + f.sitz, 1.2);
  let bx = 0, bz = 0;
  for (let i = 0; i < 24; i++) {
    const p = schaedelPunkt(i / 24 * 6.2832, sitzV, k);
    bx = Math.max(bx, Math.abs(p.x)); bz = Math.max(bz, Math.abs(p.z));
  }
  const y0 = schaedelPunkt(0, sitzV, k).y;
  // 帽冠要罩过最长的刺/呆毛：igel 刺尖≈ry+壳.035+刺.152；antenne 尖≈ry*1.15+球头.036
  const frisur = dna.merkmale.haar;
  const kuppe = k.ry + (HOHE_FRISUREN.has(frisur) ? .05 : 0)
    + (frisur === 'igel' ? .09 : 0) + (frisur === 'antenne' ? .16 * k.ry : 0);
  bx = bx * 1.1 + .03; bz = bz * 1.1 + .03;
  const l = bx * f.verjuengung, lz = bz * f.verjuengung;
  const hoch = Math.max(k.ry * f.hoch, kuppe + .05 - y0);
  const krempeX = Math.max(bx * f.krempeX, k.rx * 1.14);
  const krempeZ = Math.max(bz * f.krempeZ, k.rz * 1.1);
  const yaw = ctx3d.pose.yaw;
  const bogenWinkel = (x, z) => Math.atan2(x * Math.sin(yaw), z * Math.cos(yaw));
  const ring = (rx, rz, vorn, yFn) => {
    const pts = [], a0 = bogenWinkel(rx, rz);
    for (let i = 0; i <= 32; i++) {
      const a = vorn ? a0 + i / 32 * Math.PI : a0 - i / 32 * Math.PI;
      const p3 = { x: Math.cos(a) * rx, y: yFn(a), z: Math.sin(a) * rz };
      pts.push(punkt3d(p3.x, p3.y, p3.z, ctx3d));
    }
    return pts;
  };
  const krempeY = (a) => y0 - .01 - f.schwung - f.kippe * Math.sin(a);
  const kronenY = (a) => y0 + hoch - f.delle * k.ry * Math.abs(Math.sin(a));
  const krempeHinten = ring(krempeX, krempeZ, false, krempeY);
  const krempeVorn = ring(krempeX, krempeZ, true, krempeY);
  const krempeHintenUnten = ring(krempeX, krempeZ, false, (a) => krempeY(a) - .03);
  const krempeVornUnten = ring(krempeX, krempeZ, true, (a) => krempeY(a) - .03);
  const kroneUntenVorn = ring(bx, bz, true, () => y0);
  const kroneObenVorn = ring(l, lz, true, kronenY);
  const bandUntenV = Math.min(.5, (.035 + hoch * .06) / Math.max(hoch, .001));
  const bandObenV = Math.min(.75, bandUntenV + f.bandBreite / Math.max(hoch, .001));
  const kroneZwischen = (t) => ring(bx + (l - bx) * t, bz + (lz - bz) * t, true, () => y0 + hoch * t);
  const bandUnten = kroneZwischen(bandUntenV), bandOben = kroneZwischen(bandObenV);
  // 帽冠外形：上前弧 + 上后弧 + 下前弧两端，取凸包
  const huellenRoh = kroneObenVorn.concat(ring(l, lz, false, kronenY));
  huellenRoh.push(kroneUntenVorn[0], kroneUntenVorn[32]);
  const huelle = konvexHuelle(huellenRoh);
  // 指压凹痕
  const fingerDellen = [];
  if (f.finger) {
    const basis = bogenWinkel(l, lz);
    for (const s of [-1, 1]) {
      const a = Math.PI / 2 + s * .62;
      if (((a - basis) % 6.2832 + 6.2832) % 6.2832 > Math.PI) continue;
      const t = .42;
      fingerDellen.push([
        punkt3d(Math.cos(a) * l, kronenY(a) - k.ry * .02, Math.sin(a) * lz, ctx3d),
        punkt3d(Math.cos(a) * (l + (bx - l) * t), y0 + hoch * .58, Math.sin(a) * (lz + (bz - lz) * t), ctx3d),
      ]);
    }
  }
  return { krempeHinten, krempeVorn, krempeHintenUnten, krempeVornUnten, kroneHuelle: huelle, kroneUntenVorn, kroneObenVorn, bandUnten, bandOben, fingerDellen, form: f };
}

function konvexHuelle(pts) {
  const sortiert = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  const kreuz = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const unten = [];
  for (const p of sortiert) {
    while (unten.length >= 2 && kreuz(unten[unten.length - 2], unten[unten.length - 1], p) <= 0) unten.pop();
    unten.push(p);
  }
  const oben = [];
  for (let i = sortiert.length - 1; i >= 0; i--) {
    const p = sortiert[i];
    while (oben.length >= 2 && kreuz(oben[oben.length - 2], oben[oben.length - 1], p) <= 0) oben.pop();
    oben.push(p);
  }
  unten.pop(); oben.pop();
  return unten.concat(oben);
}

/* ================= 耳朵 / 脖子 / 衣领 ================= */

function umrissXBei(umriss, y, seite, von) {
  let x = von;
  for (const p of umriss) {
    if (Math.abs(p.y - y) > .05) continue;
    if (seite > 0 ? p.x > x : p.x < x) x = p.x;
  }
  return x;
}

function drawEar(stift, feld, pal, seite, umriss, hautFarbe) {
  if (feld.nz < -.15) return;
  const s = .13;
  const c = feld.x >= 0 ? 1 : -1;
  const l = Math.max(0, c * (umrissXBei(umriss, feld.y, c, feld.x) - feld.x));
  const u = s, d = l + s * .12;
  const P = (a, n = 0) => feld.to(0, Math.sin(a) * s * .86, Math.cos(a) * (u + d) - d - n);
  const pts = [P(-1.5708, s * .7)];
  for (let i = 0; i <= 24; i++) pts.push(P(-1.5708 + 3.1416 * i / 24));
  pts.push(P(1.5708, s * .7));
  const tuck = [];
  for (let i = 0; i <= 4; i++) tuck.push(feld.to(0, s * .86 * (1 - i / 2), -d - s * .9));
  stift.flaeche(pts.concat(tuck), { farbe: hautFarbe || pal.haut, trocken: true });   // 近耳传颅骨的背光渐变：塞进颅内的 tuck 不再盖掉侧脸阴影
  // 外轮廓只画没被颅骨挡住的部分
  const h = Math.min(s * .5, l);
  const frei = (p) => c * (umrissXBei(umriss, p.y, c, p.x) - p.x) - h;
  const sichtbar = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], g = frei(p);
    if (g <= 0) sichtbar.push(p);
    const q = pts[i + 1];
    if (!q) break;
    const gq = frei(q);
    if ((g <= 0) === (gq <= 0)) continue;
    const t = g / (g - gq);
    sichtbar.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
  }
  if (sichtbar.length >= 3) {
    stift.zug(sichtbar, { spur: `ohr${seite}`, w: .022, wackel: .004, farbe: pal.tinte });
  }
  const v0 = (u - l) / 2, v1 = (u + l) / 2, innen = [];
  for (let i = 0; i <= 5; i++) {
    const a = -1.1 + i / 5 * 2.2;
    innen.push(feld.to(0, Math.sin(a) * s * .46, v0 + Math.cos(a) * v1 * .5));
  }
  stift.zug(innen, { spur: `ohrin${seite}`, w: .014, wackel: .003, farbe: pal.tinte, deckung: .55, einlagig: true });
}

function drawNeck(stift, dna, ctx3d, umriss, kragen, pal, schulterStueck = false) {
  const k = dna.kopf, l = k.ry;
  let tiefste = -1e9;
  for (const p of umriss) if (p.y > tiefste) tiefste = p.y;
  let sumX = 0, cnt = 0;
  for (const p of umriss) {
    if (p.y < tiefste - l * .06) continue;
    sumX += p.x; cnt++;
  }
  const bandX = cnt ? sumX / cnt : 0;   // 下颌底带重心：下巴的真实去向（梯形上边全额跟它）
  const mx = bandX * .35;               // 颈根/领口/肩块守 35%（≈身体中线），a/b 锚点不动
  // 颈宽：±.3 两镜像点投影 x 的半距。单点 |x| 会被 yaw 把 z 分量（≈3.2 倍于 x）搅进来，
  // ±.4 时颈宽 3 倍摆动（转头动画里脖子逐帧呼吸）；半距在全姿态限内变化 ≤10%
  const halsL = schaedelPunkt(-.3, -1.22, k), halsR = schaedelPunkt(.3, -1.22, k);
  const halb = Math.abs(
    punkt3d(halsR.x, halsR.y, halsR.z, ctx3d).x -
    punkt3d(halsL.x, halsL.y, halsL.z, ctx3d).x
  ) / 2;
  const yB = punkt3d(0, schaedelPunkt(0, -1.22, k).y, schaedelPunkt(0, -1.22, k).z, ctx3d).y + l * .24;
  const obenY = tiefste - l * .12;
  const untenY = Math.max(yB, tiefste + l * .08);
  const a = { x: mx - halb - .01, y: untenY }, b = { x: mx + halb + .01, y: untenY };
  // 一墙脸：脖子下先垫一段肩（胸像裁切），脖子、领口随后画在肩上
  if (schulterStueck) {
    const ko = dna.koerper;
    const shw = schulterHW(ko, k.rx);
    const y0 = untenY - .06, y1 = untenY + .2 * l;
    const pts = [
      { x: mx - halb * .85, y: y0 },
      { x: mx - shw * .72, y: (y0 + y1) / 2 },
      { x: mx - shw * .6, y: y1 },
      { x: mx, y: y1 + .05 },
      { x: mx + shw * .6, y: y1 },
      { x: mx + shw * .72, y: (y0 + y1) / 2 },
      { x: mx + halb * .85, y: y0 },
    ];
    stift.flaeche(pts, { farbe: pal.stoff, spur: 'schulter', wackel: .004 });
    stift.zug(pts, { spur: 'schulter-rand', geschlossen: true, w: .026, wackel: .005, farbe: pal.tinte });
  }
  // 颈皮四边形与领侧线都是梯形：上边跟下颌底带（大 yaw 时起笔钉在下颌剪影内，不再穿缝），下边钉 a/b 颈根
  stift.flaeche([{ x: bandX - halb, y: obenY }, { x: bandX + halb, y: obenY }, b, a], { farbe: pal.haut, eckig: true, trocken: true });
  const linienOben = tiefste - l * .05;
  stift.zug([{ x: bandX - halb, y: linienOben }, a], { spur: 'hals-l', w: .022, wackel: .004, farbe: pal.tinte });
  stift.zug([{ x: bandX + halb, y: linienOben }, b], { spur: 'hals-r', w: .022, wackel: .004, farbe: pal.tinte });
  if (kragen === 'v') {
    stift.zug([{ x: a.x - .08, y: a.y + .02 }, { x: mx, y: untenY + l * .16 }, { x: b.x + .08, y: b.y + .02 }],
      { spur: 'kragen', w: .022, wackel: .004, farbe: pal.tinte, eckig: true });
  } else if (kragen === 'rund') {
    stift.zug([{ x: a.x - .1, y: a.y }, { x: mx, y: untenY + l * .12 }, { x: b.x + .1, y: b.y }],
      { spur: 'kragen', w: .022, wackel: .004, farbe: pal.tinte });
  } else if (kragen === 'schal') {
    // 围巾：颈根一道宽绕弧 + 垂在肩前的一小头，尾端三笔流苏
    // （垂头守在肩块下缘 ~.2l 之内：胸像模式没有身体接在下面，伸出去就是悬空。
    //  流苏底 .21l 虽过角线 .2l 达 .01l，但流苏 x≤mx+.12 落在肩块中央凹坡段，该处剪影底 y1+.036~.05——实际不出界）
    // 横向常量挂 halb 归一：原绝对值 .1/.045 让窄脸围巾膨胀到颈宽 2.7 倍宽松垮、宽脸 2.2 倍贴脖——中位脸=1 两端同调
    const sS = halb / .078;
    stift.zug([{ x: a.x - .1 * sS, y: a.y - .03 }, { x: mx, y: untenY + l * .13 }, { x: b.x + .1 * sS, y: b.y - .03 }],
      { spur: 'schal', w: .034, wackel: .004, farbe: pal.tinte });
    stift.zug([{ x: a.x - .04 * sS, y: a.y + .04 }, { x: mx, y: untenY + l * .17 }, { x: b.x + .04 * sS, y: b.y + .04 }],
      { spur: 'schal2', w: .026, wackel: .004, farbe: pal.tinte });
    const sx = mx + halb * .6;
    stift.zug([{ x: sx - .045 * sS, y: untenY + l * .13 }, { x: sx - .06 * sS, y: untenY + l * .18 }, { x: sx - .02 * sS, y: untenY + l * .2 }],
      { spur: 'schal3', w: .026, wackel: .004, farbe: pal.tinte, eckig: true });
    stift.zug([{ x: sx + .03 * sS, y: untenY + l * .13 }, { x: sx + .04 * sS, y: untenY + l * .16 }, { x: sx + .075 * sS, y: untenY + l * .18 }],
      { spur: 'schal4', w: .026, wackel: .004, farbe: pal.tinte, eckig: true });
    for (let i = 0; i < 3; i++) {
      stift.zug([{ x: sx - .05 * sS + i * .045 * sS, y: untenY + l * .195 }, { x: sx - .045 * sS + i * .045 * sS, y: untenY + l * .21 }],
        { spur: `schalfranse${i}`, w: .018, wackel: .003, farbe: pal.tinte, einlagig: true });
    }
  }
  return { mx, halb, untenY };
}

/* ================= 身体 =================
 * 与头共用一支笔：细墨线、淡色填充、同样的沸腾与套印。
 * 骨架：手臂是 肩-肘-腕 三点链、腿是 髋-膝-踝 三点链，袖子/裤管沿链走。
 * 默认姿态（垂手并腿站立）与静态版视觉一致；动作只是把偏移叠到关节上。
 */

/* ---------------- 动作表 ----------------
 * 每个动作 = 一个姿态函数，输出对默认站姿的偏移：
 *   dx/dy  全身位移（头跟随，脖子不断）
 *   lean   肩部倾斜（髋部为 0）
 *   kopfRoll 头的额外侧倾
 *   arm[i] = {ex,ey,hx,hy}  肘/腕偏移；bein[i] = {kx,ky,fx,fy}  膝/踝偏移
 * 相位在 motionPose 里按 12fps 量化（翻页书感），切换时 0.25s 插值。
 * 所有偏移都是数值，动作与衣服/身材的随机流无关 —— 换装不会重掷。
 */

function neutralPose() {
  return {
    dx: 0, dy: 0, lean: 0, kopfRoll: 0, kopfNick: 0,
    arm: [{ ex: 0, ey: 0, hx: 0, hy: 0 }, { ex: 0, ey: 0, hx: 0, hy: 0 }],
    bein: [{ kx: 0, ky: 0, fx: 0, fy: 0 }, { kx: 0, ky: 0, fx: 0, fy: 0 }],
  };
}
function mixPose(a, b, f) {
  const p = neutralPose();
  for (const key of ['dx', 'dy', 'lean', 'kopfRoll', 'kopfNick']) p[key] = a[key] + (b[key] - a[key]) * f;
  for (let i = 0; i < 2; i++) {
    for (const key of ['ex', 'ey', 'hx', 'hy']) p.arm[i][key] = a.arm[i][key] + (b.arm[i][key] - a.arm[i][key]) * f;
    for (const key of ['kx', 'ky', 'fx', 'fy']) p.bein[i][key] = a.bein[i][key] + (b.bein[i][key] - a.bein[i][key]) * f;
  }
  return p;
}
const TAU = Math.PI * 2;
// 在极值处停留的正弦：挥手/摇摆需要"到位后停一拍"
const holdSin = (t, p = .45) => { const s = Math.sin(t * TAU); return (s < 0 ? -1 : 1) * Math.pow(Math.abs(s), p); };
const lift = (t) => Math.max(0, Math.sin(t * TAU));

// 击掌 pose 工厂：s=+1 伸向画面右（左位者）、s=-1 伸向画面左（右位者）——pose 无实例参数，
// 方向只能拆两名注册（highfiveR/L），由 crowd 触发端按谁左谁右指派；纵向偏移照 wave 随身材缩放
const highfivePose = (s) => (q, dna) => {
  const p = neutralPose();
  const t = (((q / 1.4) % 1) + 1) % 1;
  let a;   // 伸手量 0..1：抬臂 .39s（缓出）→ 顶住 .18s（≥2 个 12fps 帧的接触平台：两精灵各掷换帧相位，短了会差一拍穿帮）→ 慢收 .83s（意犹未尽）
  if (t < .28) a = smooth(t / .28);
  else if (t < .41) a = 1;
  else a = 1 - smooth((t - .41) / .59);
  const kopfH = dna.kopf.ry * 1.9, bl = dna.koerper.ratio * kopfH;
  const akt = s < 0 ? 0 : 1;   // 活动臂 = 伸手方向那一侧：左位者伸自己的右臂，镜像天然成立
  p.arm[akt] = { ex: s * .9 * a, ey: -.26 * bl * a, hx: s * 1.25 * a, hy: (.12 - .52 * (bl + kopfH)) * a };   // 上臂斜上外展+前臂再向上外拍，保长重投自动定长（腕点 ≤~1.7 不撞 2.2 精灵半宽墙）
  p.arm[1 - akt] = {   // 休息臂：抄 wave 的呼吸微摆（向身体收、与身体节拍错相）
    ex: -s * .03 + .012 * Math.sin(q * 1.5 + dna.taktVersatz * 6 + 2),
    ey: .03 + .008 * Math.sin(q * 2.2 + 1),
    hx: -s * .06, hy: .04,
  };
  p.lean = s * .07 * a;   // 身体向同伴微倾（髋不动肩带倾）
  p.dx = s * .05 * a;     // 向同伴蹭半步
  p.kopfRoll = s * .05 * a;   // 头也歪向同伴一点
  return p;
};

const AKTIONEN = {
  // 站立：呼吸起伏 + 极轻微重心摇摆，不是雕像
  stand: {
    periode: 4.2,
    pose(q, dna) {
      const p = neutralPose();
      p.dx = .018 * Math.sin(q * 1.5 + dna.taktVersatz * 6);
      p.dy = .012 * Math.sin(q * 2.2 + 1);
      p.lean = .012 * Math.sin(q * 1.1 + 2);
      return p;
    },
  },
  // 挥手：上臂举起定住，前臂从肘部左右甩两三个来回
  wave: {
    periode: 2.2,
    pose(q, dna) {
      const p = neutralPose();
      const i = dna.seite < 0 ? 0 : 1;
      const si = i === 0 ? -1 : 1;   // 挥手那只手的屏幕侧向（0=左 1=右）
      const f = holdSin(q * 2 / 2.2, .6);
      const flick = 1 - Math.abs(f);
      // 横向偏移必须乘 si：否则挥左手时手被推向画面右侧，横穿身体藏到头后。
      // 纵向随身材：原 -3.35 是 bodyLen≈3.93 的调参值——高个（bl 5.34）腕点贴颈、矮个（3.34）飞过头顶；
      // -.62·bl 抵消 W0 坠落、-.62·kopfH+.1 从肩线举到耳边，各身高都挥到耳边
      const kopfH = dna.kopf.ry * 1.9, bl = dna.koerper.ratio * kopfH;
      p.arm[i] = { ex: .45 * si, ey: -.23 * bl, hx: (.7 + .3 * f) * si, hy: .1 - .62 * (bl + kopfH) + .25 * Math.abs(f) };
      // 休息臂同乘 si 向身体收（不乘则恒向画面左），并继承 stand 的呼吸频率（同频不同相）——挥手期间不再钉住
      p.arm[1 - i] = {
        ex: .03 * si + .012 * Math.sin(q * 1.5 + dna.taktVersatz * 6 + 2),   // +2 错相：不与身体节拍同帧极值
        ey: .03 + .008 * Math.sin(q * 2.2 + 1),
        hx: .06 * si, hy: .04,
      };
      p.lean = .05; p.dx = .03; p.dy = -.02 * flick;
      p.bein[0].fy = p.bein[1].fy = .04 * flick;   // 同款踝补偿：踮脚不浮空（在 neutralPose 默认腿上补字段）
      p.kopfRoll = -.04 + f * .015;
      return p;
    },
  },
  // 走路：原地踏步——双膝交替抬、双臂对摆、身体每步两颠
  walk: {
    periode: 1.15,
    pose(q) {
      const p = neutralPose();
      const w = q * TAU / 1.15;
      for (let i = 0; i < 2; i++) {
        const a = lift(q / 1.15 + i * .5);
        p.bein[i] = { kx: (i ? 1 : -1) * .03 * a, ky: -.38 * a, fx: (i ? -1 : 1) * .08 * a,
          // 踝补偿吃掉双份 dy（translate + Y()，jump 的 ×2 规则）：支撑脚钉地，摆动脚离地恒 .55a
          fy: -.55 * a + .07 * Math.abs(Math.sin(w)) };
        p.arm[i] = { ex: 0, ey: -.18 * lift(q / 1.15 + (1 - i) * .5), hx: -.14 * Math.sin(w), hy: -.34 * lift(q / 1.15 + (1 - i) * .5) };
      }
      p.dy = -.035 * Math.abs(Math.sin(w));
      p.dx = .03 * Math.sin(w);
      p.lean = .03 * Math.sin(w);
      return p;
    },
  },
  // 跳跃：下蹲预备 → 腾空（全身起、腿收、臂举）→ 落地回弹
  jump: {
    periode: 1.7,
    pose(q, dna) {
      const p = neutralPose();
      const t = (((q / 1.7) % 1) + 1) % 1;
      const blJ = dna.koerper.ratio * dna.kopf.ry * 1.9;   // 手臂保长重投的配套：W0 本在 E0 下方 .36·bl，腾空臂不上抬这段落差就被重投成斜下伸
      let crouch = 0, air = 0, land = 0;
      if (t < .12) crouch = t / .12;
      else if (t < .22) crouch = 1;
      else if (t < .78) { air = Math.sin((t - .22) / .56 * Math.PI); crouch = Math.max(0, 1 - (t - .22) / .1); }
      else land = Math.sin((t - .78) / .22 * Math.PI);
      const hang = Math.pow(air, .55);
      p.dy = crouch * .2 + land * .16 - hang * .85;
      for (let i = 0; i < 2; i++) {
        const s = i ? 1 : -1;
        p.arm[i] = {
          ex: s * (.1 * crouch + .15 * hang), ey: .26 * crouch - .5 * hang + .1 * land,
          hx: s * (.14 * crouch + .3 * hang), hy: .38 * crouch - (.36 * blJ + 1.5) * hang + .18 * land,
        };
        p.bein[i] = {
          kx: s * (.06 * crouch + .1 * hang), ky: .14 * crouch - .35 * hang + .1 * land,
          // 踝补偿吃掉身体的双份 dy（drawHead 的 translate 与 drawBody 的 Y() 各施加一次）：
          // 下蹲/落地时脚底恰贴地面，只留中立位那道天然浮空缝
          fx: s * (.07 * crouch - .05 * hang), fy: -.95 * hang - .4 * crouch - .32 * land,
        };
      }
      return p;
    },
  },
  // 跳舞：重心左右倒 + 双臂抬起晃 + 膝盖交替弯 + 头带一点 roll
  dance: {
    periode: 1.9,
    pose(q, dna) {
      const p = neutralPose();
      const tempo = .92 + (dna.taktVersatz ?? 0) * .16;   // 群舞去同步：每人节拍 ±8%（复用错相旋钮当节拍基因，零新状态）——齐舞编队变各跳各的
      const blD = dna.koerper.ratio * dna.kopf.ry * 1.9;   // 同 jump：抵消 W0 相对 E0 的 .36·bl 落差
      const hip = holdSin(q * tempo / 1.9, .38);
      const bounce = Math.abs(Math.sin(q * tempo / 1.9 * TAU * 2));
      const upL = Math.max(0, -hip), upR = Math.max(0, hip);
      p.dx = hip * .12; p.lean = hip * .14; p.dy = -.04 * bounce;
      p.kopfRoll = -hip * .07;
      p.arm[0] = { ex: -.15, ey: -.3 - upL * .45, hx: -.3 + hip * .1, hy: -(.36 * blD + 1.3) - upL * .7 - bounce * .12 };
      p.arm[1] = { ex: .15, ey: -.3 - upR * .45, hx: .3 + hip * .1, hy: -(.36 * blD + 1.3) - upR * .7 - bounce * .12 };
      p.bein[0] = { kx: 0, ky: upL * .05, fx: 0, fy: -upR * .12 * bounce + .08 * bounce };   // 末项吃掉双份 dy（-.04·bounce 的 ×2），脚跟弹跳不浮空
      p.bein[1] = { kx: 0, ky: upR * .05, fx: 0, fy: -upL * .12 * bounce + .08 * bounce };
      return p;
    },
  },
  // 鞠躬：正面无纵深——「折腰」由点头(pitch)+微沉+双臂后摆外展拼出；单拱一躬，先倾后起
  bow: {
    periode: 1.5,
    pose(q) {
      const p = neutralPose();
      const t = (((q / 1.5) % 1) + 1) % 1;
      let b;   // 鞠躬深度 0..1：俯身 .57s（缓入）→ 停一拍 .21s → 起身 .72s（慢于俯身=郑重）
      if (t < .38) b = smooth(t / .38);
      else if (t < .52) b = 1;
      else b = 1 - smooth((t - .52) / .48);
      p.kopfNick = .26 * b;   // 点头幅度取 POSE_LIMIT.pitch 同量级
      p.dy = .09 * b;         // 微沉：无腰关节，全身轻沉代替折腰
      for (let i = 0; i < 2; i++) {
        const s = i ? 1 : -1;
        p.arm[i] = { ex: s * .22 * b, ey: .06 * b, hx: s * .5 * b, hy: .28 * b };   // 后摆=外展+斜下；臂保长重投自动定长
        p.bein[i] = { kx: 0, ky: 0, fx: 0, fy: -.18 * b };   // 踝补偿 -2×dy：脚钉地，腿链压短读作膝微屈
      }
      return p;
    },
  },
  // 打喷嚏：吸气后仰憋一拍（预备要长）——猛地前顿打出来（就两三帧），再缓回正。
  // 后仰 -.17 抬帽顶约 .2，仍吃 .95 精灵余量；dy 只取正值（后仰已抬帽顶，再叠上抛会爆画布）
  sneeze: {
    periode: 1.5,
    pose(q) {
      const p = neutralPose();
      const t = (((q / 1.5) % 1) + 1) % 1;
      let nick = 0, dy = 0, w = 0;   // w：手跟着打出来的那一下甩起的量
      if (t < .3) { const b = smooth(t / .3); nick = -.17 * b; dy = .02 * b; }   // 吸气：渐后仰
      else if (t < .42) { nick = -.17; dy = .02; }                                // 憋住一拍
      else if (t < .62) { const f = Math.pow((t - .42) / .2, .5); nick = -.17 + .48 * f; dy = .02 + .07 * f; w = f; }   // 前顿：快攻（pow<1 起手陡）
      else if (t < .72) { nick = .31; dy = .09; w = 1; }                          // 打出来：顿在前下
      else { const v = smooth((t - .72) / .28); nick = .31 * (1 - v); dy = .09 * (1 - v); w = 1 - v; }   // 缓回正
      p.kopfNick = nick;   // 正=低头：吸气后仰(负)→打出来前顿(正)，喷嚏的两段头姿（kopfNick 在 clamp 之后施加，可越过 POSE_LIMIT.pitch）
      p.dy = dy;           // 打出来那一下往下微沉
      for (let i = 0; i < 2; i++) {
        const s = i ? 1 : -1;
        p.arm[i] = { ex: s * .16 * w, ey: -.04 * w, hx: s * .38 * w, hy: -.2 * w };   // 手甩起：外上挥，保长重投自动定长（量级远小于挥手 ±1.5）
        p.bein[i] = { kx: 0, ky: 0, fx: 0, fy: -2 * dy };   // 踝补偿 -2×dy：脚钉地（同 bow）
      }
      return p;
    },
  },
  // 痒：被指针在身上来回蹭了几下——肩一缩、头快摆躲两下、手臂微张。0.8s 一趟，
  // 触发端在单人页主循环 frame() 的蹭检测，不进 AKTION_NAMEN/自动池——
  // 键盘/按钮/他页掷不到（同 sneeze/highfive「注册不指名」先例）
  kitzel: {
    periode: .8,
    pose(q) {
      const p = neutralPose();
      const t = (((q / .8) % 1) + 1) % 1;
      const env = t < .85 ? Math.sin(t / .85 * Math.PI) : 0;   // 抖起→收平，结尾归零（akVon 插值再兜一手）
      const zitter = Math.sin(t * TAU * 4);   // 4 来回/.8s=5Hz：12fps 量化下的可读上限（奈奎斯特 6Hz，再高混叠成慢漂）
      p.kopfRoll = .045 * zitter * env;   // 扭头躲：快速小幅侧摆（dance 用到 .07，POSE_LIMIT.roll=.14 内）
      p.kopfNick = .05 * env;             // 缩下巴
      p.lean = .02 * Math.sin(t * TAU * 4 + 1.2) * env;   // 肩抖，与头错相
      p.dy = .035 * env;                  // 缩肩微沉（bow 用 .09）
      for (let i = 0; i < 2; i++) {
        const s = i ? 1 : -1;
        p.arm[i] = { ex: s * .1 * env, ey: .04 * env, hx: s * .16 * env, hy: .12 * env };   // 手臂微张护痒
        p.bein[i] = { kx: 0, ky: 0, fx: 0, fy: -2 * p.dy };   // 踝补偿 -2×dy：脚钉地（bow/sneeze 同款）
      }
      return p;
    },
  },
  // 击掌：同排相邻两人互拍（crowd.js kleinTick 成对触发，两名同 t 同周期逐帧同步；接触相位 .28*1.4≈.39s）
  highfiveR: { periode: 1.4, pose: highfivePose(1) },
  highfiveL: { periode: 1.4, pose: highfivePose(-1) },
};
const AKTION_NAMEN = ['stand', 'wave', 'walk', 'jump', 'dance', 'bow'];   // 键盘 1-6 专属；sneeze/highfive 是 crowd 稀有动作，不进单人页

/* ---------------- 骨架工具 ---------------- */

// 绕点旋转（屏幕平面，y 向下）
const rotUm = (p, c, ang) => {
  const cos = Math.cos(ang), sin = Math.sin(ang);
  const dx = p.x - c.x, dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
};
// 沿三点链按各点半宽铺出肢体多边形（两边法线偏移）
function gliedKette(pts, breiten) {
  const n = pathNormals(pts);
  const li = [], re = [];
  pts.forEach((p, i) => {
    li.push({ x: p.x + n[i].x * breiten[i], y: p.y + n[i].y * breiten[i] });
    re.push({ x: p.x - n[i].x * breiten[i], y: p.y - n[i].y * breiten[i] });
  });
  return li.concat(re.reverse());
}

/* ---------------- 身体绘制 ---------------- */

function drawBody(stift, dna, pal, hals, atem, pose, lag = null) {
  const k = dna.kopf, ko = dna.koerper;
  const kopfH = k.ry * 1.9;
  const bodyLen = ko.ratio * kopfH;
  if (!pose) pose = neutralPose();
  // 动作位移与倾斜
  const mx = hals.mx + pose.dx;
  const Y = (y) => y + atem * .008 + pose.dy;        // 呼吸 + 动作起伏
  const schulterY = hals.untenY - .1;
  const schulterSpitzeY = schulterY + bodyLen * .06;
  const hipY = schulterY + bodyLen * .44;
  const hemY = hipY + bodyLen * .1;
  const fussY = schulterY + bodyLen;
  const shw = schulterHW(ko, k.rx);
  const tailleHW = shw * .9;
  const saumHW = shw * .98 * ko.bauch;
  const hipHW = shw * .86 * ko.bauch;
  const linie = { w: .026, wackel: .005, farbe: pal.tinte };
  const duenn = { w: .02, wackel: .004, farbe: pal.tinte };
  const oberteil = ko.oberteil;
  const kurzArm = oberteil === 'tshirt';
  // 倾斜：肩处全量、髋处为 0
  const L = (y) => pose.lean * clamp((hipY - y) / Math.max(.01, hipY - schulterY), 0, 1);
  const T = (p) => ({ x: p.x + L(p.y), y: p.y });

  // 卫衣：肩后先垫一个帽兜
  if (oberteil === 'hoodie') {
    const kapuze = [];
    for (let i = 0; i <= 12; i++) {
      const a = Math.PI + (i / 12) * Math.PI;
      kapuze.push(T({ x: mx + Math.cos(a) * shw * .78, y: Y(schulterY - .06) + Math.sin(a) * shw * .55 }));
    }
    kapuze.push(T({ x: mx + shw * .55, y: Y(schulterY + .3) }), T({ x: mx - shw * .55, y: Y(schulterY + .3) }));
    stift.flaeche(kapuze, { farbe: pal.stoffTief, spur: 'kapuze', wackel: .005 });
    stift.zug(kapuze, { spur: 'kapuze-rand', geschlossen: true, ...duenn, deckung: .8 });
  }

  // 手臂：肩-肘-腕三点链，动作偏移叠在默认关节上
  const handY = Y(hipY + bodyLen * .18);
  const armW = .13 * ko.armW;
  const handFn = (hx, hy, s, ang = 0) => {
    // 小手：一个竖椭圆 + 一道拇指短撇，随前臂方向转
    const cos = Math.cos(ang), sin = Math.sin(ang);
    const R = (dx, dy) => ({ x: hx + dx * cos - dy * sin, y: hy + dx * sin + dy * cos });
    const hand = [];
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * 6.2832;
      hand.push(R(Math.cos(a) * .07, .04 + Math.sin(a) * .095));
    }
    stift.flaeche(hand, { farbe: pal.haut, spur: `hand${s}`, wackel: .003, trocken: true });
    stift.zug(hand, { spur: `hand-rand${s}`, geschlossen: true, ...duenn });
    stift.zug([R(s * .05, 0), R(s * .1, .05)], { spur: `daumen${s}`, ...duenn, deckung: .8 });
  };
  for (const s of [-1, 1]) {
    const i = s < 0 ? 0 : 1;
    const ap = pose.arm[i];
    const S = T({ x: mx + s * shw * .92, y: Y(schulterSpitzeY) });
    const E0 = T({ x: mx + s * (shw + .08), y: Y(schulterY + (handY - schulterY) * .42) });
    const W0 = T({ x: mx + s * (hipHW + .1), y: handY });
    let E = { x: E0.x + ap.ex, y: E0.y + ap.ey };
    let W = { x: W0.x + ap.hx, y: W0.y + ap.hy };
    // 保长只转方向：E 沿 S→E 重投回默认 |S→E0|、W 沿 E→W 重投回默认 |E0→W0|——pose 直接给点位
    // 无人约束杆距，dance/jump 满幅时前臂从 1.54 塌到 .35、长袖管读成团块；stand 是严格不动点
    const se0 = Math.hypot(E0.x - S.x, E0.y - S.y) || 1;
    const seLen = Math.hypot(E.x - S.x, E.y - S.y) || 1;
    E = { x: S.x + (E.x - S.x) * se0 / seLen, y: S.y + (E.y - S.y) * se0 / seLen };
    const ew0 = Math.hypot(W0.x - E0.x, W0.y - E0.y) || 1;
    const ewLen = Math.hypot(W.x - E.x, W.y - E.y) || 1;
    W = { x: E.x + (W.x - E.x) * ew0 / ewLen, y: E.y + (W.y - E.y) * ew0 / ewLen };
    const foreArmAng = Math.atan2(W.x - E.x, W.y - E.y);   // 前臂相对竖直的方向
    if (kurzArm) {
      // 短袖：皮肤臂沿链铺满，袖管压在上臂段，袖口是向下鼓的包绕弧
      const arm = gliedKette([S, E, W], [armW * 1.15, armW, armW * .7]);
      stift.flaeche(arm, { farbe: pal.haut, spur: `arm${s}`, wackel: .004, trocken: true });
      stift.zug(arm, { spur: `arm-rand${s}`, geschlossen: true, ...duenn });
      const mitte = { x: (S.x + E.x) / 2, y: (S.y + E.y) / 2 };
      const armel = gliedKette([S, mitte, E], [armW * 1.35, armW * 1.2, armW * 1.05]);
      stift.flaeche(armel, { farbe: pal.stoff, spur: `armel${s}`, wackel: .004 });
      stift.zug(armel, { spur: `armel-rand${s}`, geschlossen: true, ...duenn });
      // 袖口包绕线：鼓出方向 = 上臂轴 uA 向前臂出口向 uF 的夹角门控插值——大弯肘（jump/dance 前臂上折）
      // 时开口背对前臂读作戳破袖口；≤20°（stand/walk/bow 天然肘折 ≤16°）零改动保住严格不动点，
      // >63° 全量对准 uF（也规避对折时 uA+uF≈0 的角平分线除零）。端点钉袖管端边不挪，只转中点
      const nE = pathNormals([mitte, E])[1];
      const dirE = { x: E.x - mitte.x, y: E.y - mitte.y };
      const dl = Math.hypot(dirE.x, dirE.y) || 1;
      const dW = { x: W.x - E.x, y: W.y - E.y };
      const wl = Math.hypot(dW.x, dW.y) || 1;
      const uAx = dirE.x / dl, uAy = dirE.y / dl;
      const uF = { x: dW.x / wl, y: dW.y / wl };
      const bieg = Math.acos(Math.max(-1, Math.min(1, uAx * uF.x + uAy * uF.y)));
      const fg = bieg <= .35 ? 0 : Math.min(1, (bieg - .35) / .75);
      let bx = uAx, by = uAy;
      if (fg > 0) {
        const bx0 = uAx + (uF.x - uAx) * fg, by0 = uAy + (uF.y - uAy) * fg;
        const bn = Math.hypot(bx0, by0) || 1;
        bx = bx0 / bn; by = by0 / bn;
      }
      // 袖口惯性铺开：布口对肘的滞后差值沿鼓出向单侧拖尾（布只拖后不前挺、不加宽——横向投影 ≤.4px 已定量否决）；
      // stand 残差 .002u 不可见（严格不动点），dance/jump/highfive 瞬态 2-5px
      const mlag = lag?.mansch?.[s < 0 ? 0 : 1] ?? { x: 0, y: 0 };
      const mdrag = clamp((mlag.x - (pose.dx + ap.ex)) * bx + (mlag.y - (pose.dy + ap.ey)) * by, 0, .09);
      const wulst = .06 + mdrag * .45;
      stift.zug([
        { x: E.x + nE.x * armW * 1.05, y: E.y + nE.y * armW * 1.05 },
        { x: E.x + bx * wulst, y: E.y + by * wulst },
        { x: E.x - nE.x * armW * 1.05, y: E.y - nE.y * armW * 1.05 },
      ], { spur: `manschette${s}`, ...duenn });
      handFn(W.x, W.y, s, -foreArmAng * .8);
    } else {
      // 长袖：袖管沿链直包到腕上，袖口一道收线，只露出手
      const arm = gliedKette([S, E, W], [armW * 1.25, armW * 1.05, armW * .8]);
      stift.flaeche(arm, { farbe: pal.stoff, spur: `arm${s}`, wackel: .004 });
      stift.zug(arm, { spur: `arm-rand${s}`, geschlossen: true, ...duenn });
      // 肘下两道布褶：沿前臂方向、横跨袖管的微斜短撇
      const dE = { x: W.x - E.x, y: W.y - E.y }, dlE = Math.hypot(dE.x, dE.y) || 1;
      const fx = dE.x / dlE, fy = dE.y / dlE;
      for (let f = 0; f < 2; f++) {
        const o = Math.min(.06 + f * .07, dlE * .45), hw = armW * (.95 - f * .2);   // 塌缩时第 2 道褶不蹭袖口（正常杆长永不触发）
        const c = { x: E.x + fx * o, y: E.y + fy * o };
        stift.zug([
          { x: c.x + fy * hw, y: c.y - fx * hw },
          { x: c.x + fx * .03 - fy * hw * .65, y: c.y + fy * .03 + fx * hw * .65 },
        ], { spur: `falte-elle${s}${f}`, ...duenn, deckung: .5, einlagig: true, spitz: .85 });
      }
      const nW = pathNormals([E, W])[1];
      // 长袖收线同款惯性铺开：滞后差值沿前臂外向单侧鼓（W-E 方向）；wave 甩腕瞬态 3-5px
      const mlag = lag?.mansch?.[s < 0 ? 0 : 1] ?? { x: 0, y: 0 };
      const mfx = (W.x - E.x) / (Math.hypot(W.x - E.x, W.y - E.y) || 1), mfy = (W.y - E.y) / (Math.hypot(W.x - E.x, W.y - E.y) || 1);
      const mdrag = clamp((mlag.x - (pose.dx + ap.hx)) * mfx + (mlag.y - (pose.dy + ap.hy)) * mfy, 0, .09);
      stift.zug([
        { x: W.x + nW.x * armW * .8, y: W.y + nW.y * armW * .8 },
        { x: W.x + mfx * mdrag * .45, y: W.y + mfy * mdrag * .45 },
        { x: W.x - nW.x * armW * .8, y: W.y - nW.y * armW * .8 },
      ], { spur: `manschette${s}`, ...duenn, deckung: .7 });
      handFn(W.x, W.y, s, -foreArmAng * .8);
    }
  }

  // 腿：髋-膝-踝三点链
  const beinHW = Math.max(.12, hipHW * .5);
  const fussX = beinHW * .8;
  const beinKette = [];
  for (const s of [-1, 1]) {
    const i = s < 0 ? 0 : 1;
    const bp = pose.bein[i];
    const H = { x: mx + s * beinHW * .68, y: Y(hipY + .1) };
    const K = { x: mx + s * beinHW * .8 + bp.kx, y: Y(hipY + (fussY - hipY) * .45) + bp.ky };
    const A = { x: mx + s * fussX + bp.fx, y: Y(fussY - .18) + bp.fy };
    beinKette.push({ s, i, H, K, A, bp });
  }
  if (ko.hose === 'rock') {
    for (const { s, K, A } of beinKette) {
      const wade = gliedKette([K, A], [beinHW * .4, beinHW * .3]);
      stift.flaeche(wade, { farbe: pal.haut, spur: `wade${s}`, wackel: .004, trocken: true });
      stift.zug(wade, { spur: `wade-rand${s}`, geschlossen: true, ...duenn });
    }
  } else {
    // 胯部桥（裤腰，被上衣下摆盖住）+ 两条沿链的裤管
    const bruecke = [
      { x: mx - hipHW, y: Y(hipY + .04) },
      { x: mx - beinHW * 1.1, y: Y(hipY + bodyLen * .15) },
      { x: mx - .02, y: Y(hipY + bodyLen * .12) },
      { x: mx + beinHW * 1.1, y: Y(hipY + bodyLen * .15) },
      { x: mx + hipHW, y: Y(hipY + .04) },
    ];
    stift.flaeche(bruecke, { farbe: pal.hose, spur: 'hose', wackel: .005 });
    stift.zug(bruecke, { spur: 'hose-rand', geschlossen: true, ...linie });
    for (const { s, H, K, A, bp } of beinKette) {
      const bein = gliedKette([H, K, A], [beinHW * .85, beinHW * .68, beinHW * .5]);
      stift.flaeche(bein, { farbe: pal.hose, spur: `bein${s}`, wackel: .005 });
      stift.zug(bein, { spur: `bein-rand${s}`, geschlossen: true, ...linie });
      // 裤脚收口；stiefel 时半宽钳进靴筒壁内（±.095F 落在内 -.136F/外 .105F 之间）——
      // 等价「裤脚塞进靴筒」，收口线不再探出筒侧悬空；其他鞋型零影响
      const nA = pathNormals([K, A])[1];
      const muendHW = ko.schuhe === 'stiefel' ? Math.min(beinHW * .5, .095 * beinHW / .317) : beinHW * .5;
      if (ko.schuhe === 'stiefel') {
        // 塞进靴筒的裤口不铺开：筒口三道褶已扛住靴布的软（直线钳口原样）
        stift.zug([
          { x: A.x + nA.x * muendHW, y: A.y + nA.y * muendHW },
          { x: A.x - nA.x * muendHW, y: A.y - nA.y * muendHW },
        ], { spur: `hosenbein${s}`, ...duenn, deckung: .7 });
      } else {
        // 裤脚惯性铺开：滞后差值沿小腿外向（A-K 方向）单侧鼓，clamp .08 防钻鞋顶（鞋缘后画会盖住弧肩——读感来自两肩）
        const slag = lag?.saum?.[s < 0 ? 0 : 1] ?? { x: 0, y: 0 };
        const sfx = (A.x - K.x) / (Math.hypot(A.x - K.x, A.y - K.y) || 1), sfy = (A.y - K.y) / (Math.hypot(A.x - K.x, A.y - K.y) || 1);
        const sdrag = clamp((slag.x - (pose.dx + bp.fx)) * sfx + (slag.y - (pose.dy + bp.fy)) * sfy, 0, .08);
        stift.zug([
          { x: A.x + nA.x * muendHW, y: A.y + nA.y * muendHW },
          { x: A.x + sfx * sdrag * .45, y: A.y + sfy * sdrag * .45 },
          { x: A.x - nA.x * muendHW, y: A.y - nA.y * muendHW },
        ], { spur: `hosenbein${s}`, ...duenn, deckung: .7 });
      }
    }
    // 裆部一道短竖线，两腿分叉
    stift.zug([{ x: mx, y: Y(hipY + bodyLen * .1) }, { x: mx, y: Y(hipY + bodyLen * .2) }], { spur: 'schritt', ...duenn, deckung: .55 });
  }

  // 鞋：钉在踝点上，随小腿方向转
  for (const { s, K, A, bp } of beinKette) {
    const shinAng = Math.atan2(A.x - K.x, A.y - K.y);
    const schuhF = beinHW / .317;
    let zylinderY = 0;   // 中位 beinHW：中位身形鞋宽不变，宽瘦两端与裤脚同调（鞋长不动）
    const fx = A.x, fy = A.y + .18;
    const R = (dx, dy) => rotUm({ x: fx + dx, y: fy + dy }, { x: fx, y: fy - .18 }, -shinAng * .8);
    let schuh;
    if (ko.schuhe === 'stiefel') {
      zylinderY = -.36 * Math.sqrt(schuhF);   // 筒顶随腿宽同调（sqrt 阻尼）：宽体不再读矮筒，脚部几何（-.14 起）保持「鞋长不动」
      schuh = [
        R(-s * .13 * schuhF, zylinderY), R(s * .1 * schuhF, zylinderY), R(s * .11 * schuhF, -.14),
        R(s * .25 * schuhF, -.1), R(s * .26 * schuhF, -.01), R(-s * .14 * schuhF, -.01),
      ];
    } else if (ko.schuhe === 'rund') {
      schuh = [
        R(-s * .14 * schuhF, -.16), R(-s * .15 * schuhF, -.02), R(s * .26 * schuhF, -.01),
        R(s * .27 * schuhF, -.08), R(s * .12 * schuhF, -.13), R(-s * .02 * schuhF, -.14),
      ];
    } else {
      schuh = [
        R(-s * .13 * schuhF, -.14), R(-s * .14 * schuhF, -.02), R(s * .3 * schuhF, -.02),
        R(s * .3 * schuhF, -.09), R(s * .1 * schuhF, -.12), R(-s * .02 * schuhF, -.13),
      ];
    }
    stift.flaeche(schuh, { farbe: pal.schuh, spur: `schuh${s}`, wackel: .004 });
    stift.zug(schuh, { spur: `schuh-rand${s}`, geschlossen: true, ...duenn });
    // stiefel 筒口短褶：筒顶下缘三道短撇（长短不齐的手绘语言），常驻微斜 s*.012（布料天然搭斜，
    // 免站姿垂直读作刻度线）+ 随踝横摆加斜 bp.fx*.55（walk ±.08 → ±.044 约 40-50° 微斜）；
    // 经 R() 落在靴筒局部系自动跟小腿转，这里只叠「布比筒壳软」的残余。fx 恒 0 的动作只剩基斜，稳定不闪
    if (ko.schuhe === 'stiefel') {
      for (let f = 0; f < 3; f++) {
        const x0 = s * (-.055 + f * .05) * schuhF;
        const lang = [.034, .048, .038][f];
        stift.zug([
          R(x0, zylinderY + .012),
          R(x0 + s * .012 + bp.fx * .55, zylinderY + .012 + lang),
        ], { spur: `stiefelfalte${s}${f}`, w: .018, wackel: .003, farbe: pal.tinte, deckung: .5, einlagig: true, spitz: .85 });
      }
    }
    const sohle = schuh.filter((p) => p.y > fy - .05);
    if (sohle.length >= 2) stift.zug(sohle, { spur: `sohle${s}`, w: .018, wackel: .003, farbe: pal.tinte, deckung: .8 });
  }

  // 裙片最后盖在小腿与鞋之上——物理正确（腿在裙后）：跳跃收腿时踝/鞋/小腿不再压在裙色上，
  // 中立位视觉零变化（腿中立全在裙摆以下，只差一条 ≤.03 的膝尖窄条从「压裙上」变「藏裙下」）
  if (ko.hose === 'rock') {
    const rockSaumY = Y(hipY + bodyLen * .26);
    const rock = [
      { x: mx - tailleHW * .92, y: Y(hipY + .06) },
      { x: mx - hipHW * 1.28 - pose.lean * .3, y: rockSaumY },
      { x: mx, y: rockSaumY + .05 },
      { x: mx + hipHW * 1.28 - pose.lean * .3, y: rockSaumY },
      { x: mx + tailleHW * .92, y: Y(hipY + .06) },
    ];
    stift.flaeche(rock, { farbe: pal.stoffTief, spur: 'rock', wackel: .005 });
    stift.zug(rock, { spur: 'rock-rand', geschlossen: true, ...linie });
  }

  // 衣身：斜肩（脖根外侧斜向下到肩点）→ 两侧直筒微收 → 下摆盖过裤腰
  const torso = [
    T({ x: mx - hals.halb * .85, y: Y(schulterY - .04) }),
    T({ x: mx - shw * .7, y: Y(schulterY + (schulterSpitzeY - schulterY) * .5) }),
    T({ x: mx - shw, y: Y(schulterSpitzeY) }),
    T({ x: mx - tailleHW, y: Y(schulterY + bodyLen * .28) }),
    T({ x: mx - saumHW, y: Y(hemY) }),
    T({ x: mx, y: Y(hemY) + .04 }),
    T({ x: mx + saumHW, y: Y(hemY) }),
    T({ x: mx + tailleHW, y: Y(schulterY + bodyLen * .28) }),
    T({ x: mx + shw, y: Y(schulterSpitzeY) }),
    T({ x: mx + shw * .7, y: Y(schulterY + (schulterSpitzeY - schulterY) * .5) }),
    T({ x: mx + hals.halb * .85, y: Y(schulterY - .04) }),
  ];
  stift.flaeche(torso, { farbe: pal.stoff, spur: 'rumpf', wackel: .005 });
  stift.zug(torso, { spur: 'rumpf-rand', geschlossen: true, ...linie });
  // 上衣下摆一道明确横线（轻微波浪）
  stift.zug([
    T({ x: mx - saumHW * .96, y: Y(hemY - .01) }),
    T({ x: mx, y: Y(hemY) + .05 }),
    T({ x: mx + saumHW * .96, y: Y(hemY - .01) }),
  ], { spur: 'saum', ...duenn, deckung: .75 });

  // 布褶（淡墨短撇，褶随形走）：腰侧收口各一道；下摆上方各一道短竖撇
  // （开衫已有整排罗纹竖撇，不叠）
  for (const s of [-1, 1]) {
    stift.zug([
      T({ x: mx + s * tailleHW * .95, y: Y(schulterY + bodyLen * .28) }),
      T({ x: mx + s * tailleHW * .7, y: Y(schulterY + bodyLen * .33) }),
    ], { spur: `falte-taille${s}`, ...duenn, deckung: .45, einlagig: true });
    if (oberteil !== 'cardigan') {
      stift.zug([
        T({ x: mx + s * saumHW * .55, y: Y(hemY - .1) }),
        T({ x: mx + s * saumHW * .5, y: Y(hemY - .035) }),
      ], { spur: `falte-saum${s}`, ...duenn, deckung: .45, einlagig: true });
    }
  }

  // 领口结构与细节：先有领形，再谈扣子抽绳
  if (oberteil === 'tshirt') {
    stift.zug(bogen((e, n) => T({ x: mx + e, y: Y(schulterY - .02) + n }),
      -hals.halb * .9, 0, hals.halb * 1.8, Math.PI * 1.12, Math.PI * 1.88, 8),
      { spur: 'rundhals', ...duenn, deckung: .8 });
  } else if (oberteil === 'hemd') {
    for (const s of [-1, 1]) {
      const kragen = [
        T({ x: mx + s * hals.halb * .8, y: Y(schulterY - .05) }),
        T({ x: mx + s * hals.halb * 1.5, y: Y(schulterY + .12) }),
        T({ x: mx + s * hals.halb * .3, y: Y(schulterY + .18) }),
      ];
      stift.flaeche(kragen, { farbe: pal.stoff, spur: `hemdkragen${s}`, wackel: .003, trocken: true });
      stift.zug(kragen, { spur: `hemdkragen-rand${s}`, geschlossen: true, ...duenn });
    }
    stift.zug([T({ x: mx, y: Y(schulterY + .18) }), T({ x: mx, y: Y(hemY - .06) })], { spur: 'leiste', ...duenn, deckung: .65 });
    for (let i = 0; i < 3; i++) {
      stift.punkt(T({ x: mx, y: Y(schulterY + bodyLen * (.16 + i * .1)) }), .022, pal.tinte, { deckung: .8, spur: `knopf${i}` });
    }
  } else if (oberteil === 'hoodie') {
    stift.zug(bogen((e, n) => T({ x: mx + e, y: Y(schulterY - .01) + n }),
      -hals.halb * .95, 0, hals.halb * 1.9, Math.PI * 1.1, Math.PI * 1.9, 8),
      { spur: 'hoodiehals', ...duenn, deckung: .8 });
    stift.zug([T({ x: mx - hals.halb * .3, y: Y(schulterY + .08) }), T({ x: mx - hals.halb * .36, y: Y(schulterY + .26) })], { spur: 'kordel-l', ...duenn, deckung: .7 });
    stift.zug([T({ x: mx + hals.halb * .3, y: Y(schulterY + .08) }), T({ x: mx + hals.halb * .36, y: Y(schulterY + .26) })], { spur: 'kordel-r', ...duenn, deckung: .7 });
    const bauchY = Y(schulterY + bodyLen * .32);
    const tasche = [
      T({ x: mx - tailleHW * .55, y: bauchY - .13 }),
      T({ x: mx + tailleHW * .55, y: bauchY - .13 }),
      T({ x: mx + tailleHW * .42, y: bauchY + .17 }),
      T({ x: mx - tailleHW * .42, y: bauchY + .17 }),
    ];
    stift.zug(tasche, { spur: 'tasche', geschlossen: true, ...duenn, deckung: .65 });
  } else {
    // 开衫：V 领（领口起在脖根外侧的衣身上，露出里面一小片皮肤）+ 扣子 + 罗纹下摆
    const vSpitze = Y(schulterY + bodyLen * .22);
    stift.flaeche([
      T({ x: mx - hals.halb * 1.25, y: Y(schulterY - .02) }),
      T({ x: mx + hals.halb * 1.25, y: Y(schulterY - .02) }),
      T({ x: mx, y: vSpitze }),
    ], { farbe: pal.haut, spur: 'vausschnitt', wackel: .003, trocken: true });
    stift.zug([T({ x: mx - hals.halb * 1.25, y: Y(schulterY - .02) }), T({ x: mx, y: vSpitze })], { spur: 'cardigan-l', ...duenn });
    stift.zug([T({ x: mx + hals.halb * 1.25, y: Y(schulterY - .02) }), T({ x: mx, y: vSpitze })], { spur: 'cardigan-r', ...duenn });
    for (let i = 0; i < 3; i++) {
      stift.punkt(T({ x: mx, y: vSpitze + .1 + i * .16 }), .022, pal.tinte, { deckung: .8, spur: `knopf${i}` });
    }
    for (let i = -2; i <= 2; i++) {
      stift.zug([T({ x: mx + i * tailleHW * .3, y: Y(hemY - .13) }), T({ x: mx + i * tailleHW * .3, y: Y(hemY - .04) })], { spur: `rippe${i}`, ...duenn, deckung: .5 });
    }
  }
}
/* ================= 组装一颗头 ================= */

function headCache(head) {
  if (head.cache) return head.cache;
  const dna = head.dna;
  const c = {
    schaedel: wolkeErstellen(dna.kopf, 72, 84, () => -Math.PI / 2, () => Math.PI / 2, null),
    palette: makePalette(dna.palette),
    ref: feldReferenz(dna.kopf),
    schale: null, kappe: null, afro: null, dutt: null,
    stern: null, herz: null, wange: null,
  };
  const r = strom(dna.seed, 'handschrift');
  const fuelle = strom(dna.seed, 'fuelle').range(.85, 1.45);
  const mitHut = dna.merkmale.kopfbedeckung === 'hut';
  const d = (x) => mitHut ? Math.min(x, .05) : x * fuelle;
  switch (dna.merkmale.haar) {
    case 'haube': c.schale = haarSchale(dna, d(.125), { zacken: true }); break;
    case 'pony': c.schale = haarSchale(dna, d(.12), { tiefe: -.16, zacken: true }); break;
    case 'zoepfe': case 'dutt': c.schale = haarSchale(dna, d(.095), {}); break;
    case 'seitenscheitel': c.schale = haarSchale(dna, d(.115), { neigung: (dna.seed % 2 === 0 ? -1 : 1) * .16, zacken: true }); break;
    case 'lockenwolke': c.schale = haarSchale(dna, d(.17), { welle: true, neigung: (dna.seed % 2 === 0 ? -1 : 1) * .12 }); break;
    case 'igel': c.schale = haarSchale(dna, d(.035), {}); break;
    case 'afro': {
      const form = afroForm(dna, strom(dna.seed, 'afroSorte'));
      c.afroForm = form;
      c.afro = afroSchale(dna, form);
      break;
    }
  }
  if (dna.merkmale.kopfbedeckung === 'kappe') c.kappe = haarSchale(dna, .085, { tiefe: .06 });
  if (dna.merkmale.haar === 'dutt') {
    const dr = strom(dna.seed, 'dutt');
    c.dutt = { r: dr.range(.1, .24), flach: dr.range(.82, 1.02) };
  }
  const sr = strom(dna.seed, 'stern');
  const zacken = sr.n() < .5 ? 4 : 5;
  c.stern = { zacken, laengen: [], versatz: [], innen: sr.range(.34, .48) };
  for (let i = 0; i < zacken; i++) {
    c.stern.laengen.push(sr.range(.8, 1.12));
    c.stern.versatz.push(sr.range(-.14, .14));
  }
  const hr = strom(dna.seed, 'herz');
  c.herz = { unterlage: hr.pick(['strich', 'laecheln', 'klein']), breite: hr.range(.84, 1.26), hoehe: hr.range(.82, 1.22), kerbe: hr.range(.35, .85) };
  const wr = strom(dna.seed, 'wange');
  c.wange = { hoch: wr.range(.36, .72), weit: wr.range(.1, .26), dicke: wr.range(.9, 1.1), neig: wr.range(0, .3), beide: wr.chance(.6) };
  head.cache = c;
  return c;
}

// 五官尺寸的测量：先量壳面上各区的实际像素大小，再钳制
function messeGroessen(ctx3d, layout) {
  const zoneMass = (zone) => {
    const f0 = feldAn(zone.u, zone.v, ctx3d);
    const fv = feldAn(zone.u, zone.v + zone.halbV, ctx3d);
    const fu = feldAn(zone.u + zone.halbU, zone.v, ctx3d);
    const hoehe = Math.hypot(fv.x - f0.x, fv.y - f0.y) / Math.max(.4, f0.fy) * layout.fuellung;
    const breite = Math.hypot(fu.x - f0.x, fu.y - f0.y) / Math.max(.4, f0.fx) * layout.fuellung;
    return { breite, hoehe };
  };
  const auge = zoneMass(layout.zonen.augeL);
  const nase = zoneMass(layout.zonen.nase);
  const mund = zoneMass(layout.zonen.mund);
  return {
    auge: clamp(Math.min(.23 * layout.augenSkala, auge.breite * 1.05, auge.hoehe * 4.5), .13, .27),
    nase: clamp(Math.min(.24 * layout.skala, nase.hoehe * 1.35), .13, .3),
    mundBreit: clamp(Math.min(.46 * layout.skala, mund.breite * 1.15), .26, .52),
    mundHoch: clamp(Math.min(.17 * layout.skala, mund.hoehe * 1.9), .08, .2),
  };
}

function drawHead(ctx, head, t) {
  const dna = head.dna;
  const cache = headCache(head);
  const pal = cache.palette;
  const z = head.zustand(t);
  const koerperPose = head.motionPose(t);
  z.pose.roll += koerperPose.kopfRoll;   // 跳舞时头带一点侧倾
  z.pose.pitch += koerperPose.kopfNick ?? 0;   // 鞠躬点头：pitch 轴（roll 是侧倾，正视画面没有俯仰自由度——点头由这里补通路）
  // 帽子惯性差值：只对 hut 生效（耳机夹紧、发带贴头不滞后）；y ±.12/x ±.1 封顶防 jump 极值滑脱
  const hutTrag = dna.merkmale.kopfbedeckung === 'hut';
  const hutLag = hutTrag ? clamp((head.hutDy ?? 0) - koerperPose.dy, -.12, .12) : 0;
  const hutLagX = hutTrag ? clamp((head.hutDx ?? 0) - koerperPose.dx, -.1, .1) : 0;
  // 发梢滞后（zoepfe 双辫）：smoothstep 沿链递减施加（根硬梢飘），只传给 drawHairBack
  const zopf = dna.merkmale.haar === 'zoepfe' || dna.merkmale.haar === 'dutt';   // dutt 丸子也走发梢惯性（底钉顶飘，见 drawHair）
  const haarLag = zopf ? clamp((head.haarDy ?? 0) - koerperPose.dy, -.08, .08) : 0;
  const haarLagX = zopf ? clamp((head.haarDx ?? 0) - koerperPose.dx, -.08, .08) : 0;
  const pose = z.pose;
  const m = rotMatrix(pose);
  const ctx3d = { kopf: dna.kopf, pose, m, refU: cache.ref.refU, refV: cache.ref.refV, dna };
  const mass = head.mass;
  const umriss = silhouettesAusWolke(cache.schaedel, m, { bins: 108 });
  if (umriss.length < 8) return;
  const tick = Math.floor(z.zeit * 8 + dna.taktVersatz);
  // 笔按 tick 复用：同一 tick 内（60 帧里的 7 帧）不重建噪声表
  // druckMul 只乘线宽族（zug 的 breitenSkala）不动点族（punkt 半径制）与填面——轻一档是「笔提着画」，不是「整张脸缩小」
  if (cache.stiftCtx !== ctx || cache.stiftTick !== tick || cache.stiftMass !== mass) {
    cache.stift = makeStift(ctx, dna.seed, pal.tinte, stiftSkala(mass) * (head.druckMul ?? 1), tick);
    cache.stiftCtx = ctx;
    cache.stiftTick = tick;
    cache.stiftMass = mass;
  }
  const stift = cache.stift;
  const groessen = messeGroessen(ctx3d, dna.layout);
  const haarInfo = { schale: cache.schale, kappe: cache.kappe, afro: cache.afro, dutt: cache.dutt };
  const mk = dna.merkmale;
  const anim = { blickX: z.blickX, blickY: z.blickY, lider: z.lider, wach: z.wach, zeit: z.zeit, x: z.blickX, y: z.blickY, zwinkerSeite: dna.seite, gesicht: head.gesicht ?? null };

  ctx.save();
  // 头随身体位移（走路/跳跃时全身一起动，脖子衔接不断）
  ctx.translate(head.cx + koerperPose.dx * mass, head.cy - z.wach * .05 * mass + koerperPose.dy * mass);
  ctx.scale(mass, mass);

  // 1. 脖子（先画，身体会从下面盖住脖子根；单人模式服装有自己的领口，头的衣领关闭；
  //    一墙脸/剪报/头像都是胸像：带肩块、不画身体）
  const hals = drawNeck(stift, dna, ctx3d, umriss, (WAND || CLIP || AVATAR) ? mk.kragen : 'keiner', pal, WAND || CLIP || AVATAR);
  // 2. 后发 / 帽子后部 / 耳机后梁
  drawHairBack(stift, dna, ctx3d, haarInfo, umriss, pal, haarLagX, haarLag);
  ctx.save(); ctx.translate(hutLagX, hutLag);
  drawKopfbedeckungBack(stift, dna, ctx3d, pal);
  ctx.restore();
  // 2.5 身体：骨架链 + 动作姿态（一墙脸/剪报/头像的胸像不画身体）
  if (!WAND && !CLIP && !AVATAR) drawBody(stift, dna, pal, hals, Math.sin(head.atemW2 ?? (t * head.atemTempo + head.atemPhase)) * (head.atemAmpMul ?? 1), koerperPose,
    { mansch: head.manschLag, saum: head.saumLag });   // 布口惯性（crowd 精灵代理经原型链继承，帽惯性同路）
  // 3. 耳朵（朝向我们的那只后画）
  const ohrL = feldAn(-1.48, dna.layout.ohrV, ctx3d);
  const ohrR = feldAn(1.48, dna.layout.ohrV, ctx3d);
  const ohren = [ohrL, ohrR];
  const fernOhr = ohrL.nz <= ohrR.nz ? 0 : 1;
  const kopfh = mk.kopfbedeckung === 'kopfhoerer';
  if (!kopfh) drawEar(stift, ohren[fernOhr], pal, fernOhr === 0 ? -1 : 1, umriss);
  // 4. 颅骨：肤色 + 背光渐变（grad 提名给近耳共用——耳片平涂会把颅内 tuck 段的阴影抹掉）
  stift.flaeche(umriss, { farbe: pal.haut, spur: 'kopf', wackel: .005 });
  const gcx = -pose.yaw * dna.kopf.rx * .9 - dna.kopf.rx * .25;
  const gcy = -dna.kopf.ry * .35;
  const schattenGrad = ctx.createRadialGradient(gcx, gcy, dna.kopf.rx * .2, gcx * .4, gcy * .2, Math.max(dna.kopf.rx, dna.kopf.ry) * 1.55);
  schattenGrad.addColorStop(0, 'rgba(0,0,0,0)');
  schattenGrad.addColorStop(.62, 'rgba(0,0,0,0)');
  schattenGrad.addColorStop(1, pal.schatten);
  stift.flaeche(umriss, { farbe: schattenGrad, spur: 'kopf', wackel: .005 });
  // 5. 轮廓线
  stift.zug(umriss, { spur: 'kopf', w: .03, wackel: .006, geschlossen: true, farbe: pal.tinte, spitz: .4 });
  // 6. 近侧耳朵（套用颅骨同款背光渐变：耳与脸的明暗连续，平涂会留一块亮斑）
  if (!kopfh) drawEar(stift, ohren[1 - fernOhr], pal, fernOhr === 0 ? 1 : -1, umriss, schattenGrad);
  // 7. 脸颊与面部痕迹
  drawCheeks(stift, ctx3d, dna.layout, mk.backe, pal, z.wach, Math.max(.1, groessen.auge * .95), dna.punktMass);
  drawZeichen(stift, ctx3d, dna.layout, mk.zeichen, dna.seite, groessen.auge, pal);
  // 8. 胡子
  drawBeard(stift, ctx3d, dna.layout, mk.bart, pal, groessen.mundBreit, { gross: groessen.nase, typ: mk.nase }, groessen.mundHoch, dna.bartLage);
  // 9. 眼睛（远的先画）+ 眉毛
  const augeFelder = [-1, 1].map((s) => {
    let u = s * dna.layout.augeU;
    // 眼睛往里收，直到落在足够朝前的壳面上
    for (let i = 0; i < 14 && feldAn(u, dna.layout.augeV, ctx3d).nz < .42; i++) u *= .9;
    return { seite: s, feld: feldAn(u, dna.layout.augeV + (s < 0 ? dna.asym : -dna.asym), ctx3d), u };
  });
  const nah = augeFelder[1].feld.z >= augeFelder[0].feld.z ? 1 : -1;
  const wangenAktiv = mk.zeichen === 'wangenbogen';
  // 层序：远眼 → 鼻 → 近眼 → 嘴
  const fernEintrag = augeFelder.find((e) => e.seite !== nah);
  const nahEintrag = augeFelder.find((e) => e.seite === nah);
  zeichneAugeKomplett(fernEintrag.seite, fernEintrag.feld, fernEintrag.u);
  drawNose(stift, feldAn(0, dna.layout.zonen.nase.v, ctx3d), groessen.nase, mk.nase, dna.pose.yaw >= 0 ? 1 : -1, pose.yaw, pal);
  zeichneAugeKomplett(nahEintrag.seite, nahEintrag.feld, nahEintrag.u);
  drawMouth(stift, feldAn(0, dna.layout.mundV, ctx3d), groessen.mundBreit, groessen.mundHoch, (anim.gesicht && anim.gesicht.mund) || mk.mund, pal, z.mund, z.wach, cache.herz);
  function zeichneAugeKomplett(seite, feld, u) {
    const size = groessen.auge * dna.augenJitter[seite < 0 ? 0 : 1];
    const zeichnen = () => drawEye(stift, feld, size, (anim.gesicht && anim.gesicht.auge) || mk.auge, seite, anim, dna.pupille, pal, `auge${seite}`, cache.stern);
    if (wangenAktiv && (cache.wange.beide || seite === dna.seite)) {
      drawEyeMitWange(ctx, stift, feld, size, (anim.gesicht && anim.gesicht.auge) || mk.auge, seite, cache.wange, umriss, z.lider, pal, `wange${seite}`, zeichnen, mk.auge);
    } else zeichnen();
    const braueFeld = feldAn(u, dna.layout.braueV, ctx3d);
    drawBrow(stift, braueFeld, size * 1.2, (anim.gesicht && anim.gesicht.braue) || mk.braue, seite, z.wach, pal, `braue${seite}`);
  }
  // 12. 眼镜（在头发/帽子之前：镜圈上缘与镜腿根被刘海和帽檐自然盖住）
  if (mk.brille !== 'keine') {
    drawGlasses(stift, ctx3d, null, null, groessen.auge, mk.brille, pal, dna.kopf, dna.layout);
  }
  // 13. 头发与前侧覆盖物
  drawHair(stift, dna, ctx3d, haarInfo, umriss, pal, haarLagX, haarLag);
  ctx.save(); ctx.translate(hutLagX, hutLag);
  drawKopfbedeckung(stift, dna, ctx3d, haarInfo, umriss, pal);
  ctx.restore();
  // 14. 小装饰（耳环/创可贴贴在最上层；帽子或 afro/爆炸卷盖住耳朵时不画耳环，免得浮在发块上）
  // zoepfe 双辫垂过耳区（辫心 ±1.17rx、内缘 1.04rx 恰好盖住耳环锚点外 .06 处）——环画最顶层会浮在发辫上
  const ohrVerdeckt = kopfh || ['afro', 'lockenwolke', 'zoepfe'].includes(dna.merkmale.haar);
  drawZierrat(stift, ctx3d, dna, mk.zierrat === 'ohrring' && ohrVerdeckt ? 'keiner' : mk.zierrat, ohren, dna.seite, pal);

  ctx.restore();

  // 名字：楷体、浅灰墨（单人落在脚下，一墙脸/合影/一群人在脚下小字；zeigeName 可整体关掉）
  if (head.zeigeName !== false) {
    ctx.save();
    ctx.font = ((WAND && vergroessert < 0) || FOTO || CROWD)
      ? `13px "Kaiti", "STKaiti", "楷体", serif`
      : `${Math.round(clamp(mass * .26, 18, 34))}px "Kaiti", "STKaiti", "楷体", serif`;   // 放大态走 mass 分支：巨幅胸像脚下不再挂 13px 墙字号小字（墙网格的名字由 frame 精灵外单画）
    try { ctx.letterSpacing = '2px'; } catch (e) { /* 旧浏览器忽略 */ }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#8b8894';
    ctx.fillText(dna.name, head.cx, head.nameY ?? (head.cy + mass * 1.62));
    ctx.restore();
  }
}

/* ================= 纸面：排版与主循环 ================= */

// 模式：缺省单人展示；<body data-modus="wand"> 为一墙脸；
// <body data-modus="foto"> / <body data-modus="crowd"> 为合影小游戏 / 一群朋友，
// 引擎只提供全局词法作用域里的 Head/drawHead/drawBody/makeDNA/Stift/调色板等，
// 不启动自己的排版与主循环，由后加载的 photo.js / crowd.js 驱动
// （经典 script 共享全局词法作用域）。
const MODUS = typeof document !== 'undefined' ? document.body?.dataset?.modus : undefined;
const WAND = MODUS === 'wand';
const FOTO = MODUS === 'foto';
const CROWD = MODUS === 'crowd';
const CLIP = MODUS === 'clip';
const AVATAR = MODUS === 'avatar';

const canvas = document.getElementById('blatt');
const ctx = canvas.getContext('2d');
let heads = [];
let dpr = 1;
let vergroessert = -1;   // 一墙脸模式：点一颗头放大居中（-1 = 整墙）
let wahl = -1;           // 墙态键盘选中索引（-1 无）——复用 hover 3% 缓放反馈，Enter 进入放大（与点击同款）
let wahlT = 0;            // 上次墙态方向键生效时刻（repeat 节流：τ≈100ms 的 hoverA 缓放追得上）
let wandCols = 2;        // layout 时回填的墙列数，供上下键换行
let blickPaar = null;    // 墙上对视事件 { a, b, start, bAb, bis }：A 先看 B，bAb 起 B 回看，bis 后各回各的指针
let blickNaechst = 3;    // 下次对视的时刻（首屏 3s 让墙先站稳）
let blickStrom = null;   // 对视节奏流：换版重建（reshuffle 置空懒建），同版种子确定
let pruefung = null;     // 认脸考试进行中的题 { ist, frage, serie }；null = 不在考试（墙名与标题原样）
let frageNr = 0;         // 第几题：出题流按题号错开，换版归零——同版同序同题，可复现
let baseSeed = Math.floor(Math.random() * 1e9) + 1;   // 首访随机（恒 1000 时所有访客永远同一开屏角色）；+1 避开出 0
// ?seed=N 指定初始人 / 初始墙（分享与复现）；无参数时把随机种子立即写回 URL——
// 刷新角色不变、链接可分享（只随机不回写会变成每次刷新换人，与「换一个」按钮的种子语义打架）
{
  const s = parseInt(new URLSearchParams(location.search).get('seed'), 10);
  if (Number.isFinite(s) && s > 0) baseSeed = s;
  else { try { history.replaceState(null, '', '?seed=' + baseSeed); } catch (e) { /* file:// 可能拒绝：退化为每次刷新换新，可接受 */ } }
}

/* 纸纹：128px 的噪点 + 短划痕砖，平铺出纸面颗粒 */
let grainPattern = null;
function makeGrain() {
  const g = document.createElement('canvas');
  g.width = Math.round(128 * dpr);
  g.height = Math.round(128 * dpr);
  const gc = g.getContext('2d');
  gc.scale(dpr, dpr);
  const r = mulberry32(2654435769);
  gc.fillStyle = PAPIER_DUNKEL;
  for (let i = 0; i < 900; i++) {
    gc.globalAlpha = .02 + r() * .05;
    gc.fillRect(r() * 128, r() * 128, 1, 1);
  }
  gc.strokeStyle = PAPIER_DUNKEL;
  gc.lineWidth = .6;
  gc.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    const x = r() * 128, y = r() * 128, a = r() * 6.2832, len = 2 + r() * 5;
    gc.globalAlpha = .03 + r() * .04;
    gc.beginPath();
    gc.moveTo(x, y);
    gc.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    gc.stroke();
  }
  grainPattern = ctx.createPattern(g, 'repeat');
}

// 纸面三遍全屏 fill 的公共画法：接受任意 ctx（papier 与 papierSchnell 共用，防两处漂移）
function papierAuf(c, w, h) {
  c.fillStyle = PAPIER;
  c.fillRect(0, 0, w, h);
  // 角落微微变暗的印刷 vignette
  const diag = Math.hypot(w, h) * .62;
  const grad = c.createRadialGradient(w * .5, h * .42, diag * .15, w * .5, h * .42, diag);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(70,55,30,0.045)');
  c.fillStyle = grad;
  c.fillRect(0, 0, w, h);
  if (grainPattern) {
    c.fillStyle = grainPattern;
    c.fillRect(0, 0, w, h);
  }
}

// 先画再拓：每帧整屏铺纸是 2~10ms 的大头，离屏画一次记住逐帧贴回；
// 尺寸/dpr 变了才重画。贴回后恢复 dpr 变换——后续绘制仍按 CSS 像素坐标走。
let papierMemo = null;
// GPU 上下文丢失恢复（休眠标签页/驱动重置）后离屏画布像素被清空却不重烘——
// 统一置空三处共享缓存，下一帧全部 miss 自愈；精灵挂各 Head 实例上，一并清
canvas.addEventListener('contextrestored', () => {
  papierMemo = null;
  grainPattern = null;
  heads.forEach((h) => { h.sprite = undefined; h.cache.stift = null; h.cache.stiftCtx = null; });
});
function papierSchnell() {
  const w = Math.ceil(innerWidth), h = Math.ceil(innerHeight);
  if (!papierMemo || papierMemo.w !== w || papierMemo.h !== h || papierMemo.dpr !== dpr) {
    const cv = papierMemo ? papierMemo.cv : document.createElement('canvas');
    cv.width = Math.max(1, Math.floor(w * dpr));
    cv.height = Math.max(1, Math.floor(h * dpr));
    const mc = cv.getContext('2d');
    mc.setTransform(dpr, 0, 0, dpr, 0, 0);
    papierAuf(mc, w, h);
    papierMemo = { cv, w, h, dpr };
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.drawImage(papierMemo.cv, 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// 每颗头需要的空间（世界单位）：帽子和爆炸头要更高更宽
// 胸像肩底（世界单位，头心以下）：drawNeck 的 untenY≈|schaedelPunkt(0,-1.22).y|+.24ry
//（恒大于 tiefste+.08ry），加肩块 .2ry/中点下沉 .05 与围巾流苏 .21ry 的较深者，.04 姿态余量——
// 名字与命中区都按它走，高颅骨（ry≥1.03）的名字不再压围巾流苏/肩底
function bustenBoden(dna) {
  const ry = dna.kopf.ry;
  const untenY = Math.abs(schaedelPunkt(0, -1.22, dna.kopf).y) + .24 * ry + .04;
  return untenY + Math.max(.21 * ry, .2 * ry + .05);
}

function raumBedarf(head) {
  const dna = head.dna;
  let oben = 1.3, seite = 1.3;
  if (dna.merkmale.kopfbedeckung === 'hut') {
    const f = hutForm(dna);
    oben = Math.max(oben, 1.2 + dna.kopf.ry * f.hoch * .8 + .1);
    seite = Math.max(seite, dna.kopf.rx * Math.max(f.krempeX, 1.14) * 1.15 + .06);
  }
  if (dna.merkmale.haar === 'afro' && head.cache?.afro) {
    const k = dna.kopf, form = head.cache.afroForm;
    if (form) {
      const basis = Math.min(1.24, Math.max(k.rx, k.rz, k.ry * .86) * form.weite);
      oben = Math.max(oben, basis * form.hoeher + basis * form.hoch * 1.1 + .07);
      seite = Math.max(seite, basis * 1.15 + .07);
    }
  }
  if (dna.merkmale.haar === 'dutt' && head.cache?.dutt) {
    oben = Math.max(oben, (dna.kopf.ry + .1 + head.cache.dutt.r * 1.9) * 1.04);
  }
  return { oben, seite, unten: bustenBoden(dna) };
}

/* ================= 一墙脸·头部精灵缓存 =================
 * 照 crowd.js kopfSprite 的骨架：12 颗头 × 60fps 的全量 drawHead（颅骨点云投影 + 全部笔画）
 * 压成 miss 时才算，其余帧 drawImage。差异三处：
 *   · key 无 akName/namenAn——墙模式无动作（update 只在 !WAND 掷），名字移出精灵单独画；
 *   · 画布只裹胸像（墙不画身体），sdpr 进 key 兜住 dpr 变化（crowd 的键漏了这节）；
 *   · 眨眼/嘟囔期间换帧升到 24fps，平时 12fps——翻书感与 crowd 一致。
 * 关键正确性：笔（stift）闭包绑着创建它的 ctx，离屏渲染前必须废弃旧笔。 */
function kopfSpriteWand(head, t) {
  const schnell = (head.blinzeltBis > t || head.plappertBis > t) ? 2 : 1;
  // 每人固定随机相位（<1/12s）：12 颗头的换帧时刻摊进整帧，不是同一帧全员重画
  if (head.spritePhase === undefined) head.spritePhase = strom(head.dna.seed, 'spritePhase').n() / 12;
  const sdpr = Math.min(dpr, 1.75);   // 12 张 ~213×278 CSS px × 1.75² ≈ 9MB 显存，可控
  const key = `${Math.floor((t + head.spritePhase) * 12 * schnell)}|${Math.round(head.mass * 10)}|${sdpr}`;
  const bedarf = raumBedarf(head);
  let sp = head.sprite;
  if (sp && sp.key === key) {
    // 命中也要钉锚点：mass 量化后 resize 常不触发重画，但 head.cy 跟窗口高变了
    sp.topY = head.cy - (bedarf.oben + .15) * head.mass;
    return sp;
  }
  const mass = head.mass;
  // 画布只裹胸像：横 = 两侧 seite 各加 .2 余量；竖 = 头顶 oben+.15 到胸像肩底（bedarf.unten）+.15
  const W = mass * (2 * bedarf.seite + .4);
  const H = mass * (bedarf.oben + .3 + bedarf.unten);
  if (!sp) sp = head.sprite = { cv: document.createElement('canvas') };
  sp.key = key;
  sp.w = W; sp.h = H;
  sp.topY = head.cy - (bedarf.oben + .15) * mass;
  const pw = Math.max(1, Math.ceil(W * sdpr)), ph = Math.max(1, Math.ceil(H * sdpr));
  if (sp.cv.width !== pw || sp.cv.height !== ph) { sp.cv.width = pw; sp.cv.height = ph; }
  const cc = sp.cv.getContext('2d');
  cc.setTransform(sdpr, 0, 0, sdpr, 0, 0);
  cc.clearRect(0, 0, W, H);
  head.cache.stift = null; head.cache.stiftCtx = null; head.cache.stiftTick = -1; head.cache.stiftMass = -1;
  const proxy = Object.create(head);   // 只喂给 drawHead，绝不进 update()。
  // 安全前提：drawHead 对 head 只读（无 head.xxx 赋值），代理拦截 cx/cy/zeigeName 的写只落 proxy
  proxy.cx = W / 2;
  proxy.cy = head.cy - sp.topY;
  proxy.zeigeName = false;             // 名字是屏幕绝对坐标的 13px 定字号，画在精灵外保清晰
  drawHead(cc, proxy, t);
  return sp;
}

function layout() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(innerWidth * dpr);
  canvas.height = Math.floor(innerHeight * dpr);
  canvas.style.width = innerWidth + 'px';
  canvas.style.height = innerHeight + 'px';

  if (WAND) {
    // 放大视图：一颗头居中放大，其余暂时收起
    if (vergroessert >= 0 && heads[vergroessert]) {
      const head = heads[vergroessert];
      headCache(head);
      const bedarf = raumBedarf(head);
      // 手机端导航是标题下的一整行横排：放大头的头顶至少要压过它；
      // 让位从可用高度里扣掉再算 mass——矮窗里名字才不出画布；下限 1 防极矮视口负 mass
      //（比标题带还矮的窗口没有布局可谈，头缩到近零即可，不虚构空间）
      const kopfRand = Math.max(innerHeight * .1, innerWidth < 720 ? 104 : 80);
      head.mass = Math.min(innerWidth / (2 * bedarf.seite * 1.2), Math.max(1, innerHeight - kopfRand) / (bedarf.oben + 2.4));
      head.cx = innerWidth / 2;
      head.cy = kopfRand + bedarf.oben * head.mass;
      // 矮窗封顶：名字别压 #leiste（按钮顶 H-53 + 半字高 + 缝）；只挤名字不缩头——
      // 分母加大会让普通头所有窗口无谓缩 5%，放大视图要的是头大
      head.nameY = Math.min(head.cy + head.mass * Math.max(1.62, bedarf.unten + .1), innerHeight - 62);
      return;
    }
    // 一墙脸：大而稀的网格，每格一颗头，名字在头下；
    // 标题/导航带先从可用高度里扣掉再算格子——否则首行整体下移，
    // 名字会压到第二行头顶（800×600、1920×1080 可复现），矮横屏直接出画布
    const cols = Math.max(2, Math.min(4, Math.round(innerWidth / 360)));
    const rows = Math.max(1, Math.min(3, Math.round(innerHeight / 400)));
    const count = cols * rows;
    while (heads.length < count) heads.push(new Head(baseSeed + heads.length));
    heads.length = count;
    if (pruefung && !heads[pruefung.ist]) pruefungFrage();   // 缩窗截断把答案截没了：重出题（连对保留）
    wandCols = cols;   // 键盘上下键换行用（行主序网格与视觉一致）
    if (wahl >= heads.length) wahl = heads.length - 1;   // 窗口缩档：选中索引跟随截断
    // 放大态下窗口缩档把截断线压到放大索引之下时，放大目标已不存在——退回整墙
    if (vergroessert >= count) vergroessert = -1;
    const gw = innerWidth / cols;
    const kopfBand = innerWidth < 720 ? 104 : 88;   // 标题带（桌面：标题底 66；手机：导航行底约 89）
    const gh = Math.max(1, innerHeight - kopfBand) / rows;   // 下限 1 防极矮视口负高度，不虚构空间
    for (let i = 0; i < count; i++) {
      const head = heads[i];
      headCache(head);   // 确保 afro/帽子参数可用于占位计算
      const c = i % cols, r = Math.floor(i / cols);
      const bedarf = raumBedarf(head);
      head.mass = Math.min(gw / (2 * bedarf.seite * 1.06), gh / (bedarf.oben + 2.1));
      // ~2% 量化、步长取 2 的幂（网格锚在绝对刻度）：同档窗口尺寸算出同一 mass，resize 不再
      // 全员重画精灵；向下取整只会更小，不会重新突破格子硬上限；步长取 mass*.02 本身是恒等没量化
      const stufe = Math.max(.2, Math.pow(2, Math.round(Math.log2(head.mass * .02))));
      head.mass = Math.max(stufe, Math.floor(head.mass / stufe) * stufe);   // 下限防极矮窗 mass<stufe 时量化归零
      head.cx = gw * (c + .5);
      head.cy = kopfBand + gh * r + head.mass * bedarf.oben + (r === 0 ? 0 : gh * .08);
      head.nameY = head.cy + head.mass * Math.max(1.62, bedarf.unten + .1);   // 高颅骨按实际肩底再往下让
    }
    return;
  }

  // 单人展示：居中偏上，全身占页面高度的 75~85%
  if (!heads.length) heads.push(new Head(baseSeed));
  const head = heads[0];
  headCache(head);   // 确保 afro/帽子参数可用于占位计算
  const dna = head.dna;
  const bedarf = raumBedarf(head);
  const kopfH = dna.kopf.ry * 1.9;
  const bodyLen = dna.koerper.ratio * kopfH;
  const fussW = dna.kopf.ry + .16 + bodyLen;          // 头心到脚底（世界单位）
  const span = bedarf.oben + fussW + 1.4;            // 头顶留边 + 腾空 .85 + 全身 + 名字
  // 标题带与底部按钮带都从可用高度里显式扣除（原先只乘 .8，再扣带等于双重预留）；
  // 20 = 名字半字高 + 缝——高度项绑定时名字恒悬在按钮带上方
  const randOben = Math.max(innerHeight * .07, innerWidth < 720 ? 104 : 70);
  const randUnten = innerWidth < 720 ? 96 : 53;      // 手机两行按钮带（44×2+gap+bottom≈104）/ 桌面一行
  head.mass = Math.max(1, Math.min((innerHeight - randOben - randUnten - 20) / span, innerWidth * .45 / (2 * bedarf.seite)));
  head.cx = innerWidth / 2;
  // 腾空 .85 计入锚点：跳到顶时帽尖恰好贴住上沿留边（对任意 DNA/帽子精确成立）
  head.cy = randOben + (bedarf.oben + .85) * head.mass;
  head.nameY = head.cy + (fussW + .45) * head.mass;
}

function reshuffle() {
  baseSeed = Math.floor(Math.random() * 1e9);
  vergroessert = -1;   // 换版回整墙（放大索引指向的头已不存在）
  wahl = -1;   // 头全换，键盘选中作废
  blickPaar = null; blickStrom = null;
  blickNaechst = performance.now() / 1000 + 3;   // 相对时刻：t=now/1000，写死 3 会在会话过 3s 后换版下一帧即重开，安静期落空
  frageNr = 0;   // 考试题序跟着换版归零（名字全变了，旧题作废）
  if (!WAND) {
    wechselT = performance.now() / 1000;   // 单人页：新人落纸弹一下；整墙换版保持安静
    // 老人侧滑出画（0.55s，walk 原地摆腿位 + translate 滑走，末 30% 淡出）——「纸片人被换走」给个交代，
    // 与新人弹入并行（同 clip 换纸「旧滑出新落定」的双线过场）。连点快换时旧 abgang 直接被顶替，0.2s 瞬消可容
    if (heads[0]) {
      abgang = heads[0];
      abgangT = wechselT;
      abgang.setAktion('walk', wechselT, .6);   // akBis 到点自动回 stand——头已在画外无人在意
    }
  }
  heads = [];
  layout();
  syncAktionsUI(heads[0]?.akName ?? 'stand');   // abgang.setAktion('walk') 会把走路灯点亮在退场旧人上——按新人真实状态复位（墙页无 .ak 钮为空转）
  if (pruefung) pruefungFrage();   // 考试中换版：换题不换模式
  try { history.replaceState(null, '', '?seed=' + baseSeed); } catch (e) { /* file:// 等环境可能拒绝改 query */ }
}

const pointer = { x: 0, y: 0, active: false };
addEventListener('pointermove', (e) => {
  pointer.x = e.clientX; pointer.y = e.clientY; pointer.active = true;
});
addEventListener('pointerleave', () => { pointer.active = false; });
document.addEventListener('mouseleave', () => { pointer.active = false; });
addEventListener('blur', () => { pointer.active = false; });

// —— 痒痒（单人页专属）：指针在人身上来回蹭——蹭够路径长就缩肩扭头抖两下 ——
let kitzelWeg = 0;                 // 命中椭圆内累计蹭动路径（px）；滑出清零、停住靠每帧衰减
let kitzelPx = 0, kitzelPy = 0;    // 上一帧指针位置：帧间位移=这一帧蹭掉的长度
let kitzelBis = -9;                // 痒的冷却下限时刻：触发后 6-10s 不再痒

if (!FOTO && !CROWD && !CLIP && !AVATAR) {
  addEventListener('resize', layout);
  document.getElementById('neues')?.addEventListener('click', reshuffle);
  // 认脸考试的开关（heads 页专属按钮）：开局即出题，再点收卷还名
  document.getElementById('erkenne')?.addEventListener('click', () => {
    if (pruefung) pruefungAus();
    else {
      // 先放大再开考试：放大脸会带着名字（drawHead 的名字块没有考试藏名门）——答案白给；开局先退回整墙
      if (vergroessert >= 0) {
        if (heads[vergroessert]) heads[vergroessert].gesicht = null;
        vergroessert = -1;
        layout();
      }
      frageNr = 0;
      pruefung = { ist: -1, frage: '', serie: 0 };
      pruefungFrage();
    }
  });
  // 一墙脸：点一颗头放大居中；放大后点脸循环换表情、点空白处回整墙
  // 单人页：点小人循环换表情（日常→笑→怒→难过→困）——落地页第一次本能动作就有回应
  if (!WAND) canvas.addEventListener('click', (e) => {
    const head = heads[0];
    if (!head || !trifftGezeichnet(head, e.clientX, e.clientY, fussWeite(head))) return;
    const idx = GESICHT_FOLGE.findIndex((g) => g && head.gesicht === GESICHT_FORMEN[g]);
    const next = idx >= 0 ? (idx + 1) % GESICHT_FOLGE.length : 1;
    head.gesicht = GESICHT_FOLGE[next] ? GESICHT_FORMEN[GESICHT_FOLGE[next]] : null;
  });
  if (WAND) canvas.addEventListener('click', (e) => {
    if (pruefung) {   // 考试中：点脸作答（最近命中与放大同款判定），点空不作答也不放大
      let best = -1, bestD = 1e9;
      heads.forEach((h, i) => {
        if (!trifftGezeichnet(h, e.clientX, e.clientY)) return;
        const d = Math.hypot(e.clientX - h.cx, e.clientY - h.cy) / h.mass;
        if (d < bestD) { bestD = d; best = i; }
      });
      if (best >= 0) pruefungAntwort(best, performance.now() / 1000);
      return;
    }
    if (vergroessert >= 0) {
      const head = heads[vergroessert];
      if (head && trifftGezeichnet(head, e.clientX, e.clientY)) {
        const idx = GESICHT_FOLGE.findIndex((g) => g && head.gesicht === GESICHT_FORMEN[g]);
        const next = idx >= 0 ? (idx + 1) % GESICHT_FOLGE.length : 1;
        head.gesicht = GESICHT_FOLGE[next] ? GESICHT_FORMEN[GESICHT_FOLGE[next]] : null;
      } else {
        if (head) head.gesicht = null;   // 整墙是中性合影，退出时清表情
        vergroessert = -1;
        layout();
      }
      return;
    }
    let best = -1, bestD = 1e9;
    heads.forEach((h, i) => {
      if (!trifftGezeichnet(h, e.clientX, e.clientY)) return;
      const d = Math.hypot(e.clientX - h.cx, e.clientY - h.cy) / h.mass;
      if (d < bestD) { bestD = d; best = i; }
    });
    if (best >= 0) { vergroessert = best; heads[best].gesicht = null; layout(); }
  });
  // 调试钩子：无头验证用（每帧刷新的纯状态对象）
  if (WAND) window.__wand = { vergroessert: -1, gesichtKey: '' };
}

// 动作按钮与键盘 1-6（只单人模式有）
function syncAktionsUI(name) {
  document.querySelectorAll('.ak').forEach((b) => {
    const an = b.dataset.ak === name;
    b.classList.toggle('aktiv', an);
    b.setAttribute('aria-pressed', an ? 'true' : 'false');   // 读屏同享激活态，不只靠颜色
  });
}
function waehleAktion(name) {
  if (!heads.length) return;
  const t = performance.now() / 1000;
  // 鼠标连点同款节流（键盘已有 e.repeat 防长按连发）：0.25s 过渡期内重复点同一动作
  // 会反复重掷过渡起点，把动作冻在插值半路
  if (heads[0].akName === name && t - heads[0].akSeit < .25) return;
  heads[0].setAktion(name, t, 0);
  heads[0].akAuto = Math.max(heads[0].akAuto, t + 15);   // 手动接管后顺延自动动作钟，别一帧后被过期的随机动作顶掉
}
document.querySelectorAll('.ak').forEach((b) => b.addEventListener('click', () => waehleAktion(b.dataset.ak)));
if (!WAND && !FOTO && !CROWD && !CLIP && !AVATAR) addEventListener('keydown', (e) => {
  if (e.repeat) return;   // 长按连发会反复重掷过渡起点，把动作冻在 0.25s 插值半路
  if (e.ctrlKey || e.metaKey || e.altKey) return;   // 浏览器快捷键（Ctrl+1 切标签等）不触发动作
  const i = '123456'.indexOf(e.key);   // 1-6：bow 鞠躬占 6
  if (i >= 0) waehleAktion(AKTION_NAMEN[i]);
});
// 一墙脸 · 放大视图：1-5 直选表情（1 复原/2 笑/3 怒/4 难过/5 困），与头像页按钮同一套心智；
// Escape 退出放大回整墙（退出时清表情，整墙是中性合影）
if (WAND) addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape' && vergroessert >= 0) {
    heads[vergroessert].gesicht = null;
    vergroessert = -1;
    layout();
    return;
  }
  if (vergroessert >= 0) {
    if (e.repeat) return;
    // 放大态翻墙：左右键切上/下一颗头（clamp 到端头不绕圈；墙态导航分支只在 vergroessert<0 可达，无冲突）
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const neu = Math.min(heads.length - 1, Math.max(0, vergroessert + (e.key === 'ArrowRight' ? 1 : -1)));
      if (neu === vergroessert) { e.preventDefault(); return; }   // 端头 clamp 后不动：不清表情、不重排（按了没反应但表情没了的老毛病）
      heads[vergroessert].gesicht = null;   // 离场清表情（同 Escape 的整墙中性规矩）
      vergroessert = neu;
      heads[vergroessert].gesicht = null;   // 防御：进场也清
      wahl = vergroessert;   // 回整墙时高亮停在最后看的那颗
      layout();   // 放大布局只摆当前头，不调 layout 新头还挂着墙上的小坐标
      e.preventDefault();
      return;
    }
    // Home/End 直跳第一颗/最后一颗头（左右键翻墙的长跳版；端头守卫/进出场清表情/layout 重摆全同款规矩）
    if (e.key === 'Home' || e.key === 'End') {
      const neu = e.key === 'Home' ? 0 : heads.length - 1;
      if (neu === vergroessert) { e.preventDefault(); return; }   // 已在端头：不清表情、不重排
      heads[vergroessert].gesicht = null;
      vergroessert = neu;
      heads[vergroessert].gesicht = null;
      wahl = vergroessert;
      layout();
      e.preventDefault();
      return;
    }
    const i = '123456'.indexOf(e.key);   // 1 复原 / 2 笑 / 3 怒 / 4 难过 / 5 困 / 6 惊
    if (i < 0) return;
    const g = GESICHT_FOLGE[i];
    heads[vergroessert].gesicht = g ? GESICHT_FORMEN[g] : null;
    return;
  }
  // 墙态键盘导航：方向键在网格上移动选中（复用悬停缓放反馈），Enter 进入放大（与点击同款）
  const n = heads.length;
  if (!n) return;
  // repeat 节流 .12s（首按不拦）：按住扫墙保留，速率降到 hoverA 缓放（τ≈100ms）追得上的档位
  if (e.key.startsWith('Arrow')) {
    const jetzt = performance.now() / 1000;
    if (e.repeat && jetzt - wahlT < .12) { e.preventDefault(); return; }
    wahlT = jetzt;
  }
  if (e.key === 'ArrowRight') wahl = Math.min(n - 1, Math.max(0, wahl) + 1);
  else if (e.key === 'ArrowLeft') wahl = Math.max(0, (wahl < 0 ? n : wahl) - 1);   // 未选时 Left 落到最后一颗
  else if (e.key === 'ArrowDown') wahl = Math.min(n - 1, wahl < 0 ? 0 : wahl + wandCols);
  else if (e.key === 'ArrowUp') wahl = Math.max(0, wahl - wandCols);
  else if (e.key === 'Enter' && wahl >= 0) {
    if (pruefung) { pruefungAntwort(wahl, performance.now() / 1000); return; }   // 考试中 Enter 作答，不进放大
    vergroessert = wahl;
    heads[wahl].gesicht = null;
    layout();
    return;
  } else return;
  e.preventDefault();   // 方向键不滚动（overflow:hidden 下属例行保险）
});

// foto / crowd 模式到这里为止：纸纹与 papierSchnell() 留用，排版与主循环交给 photo.js / crowd.js
if (FOTO || CROWD || CLIP || AVATAR) {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  makeGrain();
} else {
  layout();
}

// 单人页的地面线与脚下影子：与「一群朋友」页同款手法，人不再浮在纸上
// （顶层名带 einz 后缀：crowd.js 也有一对 bodenStift/bodenTick，classic script 共享词法域不能重名）
const BODEN_TINTE = makePalette({ hautT: .5, haarT: .1, akzentT: .5, tinteT: .5 }).tinte;
let bodenStiftEinz = null, bodenTickEinz = -1;

function bodenZeichnen(t, head) {
  if (!head) return;
  const bt = Math.floor(t * 8);
  if (bodenTickEinz !== bt) { bodenStiftEinz = makeStift(ctx, 556, BODEN_TINTE, 1, bt); bodenTickEinz = bt; }
  const pose = head.motionPose(t);
  const schrumpf = 1 - Math.min(.8, Math.max(0, -pose.dy)) * .7;   // 跳起时影子收窄变淡
  const fx = head.cx + pose.dx * head.mass;                        // 影子跟脚走
  const bodenY = head.nameY - head.mass * .45 + head.mass * .08;
  // 地面特效的统一量化钟：与 motionPose 同式（floor(dt*12)/12）——姿态每 83ms 换帧，
  // 特效 alpha 与笔标签翻号也钉在帧边界（半帧重掷形状/超前触地的老毛病一并消除）
  const qt = Math.floor((t - head.akSeit) * 12) / 12;
  // 地面线：脚下一短横（地面不随跳跃移动）；跳舞时中点随 bounce 下凹（.8px 封顶，两端轻跟 .35）
  // ——地板被踩得咚咚响；12fps 量化相位与脚同帧，min(1,dt/.25) 让切动作时颠簸渐入而非硬跳
  let boing = 0;
  if (head.akName === 'dance') {
    const tempo = .92 + (head.dna.taktVersatz ?? 0) * .16;   // 与 AKTIONEN.dance.pose 同式：地板 bounce 跟各人节拍走，不错 ±8% 相位
      boing = Math.abs(Math.sin(qt * tempo / 1.9 * TAU * 2)) * .8 * Math.min(1, Math.max(0, t - head.akSeit) / .25);   // max(0)：与 crowd 同款守卫——将来若用 feier 式未来起点排动作，负 fade 会让线上拱
  }
  bodenStiftEinz.zug([
    { x: fx - 1.15 * head.mass, y: bodenY + .35 * boing },
    { x: fx, y: bodenY + .02 * head.mass + boing },
    { x: fx + 1.15 * head.mass, y: bodenY + .35 * boing },
  ], { spur: 'bodenlinie', w: 1.4, deckung: .45, eckig: true });
  for (let f = 0; f < 3; f++) {
    const fo = (f - 1) * .12;
    bodenStiftEinz.zug([
      { x: fx + (fo - .1) * head.mass * schrumpf, y: bodenY + 2 + f },
      { x: fx + (fo + .1) * head.mass * schrumpf, y: bodenY + 3 + f },
    ], { spur: `schatten${f}`, w: 1, deckung: .22 * schrumpf, eckig: true });
  }
  // 落地溅墨：land 相在脚边洒三粒墨点加两道短排线——落地有声。落地序号编进笔标签：
  // 同一次落地内稳定（punkt 噪声与 tick 无关），下一跳重掷。相位门控排除下蹲相（它的 dy 也会 >.05）。
  // 溅开幅度乘肩宽基因（schulterHW 相对 normal 的比值，.84/1/1.16）——宽肩孩子踩得开阔、窄肩收着
  if (head.akName === 'jump') {
    const ph = ((((qt / 1.7) % 1) + 1) % 1);
    const land = ph >= .78 ? Math.sin((ph - .78) / .22 * Math.PI) : 0;
    if (land > .25 && pose.dy > .05) {
      const nr = Math.floor(qt / 1.7);
      const ko = head.dna.koerper, krx = head.dna.kopf.rx;
      const schulterF = schulterHW(ko, krx) / (krx * .98);   // normal=1：不破现有 mass 量纲
      for (let i = 0; i < 3; i++) {
        const dir = i - 1;
        bodenStiftEinz.punkt(
          { x: fx + dir * (.3 + .14 * ((nr + i) % 3)) * schulterF * head.mass, y: bodenY + 2 + (nr + i) % 2 },
          Math.max(1.3, head.mass * (.018 + .012 * land)), BODEN_TINTE,
          { spur: `splat${nr}.${i}`, deckung: .45 * land });
      }
      for (const dir of [-1, 1]) bodenStiftEinz.zug([
        { x: fx + dir * .16 * head.mass, y: bodenY + 2 },
        { x: fx + dir * (.34 + .18 * land) * schulterF * head.mass, y: bodenY + 4 },
      ], { spur: `splatstrich${nr}.${dir}`, w: 1, deckung: .3 * land, eckig: true });
    }
  }
  // 走路脚印：每脚一枚椭圆印、触地起渐隐（原地踏步，多步队列会叠在同一处堆墨——
  // 只留"一浓一淡"两枚共存）。步序 nr 编进笔标签防闪（同 splash 的套路），零状态变量；
  // 相位走 12fps 量化钟与腿姿同帧；ein 渐入（真实 t，同 boing）压住切入首帧的"腿没迈印先落"
  if (head.akName === 'walk') {
    const ein = Math.min(1, (t - head.akSeit) / .25);
    const U = qt / 1.15;
    for (let i = 0; i < 2; i++) {
      const u = U + i * .5 + .5;   // 触地瞬间对齐取整（i=0 在 g=.5、i=1 在 g=0 落地）
      const nr = Math.floor(u);
      const alter = u - nr;   // 触地年龄 0→1
      const alpha = ein * Math.max(0, 1 - alter * 1.4);   // 淡出拉到 ~71% 周期；渐入乘进 alpha 复用跳过门
      if (alpha <= .05) continue;
      bodenStiftEinz.punkt(
        { x: fx + (i ? 1 : -1) * (.15 + .025 * ((nr + i) % 3)) * head.mass, y: bodenY + 2 },   // 步序微变：落点随步号偏 ±.025-.05——原地踏步不再每步踩死同两点（nr 已在笔标签，无闪）
        Math.max(1.1, head.mass * .028), BODEN_TINTE,
        { spur: `tritt${nr}.${i}`, deckung: .5 * alpha, streck: 1.7, dreh: (i ? 1 : -1) * .5 });
    }
  }
}

// 命中测试：帽檐宽、afro 高也算"这颗头"——量的是未缩放的本地坐标；
// 下沿按实际肩底（b.unten）放宽——高颅骨胸像画到 1.5~1.67，固定 1.35 会让点肩块没反应。
// 模块级（frame 也要用，不能藏在事件注册块的作用域里）
const trifftKopf = (h, x, y, tief = 0) => {
  const b = raumBedarf(h);
  const dx = (x - h.cx) / h.mass, dy = (y - h.cy) / h.mass;
  return Math.abs(dx) < Math.max(1.3, b.seite * 1.1) && dy < Math.max(1.35, b.unten + .05) + tief && dy > -b.oben * 1.05;
};

// 命中前先把指针按"画出去的缩放"反算回本地（锚与 frame 的 transform 完全一致：脚边 nameY），
// 悬停 3% 缓放、换人落纸弹入期间，画面多大命中区就多大——悬停与点击共用这一把尺；
// 再按 motionPose 把动作位移（跳跃升降/走路横移）一并反算——人在空中也点得中。
// lean 不反算：头只随 dx/dy 平移（lean 只挪躯干、头钉在框心），肩尖极宽身在 dance lean=.14 时仍留 .08 余量；
// 若日后把 lean 加到 .24 以上（极宽身肩尖出框），在此补 lean 项。
// tief 是可选的下沿放宽（单人全身命中传脚底高，整墙/放大走默认 0 行为不变）
const trifftGezeichnet = (h, x, y, tief = 0) => {
  const k = h.zeigK || 1;
  const p = h.motionPose(performance.now() / 1000);
  return trifftKopf(h, h.cx + (x - h.cx) / k - p.dx * h.mass, h.nameY + (y - h.nameY) / k - p.dy * h.mass, tief);
};

// 单人全身命中的下沿：脚底世界高（与 layout 的 fussW 同式）
const fussWeite = (h) => h.dna.kopf.ry + .16 + h.dna.koerper.ratio * h.dna.kopf.ry * 1.9;

let prev = performance.now();
let wechselT = -9;   // 上次「换一个」的时刻：新人 0.25s 从 85% 弹到落定，与合影卡片/架子陈设同族曲线
let abgang = null;   // 正在侧滑出画的旧人（单人页专属）：reshuffle 存引用，frame 画完散场置 null
let abgangT = 0;    // 侧滑起始时刻（与 wechselT 同拍）
/* 墙上对视：偶尔相邻两颗脸对望一眼——A 先看 B，半拍后 B 回看，对上 1~2 秒各回各的指针
 * （clip 对框互看的墙版：伪指针沿「看的人→对方」放到 6.3·mass 远——视线转得足，
 * 又进不了 update 的 3.4·mass 醒觉圈，不放大眼）。悬停/键盘选中让位（那颗脸的视线归用户）；
 * resize 截断或换版后 heads 重建，索引按帧验存在即弃，不碰 layout。 */
const WAND_BLICK = { x: 0, y: 0, active: true };
function wandBlick(t, hoverIdx) {
  if (!blickPaar && t >= blickNaechst && heads.length >= 2) {
    if (!blickStrom) blickStrom = strom(baseSeed + 777, 'blick');
    const r = blickStrom;
    const nachbarn = [];
    for (let i = 0; i < heads.length; i++) {
      if (i % wandCols < wandCols - 1 && i + 1 < heads.length) nachbarn.push([i, i + 1]);
      if (i + wandCols < heads.length) nachbarn.push([i, i + wandCols]);
    }
    if (nachbarn.length) {
      const [a, b] = nachbarn[(r.n() * nachbarn.length) | 0];
      blickPaar = { a, b, start: t, bAb: t + .4 + r.n() * .35, bis: t + 1.7 + r.n() * 1.1 };
    }
    blickNaechst = t + 5 + r.n() * 6;
  }
  if (!blickPaar) return null;
  const { a, b } = blickPaar;
  if (!heads[a] || !heads[b] || t > blickPaar.bis || hoverIdx === a || hoverIdx === b) {
    blickPaar = null;   // 到点散场 / 用户接管；heads 重建后旧索引弃
    return null;
  }
  return blickPaar;
}

/* 认脸考试：题面随机挑一颗墙上的脸藏进整墙无名里点名——点对了那颗脸挥手致意、连对+1 换下一题；
 * 点错了连对清零、题面请你再看一眼。剪报宇宙的反向玩法：报上按名字寻人，这里按名字认人。
 * 题面借 #titel 报头位（原句 innerHTML 存着，退出原样归还）；键盘 Enter 对 wahl 作答与点击同源。 */
const titelEl = document.getElementById('titel');
let titelOriginal = null;
function pruefungFrage() {
  if (!heads.length) return;
  const r = strom(baseSeed + 991, 'erkenne' + frageNr++);
  pruefung = { ist: (r.n() * heads.length) | 0, frage: '', serie: pruefung ? pruefung.serie : 0 };
  pruefung.frage = heads[pruefung.ist].dna.name;
  if (titelOriginal === null) titelOriginal = titelEl.innerHTML;
  titelEl.textContent = `谁是 ${pruefung.frage}？`;
}
function pruefungAntwort(ix, t) {
  if (ix === pruefung.ist) {
    if (pruefung.beantworte) return;   // 已答待换题的 1.4s 窗：连点答案脸不刷连对、不重排挥手
    pruefung.beantworte = true;
    pruefung.serie++;
    heads[ix].setAktion('wave', t, AKTIONEN.wave.periode);   // 被认出的脸挥手致意，akBis 到点自动回 stand
    heads[ix].akAuto = Math.max(heads[ix].akAuto, t + 15);   // 别被随机动作钟顶掉挥手
    const token = pruefung;
    titelEl.textContent = `认对了！连对 ${pruefung.serie}`;
    setTimeout(() => { if (pruefung === token) pruefungFrage(); }, 1400);   // token 防换版/退出后的过期出题
  } else {
    pruefung.serie = 0;
    titelEl.textContent = `不是${pruefung.frage}，再看看？`;
  }
}
function pruefungAus() {
  pruefung = null;
  if (titelOriginal !== null) { titelEl.innerHTML = titelOriginal; titelOriginal = null; }
}

function frame(now) {
  const dt = Math.min((now - prev) / 1000, .05);
  prev = now;
  // __freezeT 是调试钩子：固定时间戳用来截指定相位
  const t = (typeof window !== 'undefined' && window.__freezeT != null) ? window.__freezeT : now / 1000;
  if (wechselT < 0 && !WAND) wechselT = t;   // 首屏弹入从首帧起算（仅单人页）：加载再慢也吃得到 0.25s 窗口

  papierSchnell();
  // 老人侧滑出画：walk 原地摆腿位 + 匀加速左滑，末 30% 淡出——画在新人之下（稍后 forEach 画新人盖上）。
  // 不带影子/地面线：bodenZeichnen 会连地面线一起平移拖出第二条滑走的线，0.55s 无影可容
  if (!WAND && abgang) {
    const u = Math.min(1, Math.max(0, (t - abgangT) / .55));
    if (u >= 1) abgang = null;
    else {
      abgang.update(dt, t, pointer);
      const e = 1 - Math.pow(1 - u, 2);   // 匀加速：起步还恋栈、后半越走越急
      ctx.save();
      ctx.globalAlpha = u < .7 ? 1 : Math.max(0, 1 - (u - .7) / .3);
      ctx.translate(-e * innerWidth * .6, 0);
      drawHead(ctx, abgang, t);
      ctx.restore();
    }
  }
  if (!WAND) bodenZeichnen(t, heads[0]);
  const zuZeichnen = (WAND && vergroessert >= 0) ? [heads[vergroessert]] : heads;
  // 悬停反馈：最贴指针的那颗（个）头 3% 缓放 + 光标变 pointer——"这是可以点的"终于看得见；
  // 缓动而不是硬切，走 transform 不碰 mass（视线距离/笔缓存都不抖）；
  // 放大视图不参与（其它头还带着墙上的旧坐标，且大脸自有点击表情的故事）
  let hoverIdx = -1;
  if (pointer.active && !(WAND && vergroessert >= 0)) {
    let bestD = 1e9;
    heads.forEach((h, i) => {
      if (!trifftGezeichnet(h, pointer.x, pointer.y, WAND ? 0 : fussWeite(h))) return;
      const d = Math.hypot(pointer.x - h.cx, pointer.y - h.cy) / h.mass;
      if (d < bestD) { bestD = d; hoverIdx = i; }
    });
  } else if (WAND && vergroessert < 0 && wahl >= 0 && wahl < heads.length) {
    hoverIdx = wahl;   // 键盘选中复用悬停缓放反馈（纯键盘时 pointer.active 为 false）
  }
  canvas.style.cursor = hoverIdx >= 0 ? 'pointer' : 'crosshair';
  const blick = WAND && vergroessert < 0 ? wandBlick(t, hoverIdx) : null;   // 墙上对视（放大态不演）
  // 蹭痒检测（单人页专属）：hoverIdx>=0 即「指针在命中椭圆里」（上面悬停判定白送的通道）；
  // >2px/帧=真在动而非停留，<mass*.6 排除切窗口瞬移的假路径
  if (!WAND && heads[0]) {
    const strecke = Math.hypot(pointer.x - kitzelPx, pointer.y - kitzelPy);
    if (hoverIdx >= 0 && strecke > 2 && strecke < heads[0].mass * .6) {
      kitzelWeg = kitzelWeg * .95 + strecke;   // 5%/帧衰减：停住约 0.2s 旧路径忘光
      if (kitzelWeg > heads[0].mass * 2 && heads[0].akName === 'stand' && t > kitzelBis) {
        kitzelBis = t + 6 + heads[0].wuerfel() * 4;   // 冷却 6-10s（种子随机，换人也换节奏）
        kitzelWeg = 0;
        heads[0].setAktion('kitzel', t, AKTIONEN.kitzel.periode);   // 演完经 akBis 自动回 stand
        heads[0].akAuto = Math.max(heads[0].akAuto, t + 15);   // 同 waehleAktion：别被随机动作钟顶掉
      }
    } else if (hoverIdx < 0) {
      kitzelWeg = 0;   // 滑出椭圆：整段作废（椭圆内停住不清零——蹭两下歇一下再蹭还算数）
    }
    kitzelPx = pointer.x; kitzelPy = pointer.y;
  }
  zuZeichnen.forEach((head, i) => {
    let zeiger = pointer;
    if (blick && (i === blick.a || (i === blick.b && t >= blick.bAb))) {
      const other = heads[i === blick.a ? blick.b : blick.a];
      const dx = other.cx - head.cx, dy = other.cy - head.cy, d = Math.hypot(dx, dy) || 1;
      WAND_BLICK.x = head.cx + dx / d * 6.3 * head.mass;
      WAND_BLICK.y = head.cy + dy / d * 6.3 * head.mass;
      zeiger = WAND_BLICK;   // 看邻居：方向对、距离 6.3·mass 不醒觉（clip 互看同款手法）
    }
    head.update(dt, t, zeiger);
    head.hoverA = (head.hoverA ?? 0) + ((i === hoverIdx ? 1 : 0) - (head.hoverA ?? 0)) * Math.min(1, dt * 10);
    const wE = Math.min(1, Math.max(0, (t - wechselT) / .25));
    const wk = .85 + .15 * wE + .12 * Math.sin(wE * Math.PI);   // 换人落定：85% 起步、约 5% 过冲，transform 不碰 mass
    const k = (1 + .03 * head.hoverA) * wk;
    head.zeigK = k;   // 记给命中反算用：画面缩放多少，命中区就是多少
    // 整墙走精灵贴图（12fps 换帧 + 相位摊开，miss 才重画）；放大态仍 drawHead 直绘——
    // 放大的 mass 与点击表情都不进精灵键，绕过即天然失效
    const inhaltZeichnen = () => {
      if (WAND && vergroessert < 0) {
        const sp = kopfSpriteWand(head, t);
        ctx.drawImage(sp.cv, head.cx - sp.w / 2, sp.topY, sp.w, sp.h);
        // 名字补画（drawHead 内那段被 zeigeName=false 关掉了）：13px 定字号画在主 ctx 保清晰，
        // 落在同一坐标系里——hover 缓放时与头一起缩，和直绘时代逐像素一致
        ctx.save();
        ctx.font = `13px "Kaiti", "STKaiti", "楷体", serif`;
        try { ctx.letterSpacing = '2px'; } catch (e) { /* 旧浏览器忽略 */ }
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#8b8894';
        if (!pruefung) ctx.fillText(head.dna.name, head.cx, head.nameY ?? (head.cy + head.mass * 1.62));   // 考试中藏名——答案不许同屏
        ctx.restore();
      } else {
        drawHead(ctx, head, t);
      }
    };
    if (k > 1.0005 || k < .9995) {
      ctx.save();
      ctx.translate(head.cx, head.nameY);   // 锚在脚边：头从肩膀处微微"站起来朝向你"
      ctx.scale(k, k);
      ctx.translate(-head.cx, -head.nameY);
      inhaltZeichnen();
      ctx.restore();
    } else {
      inhaltZeichnen();
    }
  });
  if (WAND && window.__wand) {
    window.__wand.vergroessert = vergroessert;
    window.__wand.gesichtKey = vergroessert >= 0 && heads[vergroessert]
      ? (GESICHT_FOLGE.find((g) => g && GESICHT_FORMEN[g] === heads[vergroessert].gesicht) ?? '')
      : '';
    window.__wand.blick = blick ? { a: blick.a, b: blick.b, bAb: blick.bAb, bis: blick.bis } : null;   // 验证钩子
    window.__wand.pruefung = pruefung ? { ist: pruefung.ist, frage: pruefung.frage, serie: pruefung.serie } : null;
  }
  requestAnimationFrame(frame);
}
if (!FOTO && !CROWD && !CLIP && !AVATAR) {
  makeGrain();
  requestAnimationFrame(frame);
}
