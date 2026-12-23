/* 涂鸦小孩生成器 —— 大圆头小身子的铅笔涂鸦角色
 * 三层结构：
 *   配方 doodleRecipe(seed) —— 一个整数推出完整角色（确定性，部件级子流随机）
 *   物种画像 ARTEN/castingFor —— 画像只是部件维度上的偏置表：
 *     { style: {a: 55, b: 25} } 加权选 / [min, max] 范围 / 数字 概率，
 *     未提及的维度用默认值——狗不是新画法，是同一目录里骰子灌了铅。
 *   笔触 blei —— 石墨灰多遍轻描 + 涂鸦排线填充，抖动按 8fps 量化沸腾。
 * 动画：呼吸 bob、眨眼、摇尾，相位按 12fps 量化。
 */
'use strict';

/* ================= 随机 ================= */

function _h2(a, b) {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}
function _mb(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function dRng(seed, label) {
  let h = 2166136261;
  for (let i = 0; i < label.length; i++) { h ^= label.charCodeAt(i); h = Math.imul(h, 16777619); }
  const r = _mb((_h2(seed ^ (h >>> 0), 2654435761) >>> 0));
  for (let i = 0; i < 5; i++) r();
  return {
    n: r,
    range: (a, b) => a + r() * (b - a),
    chance: (p) => r() < p,
    pick: (arr) => arr[Math.floor(r() * arr.length)],
    wpick: (pairs) => {
      let sum = 0;
      for (const p of pairs) sum += p[1];
      let x = r() * sum;
      for (const p of pairs) { x -= p[1]; if (x <= 0) return p[0]; }
      return pairs[pairs.length - 1][0];
    },
  };
}
const _clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const TAU2 = Math.PI * 2;

/* ================= 物种画像 =================
 * 三种条目：{ style: {…} } 加权选 / [min,max] 范围 / 概率。
 * 人类克制兽性选项；狗压向垂耳+吻部+斑点+无毛；猫压向猫耳+三角鼻+胡须。
 */

const ARTEN = {
  human: {
    w: 68,
    cast: {
      skull: { shape: { round: 45, wide: 20, tall: 15, drop: 12, square: 8 }, dark: .16 },
      crest: { style: { none: 70, sprout: 9, halo: 7, bolt: 6, flower: 8 } },
      eyes: { type: { saucer: 28, dot: 20, wide: 12, happy: 10, sleepy: 10, sparkle: 8, closed: 6, angry: 4, spiral: 2 } },
      mouth: { style: { wobble: 22, tiny: 18, smirk: 14, frown: 12, zigzag: 10, grit: 8, buckteeth: 8, stitch: 4, tongue: 4 } },
      nose: { style: { none: 30, button: 28, line: 24, triangle: 18 } },
      hair: { style: { bald: 10, bob: 11, messy: 10, spiky: 10, bowl: 10, curly: 9, buzz: 8, afro: 6, pigtails: 8, long: 6, sidepony: 5, buns: 5, topknot: 4, mohawk: 3, cowlick: 3 } },
      tail: { style: { none: 100 } },
      extras: { spots: .06, freckles: .18, whiskers: 0, glasses: .26, tears: .12, scarf: .12 },
    },
  },
  dog: {
    w: 13,
    cast: {
      skull: { shape: { round: 42, wide: 28, drop: 18, tall: 12 }, muzzle: [.3, .48], fett: [1.05, 1.35], dark: .24 },
      crest: { style: { floppy: 82, bear: 10, none: 8 }, len: [1.3, 1.9] },
      eyes: { type: { dot: 58, happy: 18, closed: 10, saucer: 14 } },
      nose: { style: { button: 72, triangle: 28 }, size: [1.4, 2] },
      mouth: { style: { cat: 38, tongue: 26, wobble: 18, tiny: 10, buckteeth: 8 } },
      hair: { style: { bald: 88, messy: 8, cowlick: 4 } },
      tail: { style: { wag: 55, curl: 30, puff: 15 } },
      extras: { spots: .5, freckles: .1, whiskers: .25, glasses: .05, tears: .05, scarf: .1 },
    },
  },
  cat: {
    w: 13,
    cast: {
      skull: { shape: { round: 50, wide: 26, square: 12, drop: 12 }, muzzle: [.16, .28], fett: [.7, .9], dark: .2 },
      crest: { style: { cat: 90, none: 10 }, len: [.8, 1.2] },
      eyes: { type: { dot: 55, saucer: 20, closed: 15, happy: 10 }, sx: [1.15, 1.35] },
      nose: { style: { triangle: 75, button: 25 } },
      mouth: { style: { cat: 78, tiny: 12, tongue: 10 } },
      hair: { style: { bald: 90, messy: 10 } },
      tail: { style: { curl: 55, wag: 35, puff: 10 } },
      extras: { whiskers: .9, spots: .3, freckles: .1, glasses: .05, tears: .05, scarf: .06 },
    },
  },
  rabbit: {
    w: 3,
    cast: {
      skull: { shape: { round: 55, tall: 25, drop: 20 }, dark: .1 },
      crest: { style: { bunny: 96, none: 4 }, len: [1.7, 2.3] },
      eyes: { type: { dot: 55, saucer: 25, happy: 20 } },
      nose: { style: { triangle: 70, button: 30 } },
      mouth: { style: { buckteeth: 55, cat: 25, tiny: 20 } },
      hair: { style: { bald: 90, messy: 10 } },
      tail: { style: { puff: 80, none: 20 } },
      extras: { whiskers: .5, freckles: .2, spots: .2, glasses: .05, tears: .05, scarf: .08 },
    },
  },
  bear: {
    w: 3,
    cast: {
      skull: { shape: { round: 60, wide: 25, drop: 15 }, dark: .16 },
      crest: { style: { bear: 96, none: 4 } },
      eyes: { type: { dot: 65, saucer: 20, happy: 15 } },
      nose: { style: { button: 85, triangle: 15 }, size: [1.3, 1.8] },
      mouth: { style: { wobble: 40, cat: 25, tiny: 20, tongue: 15 } },
      hair: { style: { bald: 92, messy: 8 } },
      tail: { style: { puff: 60, none: 40 } },
      extras: { spots: .1, freckles: .15, whiskers: .1, glasses: .08, tears: .05, scarf: .2 },
    },
  },
  // 梦魇（仿 name-me 的 nightmare）：尖角 + 锯齿嘴 + 空洞眼/旋涡眼，
  // 一半是墨色，偶尔多一只额眼 —— 极稀有，一出就是主角
  alp: {
    w: 2,
    cast: {
      skull: { shape: { tall: 35, round: 30, drop: 20, wide: 15 }, dark: .55 },
      crest: { style: { horns: 92, none: 8 }, len: [.9, 1.35] },
      eyes: { type: { hollow: 38, spiral: 20, saucer: 16, dot: 14, wide: 8, angry: 4 }, stirnauge: .45 },
      nose: { style: { none: 40, triangle: 35, line: 25 } },
      mouth: { style: { zigzag: 45, stitch: 20, frown: 15, wobble: 10, tiny: 10 } },
      hair: { style: { bald: 85, messy: 15 } },
      tail: { style: { curl: 55, wag: 20, none: 25 } },
      extras: { spots: .35, freckles: 0, whiskers: 0, glasses: 0, tears: .12, scarf: .05 },
    },
  },
};

// 画像助手：物种有意见就听物种的，没有就用默认值
function castingFor(artId) {
  const cast = ARTEN[artId]?.cast ?? {};
  return (partId) => {
    const t = cast[partId] ?? {};
    return {
      pick(r, key, defaultPairs) {
        const w = t[key];
        const pairs = (w && typeof w === 'object' && !Array.isArray(w))
          ? Object.entries(w).filter(([, n]) => n > 0)
          : defaultPairs;
        return r.wpick(pairs);
      },
      range(r, key, lo, hi) {
        const v = t[key];
        return Array.isArray(v) ? r.range(v[0], v[1]) : r.range(lo, hi);
      },
      chance(r, key, p) {
        const v = t[key];
        return r.chance(typeof v === 'number' ? v : p);
      },
    };
  };
}

/* ================= 配方：一个 seed 一个角色 ================= */

function doodleRecipe(seed, erzwinge = {}) {
  // erzwinge：外部强制物种/介质（合影页的过滤器用），不走权重
  const art = erzwinge.art ?? dRng(seed, 'art').wpick(Object.entries(ARTEN).map(([id, a]) => [id, a.w]));
  const C = castingFor(art);
  const cS = C('skull'), cC = C('crest'), cE = C('eyes'), cM = C('mouth'),
    cN = C('nose'), cH = C('hair'), cT = C('tail'), cX = C('extras');
  const rS = dRng(seed, 'skull'), rC = dRng(seed, 'crest'), rE = dRng(seed, 'eyes'),
    rM = dRng(seed, 'mouth'), rN = dRng(seed, 'nose'), rH = dRng(seed, 'hair'),
    rT = dRng(seed, 'tail'), rX = dRng(seed, 'extras'), rA = dRng(seed, 'anim');
  return {
    seed, art,
    media: erzwinge.media ?? dRng(seed, 'media').wpick([['graphite', 45], ['watercolour', 25], ['ink', 20], ['marker', 10]]),
    farbe: dRng(seed, 'farbe').n(),   // 水彩/马克笔的色调池位置
    skull: {
      s: cS.range(rS, 's', .9, 1.15),
      wf: cS.range(rS, 'wf', .86, 1.1),
      shape: cS.pick(rS, 'shape', [['round', 45], ['wide', 20], ['tall', 15], ['drop', 12], ['square', 8]]),
      dark: cS.chance(rS, 'dark', .16),
      muzzle: cS.range(rS, 'muzzle', 0, 0),
      fett: cS.range(rS, 'fett', .9, 1.2),   // 吻部肥瘦（狗长肥、猫小扁）
      muzzleY: cS.range(rS, 'muzzleY', .5, .68),
      wob: rS.n() * 100,
    },
    crest: {
      style: cC.pick(rC, 'style', [['none', 70], ['sprout', 9], ['halo', 7], ['bolt', 6], ['flower', 8]]),
      len: cC.range(rC, 'len', 1, 1.4),
      ohrHaengt: rC.chance(.3) ? rC.pick([-1, 1]) : 0,   // 兔耳一竖一垂
    },
    eyes: {
      type: cE.pick(rE, 'type', [['saucer', 28], ['dot', 22], ['wide', 12], ['happy', 10], ['sleepy', 10], ['sparkle', 8], ['closed', 8], ['angry', 6], ['spiral', 4]]),
      scale: cE.range(rE, 'scale', .9, 1.2),
      sx: cE.range(rE, 'sx', .9, 1.1),
      stirnauge: cE.chance(rE, 'stirnauge', 0),   // 魇的额眼
    },
    mouth: { style: cM.pick(rM, 'style', [['wobble', 22], ['tiny', 18], ['smirk', 14], ['frown', 12], ['zigzag', 10], ['grit', 8], ['buckteeth', 8], ['stitch', 4], ['cat', 8], ['tongue', 6]]) },
    nose: { style: cN.pick(rN, 'style', [['none', 30], ['button', 28], ['line', 24], ['triangle', 18]]), size: cN.range(rN, 'size', .9, 1.2) },
    hair: { style: cH.pick(rH, 'style', [['bald', 12], ['bob', 13], ['messy', 12], ['spiky', 10], ['bowl', 10], ['curly', 9], ['buzz', 8], ['afro', 6], ['pigtails', 7], ['long', 5], ['buns', 4], ['topknot', 3], ['mohawk', 2], ['cowlick', 3]]) },
    torso: { shape: dRng(seed, 'torso').wpick([['bean', 40], ['round', 30], ['pear', 30]]) },   // wpick 才返回名字——原 pick 等权取元素，值一直是 ['bean',40] 数组（死维度的根因）
    tail: { style: cT.pick(rT, 'style', [['none', 100]]) },
    extras: {
      spots: cX.chance(rX, 'spots', .06),
      freckles: cX.chance(rX, 'freckles', .3),
      whiskers: cX.chance(rX, 'whiskers', 0),
      glasses: cX.chance(rX, 'glasses', .18),
      tears: cX.chance(rX, 'tears', .1),
      scarf: cX.chance(rX, 'scarf', 0),
    },
    anim: { phase: rA.n() * TAU2, tempo: rA.range(.8, 1.3), blink: dRng(seed, 'blinzeln') },
  };
}
// 身体跟随头一起深色（在配方层决定，避免渲染时再掷）
function torsoDark(rec) { return rec.skull.dark; }

/* ================= 介质 =================
 * 三杠杆独立：物种（什么动物）× 介质（什么画的）× 参数（哪个个体）。
 * 部件永不直接调画法，只问三个原语：
 *   line/dot  轮廓与点（各介质自己的线宽、遍数、墨色）
 *   tone      填块（排线 / 淡彩晕染 / 平涂）
 *   haut      头与身体的处理（深色角色怎么"涂黑"、浅色角色留不留纸白）
 * 换介质 = 换 MEDIA 表一行，全身自动变。
 */

const GRAFIT = '58,54,48';

// 水彩暖色池：雾蓝 / 灰粉 / 燕麦 / 鼠尾草
const WASH_POOL = [
  [150, 168, 180], [205, 170, 168], [210, 195, 165], [170, 185, 165],
];

const MEDIA = {
  // 石墨：灰线两遍 + 排线（现状）
  graphite: {
    farbe: GRAFIT, w: 1, passes: 2, jitter: 1, alpha: .78,
    dunkel: '58,54,48',
  },
  // 墨水：更黑更粗的主线 + 一遍自信的深色重描，排线更密
  ink: {
    farbe: '42,38,32', w: 1.35, passes: 2, jitter: .8, alpha: .9,
    dunkel: '42,38,32', luecke: .75,
  },
  // 水彩：细灰线 + 淡彩晕染（色块故意错位溢出轮廓）
  watercolour: {
    farbe: '110,105,98', w: .85, passes: 1, jitter: .6, alpha: .6,
    wash: .3, dunkelWash: .45,
  },
  // 马克笔：线宽 ×1.8、单遍少抖动、平涂高覆盖仍带一点透纸感
  marker: {
    farbe: '48,44,40', w: 1.8, passes: 1, jitter: .35, alpha: .88,
    wash: .8, dunkelWash: .65,   // .85→.65：两遍有效 .92→.775——深肤角色不再糊成近黑团，排线与轮廓在浅一档的底上重新分层（贴纸路径封顶 .6 不受影响）
  },
};

function bleiStift(ctx, tick, mediaId, farbT = 0) {
  const M = MEDIA[mediaId] ?? MEDIA.graphite;
  const washRGB = WASH_POOL[Math.min(WASH_POOL.length - 1, Math.floor(farbT * WASH_POOL.length))];
  const istWash = mediaId === 'watercolour' || mediaId === 'marker';
  // 每个笔画标签 + tick 推一个抖动种子
  const jr = (label, i) => _mb(_h2(tick, _h2(label, i)));
  function line(pts, w = 1.3, opt = {}) {
    const label = opt.label ?? 0;
    const jitter = (opt.jitter ?? .5) * M.jitter;
    const alpha = (opt.alpha ?? M.alpha);
    const passes = M.passes;
    for (let pass = 0; pass < passes; pass++) {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const r = jr(label, i * 7 + pass * 131);
        const jx = (r() - .5) * jitter * 2, jy = (r() - .5) * jitter * 2;
        if (i === 0) ctx.moveTo(pts[i][0] + jx, pts[i][1] + jy);
        else ctx.lineTo(pts[i][0] + jx, pts[i][1] + jy);
      }
      if (opt.closed) ctx.closePath();
      // 第二遍：墨水是自信重描（更深更实），石墨是淡淡错位
      const pa = pass ? (mediaId === 'ink' ? alpha * .55 : alpha * .28) : alpha;
      ctx.strokeStyle = `rgba(${M.farbe},${pa})`;
      ctx.lineWidth = (pass ? w * .68 : w) * M.w;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
  }
  function dot(x, y, r, alpha = .85, label = 1) {
    const j = jr(label, 3);
    ctx.beginPath();
    ctx.arc(x + (j() - .5) * r * .3, y + (j() - .5) * r * .3, r * (0.92 + j() * .16), 0, TAU2);
    // 软耦合介质 alpha：瞳点仍恒重于本介质的线（保住「眼睛醒目」），但水彩的点不再比水彩线跳 1.5 倍
    ctx.fillStyle = `rgba(${M.farbe},${Math.min(1, alpha * (.55 + .45 * M.alpha))})`;
    ctx.fill();
  }
  function paperDot(x, y, r, alpha = .95) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU2);
    ctx.fillStyle = `rgba(246,243,237,${alpha})`;
    ctx.fill();
  }
  function poly(pts, geschlossen = true) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    if (geschlossen) ctx.closePath();
  }
  // 排线（石墨/墨水的填块手法；水彩/马克笔不直接调这个）
  function hatch(pts, gap, winkel, alpha = .7, label = 9, w = 1) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const p of pts) {
      x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]);
      x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]);
    }
    ctx.save();
    poly(pts);
    ctx.clip();
    const cos = Math.cos(winkel), sin = Math.sin(winkel);
    const diag = Math.hypot(x1 - x0, y1 - y0);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const luecke = Math.max(gap * (M.luecke ?? 1), 2.2);   // 下限 2.2px：k≤135 时原式是亚像素，排线叠成实心还白费 4-5 倍 stroke
    for (let d = -diag / 2; d < diag / 2; d += luecke) {
      const r = jr(label, Math.round(d * 13));
      const j1 = (r() - .5) * gap, j2 = (r() - .5) * gap;
      const ax = cx + cos * (d + j1) - sin * diag, ay = cy + sin * (d + j1) + cos * diag;
      const bx = cx + cos * (d + j2) + sin * diag, by = cy + sin * (d + j2) - cos * diag;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      for (let m = 1; m <= 2; m++) {   // 中段两个抖点（沿排线法向）：铅笔排线不再是纯直线
        const u = m / 3, jm = (r() - .5) * gap;
        ctx.lineTo(ax + (bx - ax) * u + cos * jm, ay + (by - ay) * u + sin * jm);
      }
      ctx.lineTo(bx, by);
      ctx.strokeStyle = `rgba(${M.farbe},${alpha * (.55 + r() * .45)})`;
      ctx.lineWidth = w * M.w;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    ctx.restore();
  }
  // 淡彩晕染：色块错位溢出轮廓（套色不准），两遍更匀
  function wash(pts, rgb, alpha, label) {
    for (let pass = 0; pass < 2; pass++) {
      const r = jr(label, pass * 77);
      const dx = (r() - .5) * 5, dy = (r() - .5) * 5;
      ctx.save();
      ctx.translate(dx, dy);
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      ctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha * (pass ? .55 : 1)})`;
      ctx.fill();
      ctx.restore();
    }
  }
  /* —— 原语 tone：填块（斑点、发盖、耳朵等局部色） —— */
  let flachModus = false;   // 微型尺寸（贴纸照片等）：排线间距亚像素会糊成实心，改一次平涂
  function tone(pts, opt = {}) {
    const dunkel = !!opt.dunkel;
    if (flachModus) {
      ctx.save(); poly(pts);
      // 贴纸照片里也认得出介质：水彩/马克的发盖耳朵带各自淡彩（灰介质保持原样）
      ctx.fillStyle = istWash
        ? `rgba(${dunkel ? '120,105,100' : washRGB.join(',')},${dunkel ? (M.dunkelWash ?? .45) : (M.wash ?? .3)})`
        : `rgba(${M.farbe},${dunkel ? .5 : .18})`;
      ctx.fill(); ctx.restore();
      return;
    }
    if (!istWash) {
      // 排线角度按部件 label 错开 ±.3rad，不再全图一个方向
      const wk = opt.winkel ?? (-.9 + (((opt.label ?? 9) % 3) - 1) * .3);
      hatch(pts, (dunkel ? .05 : .06) * (opt.k ?? 10) / 10, wk, dunkel ? .8 : .3, opt.label ?? 9);
      return;
    }
    const rgb = dunkel ? [120, 105, 100] : washRGB;
    wash(pts, rgb, dunkel ? M.dunkelWash : M.wash, opt.label ?? 10);
  }
  /* —— 原语 haut：头与身体的处理 —— */
  function haut(pts, dunkel, opt = {}) {
    if (flachModus) {   // 微型：深色一次平涂、浅色水彩/马克留介质淡彩（石墨/墨水浅色仍留纸白）
      if (dunkel) {
        ctx.save(); poly(pts);
        ctx.fillStyle = istWash
          ? `rgba(120,105,100,${Math.min(.6, M.dunkelWash ?? .45)})`   // marker .85 封到 .6：贴纸小尺寸别糊成实心
          : `rgba(${M.farbe},.5)`;
        ctx.fill(); ctx.restore();
      } else if (istWash) {
        ctx.save(); poly(pts);
        ctx.fillStyle = `rgba(${washRGB.join(',')},${mediaId === 'marker' ? .35 : (M.wash ?? .3)})`;
        ctx.fill(); ctx.restore();
      }
      return;
    }
    const wk = opt.winkel ?? -.9;
    if (dunkel) {
      if (istWash) {
        wash(pts, [125, 110, 105], M.dunkelWash ?? .45, 11);   // 介质各自的深色覆盖度（marker .85 的"平涂高覆盖"此前从未生效）
        hatch(pts, .07 * (opt.k ?? 10) / 10, wk, .35, 12, mediaId === 'marker' ? .6 : 1);   // marker 排线收细：M.w 的粗头笔权重全量继承会 82% 占空比、纹理被吃掉
      } else {
        hatch(pts, .055 * (opt.k ?? 10) / 10, wk, .8, 14);
      }
      return;
    }
    // 浅色角色：水彩/马克给一层淡淡的个人色调（石墨/墨水仍留纸白）——
    // marker .25 的两遍有效 ≈ 贴纸的 .35 平涂，两种尺寸的肤色一致
    if (istWash) wash(pts, washRGB, mediaId === 'marker' ? .25 : .22, 13);
  }
  return { line, dot, paperDot, poly, hatch, wash, tone, haut, washRGB, istWash, flach: (an) => { flachModus = !!an; } };
}

/* ================= 部件画法 ================= */

function kreisPts(cx, cy, rx, ry, n = 20, wob = 0, seed = 1) {
  const pts = [];
  const r = _mb(seed | 0);
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU2;
    const f = 1 + (wob ? (r() - .5) * wob : 0);
    pts.push([cx + Math.cos(a) * rx * f, cy + Math.sin(a) * ry * f]);
  }
  return pts;
}
function bogenPts(cx, cy, rx, ry, a0, a1, n = 10) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + (a1 - a0) * i / n;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return pts;
}
// Chaikin 平滑：折线变肉
function chaikin2(pts) {
  const out = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    out.push([a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25],
      [a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}
// 脊线加成头尾不同宽的锥形轮廓（垂耳/尾巴的骨肉）
function tapered(spine, w0, w1) {
  const L = [], R = [];
  for (let i = 0; i < spine.length; i++) {
    const a = spine[Math.max(0, i - 1)], b = spine[Math.min(spine.length - 1, i + 1)];
    let nx = -(b[1] - a[1]), ny = b[0] - a[0];
    const d = Math.hypot(nx, ny) || 1;
    nx /= d; ny /= d;
    const t = i / (spine.length - 1);
    const hw = (w0 + (w1 - w0) * t) / 2;
    L.push([spine[i][0] + nx * hw, spine[i][1] + ny * hw]);
    R.push([spine[i][0] - nx * hw, spine[i][1] - ny * hw]);
  }
  return L.concat(R.reverse());
}

/* 头轮廓：大圆/扁豆，按形状微调 */
function kopfPoly(rec, k) {
  const s = rec.skull;
  let rx = .44 * s.wf * s.s, ry = .44 * s.s;
  if (s.shape === 'wide') rx *= 1.14;
  if (s.shape === 'tall') ry *= 1.13;
  if (s.shape === 'drop') ry *= 1.04;
  const pts = [];
  const r = _mb(_h2(rec.seed, 7));
  for (let i = 0; i < 22; i++) {
    const a = i / 22 * TAU2;
    const f = 1 + (r() - .5) * .06;
    let x = Math.cos(a) * rx * f, y = Math.sin(a) * ry * f;
    if (s.shape === 'drop' && y > 0) y *= 1.14;
    if (s.shape === 'square') y += Math.abs(Math.cos(a)) * ry * .08 * (y > 0 ? 1 : -1) - ry * .04;
    pts.push([x * k, (y - .95) * k]);
  }
  return pts;
}

/* 眉毛：只有怒/怕表情有（平静的孩子不画眉）
 * 怒 = 内端下压；怕 = 内端挑高的八字 */
function zeichneBrauen(stift, rec, k, face) {
  if (face !== 'boese' && face !== 'angst') return;
  const ex = .44 * rec.skull.wf * rec.skull.s * .44 * rec.eyes.sx * k;
  // 发盖下缘（与 zeichneHair 的 yCut 同式）：眉压进刘海时下移到缘下 .04k，不再横在 bob 刘海上
  const kappe = ['bob', 'bowl', 'long', 'pigtails', 'sidepony', 'buns', 'topknot', 'cowlick'].includes(rec.hair.style);
  const yCut = kappe ? -.95 * k - .44 * rec.skull.s * k * (rec.hair.style === 'bowl' ? .45 : .25) : -1e9;
  const ey = Math.max(yCut + .04 * k, -.98 * k - .13 * k * rec.eyes.scale);
  // 戴镜角色的怒/怕眉整条抬到镜片上缘之上：镜片以眼心为圆心、半径 lr，原眉带 ey±.05k 整个压在镜片里
  const lr = Math.min(.15 * k, Math.max(.085 * k, ex * .92));
  const hebe = rec.extras.glasses ? lr + .04 * k : 0;
  for (const s of [-1, 1]) {
    if (face === 'boese') {
      // 外高内低，压向眼睛（标签 210 段：200/202 段与魇的额眼 201/202 撞号会抖动同步）
      stift.line([[s * (ex + .09 * k), ey - .04 * k - hebe], [s * (ex - .06 * k), ey + .02 * k - hebe]], 1.6, { label: 210 + s });
    } else {
      // 内高外低的八字
      stift.line([[s * (ex - .07 * k), ey - .05 * k - hebe], [s * (ex + .08 * k), ey + .01 * k - hebe]], 1.3, { label: 212 + s, alpha: .8 });
    }
  }
}

/* 睡眠呼吸相位：schlaeft 时幅度×2.2（.8s 缓入）、周期×1.8（小孩酣睡起伏明显）。
 * 入睡帧把相位锚在醒着的连续论证上 → 变速不跳相位；锚点挂 rec.anim（drawDoodle 设/清，
 * 贴纸 flach 由调用方守卫——photo.js:1025 贴纸复用孩子的同一 rec，别让双调用互删锚点） */
function schlafBobArg(rec, qt) {
  if (rec.anim.schlafQt === undefined) return null;
  return {
    w: rec.anim.schlafW + (qt - rec.anim.schlafQt) * 2.2 * rec.anim.tempo / 1.8,
    amp: 1 + 1.2 * Math.min(1, (qt - rec.anim.schlafQt) / .8),
  };
}

/* 睡觉的 Zzz：头顶右上方飘两个 z，按相位若隐若现 */
function zeichneZzz(stift, rec, k, qt) {
  const auf = (qt * .5 + rec.anim.phase) % 3;   // 3 秒一轮，前 2 秒可见
  if (auf > 2) return;
  const fade = auf > 1 ? 2 - auf : 1;
  const R = .44 * rec.skull.s * k;
  // 锚取头宽基准与耳角锚的较大者：注释按 RX 推导、代码却用不含宽度因子的 R——宽头(wf·1.14>1)时魇角尖 .89RX≈1.116R 会贴上第一枚 z
  const AX = Math.max(R, R * rec.skull.wf * (rec.skull.shape === 'wide' ? 1.14 : 1));
  const z = (x, y, g, label, alpha) => {
    stift.line([[x, y], [x + g, y], [x, y + g * .9], [x + g, y + g * .9]], 1.2, { label, alpha });
  };
  // 起点外移到耳/角区外（熊耳 x≤.84RX、魇角尖≤.89RX）：原 R*.7 落在熊右耳内、擦魇角上段
  // z 跟呼吸微沉浮：比身体晚约 .55s 错相 ×.012k——z 本已随身体 bob 起伏（translate 内），这是叠加的相对差动
  const sba = schlafBobArg(rec, qt);
  const treib = sba ? Math.sin(sba.w - 1.1 * 2.2 * rec.anim.tempo / 1.8) * .012 * k : 0;
  z(AX * 1.12, -1.5 * k + treib, .09 * k, 210, .5 * fade);
  z(AX * 1.38, -1.66 * k + treib * 1.15, .12 * k, 211, .7 * fade);   // 远的那枚飘多一点
}

function zeichneAugen(stift, rec, k, blink, face = 'ruhig', blick = null) {
  const s = rec.eyes;
  const ex = .44 * rec.skull.wf * rec.skull.s * .44 * s.sx * k;
  const ey = -.98 * k;
  // 视线：瞳孔在眼眶里小幅瞟动（blick.x/y ∈ [-1,1]；空洞眼没有瞳孔，直勾勾的）
  const gx = blick?.x ?? 0, gy = blick?.y ?? 0;
  const dx = gx * .028 * k, dy = gy * .022 * k;
  // 表情换眼：笑=笑眼、怕=大圆眼，其余用配方眼型
  const typ = face === 'froh' ? 'happy' : face === 'angst' ? 'wide' : s.type;
  const sc = s.scale * (face === 'angst' ? 1.2 : 1);
  for (const seite of [-1, 1]) {
    const x = seite * ex;
    if (blink) {   // 眨眼帧/哭/睡：一条闭紧的下弯弧（∩，与笑眼同向——睡与哭不再像眯眼笑）
      stift.line(bogenPts(x, ey, .09 * k * sc, .07 * k * sc, Math.PI * 1.15, Math.PI * 1.85, 6), 1.4, { label: 31 + seite });
      continue;
    }
    switch (typ) {
      case 'dot':
        stift.dot(x + dx, ey + dy, .042 * k * sc, .88, 33 + seite);
        break;
      case 'wide':
        stift.dot(x + dx, ey + dy, .085 * k * sc, .85, 33 + seite);
        stift.paperDot(x + dx - .02 * k, ey + dy - .02 * k, .028 * k * sc);
        break;
      case 'saucer':
        stift.paperDot(x, ey, .105 * k * sc);
        stift.line(kreisPts(x, ey, .105 * k * sc, .115 * k * sc, 16, .04, rec.seed + seite), 1.4, { closed: true, label: 34 + seite });
        stift.dot(x + dx, ey + .01 * k + dy, .042 * k * sc, .9, 35 + seite);
        break;
      case 'hollow':
        // 空洞眼：只有一圈空眶和瞳孔的空位，里面一道细圈当回声
        stift.paperDot(x, ey, .105 * k * sc);
        stift.line(kreisPts(x, ey, .105 * k * sc, .115 * k * sc, 16, .05, rec.seed + seite), 1.4, { closed: true, label: 45 + seite });
        stift.line(kreisPts(x, ey, .032 * k * sc, .032 * k * sc, 8, .03, rec.seed + seite * 3), 1, { closed: true, label: 49 + seite, alpha: .5 });
        break;
      case 'sparkle': {
        stift.paperDot(x, ey, .1 * k * sc);
        stift.line(kreisPts(x, ey, .1 * k * sc, .11 * k * sc, 16, .04, rec.seed + seite), 1.3, { closed: true, label: 36 + seite });
        const r = .06 * k * sc;
        stift.line([[x, ey - r], [x + r * .3, ey - r * .3], [x + r, ey], [x + r * .3, ey + r * .3], [x, ey + r], [x - r * .3, ey + r * .3], [x - r, ey], [x - r * .3, ey - r * .3]], 1.2, { closed: true, label: 37 + seite });
        break;
      }
      case 'happy':
        stift.line(bogenPts(x, ey + .03 * k, .09 * k * sc, .09 * k * sc, Math.PI * 1.12, Math.PI * 1.88, 8), 1.5, { label: 38 + seite });
        break;
      case 'closed':
        stift.line(bogenPts(x, ey, .09 * k * sc, .07 * k * sc, Math.PI * 1.15, Math.PI * 1.85, 6), 1.5, { label: 39 + seite });
        break;
      case 'sleepy':
        stift.line([[x - .09 * k * sc, ey - .03 * k], [x + .09 * k * sc, ey - .03 * k]], 1.4, { label: 40 + seite });
        stift.dot(x + dx * .7, ey + .025 * k + dy * .6, .032 * k * sc, .8, 41 + seite);
        break;
      case 'angry':
        // 内低外高，与怒眉「外高内低压向眼睛」同一方向
        stift.line([[x - .09 * k * sc, ey + (seite < 0 ? -.04 : .02) * k], [x + .09 * k * sc, ey + (seite < 0 ? .02 : -.04) * k]], 1.4, { label: 42 + seite });
        stift.dot(x + dx * .7, ey + .02 * k + dy * .6, .04 * k * sc, .88, 43 + seite);
        break;
      case 'spiral': {
        const pts = [];
        for (let i = 0; i <= 14; i++) {
          const t = i / 14, a = t * TAU2 * 1.8 + seite;
          pts.push([x + Math.cos(a) * .08 * k * sc * t, ey + Math.sin(a) * .08 * k * sc * t]);
        }
        stift.line(pts, 1.2, { label: 44 + seite });
        break;
      }
    }
  }
  // 额眼（魇）：眉心上方多一只小圆眼，跟着视线一起瞟
  if (rec.eyes.stirnauge) {
    const fy = ey - .27 * k;
    if (blink) stift.line([[dx * .6 - .028 * k, fy + dy * .5], [dx * .6 + .028 * k, fy + dy * .5]], 1.2, { label: 201 });
    else {
      stift.paperDot(dx * .6, fy + dy * .5, .036 * k);
      stift.dot(dx * .6, fy + dy * .5, .03 * k, .85, 202);
    }
  }
}

function zeichneNase(stift, rec, k) {
  const n = rec.nose;
  const ny = (-.95 + .18) * k;
  const size = n.size;
  if (n.style === 'button') stift.dot(0, ny, .045 * k * size, .9, 51);
  else if (n.style === 'line') stift.line([[0, ny - .05 * k * size], [0, ny + .05 * k * size]], 1.4, { label: 52 });
  else if (n.style === 'triangle') {
    const r = .05 * k * size;
    stift.line([[0, ny + r], [-r, ny - r * .6], [r, ny - r * .6]], 1.3, { closed: true, label: 53 });
    stift.dot(0, ny - r * .1, r * .5, .7, 54);
  }
}

function zeichneMund(stift, rec, k, face = 'ruhig') {
  // 表情换嘴：笑=大笑弧、怒=下撇/咬牙、怕=抖、哭=大幅下撇、睡=小点
  let m = rec.mouth.style;
  if (face === 'froh') m = 'laecheln';
  else if (face === 'boese') m = rec.mouth.style === 'grit' ? 'grit' : 'frown';
  else if (face === 'angst') m = 'zittern';
  else if (face === 'weint') m = 'weint';
  else if (face === 'schlaeft') m = 'tiny';
  const my = (-.95 + .34) * k;
  const w = .13 * k;
  if (m === 'laecheln') {
    stift.line(bogenPts(0, my - .03 * k, w * 1.1, .1 * k, Math.PI * .1, Math.PI * .9, 9), 1.6, { label: 59 });
    return;
  }
  if (m === 'zittern') {
    // 怕：小幅高频的抖线
    const pts = [];
    for (let i = 0; i <= 6; i++) pts.push([-w * .7 + i * w * .7 / 3, my + (i % 2 ? .025 : -.02) * k]);
    stift.line(pts, 1.2, { label: 58 });
    return;
  }
  if (m === 'weint') {
    stift.line(bogenPts(0, my + .09 * k, w * .9, .09 * k, Math.PI * 1.1, Math.PI * 1.9, 9), 1.5, { label: 57 });
    return;
  }
  switch (m) {
    case 'wobble':
      stift.line([[-w, my], [-w * .4, my - .03 * k], [w * .2, my + .03 * k], [w, my - .01 * k]], 1.4, { label: 61 });
      break;
    case 'tiny':
      stift.line([[-w * .4, my], [w * .4, my + .01 * k]], 1.5, { label: 62 });
      break;
    case 'zigzag':
      stift.line([[-w, my - .02 * k], [-w * .5, my + .04 * k], [0, my - .02 * k], [w * .5, my + .04 * k], [w, my - .02 * k]], 1.3, { label: 63 });
      break;
    case 'smirk':
      stift.line([[-w * .8, my + .02 * k], [w * .5, my - .01 * k], [w, my - .05 * k]], 1.4, { label: 64 });
      break;
    case 'frown':
      stift.line(bogenPts(0, my + .08 * k, w * .7, .07 * k, Math.PI * 1.15, Math.PI * 1.85, 8), 1.4, { label: 65 });
      break;
    case 'grit': {
      stift.line([[-w, my - .04 * k], [w, my - .04 * k], [w, my + .04 * k], [-w, my + .04 * k]], 1.3, { closed: true, label: 66 });
      stift.line([[-w * .33, my - .04 * k], [-w * .33, my + .04 * k]], 1, { label: 67, alpha: .6 });
      stift.line([[w * .33, my - .04 * k], [w * .33, my + .04 * k]], 1, { label: 68, alpha: .6 });
      break;
    }
    case 'buckteeth': {
      stift.line([[-w * .8, my], [w * .8, my]], 1.4, { label: 69 });
      stift.line([[-.035 * k, my], [.035 * k, my], [.035 * k, my + .07 * k], [-.035 * k, my + .07 * k]], 1.2, { closed: true, label: 70 });
      break;
    }
    case 'stitch':
      stift.line([[-w, my], [w, my]], 1.3, { label: 71 });
      for (const dx of [-.5, 0, .5]) {
        stift.line([[dx * w, my - .03 * k], [dx * w, my + .03 * k]], 1, { label: 72 + dx * 10, alpha: .6 });
      }
      break;
    case 'cat':
      stift.line(bogenPts(-w * .5, my - .02 * k, w * .5, .06 * k, Math.PI * .1, Math.PI * .9, 6), 1.4, { label: 73 });
      stift.line(bogenPts(w * .5, my - .02 * k, w * .5, .06 * k, Math.PI * .1, Math.PI * .9, 6), 1.4, { label: 74 });
      break;
    case 'tongue': {
      stift.line(bogenPts(0, my - .04 * k, w * .8, .1 * k, Math.PI * .1, Math.PI * .9, 8), 1.4, { label: 75 });
      stift.line(bogenPts(0, my + .02 * k, w * .35, .06 * k, Math.PI * .1, Math.PI * .9, 6), 1.2, { label: 76, alpha: .6 });
      break;
    }
  }
}

/* 吻部（狗/猫）：下颌前方一个独立的卵形"吻瓣"，带自己的轮廓线 ——
 * 光在颅骨上凸起只读出长下巴，第二道轮廓才读出吻。
 * 扣鼻/三角鼻坐在瓣尖，嘴在瓣下缘：鼻和嘴的位置都由吻瓣发布。
 * snoutLen(muzzle) 管长短、snoutFett(fett) 管肥瘦：猫小扁、狗长肥。 */
function zeichneMuzzle(stift, rec, k, face = 'ruhig') {
  const s = rec.skull;
  if (s.muzzle <= 0) return;
  const fett = s.fett ?? 1;
  const my = (-.95 + s.muzzleY * .8) * k;
  const rx = s.muzzle * k * .5 * fett;
  const ry = s.muzzle * k * .44 * fett * (rec.art === 'cat' ? .78 : 1);
  const boden = Math.min(my + ry * 1.12, -.34 * k);   // 瓣底封顶：极端长吻不再吞满胸腔（嘴的落点也按它夹）
  // 吻瓣本体：微坠的卵形（下端略沉，才挂在下巴上）
  const lappen = [];
  const r = _mb(_h2(rec.seed, 17));
  for (let i = 0; i < 18; i++) {
    const a = i / 18 * TAU2;
    const f = 1 + (r() - .5) * .05;
    let x = Math.cos(a) * rx * f, y = Math.sin(a) * ry * f;
    if (y > 0) y = Math.min(y * 1.12, boden - my);
    lappen.push([x, my + y]);
  }
  if (s.dark) stift.tone(lappen, { dunkel: true, label: 18, k });
  stift.line(lappen, 1.5, { closed: true, label: 80 });
  // 吻尖的鼻：实心小扣或实心三角，贴在瓣的上缘
  const nx = 0, ny = my - ry * .8;
  const nr = .05 * k * rec.nose.size;
  if (rec.nose.style === 'triangle') {
    stift.line([[nx, ny + nr * .8], [nx - nr, ny - nr * .6], [nx + nr, ny - nr * .6]], 1.4, { closed: true, label: 81 });
    stift.dot(nx, ny - nr * .1, nr * .62, .9, 82);
  } else {
    stift.dot(nx, ny, nr, .92, 83);
  }
  // 嘴在瓣下缘，按表情换
  const mundY = Math.min(my + ry * .62, boden - .08 * k);
  // 嘴高处吻瓣的局部半宽（计入下缘 1.12 拉伸）：窄猫的嘴角原来越过瓣轮廓画到脸颊上，
  // 各嘴形宽度按它钳制——狗最窄 rx≈.157k 时 mundHalb≥.137k 仍大于全部固定宽，笔画逐位不变
  const qy = Math.max(-1, Math.min(1, (mundY - my) / (ry * 1.12)));
  const mundHalb = rx * Math.sqrt(Math.max(0, 1 - qy * qy));
  if (face === 'froh') {
    const mw = Math.min(.11 * k, mundHalb);
    stift.line(bogenPts(0, mundY - .02 * k, mw, mw * .727, Math.PI * .1, Math.PI * .9, 8), 1.5, { label: 89 });
  } else if (face === 'boese') {
    // 怒=龇牙：小方齿+两道竖痕（非吻部 grit 同款语言）——与哭的下撇弧分开，吻部物种怒哭不再同一张嘴
    const gw = Math.min(.085 * k, mundHalb * .92);
    stift.line([[-gw, mundY - .025 * k], [gw, mundY - .025 * k], [gw, mundY + .035 * k], [-gw, mundY + .035 * k]], 1.2, { closed: true, label: 89 });
    stift.line([[-gw * .33, mundY - .025 * k], [-gw * .33, mundY + .035 * k]], .9, { label: 84, alpha: .6 });
    stift.line([[gw * .33, mundY - .025 * k], [gw * .33, mundY + .035 * k]], .9, { label: 85, alpha: .6 });
  } else if (face === 'weint') {
    const mw = Math.min(.09 * k, mundHalb);
    stift.line(bogenPts(0, mundY + .05 * k, mw, mw * .667, Math.PI * 1.12, Math.PI * 1.88, 8), 1.4, { label: 89 });
  } else if (face === 'angst') {
    stift.dot(0, mundY, .035 * k, .7, 89);
  } else if (face === 'schlaeft') {
    // 睡着的小嘴：配方里的吐舌/猫嘴都不画
    const sw = Math.min(.05 * k, mundHalb);
    stift.line([[-sw, mundY], [sw, mundY + .012 * k]], 1.3, { label: 88 });
  } else if (rec.mouth.style === 'cat') {
    // 猫嘴：一个 W，从瓣尖垂下来两瓣弧
    const w = Math.min(.1 * k, mundHalb);
    stift.line(bogenPts(-w * .5, mundY - .01 * k, w * .5, w * .5, Math.PI * .1, Math.PI * .9, 6), 1.3, { label: 84 });
    stift.line(bogenPts(w * .5, mundY - .01 * k, w * .5, w * .5, Math.PI * .1, Math.PI * .9, 6), 1.3, { label: 85 });
  } else if (rec.mouth.style === 'tongue') {
    stift.line(bogenPts(0, mundY, .08 * k, .07 * k, Math.PI * .1, Math.PI * .9, 8), 1.4, { label: 86 });
    stift.dot(0, mundY + .05 * k, .03 * k, .5, 87);
  } else {
    stift.line([[-.08 * k, mundY], [.08 * k, mundY + .01 * k]], 1.3, { label: 88 });
  }
}

/* 头顶：苗/闪电/花/垂耳/熊耳/猫耳/角/长耳（光环不在此——它是悬浮物，见 zeichneHalo） */
function zeichneCrest(stift, rec, k, kopf) {
  const c = rec.crest;
  if (c.style === 'none') return;
  let topY = 1e9;
  for (const p of kopf) topY = Math.min(topY, p[1]);
  const R = .44 * rec.skull.s * k;
  // 真实头半宽（含 wf 与宽脸加成）：耳根的横向落位以它为准，窄头不出悬空耳
  const RX = R * rec.skull.wf * (rec.skull.shape === 'wide' ? 1.14 : 1);
  const len = c.len;
  switch (c.style) {
    case 'sprout': {
      stift.line([[0, topY], [.01 * k, topY - .12 * k * len]], 1.4, { label: 90 });
      stift.line(bogenPts(.05 * k * len, topY - .13 * k * len, .05 * k * len, .03 * k * len, -.5, 2.6, 6), 1.3, { label: 91 });
      stift.line(bogenPts(-.05 * k * len, topY - .13 * k * len, .05 * k * len, .03 * k * len, .5, 3.6, 6), 1.3, { label: 92 });
      break;
    }
    case 'bolt': {
      const b = .08 * k * len;
      stift.line([[0, topY - .02 * k], [b * .8, topY - b], [b * .2, topY - b * 1.1], [b, topY - b * 2.2], [0, topY - b * 1.2], [b * .55, topY - b * 1.1]], 1.3, { label: 94 });
      break;
    }
    case 'flower': {
      stift.line([[0, topY], [0, topY - .08 * k * len]], 1.3, { label: 95 });
      for (let i = 0; i < 5; i++) {
        const a = i / 5 * TAU2 - Math.PI / 2;
        stift.line(kreisPts(Math.cos(a) * .05 * k * len, topY - .1 * k * len + Math.sin(a) * .05 * k * len, .04 * k * len, .04 * k * len, 8), 1.1, { closed: true, label: 96 + i, alpha: .7 });
      }
      stift.dot(0, topY - .1 * k * len, .02 * k, .8, 97);
      break;
    }
    case 'floppy': {
      // 垂耳：从头顶两侧垂下的长瓣——根宽梢圆、下垂带弧度、一道内耳细线
      for (const sd of [-1, 1]) {
        const L = R * 1.15 * len;
        const fettOhr = .55 + .45 * len;   // 长耳必须更宽，不然是挂面
        const bx = sd * RX * .62, by = topY + R * .12;
        const spine = chaikin2(chaikin2([
          [bx - sd * R * .05, by],
          [bx + sd * R * .26, by + L * .2],
          [bx + sd * R * .3, by + L * .68],
          [bx + sd * R * .2, by + L],
        ]));
        const ohr = tapered(spine, R * .3 * fettOhr, R * .17 * fettOhr);
        if (stift.istWash) stift.tone(ohr, { label: 99 + sd, k });
        stift.line(ohr, 1.5, { closed: true, label: 98 + sd });
        // 内耳细线：同一条下垂曲线，短一截
        const innen = chaikin2(chaikin2([
          [bx + sd * R * .03, by + R * .06],
          [bx + sd * R * .22, by + L * .3],
          [bx + sd * R * .18, by + L * .74],
        ]));
        stift.line(tapered(innen, R * .09 * fettOhr, R * .05 * fettOhr), 1, { closed: true, label: 97 + sd, alpha: .45 });
      }
      break;
    }
    case 'bear':
      for (const s of [-1, 1]) {
        const x = s * RX * .58;
        stift.line(bogenPts(x, topY + R * .12, R * .26, R * .3, Math.PI, TAU2, 8), 1.5, { label: 100 + s });
        stift.line(bogenPts(x, topY + R * .14, R * .12, R * .14, Math.PI, TAU2, 6), 1.1, { label: 102 + s, alpha: .55 });
      }
      break;
    case 'cat':
      for (const s of [-1, 1]) {
        const x0 = s * RX * .38, x1 = s * RX * .84;
        const poly = [[x0, topY + R * .12], [s * RX * .64, topY - R * .5 * len], [x1, topY + R * .18]];
        if (stift.istWash) stift.tone(poly, { label: 105 + s, k });
        stift.line(poly, 1.5, { closed: true, label: 104 + s });
        // 内耳线：小一号同形
        stift.line([[x0 + s * R * .1, topY + R * .1], [s * RX * .64, topY - R * .32 * len], [x1 - s * R * .1, topY + R * .14]], 1, { label: 103 + s, alpha: .5 });
      }
      break;
    case 'bunny':
      for (const s of [-1, 1]) {
        // 长椭圆耳：允许一竖一垂（垂的那只向外倒）。
        // 竖耳的弧角要越过头顶（端点 y > topY），耳根扎进头轮廓里才不悬空
        const haengt = rec.crest.ohrHaengt === s;
        const x = s * RX * .34;
        if (haengt) {
          const spine = chaikin2([
            [x, topY + R * .05],
            [x + s * R * .3, topY - R * .3],
            [x + s * R * .38, topY + R * .35],
          ]);
          stift.line(tapered(spine, R * .16, R * .09), 1.5, { closed: true, label: 106 + s });
        } else {
          stift.line(bogenPts(x, topY - R * .48 * len, R * .18, R * .62 * len, Math.PI * .68, Math.PI * 2.32, 12), 1.5, { label: 106 + s });
          stift.line(bogenPts(x, topY - R * .42 * len, R * .08, R * .5 * len, Math.PI * .72, Math.PI * 2.28, 9), 1, { label: 108 + s, alpha: .5 });
        }
      }
      break;
    case 'horns':
      for (const s of [-1, 1]) {
        stift.line([[s * RX * .52, topY + R * .1], [s * RX * .78, topY - R * .3 * len], [s * RX * .56, topY - R * .45 * len]], 1.6, { label: 110 + s });
      }
      break;
  }
}

/* 光环：悬浮在头顶上方的椭圆环——画在发型之后，发包不再盖住环的下缘 */
function zeichneHalo(stift, rec, k, kopf) {
  let topY = 1e9;
  for (const p of kopf) topY = Math.min(topY, p[1]);
  const R = .44 * rec.skull.s * k;
  stift.line(kreisPts(0, topY - .12 * k * rec.crest.len, R * .45, R * .45 * .3, 18, .03, rec.seed + 5), 1.5, { closed: true, label: 93 });
}

/* 发型：秃/bob/乱/刺/碗/卷/板寸/爆炸/双辫/长/丸子/冲天/莫西干/翘毛 */
function zeichneHair(stift, rec, k, kopf) {
  const h = rec.hair.style;
  if (h === 'bald') {
    // 秃：两三根倔强的毛
    const r = _mb(_h2(rec.seed, 21));
    for (let i = 0; i < 3; i++) {
      let topY = 1e9, topX = 0;
      for (const p of kopf) if (p[1] < topY) { topY = p[1]; topX = p[0]; }
      const dx = (r() - .5) * .2 * k;
      stift.line([[topX + dx, topY + .02 * k], [topX + dx * 1.6 + (r() - .5) * .04 * k, topY - .07 * k]], 1.2, { label: 120 + i, alpha: .6 });
    }
    return;
  }
  const s = rec.skull;
  const R = .44 * s.s * k;
  const cy = -.95 * k;
  switch (h) {
    case 'bob': case 'bowl': case 'long': case 'pigtails': case 'sidepony': case 'buns': case 'topknot': case 'cowlick': {
      // 发盖：从一侧颞部过头顶到另一侧，下缘是眼睛上方的一道波浪线
      const a0 = Math.PI * (h === 'bowl' ? 1.12 : .95), a1 = Math.PI * (h === 'bowl' ? 1.88 : 2.05);
      const oben = bogenPts(0, cy, R * 1.04 * s.wf, R * 1.05, a0, a1, 18);
      const yCut = cy - R * (h === 'bowl' ? .45 : .25);
      const [lx] = oben[0], [rx2] = oben[oben.length - 1];
      const unten = [];
      for (let i = 10; i >= 0; i--) {
        const t = i / 10;
        unten.push([rx2 * t + lx * (1 - t), yCut + Math.sin(i * 1.7) * .015 * k]);
      }
      const poly = oben.concat(unten);
      if (stift.istWash) stift.tone(poly, { label: 121, k });   // 水彩/马克笔：发盖上色
      stift.line(poly, 1.5, { closed: true, label: 122 });
      if (h === 'long') {
        for (const sd of [-1, 1]) {
          stift.line([[sd * R * .9, yCut], [sd * R * 1.02, cy + R * 1.1], [sd * R * .8, cy + R * 1.35]], 1.5, { label: 123 + sd });
        }
      }
      if (h === 'pigtails') {
        for (const sd of [-1, 1]) {
          const bx = sd * R * 1.05, by = cy - R * .1;
          stift.line(kreisPts(bx, by, R * .22, R * .3, 12, .1, rec.seed + sd), 1.5, { closed: true, label: 124 + sd });
          stift.line([[bx - sd * R * .1, by - R * .2], [bx + sd * R * .12, by + R * .25]], 1, { label: 125 + sd, alpha: .5 });
        }
      }
      if (h === 'sidepony') {
        // 侧马尾：只扎 sd 一侧的辫球（连缎带短线一起搬），另一侧发盖边补三根鬓角
        const sd = _h2(rec.seed, 27) % 2 ? 1 : -1;
        const bx = sd * R * 1.05, by = cy - R * .1;
        stift.line(kreisPts(bx, by, R * .22, R * .3, 12, .1, rec.seed + sd), 1.5, { closed: true, label: 124 + sd });
        stift.line([[bx - sd * R * .1, by - R * .2], [bx + sd * R * .12, by + R * .25]], 1, { label: 125 + sd, alpha: .5 });
        const r = _mb(_h2(rec.seed, 29));
        for (let i = 0; i < 3; i++) {
          const sx = -sd * R * (.82 + r() * .1);
          stift.line([[sx, yCut + .02 * k], [sx - sd * .02 * k, yCut - .06 * k - r() * .05 * k]], 1, { label: 115 + i, alpha: .6 });
        }
      }
      if (h === 'buns' || h === 'topknot') {
        const stellen = h === 'buns' ? [-1, 1] : [0];
        for (const sd of stellen) {
          const bx = sd * R * .55, by = cy - R * 1.05;
          stift.line(kreisPts(bx, by, R * .18, R * .16, 12, .08, rec.seed + sd), 1.5, { closed: true, label: 126 + sd });
        }
      }
      if (h === 'cowlick') {
        const pts = [];
        for (let i = 0; i <= 10; i++) {
          const t = i / 10, a = t * TAU2 * 1.3;
          pts.push([R * .1 + Math.cos(a) * R * .14 * t, cy - R * (1.02 + .25 * t)]);
        }
        stift.line(pts, 1.3, { label: 128 });
      }
      break;
    }
    case 'messy': {
      const r = _mb(_h2(rec.seed, 23));
      for (let i = 0; i < 8; i++) {
        const a = Math.PI * (1.1 + i * .11);
        const x0 = Math.cos(a) * R * 1.0 * s.wf, y0 = cy + Math.sin(a) * R * 1.02;
        const x1 = Math.cos(a + .06) * R * 1.0 * s.wf, y1 = cy + Math.sin(a + .06) * R * 1.02;
        const xm = (x0 + x1) / 2 + (r() - .5) * .06 * k, ym = Math.min(y0, y1) - (.05 + r() * .09) * k;
        stift.line([[x0, y0], [xm, ym], [x1, y1]], 1.5, { label: 130 + i });
      }
      break;
    }
    case 'spiky': case 'mohawk': {
      const n = h === 'mohawk' ? 5 : 7;
      const breit = h === 'mohawk' ? .5 : 1.4;
      for (let i = 0; i < n; i++) {
        const t = (i + .5) / n - .5;
        const a = -Math.PI / 2 + t * breit;
        const x0 = Math.cos(a - .1) * R * .95 * s.wf, y0 = cy + Math.sin(a - .1) * R * .98;
        const x1 = Math.cos(a + .1) * R * .95 * s.wf, y1 = cy + Math.sin(a + .1) * R * .98;
        const xs = Math.cos(a) * R * (1.25 + (i % 2) * .15) * s.wf, ys = cy + Math.sin(a) * R * (1.3 + (i % 2) * .15);
        stift.line([[x0, y0], [xs, ys], [x1, y1]], 1.5, { label: 132 + i });
      }
      break;
    }
    case 'curly': {
      for (let i = 0; i < 7; i++) {
        const a = Math.PI * (1.06 + i * .15);
        const x = Math.cos(a) * R * .95 * s.wf, y = cy + Math.sin(a) * R * .95;
        stift.line(kreisPts(x, y, R * .16, R * .15, 10, .06, rec.seed + i), 1.4, { closed: true, label: 134 + i });
      }
      break;
    }
    case 'buzz': {
      const r = _mb(_h2(rec.seed, 25));
      for (let i = 0; i < 26; i++) {
        const a = Math.PI * (1.02 + r() * .96);
        const x = Math.cos(a) * R * .97 * s.wf, y = cy + Math.sin(a) * R * .99;
        stift.line([[x, y], [x + Math.cos(a) * .04 * k, y + Math.sin(a) * .04 * k]], 1.1, { label: 136 + i, alpha: .7 });
      }
      break;
    }
    case 'afro': {
      const pts = [];
      for (let i = 0; i < 16; i++) {
        const a = Math.PI + (i / 15) * Math.PI;
        const f = 1.15 + Math.sin(i * 2.3) * .12;
        pts.push([Math.cos(a) * R * 1.05 * f * s.wf, cy + Math.sin(a) * R * 1.05 * f]);
      }
      stift.line(pts, 1.5, { label: 138 });
      stift.line([[-R * .9, cy - R * .2], [0, cy - R * .05], [R * .9, cy - R * .2]], 1.3, { label: 139, alpha: .7 });
      break;
    }
  }
}

/* 尾巴：摇/卷/绒球 */
function zeichneSchwanz(stift, rec, k, wag) {
  const t = rec.tail.style;
  if (t === 'none') return;
  // 根收进躯干（.3→.2）+ 款式感知下沉：curl 腰际生根下沉 .08k（cat/alp 的病）、puff 只敢 .06k
  // （再深 rabbit 肚底线 -.133k 会被绒球探头）——wag 不动：钩形今天就从臀底掏出、无病可治，
  // 且其可见弧顶（a=.5π 处 y≈-.08k，非端点）全移 .08k 后叠 bob 会扎进地面记号带
  const bx = .2 * k, by = (-.32 + (t === 'wag' ? 0 : t === 'puff' ? .06 : .08)) * k;
  if (t === 'wag') {
    // 摇尾：髋后向上收的小钩。上界 1.5π 时梢端会穿过脸颊直糊狗鼻——
    // 收到 .75π，梢藏进身体后侧，摆动全程低于一切吻瓣
    const pts = bogenPts(0, 0, .24 * k, .3 * k, Math.PI * .35, Math.PI * .75, 9)
      .map((p) => {
        const a = wag * .18;
        return [bx + p[0] * Math.cos(a) - p[1] * Math.sin(a), by - .06 * k + p[0] * Math.sin(a) + p[1] * Math.cos(a)];
      });
    stift.line(pts, 1.5, { label: 140 });
    stift.dot(pts[pts.length - 1][0], pts[pts.length - 1][1], .035 * k, .6, 141);
  } else if (t === 'curl') {
    const pts = [];
    for (let i = 0; i <= 14; i++) {
      const tt = i / 14, a = tt * TAU2 * 1.6;
      pts.push([bx + Math.cos(a) * .13 * k * tt, by + Math.sin(a) * .13 * k * tt]);   // 根就在 bx：再加 .08k 会越过躯干半宽 .26k 悬空
    }
    stift.line(pts, 1.4, { label: 142 });
  } else {
    stift.line(kreisPts(bx + .1 * k, by, .1 * k, .1 * k, 10, .18, rec.seed + 3), 1.4, { closed: true, label: 143 });
  }
}

/* 围巾：脖处两道平行弧 + 一侧垂尾飘带。画在躯干后、头前——弧中段从下巴两侧露出。
 * 弧宽跟随躯干幅面（rx=brx×.7）：固定 .21k 是旧 round 幅面的肩宽——bean 窄肩上两端悬空、
 * 熊·梨宽胸上整个埋进身体读成两道胸前短线 */
function zeichneSchal(stift, rec, k, brx, flach) {   // flach：贴纸微型只画单弧单尾（两道弧间距 .035k 在 kK≈20px 下 0.7px，小于线宽糊成粗带）
  const rx = (brx ?? .26) * .7 * k;
  const b1 = bogenPts(0, -.52 * k, rx, .05 * k, Math.PI * .1, Math.PI * .9, 8);
  const b2 = flach ? null : bogenPts(0, -.485 * k, rx, .05 * k, Math.PI * .12, Math.PI * .88, 8);
  if (stift.istWash) stift.tone(flach ? b1 : b1.concat([...b2].reverse()), { label: 180, k });   // 水彩/马克：带子给淡彩细节
  stift.line(b1, 1.5, { label: 181 });
  if (!flach) stift.line(b2, 1.4, { label: 182, alpha: .85 });
  // 垂尾：从第二条弧的一端向躯干中部垂下的双飘线（x 随幅面同调，窄肩不出轮廓）
  const sd = _h2(rec.seed, 29) % 2 ? 1 : -1;
  const f = (brx ?? .26) / .26;
  for (let i = 0; i < (flach ? 1 : 2); i++) {
    stift.line([
      [sd * (.17 + i * .035) * f * k, -.47 * k],
      [sd * (.13 + i * .05) * f * k, -.3 * k],
      [sd * (.1 + i * .06) * f * k, -.24 * k - i * .02 * k],
    ], 1.3, { label: 183 + i, alpha: .9 });
  }
}

/* 墨块斑点：单独拆出来，画在五官之前 —— 墨可以糊在头发和身上，但不能盖住眼睛嘴 */
function zeichneFlecken(stift, rec, k) {
  if (!rec.extras.spots) return;
  const cy = -.95 * k;
  const R = .44 * rec.skull.s * k;
  const RX = R * rec.skull.wf * (rec.skull.shape === 'wide' ? 1.14 : 1);
  const r = _mb(_h2(rec.seed, 41));
  const n = 2 + Math.floor(r() * 3);
  const ex = .44 * rec.skull.wf * rec.skull.s * .44 * rec.eyes.sx * k;
  const stellen = [
    () => [(r() < .5 ? 1 : -1) * ex * (1.35 + r() * .35), cy - R * (.25 + r() * .25)],   // 眉骨外侧（不压眼睛）
    () => {   // 耳侧：按头颅椭圆边界内收，窄头的墨斑不飘出轮廓
      const hf = .5 + r() * .4;
      const hb = RX * Math.sqrt(Math.max(.08, 1 - hf * hf * .85));
      return [(r() < .5 ? 1 : -1) * hb * (.6 + r() * .3), cy - R * hf];
    },
    () => [(r() - .5) * R * .5, -.3 * k + (r() - .5) * .16 * k],                             // 身上
    () => [(r() - .5) * RX * .9, cy + (r() - .5) * R * .8],
  ];
  for (let i = 0; i < n; i++) {
    const [sx, sy] = stellen[i % stellen.length]();
    const fleck = kreisPts(sx, sy, (.07 + r() * .07) * k, (.05 + r() * .06) * k, 10, .28, rec.seed + i * 13);
    stift.tone(fleck, { dunkel: true, label: 150 + i, k });
    stift.line(fleck, 1, { closed: true, label: 151 + i, alpha: .5 });
  }
}

/* 附加：雀斑/胡须/眼镜/泪 */
function zeichneExtras(stift, rec, k, kopf, face = 'ruhig', qt = 0) {
  const x = rec.extras;
  const cy = -.95 * k;
  const R = .44 * rec.skull.s * k;
  // 泪滴形原语（尖朝上圆肚朝下）：哭的眼下泪与怕的太阳穴汗共用
  const tropfen = (tx2, ty, g, label, alpha) => {
    stift.line([[tx2, ty + g], [tx2 - g * .4, ty + g * .35], [tx2, ty], [tx2 + g * .4, ty + g * .35]], 1.1, { closed: true, label, alpha });
  };
  if (x.freckles) {
    for (const s of [-1, 1]) {
      const r = _mb(_h2(rec.seed, 43 + s));
      for (let i = 0; i < 3; i++) {
        // 垂耳狗雀斑 x 钳制：耳翼内缘≈R(.62wf-.02…+.06)，窄脸(wf≲.95)时外缘 1-2 颗曾骑上耳瓣
        // 读作「耳朵长雀斑」；钳到 R(.62wf-.04) 距最肥耳内缘尚余≈1 点径（胡须外推同款手法）。
        // wide/其余物种钳值不 binding，逐字节不变
        const fx = Math.min(R * .5 + (r() - .5) * .08 * k,
          rec.crest.style === 'floppy' ? R * (rec.skull.wf * .62 - .04) : 1e9);
        stift.dot(s * fx, cy + .14 * k + (r() - .5) * .05 * k, .012 * k, .5, 152 + i + s);
      }
    }
  }
  if (x.whiskers) {
    // 胡须从颊上向外伸：起点按吻瓣实际半宽外推，宽吻的狗不会从吻里长出胡须
    const my = cy + .28 * k;
    const schnauzeRx = rec.skull.muzzle * k * .5 * (rec.skull.fett ?? 1);
    let x0 = Math.max(R * .55, schnauzeRx + .06 * k);
    // 狗垂耳×胡须撞位：垂耳瓣（zeichneCrest floppy：外沿≈R*(.62wf+.30)+半宽 .11~.14R）盖过胡须带 y∈[-.74,-.60]k，
    // 短吻长耳档三根胡须 55-58% 横贯耳瓣读作「从耳朵里长出胡须」——floppy（仅狗 cast）把根外推到耳瓣外沿外；
    // 调 floppy 几何时此式要跟着动（两处几何互相锚定）。猫/兔/熊不受影响
    if (rec.crest.style === 'floppy') x0 = Math.max(x0, R * (rec.skull.wf * .62 + .44));
    const kipp = face === 'froh' ? -.015 * k : face === 'boese' ? .015 * k : 0;   // 胡须倾角挂表情：喜上挑/怒下压/其余平（y 向下为正）
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        // 怕时胡须逐根高频微颤（炸毛）：qt 已 12fps 量化，qt*21≈3.3Hz 欠采样自带顿挫，
        // 逐根错相 i*2.1、左右侧再错 1.3，幅度下限 .5px 保贴纸小尺寸也肉眼可见
        const zit = face === 'angst' ? Math.sin(qt * 21 + i * 2.1 + (s > 0 ? 0 : 1.3)) * Math.max(.5, .004 * k) : 0;
        stift.line([[s * x0, my + (i - 1) * .03 * k], [s * (x0 + R * .5), my + (i - 1) * .07 * k + kipp + zit]], 1, { label: 155 + i + s * 10, alpha: .6 });
      }
    }
  }
  if (x.glasses) {
    const ey = -.98 * k;
    const ex = .44 * rec.skull.wf * rec.skull.s * .44 * rec.eyes.sx * k;
    const RX = .44 * rec.skull.wf * rec.skull.s * k * (rec.skull.shape === 'wide' ? 1.14 : 1);
    // 镜片随两眼间距收放：窄脸不至于两片镜子叠在鼻梁上，镜桥保底长度
    const lr = Math.min(.15 * k, Math.max(.085 * k, ex * .92));
    for (const s of [-1, 1]) {
      stift.line(kreisPts(s * ex, ey, lr, lr, 16, .03, rec.seed + s), 1.3, { closed: true, label: 158 + s });
    }
    const br = Math.max(.028 * k, ex - lr);
    stift.line([[-br, ey], [br, ey]], 1.2, { label: 160 });
    for (const s of [-1, 1]) {
      stift.line([[s * (ex + lr), ey - .01 * k], [s * RX * .97, ey - .06 * k]], 1.1, { label: 161 + s, alpha: .65 });
    }
  }
  if (x.tears || face === 'weint') {
    // 泪滴：哭表情必掉，且更大、可能两行。吻部物种 x 外移到吻宽外——长吻狗的吻瓣上轮廓
    // 会切进 R*.45 处的泪滴（吻半宽最大 .32k > .45R≈.2k）
    const tx = rec.skull.muzzle > 0 ? R * .8 : R * .45;
    const ey = -.98 * k;
    tropfen(tx, ey + .12 * k, .07 * k, 163, .75);
    if (face === 'weint') tropfen(-tx, ey + .14 * k, .09 * k, 164, .8);
  }
  // 怕出一滴太阳穴汗：复用泪滴形，钉在颅缘内（kopfPoly 抖 ±3%，.92 不出界）、
  // 眼上外角——与眼下的泪不同位不撞车；随笔沸腾微颤是白送的
  if (face === 'angst') {
    const RX = .44 * rec.skull.wf * rec.skull.s * k * (rec.skull.shape === 'wide' ? 1.14 : 1);
    tropfen(RX * .92, -1.1 * k, .055 * k, 165, .7);
  }
}

/* 地面两笔：脚下一长一短的速写弧 + 一根补笔，报纸插图的接地记号。
 * 站着时垫在脚掌旁，起跳后留在原地——人离地、记号钉地，重量感就有了 */
function zeichneBoden(stift, k, anim) {
  if (anim.flach) return;   // 贴纸条 kK≈20-25px 太挤，不画
  // 跳起时记号收窄变淡（人离地，地上的笔触跟着轻掉——crowd 影子 schrumpf 同款语义）
  const sc = 1 - Math.min(1, Math.max(0, -(anim.hop ?? 0) / k)) * .45;
  for (const s of [-1, 1]) {
    stift.line([[s * .08 * k * sc, .014 * k], [s * .2 * k * sc, .004 * k], [s * .27 * k * sc, .016 * k]], 1.1, { label: 177 + s, alpha: .4 * sc });
    stift.line([[s * .11 * k * sc, .032 * k], [s * .16 * k * sc, .026 * k]], .9, { label: 178 + s, alpha: .3 * sc });
  }
}

/* ================= 整只绘制 =================
 * (X, footY) 是脚底位置，k = 像素/单位。anim = { blink, hop(px, 负值向上), tipp(0..1 踮脚量) }
 */

function drawDoodle(ctx, rec, X, footY, k, t, anim = {}) {
  const tick = Math.floor(t * 8);
  const qt = Math.floor(t * 12) / 12;
  const stift = bleiStift(ctx, _h2(rec.seed, tick), rec.media, rec.farbe);
  stift.flach(!!anim.flach);   // 微型尺寸（贴纸照片）走扁平上色，排线不糊不费
  // 表情：平静（配方原样）/ 笑 / 怒 / 怕 / 哭 / 睡 —— 眼嘴换画法、怒怕加眉（上移：bob 要按睡态调制）
  const face = anim.face ?? 'ruhig';
  // 睡觉呼吸弧：入睡帧锚定相位（变速不跳变）、幅度 .8s 缓入；醒来清锚回原式（≤3px 落回被同帧换脸盖住）
  const wachW = qt * 2.2 * rec.anim.tempo + rec.anim.phase;
  let bobW = wachW, bobAmp = 1;
  if (face === 'schlaeft' && !anim.flach) {
    if (rec.anim.schlafQt === undefined) { rec.anim.schlafQt = qt; rec.anim.schlafW = wachW; }
    const sba = schlafBobArg(rec, qt);
    bobW = sba.w; bobAmp = sba.amp;
  } else if (!anim.flach && rec.anim.schlafQt !== undefined) {
    delete rec.anim.schlafQt; delete rec.anim.schlafW;
  }
  const bob = Math.sin(bobW) * .018 * bobAmp * k;
  const wag = Math.sin(qt * 5 + rec.anim.phase);
  const kopf = kopfPoly(rec, k);

  ctx.save();
  ctx.translate(X, footY);
  zeichneBoden(stift, k, anim);   // 地面速写：跟脚点不跟跳——起跳时记号留在原地
  ctx.translate(0, bob + (anim.hop ?? 0) - (anim.tipp ?? 0) * .10 * k);   // 垫脚：整人抬 .10k（负 y 向上，同 hop 约定）

  // 尾巴在身体后面
  zeichneSchwanz(stift, rec, k, wag);

  // 躯干幅面按 torso.shape 接线（此前掷了没人消费——熊永不圆身/梨永不梨；根因是
  // 配方误用等权 pick，值一直是 ['bean',40] 数组，现改 wpick 返回名字）。
  // round 分支取现状原值（30% 种子逐笔不变）；顶缘恒钉 −.54k（领口与下巴的纸白缝）
  const TS = rec.torso.shape;
  let brx = .26, bry = .21;
  if (TS === 'bean') { brx = .225; bry = .228; }   // 瘦长：肩窄、躯干略长
  if (TS === 'pear') { brx = .265; bry = .222; }   // 梨形：肩同宽，下半再外扩
  const masse = { bear: 1.1, rabbit: .94 }[rec.art] ?? 1;   // 物种体型：熊壮、兔细
  brx *= masse; bry *= Math.sqrt(masse);
  const gliedW = 1.4 * (.8 + .2 * brx / .26);   // 肢宽随幅面：bean≈1.29 / round 1.4 / pear≈1.43（腿在前面消费，声明得在此）

  // 腿与脚：细棍（肢宽与手臂同调幅面）。tipp 踮脚：踝伸长 .035k 绷小腿、趾补偿 .10k 钉回地面记号（脚掌≈47°，app.js 踝补偿的单次施加版）
  const tipp = anim.tipp ?? 0;
  for (const s of [-1, 1]) {
    stift.line([[s * .1 * k, -.12 * k], [s * .13 * k, -.01 * k + tipp * .035 * k]], gliedW, { label: 170 + s });
    stift.line([[s * .13 * k - (s > 0 ? .01 * k : -.01 * k), -.01 * k + tipp * .035 * k], [s * .19 * k, -.01 * k + tipp * .10 * k]], gliedW, { label: 172 + s });
  }
  // 身体（顶缘钉 −.54k）
  const kCy = -.54 * k + bry * k;
  const koerper = kreisPts(0, kCy, brx * k, bry * k, 18, .05, rec.seed + 11);
  if (TS === 'pear') for (const p of koerper) if (p[1] > kCy) p[0] *= 1.16;   // 下半外扩成梨
  stift.haut(koerper, torsoDark(rec), { k, winkel: -.55 });   // 身体排线与头错开角度，交叉出铜版画味
  stift.line(koerper, 1.5, { closed: true, label: 13 });
  if (rec.extras.scarf) zeichneSchal(stift, rec, k, brx, !!anim.flach);
  // 手臂：细棍下垂（根扎躯干轮廓内：.88×brx 幅面联动，bean 窄肩也内切）
  const armX = brx * .88 * k;
  for (const s of [-1, 1]) {
    stift.line([[s * armX, -.36 * k], [s * .36 * k, -.18 * k]], gliedW, { label: 174 + s });
    stift.dot(s * .36 * k, -.17 * k, .028 * (.8 + .2 * brx / .26) * k, .7, 175 + s);
  }

  // 头
  stift.haut(kopf, rec.skull.dark, { k });
  stift.line(kopf, 1.6, { closed: true, label: 15, jitter: .6 });

  // 头顶与发型：芽/闪电/花的根扎在头皮，发包可以压过根部（像从发里长出来）
  zeichneCrest(stift, rec, k, kopf);
  zeichneHair(stift, rec, k, kopf);
  // 光环画在发型之后：悬浮物不吃层序，topknot/afro 不再盖住环的下缘
  if (rec.crest.style === 'halo') zeichneHalo(stift, rec, k, kopf);
  // 墨块斑点：在五官之前落墨（可以糊在头发身上，不盖眼睛）
  zeichneFlecken(stift, rec, k);

  // 脸：按表情换眼/眉/嘴（blick = 视线偏移，瞳孔小幅瞟动）
  zeichneBrauen(stift, rec, k, face);
  zeichneAugen(stift, rec, k, anim.blink || face === 'weint' || face === 'schlaeft', face, anim.blick);
  if (rec.skull.muzzle > 0) {
    zeichneMuzzle(stift, rec, k, face);
  } else {
    zeichneNase(stift, rec, k);
    zeichneMund(stift, rec, k, face);
  }
  zeichneExtras(stift, rec, k, kopf, face, qt);
  if (face === 'schlaeft' && !anim.flach) zeichneZzz(stift, rec, k, qt);   // 贴纸不飘 z：照片是静物（zeichneBoden 同款 flach 守卫；不动睡眠锚逻辑）

  ctx.restore();
}

/* ================= 牌型维度 ================= */

const ART_NAME = { human: '人', dog: '狗', cat: '猫', rabbit: '兔', bear: '熊', alp: '魇' };

function doodleDims(rec) {
  const c = rec.crest.style;
  return {
    art: ART_NAME[rec.art] ?? rec.art,
    kopf: ['floppy', 'bear', 'cat', 'bunny'].includes(c) ? '耳'
      : c === 'horns' ? '角'
      : c === 'halo' ? '光环' : '无',
    brille: rec.extras.glasses ? '有镜' : '无镜',
    frisur: rec.hair.style === 'bald' ? '秃'
      : ['pigtails', 'long', 'sidepony'].includes(rec.hair.style) ? '长'
      : ['buns', 'topknot'].includes(rec.hair.style) ? '髻'
      : ['afro', 'curly', 'messy'].includes(rec.hair.style) ? '卷' : '短',
  };
}
