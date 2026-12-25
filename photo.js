/* 班级合影小游戏 —— 涂鸦小孩版
 * 规则：两条架子上站 10 个孩子，点选 5 个拍合影，
 * 按他们共享最多的特征凑牌型计分；拍完入选的离开、补新面孔。
 * 角色由 doodle.js 生成（doodleRecipe/drawDoodle/doodleDims）；
 * 纸面/纸纹由 app.js 的 foto 模式提供（papier/makeStift/makePalette/pointer 等）。
 */
'use strict';

/* ================= 牌型 ================= */
/* 判定维度：物种 / 头顶 / 眼镜 / 发型大类（doodle.js 的 doodleDims）。
 * 每个维度把 5 个取值按重复度归类，取牌面最好的维度计分。 */

function kindZuege(kind) {
  return doodleDims(kind.rec);
}

// 一个维度 5 个取值 → [牌型名, 基础分, 倍率, 共享值说明]
function musterAusZaehl(zaehl) {
  // 道具 +1 会把满窝数到 6（收全 6 家后可重复，最多 +2 到 7）：入口先封顶 5，
  // 别让「一整窝+玩偶/眼镜盒」跌回彩虹班；正常 5 人计数本就 ≤5，封顶只影响道具加成
  const eintraege = Object.entries(zaehl).map(([v, n]) => [v, Math.min(5, n)]).sort((a, b) => b[1] - a[1]);
  const c = eintraege.map((e) => e[1]);
  if (c[0] === 5) return ['一整窝', 160, 8, `全是${eintraege[0][0]}`];
  if (c[0] === 4) return ['四条', 110, 5, `四个${eintraege[0][0]}`];
  if (c[0] === 3 && c[1] === 2) return ['满堂红', 80, 4, `三${eintraege[0][0]}两${eintraege[1][0]}`];
  if (c[0] === 3) return ['三条', 50, 3, `三个${eintraege[0][0]}`];
  if (c[0] === 2 && c[1] === 2) return ['两对', 35, 2, `${eintraege[0][0]}+${eintraege[1][0]}`];
  if (c[0] === 2) return ['一对', 20, 1, `两个${eintraege[0][0]}`];
  return ['彩虹班', 60, 3, ''];   // 5 人全不同
}

/* ================= 道具 =================
 * 物件 = 种子化参数包 + 一幅铅笔小画 + 一条计分效果（数值即画法：
 * 灯笼光圈多大就加多少分、喇叭口多大就喊多响、玩偶画的是什么动物就补什么物种）。
 * 效果在 besteHand 计分管线里按顺序应用。
 */

const REQUISITEN = {
  denglong: {
    name: '灯笼',
    roll: (r) => ({ r: r.range(.8, 1.6) }),
    desc: (p) => `基础分 +${Math.round(p.r * 20)}`,
    draw(st, x, y, s, p) {
      const rw = s * .3 * Math.sqrt(p.r), rh = s * .36 * Math.sqrt(p.r);
      st.line(kreisPts(x, y, s * .5 * p.r, s * .5 * p.r, 20, .03, 8), 1, { closed: true, label: 4, alpha: .3 });
      st.line(kreisPts(x, y, rw, rh, 16, .05, 7), 1.5, { closed: true, label: 1 });
      st.line([[x - rw * .55, y - rh], [x + rw * .55, y - rh]], 1.4, { label: 2 });
      st.line([[x - rw * .45, y + rh], [x + rw * .45, y + rh]], 1.4, { label: 3 });
      st.line([[x, y - rh - s * .05], [x, y - rh - s * .12]], 1.2, { label: 5 });
    },
    basis: (p) => Math.round(p.r * 20),
    note: (p) => `+灯笼${Math.round(p.r * 20)}`,
  },
  laba: {
    name: '喇叭',
    roll: (r) => ({ winkel: r.range(.5, 1.1) }),
    desc: () => '倍率 ≥3 时 +1',
    draw(st, x, y, s, p) {
      const a = p.winkel;
      st.line([[x - s * .3, y - s * .1], [x + s * .28, y - s * .1 - a * s * .22], [x + s * .28, y + s * .1 + a * s * .22], [x - s * .3, y + s * .1]], 1.5, { closed: true, label: 1 });
      st.line(kreisPts(x + s * .28, y, s * .07, a * s * .22, 12, .05, 3), 1.3, { closed: true, label: 2 });
      st.line([[x - s * .34, y - s * .06], [x - s * .3, y], [x - s * .34, y + s * .06]], 1.2, { label: 4 });
    },
    note: () => '喇叭×+1',
  },
  wanou: {
    name: '玩偶',
    roll: (r) => ({ art: r.pick(['dog', 'cat', 'rabbit', 'bear']) }),
    desc: (p) => `物种计数：${ART_NAME[p.art]} +1`,
    draw(st, x, y, s, p) {
      // 小动物头 + 身体，耳朵随物种（画的是什么动物就补什么）
      st.line(kreisPts(x, y - s * .12, s * .2, s * .18, 14, .05, 5), 1.4, { closed: true, label: 1 });
      if (p.art === 'cat') {
        for (const sd of [-1, 1]) st.line([[x + sd * s * .08, y - s * .27], [x + sd * s * .14, y - s * .4], [x + sd * s * .19, y - s * .26]], 1.3, { closed: true, label: 2 + sd });
      } else if (p.art === 'dog') {
        // 耳弧两端要落回头缘：原 ±.19s/±.8rad 时弧内缘 |x|≈.246s vs 头侧缘 .19-.20s，缝 ~.05s 读作脱落的括号——内收 + 放宽扫角补上
        for (const sd of [-1, 1]) st.line(bogenPts(x + sd * s * .155, y - s * .05, s * .08, s * .16, sd > 0 ? -1.05 : Math.PI + -1.05, sd > 0 ? 1.05 : Math.PI + 1.05, 6), 1.3, { label: 4 + sd });
      } else if (p.art === 'rabbit') {
        for (const sd of [-1, 1]) st.line(bogenPts(x + sd * s * .08, y - s * .42, s * .05, s * .16, Math.PI * .9, Math.PI * 2.1, 6), 1.3, { label: 6 + sd });
      } else {
        for (const sd of [-1, 1]) st.line(bogenPts(x + sd * s * .13, y - s * .27, s * .07, s * .08, Math.PI, TAU2, 6), 1.3, { label: 8 + sd });
      }
      st.dot(x - s * .06, y - s * .13, s * .018, .8, 10);
      st.dot(x + s * .06, y - s * .13, s * .018, .8, 11);
      st.line([[x - s * .04, y - s * .06], [x + s * .04, y - s * .05]], 1.1, { label: 12 });
      st.line(kreisPts(x, y + s * .2, s * .13, s * .11, 12, .05, 6), 1.3, { closed: true, label: 13 });
    },
    extraCount: (p) => ({ dim: 'art', value: ART_NAME[p.art], n: 1, note: `玩偶+1${ART_NAME[p.art]}` }),
  },
  yanjing: {
    name: '眼镜盒',
    roll: () => ({}),
    desc: () => '眼镜共享计数 +1',
    draw(st, x, y, s, p) {
      st.line([[x - s * .32, y - s * .1], [x + s * .32, y - s * .1], [x + s * .36, y + s * .12], [x - s * .36, y + s * .12]], 1.5, { closed: true, label: 1 });
      for (const sd of [-1, 1]) st.line(kreisPts(x + sd * s * .12, y - s * .02, s * .09, s * .09, 12, .04, 2 + sd), 1.3, { closed: true, label: 3 + sd });
      st.line([[x - s * .03, y - s * .02], [x + s * .03, y - s * .02]], 1.1, { label: 5 });
    },
    extraCount: () => ({ dim: 'brille', value: '有镜', n: 1, note: '眼镜盒+1' }),
  },
  qizhi: {
    name: '旗帜',
    roll: () => ({}),
    desc: () => '彩虹班 ×2',
    draw(st, x, y, s, p) {
      st.line([[x - s * .28, y - s * .38], [x - s * .28, y + s * .38]], 1.5, { label: 1 });
      // 五色旗面（彩虹班 = 五个全不同）
      for (let i = 0; i < 5; i++) {
        st.line([[x - s * .28, y - s * .36 + i * s * .09], [x + s * .26, y - s * .36 + i * s * .09 + Math.sin(i * 2) * s * .02]], 1.4, { label: 2 + i, alpha: .45 + i * .12 });
      }
      st.line([[x - s * .28, y - s * .38], [x + s * .26, y - s * .34], [x + s * .26, y + s * .1], [x - s * .28, y + s * .08]], 1.3, { label: 7, alpha: .8 });
    },
    note: () => '旗帜×2',
  },
  xiangpi: {
    name: '橡皮',
    roll: () => ({}),
    desc: () => '一对升级为两对',
    draw(st, x, y, s, p) {
      st.line([[x - s * .26, y - s * .12], [x + s * .2, y - s * .12], [x + s * .26, y + s * .1], [x - s * .2, y + s * .1]], 1.5, { closed: true, label: 1 });
      st.line([[x - s * .02, y - s * .12], [x + s * .04, y + s * .1]], 1.2, { label: 2 });
      // 擦到一半的字和碎屑
      st.line([[x - s * .3, y + s * .24], [x - s * .05, y + s * .24]], 1.4, { label: 3, alpha: .3 });
      st.dot(x + s * .12, y + s * .22, s * .015, .5, 4);
      st.dot(x + s * .2, y + s * .26, s * .012, .5, 5);
    },
    note: () => '橡皮升级',
  },
};

/* 负向（缺席）桶：'人/无/无镜/秃/短' 是「没长什么」而不是「长了什么」，人口占比
 * 30%~85%，不封顶则几乎每个 10 人架子都藏着一整窝。计数夹到 3：缺席维度最多
 * 凑出满堂红，四条/一整窝必须真有 5 个正向特征（过滤器+玩偶才是猎牌工具） */
const MANGEL = { art: ['人'], kopf: ['无'], brille: ['无镜'], frisur: ['秃', '短'] };
const TORSO_NAME = { bean: '豆', round: '圆', pear: '梨' };   // 体型不入判定维（三值维入判定必致一整窝通胀或零增量，已实测评估）——悬停名牌展示它的存在感

/* 计分管线：牌型 → 橡皮升级 → 灯笼基础分 → 旗帜/喇叭倍率 → 汇总 */
function besteHand(kinder, items = []) {
  const dims = ['art', 'kopf', 'brille', 'frisur'];
  const extras = items.map((it) => ({ it, ex: REQUISITEN[it.familie].extraCount?.(it.params) })).filter((e) => e.ex);
  let best = null;
  for (const dim of dims) {
    const zaehl = {};
    const werte = [];
    for (const k of kinder) {
      const v = kindZuege(k)[dim];
      zaehl[v] = (zaehl[v] || 0) + 1;
      werte.push(v);
    }
    // 全员互异 = 该维天然彩虹班（5 值最高牌型），道具的 +1 只会把它跌成一对幻影——不注入；
    // 有任何真重复时照旧注入（玩偶一对→三条的猎牌功能完整保留）。21 行的满窝封顶语义不动
    const alleVerschieden = new Set(werte).size === kinder.length;
    for (const { ex } of extras) if (ex.dim === dim && !alleVerschieden) zaehl[ex.value] = (zaehl[ex.value] || 0) + ex.n;
    // 缺席大桶最多按三条计；brille 例外按一对计——眼镜维只有 2 值，5 人鸽笼必出 (≥3,≤2)，
    // 封 3 时 brille 恒 ≥ 三条、一对/两对结构性不可达（征集令 11% 死任务、橡皮死道具、
    // 年鉴 7/7 毕业永不触发），封 2 让低牌在「全班几乎无镜」时重新打得出来
    for (const v in zaehl) if (zaehl[v] > 3 && MANGEL[dim]?.includes(v)) zaehl[v] = dim === 'brille' ? 2 : 3;
    const [name, basis, mult, info] = musterAusZaehl(zaehl);
    const punkte = (basis + kinder.length * 10) * mult;
    if (!best || punkte > best.punkte) best = { name, basis, mult, dim, punkte, info, ohneEx: alleVerschieden };
  }
  const notes = [], feld = [];
  for (const { it, ex } of extras) if (ex.dim === best.dim && !best.ohneEx) { notes.push(ex.note); feld.push(it); }
  const original = best.name;   // 橡皮升级前的原始牌名（无橡皮时 === name，去重交给下文 Set）：征集令/年鉴按它判——持有橡皮不会让「一对」永远收不到
  // 橡皮：只有一对时擦掉一个异类，升级为两对
  if (best.name === '一对' && items.some((it) => it.familie === 'xiangpi')) {
    best = { ...best, name: '两对', basis: 35, mult: 2 };
    notes.push(REQUISITEN.xiangpi.note());
    feld.push(items.find((it) => it.familie === 'xiangpi'));
  }
  // 灯笼：光圈换成基础分
  let basis = best.basis;
  for (const it of items) {
    if (it.familie === 'denglong') {
      basis += REQUISITEN.denglong.basis(it.params);
      notes.push(REQUISITEN.denglong.note(it.params));
      feld.push(it);
    }
  }
  // 倍率类：旗帜（彩虹班 ×2）、喇叭（倍率 ≥3 再 +1）
  let mult = best.mult;
  if (best.name === '彩虹班' && items.some((it) => it.familie === 'qizhi')) {
    mult *= 2;
    notes.push(REQUISITEN.qizhi.note());
    feld.push(items.find((it) => it.familie === 'qizhi'));
  }
  if (mult >= 3 && items.some((it) => it.familie === 'laba')) {
    mult += 1;
    notes.push(REQUISITEN.laba.note());
    feld.push(items.find((it) => it.familie === 'laba'));
  }
  const punkte = (basis + kinder.length * 10) * mult;
  return { ...best, original, basis, mult, punkte, notes, feld };
}

/* ================= 班级过滤器 =================
 * 偏好而非隐藏：新孩子按过滤器收敛（80% 命中），已站架的不受影响。
 * 选择不进种子、不持久化。 */

const filter = { art: 'alle', media: 'alle' };

/* ================= 班级 ================= */

const KINDER_PRO_REIHE = 5;
const kinder = [];
let klassenSeed = (Math.random() * 1e9) | 0;   // 每次打开都是新的一班
let gesamt = 0;                 // 累计总分
let ziel = null;                // 班级征集令：本班目标牌型，命中 ×1.5 起（换班/换过滤器重掷）
let zielSerie = 0;              // 征集令连中：连续命中计数——跨班延续（总分/道具皆跨班同政策）；会话内存不存档
const knipsBtn = document.getElementById('knips');

function neuesKind(platz) {
  const seed = klassenSeed++;
  // 过滤器：偏好收敛（80% 命中），"全部"按配方权重
  const erzwinge = {};
  const fr = strom(seed, 'filter');
  if (filter.art !== 'alle' && fr.chance(.8)) erzwinge.art = filter.art;
  if (filter.media !== 'alle' && fr.chance(.8)) erzwinge.media = filter.media;
  const rec = doodleRecipe(seed, erzwinge);
  return {
    rec, platz,
    name: chinesischerName(strom(rec.seed, 'name')),
    blinkWuerfel: strom(rec.seed, 'blinzeln').n,
    naeBlink: 1 + strom(rec.seed, 'blinzeln').n() * 4,
    blinkBis: 0,
    hopT: -9, hopAmp: 0,        // 弹跳（选中/拍照）
    face: 'ruhig',              // 表情：ruhig|froh|boese|angst|weint|schlaeft
    bx: 0, by: 0,               // 平滑后的视线（-1..1）
    launeWuerfel: strom(rec.seed, 'laune').n,
    laune: null, launeBis: 0,   // 偶发小情绪（自己笑/恼/哭/打盹）
    naechsteLaune: 6 + strom(rec.seed, 'laune').n() * 18,
    tippVon: -9,                // 垫脚偷看镜头：后排专属彩蛋，读时包络（hopT/kameraBis 同款不落状态）
    naechsteTipp: 10 + strom(rec.seed, 'tipp').n() * 26,
    ox: 0, oy: 0,               // 过场位移（走入/走出）
    kameraBis: 0,               // 快门 0.3s 内看镜头（读时覆盖，不写 face/blink）
    zustand: 'da',              // da | geht | kommt
    seit: 0,
  };
}

// 两排架子：后排略小略高，前排略大略低
function platzGeometrie(platz) {
  const reihe = Math.floor(platz / KINDER_PRO_REIHE);   // 0 = 后排, 1 = 前排
  const i = platz % KINDER_PRO_REIHE;
  const hinten = reihe === 0;
  const fussY = innerHeight * (hinten ? .5 : .8);
  const x = innerWidth * ((i + .5) / KINDER_PRO_REIHE);
  return { x, fussY, hinten };
}

// 该排孩子的基准个头 k：涂鸦小孩总高约 1.65k，k 由行高推出（后排略小）；
// 窄屏再按「每行 5 人的间隔」收紧，前排不至于叠成一串——
// platzieren 主用，墙上墨渍锚 y 与离场墙影的章高各取份额，三处同式收编一处（改档只动这里）
function reiheK(g) {
  return Math.min(g.hinten ? innerHeight * .115 : innerHeight * .15, innerWidth / 5.6);
}

function platzieren(kind) {
  const g = platzGeometrie(kind.platz);
  kind.k = reiheK(g);
  kind.x = g.x + kind.ox;
  kind.footY = g.fussY + kind.oy;
  kind.nameY = g.fussY + kind.k * .2 + kind.oy;
  kind.g = g;
}

for (let p = 0; p < KINDER_PRO_REIHE * 2; p++) {
  const kind = neuesKind(p);
  kinder.push(kind);
}

/* 征集令掷点：权重照封顶后的可造度——三条近乎保底；一对/两对封顶后反而要
 * 「避开」无镜/秃等大桶（反向难题），给小权重当辣题；四条/一整窝是过滤器+
 * 玩偶才能稳定猎到的大奖 */
function wuerfleZiel() {
  ziel = strom((Math.random() * 1e9) | 0, 'ziel').weighted(
    [['一对', 3], ['两对', 5], ['三条', 22], ['彩虹班', 12], ['满堂红', 16], ['四条', 8], ['一整窝', 6]]);
}
wuerfleZiel();                  // 首班也有征集令

/* ================= 选择 ================= */

const gewaehlt = new Set();

function kindBei(x, y) {
  let best = null, bestD = 1e9;
  for (const kind of kinder) {
    if (kind.zustand !== 'da') continue;
    const dx = x - kind.x, dy = y - (kind.footY - kind.k * .85);
    const d = Math.hypot(dx / (kind.k * .62), dy / (kind.k * 1.0));
    if (d < 1 && d < bestD) { bestD = d; best = kind; }
  }
  return best;
}

function waehle(kind, t) {
  if (!kind || kind.zustand !== 'da') return false;
  const idx = kinder.indexOf(kind);
  if (gewaehlt.has(idx)) {
    gewaehlt.delete(idx);
    kind.face = 'ruhig';
  } else {
    if (gewaehlt.size >= 5) {
      // 已满 5 个：不选中但别静默——恼一下 + 往下一蹲
      // （复用小情绪自愈：launeBis 到点主循环自动还原 ruhig；负 hopAmp = 反向蹲）
      kind.laune = 'boese'; kind.face = 'boese'; kind.launeBis = t + .45;
      kind.hopT = t; kind.hopAmp = -.12;
      return false;
    }
    gewaehlt.add(idx);
    kind.hopT = t;              // 选中原地小跳一下
    kind.hopAmp = .3;
    kind.face = 'froh';         // 被选中就笑
  }
  knipsBtn.disabled = gewaehlt.size !== 5;
  return true;
}

canvas.addEventListener('click', (e) => {
  const t = performance.now() / 1000;
  if (klickSperre) { klickSperre = false; return; }   // 长按逗完表情，吞掉这次 click
  if (phase === 'draft') {           // 二选一期间点选孩子无效
    const i = karteBei(e.clientX, e.clientY);
    if (i >= 0) draftPick(i, t);
    return;
  }
  if (phase !== 'idle') return;
  waehle(kindBei(e.clientX, e.clientY), t);
});

/* 二选一也可用键盘：←/1 选左卡，→/2 选右卡（与点卡、8 秒自动收卡共用 draftPick） */
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const i = { ArrowLeft: 0, '1': 0, ArrowRight: 1, '2': 1 }[e.key];
  if (i === undefined || phase !== 'draft' || !draft || draft.wahl >= 0) return;
  e.preventDefault();
  draftPick(i, performance.now() / 1000);
});

/* 选中孩子的键盘表情：Enter/空格给最后选中的孩子循环换脸（长按逗一下的键盘版，共用 gesichtWeiter）。
 * 焦点在按钮/链接上时放行——按钮自己的 Enter/空格照常点（选满 5 人后焦点在快门键上按 Enter 就该拍照）；
 * repeat 拦长按防六表情闪成走马灯 */
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key !== 'Enter' && e.key !== ' ') return;
  if (e.repeat) return;
  if (e.target instanceof Element && e.target.closest('button, a')) return;
  if (phase !== 'idle' || !gewaehlt.size) return;
  e.preventDefault();
  const kind = kinder[[...gewaehlt].pop()];   // Set 插入序 = 选择序：最近仍在选中的那颗（唯一选中即它）
  if (kind && kind.zustand === 'da') gesichtWeiter(kind, performance.now() / 1000);
});

/* 长按逗一下：按住一个孩子 ~0.4s 循环换表情（单击仍是选择/取消，互不干扰） */
const FOLGE = ['ruhig', 'froh', 'boese', 'angst', 'weint', 'schlaeft'];
/* 换脸公共段：长按逗一下与键盘 Enter/空格共用。清害羞计时、seit 重记「怕 2 秒」都是载荷——
 * 抄漏 seit 的话主循环的 angst 2s 回收下一帧就把刚换的表情吃掉。手动表情也走 laune 通道 2.5s 回收
 * （借用既有回收：否则 froh/boese/weint/schlaeft 换上就永不回平静，手动 schlaeft 会永久打盹飘 z、
 * 该孩子从此不再有自动小情绪——laune 为空把入队点也堵死了） */
function gesichtWeiter(kind, t) {
  kind.angestarrtSeit = 0; kind.schuechternVon = 0; kind.schuechternBis = 0;   // 换脸也清害羞（别等余韵）
  const i = FOLGE.indexOf(kind.face);
  kind.face = FOLGE[(i >= 0 ? i + 1 : 1) % FOLGE.length];
  kind.laune = kind.face;                // 挂上 laune 让既有回收通道接管：2.5s 后自动回 ruhig
  kind.launeBis = t + 2.5;
  kind.hopT = t;                         // 换表情小跳一下：输入要有即时可见反馈
  kind.seit = t;                         // 「怕 2 秒」重新计时——换到怕不会下一帧就被入场逻辑弹回平静
  kind.hopAmp = .2;
}
let klickSperre = false;
let druckTimer = 0;
let druckX = 0, druckY = 0;
let besitzInfo = null;   // 长按托盘卡重显的效果说明槽（单槽后按覆盖；卡弹出或过期即清）
let besitzDruckItem = null;   // 按住中的托盘卡（存引用：FIFO 换位暗块跟卡走，弹出即无匹配自灭）
let druckFinger = 0;   // 持有长按的手指：双指异目标时先松的指不误杀后按的 timer
canvas.addEventListener('pointerdown', (e) => {
  klickSperre = false;
  if (phase !== 'idle') return;
  const kind = kindBei(e.clientX, e.clientY);
  if (kind) {
    druckX = e.clientX; druckY = e.clientY;
    druckFinger = e.pointerId;
    clearTimeout(druckTimer);
    druckTimer = setTimeout(() => {
      if (phase !== 'idle') return;
      klickSperre = true;
      gesichtWeiter(kind, performance.now() / 1000);
    }, 400);
    return;
  }
  const bi = besitzBei(e.clientX, e.clientY);   // 没按到孩子落在托盘：长按重看这张道具的效果说明
  if (bi < 0) return;   // draft 期有大卡写明效果，phase 守卫天然挡掉不重复服务
  const item = besitz[bi];
  besitzDruckItem = item;
  druckX = e.clientX; druckY = e.clientY;
  druckFinger = e.pointerId;
  clearTimeout(druckTimer);
  druckTimer = setTimeout(() => {
    if (phase !== 'idle') return;   // 按住期间另一手拍了照（双指竞态）：别让小注飘在吐片/纱罩上
    klickSperre = true;
    besitzInfo = { item, von: performance.now() / 1000, bis: performance.now() / 1000 + 2.2 };
  }, 400);
});
// 指针挪出 ~10px 视为拖动/改主意：取消长按——否则滑到别的孩子身上 0.4s 后仍会戳中先按住的那个
let hoverKind = null;   // 悬停的孩子：名牌下补一行「物种·体型身」小注
canvas.addEventListener('pointermove', (e) => {
  if (druckTimer && Math.hypot(e.clientX - druckX, e.clientY - druckY) > 10) druckEnde(e);
  hoverKind = phase === 'idle' ? kindBei(e.clientX, e.clientY) : null;
}, { passive: true });
const druckEnde = (e) => {
  if (e && druckFinger && e.pointerId !== druckFinger) return;   // 别的手指松开/挪动：不动持有指的按压
  clearTimeout(druckTimer); druckTimer = 0; druckFinger = 0; besitzDruckItem = null;
};
canvas.addEventListener('pointerup', druckEnde, { passive: true });
canvas.addEventListener('pointerleave', (e) => { druckEnde(e); hoverKind = null; }, { passive: true });   // 补传 e：触屏双指下先按的指抬起时 leave 不再无参清场杀掉持有指的 timer
canvas.addEventListener('pointercancel', druckEnde, { passive: true });

/* ================= 拍合影过场 ================= */

let phase = 'idle';           // idle | sprung | draft | raus | rein
let sprungT = 0;              // 拍照时刻（整个过场按绝对时间表推进）
let rausBeginn = 0, reinBeginn = 0;
let rausFertig = false;       // 补位是否已执行（幂等，冻结时间下也安全）
let ergebnis = null;          // { name, basis, mult, punkte, dim, notes }
let bannerBis = 0;

// 下课铃：顶带挂一只小手绘铃，偶尔自己晃 1.2s——全班抬头看它一眼（纯视觉无声音，全站静默立场同
// 「铅笔沙沙声」缓办）。开场 35-60s 头一回，之后每 40-75s 一回；只在 idle 相响（拍照/换班让路）
let glockeNaechste = 35 + Math.random() * 25;
let glockeBis = -9, glockeX = 0, glockeY = 26, glockeT = 0;   // glockeT=响起时刻（摆动相位零点）

// 道具：已收物件（最多 6，收满替换最旧）与二选一状态
const besitz = [];
let draft = null;             // { items:[a,b], seit, wahl, wahlT, umgesetzt }
let draftZaehler = 0;

/* 冲洗合影：拍照后在右下角留一张贴纸照片（五人小合影 + 牌型标题），
 * 最多叠三张当成绩册——旧的垫在下面，越旧越偏越淡。 */
const abzuege = [];           // { recs: [...5], titel }
canvas.addEventListener('contextrestored', () => abzuege.forEach((ab) => { ab.memo = undefined; }));   // 共享缓存 app.js 已统一清；卡面 memo 各挂各 ab 上，随清随 miss 重烘（avatar:176 同族）

/* 毕业年鉴：拍过的牌型集邮册。一种牌型头回拍到 +200、贴纸盖「首」印；
 * 七种集齐全班错峰齐跳庆毕业。换班不清（与总分/道具同款跨班记忆）。 */
const jahrbuch = new Set();

/* ================= 存档（localStorage，全 try/catch：file:// 或私密模式下当没玩过） ================= */
const SPEICHER_KEY = 'foto.spielstand';   // 跟文件的德语命名风：Spielstand=存档
const HAND_NAMEN = ['一整窝', '四条', '满堂红', '三条', '两对', '一对', '彩虹班'];   // 与 musterAusZaehl 值域一致

function leseSpeicher() {                 // → 合法规格对象或 null（永不抛）
  try {
    const roh = window.localStorage.getItem(SPEICHER_KEY);
    if (!roh) return null;
    const d = JSON.parse(roh);
    if (!d || d.v > 1) return null;      // 只拒「比本代码新」的档：v1 是唯一历史版本；未来升 v2 时此上界改 2，v1 老档走下方逐字段缺省兜底（升版不清档）
    const out = { gesamt: 0, jahrbuch: [], besitz: [] };
    if (Number.isFinite(d.gesamt) && d.gesamt >= 0) out.gesamt = Math.floor(d.gesamt);
    if (Array.isArray(d.jahrbuch))
      out.jahrbuch = [...new Set(d.jahrbuch.filter((n) => HAND_NAMEN.includes(n)))];   // 白名单：手改塞假牌型进不来
    if (Array.isArray(d.besitz))
      out.besitz = d.besitz.filter((b) => b && REQUISITEN[b.familie]
        && b.params && typeof b.params === 'object'
        // 家族字段校验：denglong 缺 r 会让 basis() 出 NaN 顺总分写成 null 归零、wanou 缺 art 出 undefined 幻影计数
        && (b.familie !== 'denglong' || (Number.isFinite(b.params.r) && b.params.r >= .8 && b.params.r <= 1.6))
        && (b.familie !== 'laba' || (Number.isFinite(b.params.winkel) && b.params.winkel >= .5 && b.params.winkel <= 1.1))
        && (b.familie !== 'wanou' || !!ART_NAME[b.params.art])).slice(0, 6);
    return out;
  } catch (e) { return null; }
}

function sichern() {                      // 写失败静默：游戏照跑，只是不存
  try {
    window.localStorage.setItem(SPEICHER_KEY, JSON.stringify({
      v: 1, gesamt, jahrbuch: [...jahrbuch], besitz,
    }));
  } catch (e) { /* 私密模式 setItem 抛 QuotaExceeded——无档可存不致命 */ }
}

// 启动恢复：gesamt 是 let 直接赋；两个集合是 const，原地填（贴纸/征集令不存——贴纸是会话成绩册、征集令跟班走）
const stand = leseSpeicher();
if (stand) {
  gesamt = stand.gesamt;
  stand.jahrbuch.forEach((n) => jahrbuch.add(n));
  besitz.push(...stand.besitz);
}

/* 墨渍：墨水介质的孩子离场时，在站过的架子上留一片渐渐变淡的墨渍（墙上的记忆） */
const mauernFlecken = [];     // { fx, reihe, seed, von }——存槽位分数与行号，绘制时按当前窗口重投影（架子线随 resize 变，墨渍钉在架上不悬空）
/* 墙影：离场孩子的淡灰剪影钉在架上（横向随种子让开半格，防同槽新孩子挡死）。
 * rec 存引用（贴纸 ab.recs 同款先例）；会话内存不进存档（同 abzuege 政策——rec 不可 JSON 化，
 * 持久化重生在过滤器下会「换了个人」，成本远超收益） */
const wandGeister = [];       // { fx, reihe, rec, von }

function machRequisit(nimmNicht) {
  const r = strom((klassenSeed * 7 + ++draftZaehler * 7919) | 0, 'requisit');
  // 未拥有的家族优先；全齐了就随便来（收下时会替换最旧）；排除同批另一张的家族——
  // 收满 5/6 家后两张卡若同族，眼镜盒/旗帜这类空参数道具会像素级相同，二选一失去意义
  const frei = Object.keys(REQUISITEN).filter((f) => f !== nimmNicht
    && !besitz.some((b) => b.familie === f));
  const familie = frei.length ? r.pick(frei)
    : r.pick(Object.keys(REQUISITEN).filter((f) => f !== nimmNicht));
  return { familie, params: REQUISITEN[familie].roll(r) };
}

function draftStart(t) {
  const a = machRequisit();
  draft = { items: [a, machRequisit(a.familie)], seit: t, wahl: -1, wahlT: 0, umgesetzt: false };
  phase = 'draft';
}

function draftPick(i, t) {
  if (phase !== 'draft' || !draft || draft.wahl >= 0) return;
  draft.wahl = i;
  draft.wahlT = t;
  const item = draft.items[i];
  if (besitz.length >= 6) besitz.shift();   // 收满后新收的替换最旧
  besitz.push(item);
  sichern();   // 四个收道具入口（点卡/键盘/自动收/换班收）全漏斗进这里，单点写档
}

function knips(t) {
  if (gewaehlt.size !== 5 || phase !== 'idle') return;
  knipsBtn.disabled = true;   // 过场全程禁点：连点守卫静默吞掉无反馈，看起来像没反应
  knipsBtn.classList.add('pulse');   // 快门脉冲：守卫已拦连点/未选满，仅成功拍照触发
  setTimeout(() => knipsBtn.classList.remove('pulse'), 350);
  ergebnis = besteHand([...gewaehlt].map((i) => kinder[i]), besitz);
  // 年鉴首录：升级后与升级前的名字都算（橡皮把一对升成两对，不影响「一对」的收录）
  const neu = [...new Set([ergebnis.name, ergebnis.original])].filter((n) => n && !jahrbuch.has(n));
  const erste = neu.length > 0;
  neu.forEach((n) => jahrbuch.add(n));
  let zielGetroffen = false;
  if (ziel && (ergebnis.name === ziel || ergebnis.original === ziel)) {   // 征集令命中（原始牌也算）：连中倍率，banner 经 notes 自动带出注记
    zielGetroffen = true;
    zielSerie++;
    const serieMult = 1.5 + .1 * Math.min(zielSerie - 1, 3);   // 连中爬坡：×1.5 起，每多连中一档 +.1 封顶 ×1.8（连中越长赏越肥）
    ergebnis = { ...ergebnis, punkte: Math.round(ergebnis.punkte * serieMult),
      mult: ergebnis.mult * serieMult,   // banner 等式同折：旧版只折 punkte 不折 mult，命中时「(35+50)×2 = 263」字面为假
      notes: [...(ergebnis.notes ?? []), `征集令×${serieMult.toFixed(1)}`] };
  } else {
    zielSerie = 0;   // 未命中断连（认脸 serie 同语义）
  }
  if (erste) ergebnis = { ...ergebnis, notes: [...(ergebnis.notes ?? []), '年鉴+200'] };
  gesamt += ergebnis.punkte + (erste ? 200 : 0);   // 先乘后加：+200 是集邮固定赏，不进征集令 ×1.5
  bannerBis = t + 2;
  // 冲洗一张贴纸照片：记住这五个人和牌型。闭眼废片：眨在正中那一拍（核心窗 .06s）才算——
  // 整个 .14s 窗会给到每张 ~21%、墙上五成时间挂着废片（彩蛋变常驻瑕疵）；
  // kamera 窗只改绘制层不改 blinkBis，这里读的恰是快门时刻、覆盖之前的真实眨眼状态
  const fuenf = [...gewaehlt];
  const qt0 = Math.floor(t * 12) / 12;   // 快门那拍的 12fps 刻——与主循环眨眼钟同口径
  abzuege.push({
    recs: fuenf.map((i) => kinder[i].rec),
    blinde: fuenf.map((i) => qt0 >= kinder[i].blinkBis - .10 && qt0 < kinder[i].blinkBis - .04),
    feld: (ergebnis.feld ?? []).slice(0, 2),   // 生效道具入镜（上限 2 枚防挤；存 besitz 条目引用——draw 要 params，wanou 缺 art 画错物种）
    titel: ergebnis.name,
    geboren: t,   // 吐片过场的生辰：zeichneAbzuege 贴回层读它滑入落位（会话内存，不进存档）
    treffer: zielGetroffen,   // 征集令命中：相面上多盖一枚歪「中」印（会话内存，不进存档）
    stempel: erste ? '首' : '再',   // 首录盖「首」、重录盖「再」：毕业集齐后重录不再零反馈（二周目动力），毕业前重录已录牌型同样有交代
    datum: `${new Date().getMonth() + 1}月${new Date().getDate()}日`,   // 拍立得白带的手写日期
  });
  if (abzuege.length > 3) abzuege.shift();
  phase = 'sprung';
  sprungT = t;
  rausFertig = false;
  let staffel = 0;
  for (const i of gewaehlt) {
    kinder[i].hopT = t + staffel++ * .06;   // 拍照齐跳（略错峰）
    kinder[i].hopAmp = .5;
  }
  kinder.forEach((k) => { k.kameraBis = t + .3; });   // 快门 0.3s 全员看镜头：平静脸摆姿势的那一拍
  if (erste && jahrbuch.size >= 7) {        // 补全第七种的那张触发一次：全班再错峰齐跳，庆毕业
    let feier = 0;
    kinder.forEach((k, ki) => {
      if (k.zustand !== 'da' || gewaehlt.has(ki)) return;   // 被选的 5 人保留拍照齐跳那波，别被庆祝覆盖
      k.hopT = t + .5 + feier++ * .09;      // 晚半秒起跳，与拍照那波错开
      k.hopAmp = .55;
      k.face = 'froh';
    });
    ergebnis = { ...ergebnis, notes: [...(ergebnis.notes ?? []), '毕业快乐！'] };
  }
  sichern();   // gesamt/jahrbuch 在此定型——庆祝靠「首录且首次到 7」的不变式触发，恢复存档不会重放
}
knipsBtn.addEventListener('click', () => knips(performance.now() / 1000));

// 换一班：全新十个孩子，总分与道具保留，状态机回 idle，架上陈设跟着换
function neueKlasse() {
  // 拍照后 1.1s 跳跃途中换班：卡还没生成就被清状态，奖励会丢——先把卡生成出来再收
  if (phase === 'sprung') draftStart(performance.now() / 1000);
  draftPick(0, performance.now() / 1000);   // 二选一没点就换班/换过滤器：自动收左卡（非 draft 态/已点过自守卫挡下）
  gewaehlt.clear();
  knipsBtn.disabled = true;
  phase = 'idle';
  ergebnis = null;
  draft = null;
  dekoSaat = Math.floor(Math.random() * 1e9);
  wuerfleZiel();                // 新一班新征集（换过滤器重抽一班时也跟着换目标）
  kinder.length = 0;
  const t = performance.now() / 1000;
  for (let p = 0; p < KINDER_PRO_REIHE * 2; p++) {
    // 全员从两侧走进来（复用 rein 的入场字段；rahmen 的 kommt 动画不吃 phase）
    // 'kommt' 别写成 'kommen'——驱动/补位/魇墨晕/缩窗重算四处都认 'kommt'，拼错则全班冻在入场半途
    const kind = neuesKind(p);
    kind.zustand = 'kommt';
    kind.seit = t;
    kind.face = 'angst';
    kind.ox0 = (p % KINDER_PRO_REIHE < 2.5 ? -1 : 1) * innerWidth * .3;
    kind.ox = kind.ox0;
    kinder.push(kind);
  }
}
document.getElementById('klasse').addEventListener('click', neueKlasse);

function phaseTick(t) {
  if (phase === 'idle') return;
  const e = t - sprungT;
  if (e > 1.1 && phase === 'sprung') draftStart(t);
  // 二选一超过 8 秒没点：自动收下左边那张（防"卡住"）
  if (phase === 'draft' && draft.wahl < 0 && t - draft.seit > 8) draftPick(0, t);
  // 二选一收下后，走原补位流程（离开 → 新面孔 → 回 idle）
  if (phase === 'draft' && draft.wahl >= 0 && t - draft.wahlT > .35 && !draft.umgesetzt) {
    draft.umgesetzt = true;
    phase = 'raus';
    rausBeginn = t;
    for (const i of gewaehlt) {
      const kind = kinder[i];
      kind.zustand = 'geht'; kind.seit = t; kind.face = 'weint';
      {   // 墙影：不论介质，离场就留影（墙记的是「人来过」，不是介质的渗漏）；
        // 横向让位按补位孩子的半宽放（.62k 的 1.1-1.3 倍）：偏移翻过孩子身侧、落进邻位间隙带——
        // 旧 ±6% 槽宽翻不过前排名义 ~65px 的半宽，约六成影子被新孩子整个盖死，「留影」常态不可见。
        // 窄窗（720px 档）邻位内缘离槽心只 ~64px，让位按槽距 42% 钳制——影心不越进邻位身下读作「躲人身后」
        const rG = strom(kind.rec.seed, 'wandafrisch');
        const basis = (kind.platz % KINDER_PRO_REIHE + .5) / KINDER_PRO_REIHE;
        const abweisPx = Math.min((1.1 + rG.n() * .2) * .62 * kind.k, innerWidth / KINDER_PRO_REIHE * .42);
        const abweis = (rG.n() < .5 ? -1 : 1) * abweisPx / innerWidth;
        wandGeister.push({
          fx: Math.min(.97, Math.max(.03, basis + abweis)),
          reihe: Math.floor(kind.platz / KINDER_PRO_REIHE),
          rec: kind.rec, von: t,
        });
        if (wandGeister.length > 5) wandGeister.shift();   // 墙上最多五个影子：正好上一张合影那五人
      }
      if (kind.rec.media === 'ink' || kind.rec.media === 'marker' || kind.rec.media === 'watercolour') {   // 墨水渗墨渍、马克笔蹭划痕、水彩晕出淡彩痕
        // 存槽位分数 + 行号（clip.js 锈斑同款）：resize 后按架子线重投影，不再悬空/入地
        mauernFlecken.push({ fx: (kind.platz % KINDER_PRO_REIHE + .5) / KINDER_PRO_REIHE,
          reihe: Math.floor(kind.platz / KINDER_PRO_REIHE), seed: kind.rec.seed, von: t,
          media: kind.rec.media, farbe: kind.rec.farbe });
        if (mauernFlecken.length > 8) mauernFlecken.shift();
      }
    }
  }
  if (phase === 'raus' && t - rausBeginn > .7 && !rausFertig) {
    rausFertig = true;
    phase = 'rein';
    reinBeginn = t;
    for (const i of [...gewaehlt]) {
      const kind = neuesKind(kinder[i].platz);
      kind.zustand = 'kommt';
      kind.seit = t;
      kind.face = 'angst';
      kind.ox0 = (kind.platz % KINDER_PRO_REIHE < 2.5 ? -1 : 1) * innerWidth * .3;
      kind.ox = kind.ox0;
      kinder[i] = kind;
    }
    gewaehlt.clear();
    knipsBtn.disabled = true;
  }
  if (phase === 'rein' && t - reinBeginn > .7) {
    phase = 'idle';
    draft = null;
  }
}

/* ================= 过滤器按钮绑定 ================= */

for (const [gruppe, key] of [['filterArt', 'art'], ['filterMedia', 'media']]) {
  const box = document.getElementById(gruppe);
  if (!box) continue;
  box.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    filter[key] = b.dataset.v;
    box.querySelectorAll('button').forEach((x) => {
      const an = x === b;
      x.classList.toggle('an', an);
      x.setAttribute('aria-pressed', an ? 'true' : 'false');   // 读屏同享激活态，不只靠颜色
    });
    neueKlasse();   // 过滤器立即生效：整班按新偏好重抽
  }));
}

/* ================= 绘制 ================= */

const TINTE = makePalette({ hautT: .5, haarT: .1, akzentT: .5, tinteT: .5 }).tinte;
let wandStift = makeStift(ctx, 42, TINTE, 1, 0), wandTick = 0;
// 架子线/选中圈按 8fps 换笔沸腾，与全站笔触节奏一致（笔的噪声按 tick 量化）
function wandPenne(t) {
  const tick = Math.floor(t * 8);
  if (wandTick !== tick) { wandStift = makeStift(ctx, 42, TINTE, 1, tick); wandTick = tick; }
  return wandStift;
}

function regale(t) {
  // 两条架子线：手绘横线，脚下三尺
  for (const reihe of [0, 1]) {
    const g = platzGeometrie(reihe * KINDER_PRO_REIHE);
    wandPenne(t).zug(
      [{ x: innerWidth * .06, y: g.fussY + 4 }, { x: innerWidth * .5, y: g.fussY + 6 }, { x: innerWidth * .94, y: g.fussY + 4 }],
      { spur: `regal${reihe}`, w: 1.4, wackel: .5, farbe: TINTE, deckung: .75 });
  }
}

/* ================= 架上陈设：纯装饰小物 =================
 * 与计分道具（REQUISITEN）无关：书摞/盆栽/笔筒只站在架子的空档里当布景。
 * 布局由 dekoSaat 记忆（换一班换陈设），label 用 400+ 段，不与道具/卡片冲突。 */

const REGAL_DEKO = {
  // 一摞书：2~4 本微错位的圆角方块摞起来，书脊一道刻线
  buecher: {
    draw(st, x, y, s, r, lb) {
      const n = 2 + Math.floor(r.n() * 2.99);
      let yy = y;
      for (let i = 0; i < n; i++) {
        const bw = s * (.5 + r.n() * .2), bh = s * (.16 + r.n() * .06);
        const x0 = x - bw / 2 + r.range(-1, 1) * s * .04;
        const kip = r.range(-1, 1) * s * .045;
        st.line([[x0, yy], [x0 + bw, yy], [x0 + bw + kip, yy - bh], [x0 + kip, yy - bh]], 1.1, { label: lb + i, closed: true, alpha: .82 });
        st.line([[x0 + bw * .52, yy], [x0 + bw * .52 + kip, yy - bh]], .7, { label: lb + 4 + i, alpha: .4 });   // 4+i ≤ 7，不撞下一槽基值
        yy -= bh * .92;
      }
    },
  },
  // 小盆栽：梯形盆 + 盆沿，3~5 笔从盆口张开的弧形叶
  topf: {
    draw(st, x, y, s, r, lb) {
      const tw = s * .34;
      st.line([[x - tw / 2, y - s * .42], [x + tw / 2, y - s * .42], [x + tw * .34, y], [x - tw * .34, y]], 1.1, { label: lb, closed: true, alpha: .85 });
      st.line([[x - tw * .55, y - s * .46], [x + tw * .55, y - s * .46]], 1, { label: lb + 1, alpha: .7 });
      const n = 3 + Math.floor(r.n() * 2.6);
      for (let i = 0; i < n; i++) {
        const mitte = Math.PI * 1.5 + (i / Math.max(1, n - 1) - .5) * 1.9;
        st.line(bogenPts(x, y - s * .44, s * .17, s * .33, mitte - .45, mitte + .45, 6), 1.1, { label: lb + 2 + i, alpha: .8 });
      }
    },
  },
  // 笔筒水杯：两侧竖线 + 杯口半椭圆 + 水面浅弧，斜插一支铅笔
  becher: {
    draw(st, x, y, s, r, lb) {
      const bw = s * .13, bh = s * .42;
      st.line([[x - bw, y], [x - bw - s * .012, y - bh]], 1.1, { label: lb, alpha: .85 });
      st.line([[x + bw, y], [x + bw + s * .012, y - bh]], 1.1, { label: lb + 1, alpha: .85 });
      st.line(bogenPts(x + s * .006, y - bh, bw, s * .035, Math.PI, Math.PI * 2, 7), 1.1, { label: lb + 2, alpha: .85 });
      st.line(bogenPts(x, y - bh * .55, bw * .94, s * .028, 0, Math.PI, 7), .8, { label: lb + 3, alpha: .5 });
      st.line([[x - bw * .3, y - bh * .92], [x + bw * .55, y - bh * 1.5]], 1, { label: lb + 4, alpha: .8 });
      st.line([[x + bw * .46, y - bh * 1.42], [x + bw * .64, y - bh * 1.56]], 1.3, { label: lb + 5, alpha: .8 });
    },
  },
  // 地球仪：球 + 经纬线 + 倾斜支架弧 + 底座立柱
  globus: {
    draw(st, x, y, s, r, lb) {
      const cy = y - s * .3, rr = s * .17;
      st.line(kreisPts(x, cy, rr, rr, 16, .04, lb + 7), 1.1, { closed: true, label: lb, alpha: .8 });
      st.line(bogenPts(x, cy, rr * .45, rr, Math.PI * .5, Math.PI * 1.5, 8), 1, { label: lb + 1, alpha: .5 });
      st.line(bogenPts(x, cy, rr, rr * .3, Math.PI, Math.PI * 2, 8), 1, { label: lb + 2, alpha: .45 });
      st.line(bogenPts(x, cy, rr * 1.2, rr * 1.24, Math.PI * 1.1, Math.PI * 1.9, 12), 1.1, { label: lb + 3, alpha: .8 });
      st.line([[x - s * .08, y], [x + s * .08, y]], 1.2, { label: lb + 4, alpha: .85 });
      st.line([[x, y - s * .05], [x, cy + rr * 1.02]], 1, { label: lb + 5, alpha: .55 });
    },
  },
  // 立式相框：微歪外框 + 内框 + 一枚极简证件照小人 + 底座双支脚
  rahmen: {
    draw(st, x, y, s, r, lb) {
      const fw = s * .18, fh = s * .28, fy = y - s * .05, kip = r.range(-1, 1) * .07;
      st.line([[x - fw, fy], [x + fw, fy], [x + fw * (1 + kip), fy - fh], [x - fw * (1 + kip), fy - fh]],
        1.1, { closed: true, label: lb, alpha: .85 });
      st.line([[x - fw * .66, fy - fh * .14], [x + fw * .66, fy - fh * .14], [x + fw * .6, fy - fh * .84], [x - fw * .6, fy - fh * .84]],
        .8, { closed: true, label: lb + 1, alpha: .45 });
      st.line(kreisPts(x, fy - fh * .62, s * .045, s * .05, 8, .06, 4), 1, { label: lb + 2, alpha: .6 });
      st.line(bogenPts(x, fy - fh * .42, s * .1, s * .05, Math.PI, Math.PI * 2, 6), 1, { label: lb + 3, alpha: .6 });
      st.line([[x - fw * .6, y], [x + fw * .6, y]], 1.2, { label: lb + 4, alpha: .85 });
      st.line([[x - fw * .35, fy], [x - fw * .3, y]], .8, { label: lb + 5, alpha: .5 });
      st.line([[x + fw * .35, fy], [x + fw * .3, y]], .8, { label: lb + 6, alpha: .5 });
    },
  },
};

let dekoSaat = Math.floor(Math.random() * 1e9);
let dekoMemo = { saat: -1, slots: null };

function regalDekoSlots(t) {
  if (dekoMemo.saat !== dekoSaat) {
    const r = strom(dekoSaat, 'deko');
    const lucken = [0, 1, 2, 3];   // 孩子槽位之间的四个空档（宽度的 20/40/60/80%）
    for (let i = lucken.length - 1; i > 0; i--) {
      const j = Math.floor(r.n() * (i + 1));
      [lucken[i], lucken[j]] = [lucken[j], lucken[i]];
    }
    dekoMemo = {
      saat: dekoSaat,
      seit: t,   // 陈设摆上货架的时刻——换班后 0.3 秒弹入
      // 五类物摊进 2~4 个空档（均值 3）：单类出现率才够看
      slots: lucken.slice(0, 2 + Math.floor(r.n() * 2.9)).map((luck, i) => ({
        luck,
        reihe: r.n() < .55 ? 0 : 1,
        typ: ['buecher', 'topf', 'becher', 'globus', 'rahmen'][Math.floor(r.n() * 5)],
        lb: 400 + i * 8,
      })),
    };
  }
  return dekoMemo.slots;
}

function zeichneRegalDeko(t) {
  if (innerWidth < 640) return;   // 窄屏孩子已彼此相叠，空档放不下东西
  const st = requisitStift(t);
  for (const s of regalDekoSlots(t)) {
    const x = innerWidth * (s.luck + 1) / KINDER_PRO_REIHE;
    const y = innerHeight * (s.reihe === 0 ? .5 : .8) + 5;   // 底边吻住架子线
    // 换班弹入：从架子线这一点缩小起步、过冲 5% 落定（二选一卡片同族曲线）；
    // 走 transform 而非 alpha——笔刷自己管理透明度，缩放对它零侵入
    const ein = Math.min(1, (t - dekoMemo.seit) / .3);
    const k = .72 + .28 * ein + .18 * Math.sin(ein * Math.PI);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(k, k);
    ctx.translate(-x, -y);
    // 每槽一条独立的参数流：每帧从头重放，物体形状逐帧稳定
    REGAL_DEKO[s.typ].draw(st, x, y, innerHeight * (s.reihe === 0 ? .055 : .075),
      strom(dekoSaat + s.luck * 197 + s.reihe * 31, 'deko'), s.lb);
    ctx.restore();
  }
}

function zeichneWahl(kind, t) {
  // 选中：脚下画个圈
  const r = kind.k * (.6 + Math.sin(t * 3) * .02);
  const pts = [];
  for (let i = 0; i < 18; i++) {
    const a = i / 18 * Math.PI * 2;
    pts.push({ x: kind.x + Math.cos(a) * r, y: kind.footY + kind.k * .02 + Math.sin(a) * r * .22 });
  }
  wandPenne(t).zug(pts, { spur: 'wahl', geschlossen: true, w: 1.6, wackel: 1, deckung: .85, farbe: '#b0654a' });
}

function zeichneName(kind) {
  ctx.save();
  ctx.font = `13px "Kaiti", "STKaiti", "楷体", serif`;
  try { ctx.letterSpacing = '2px'; } catch (e) { /* 旧浏览器忽略 */ }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#8b8894';
  ctx.fillText(kind.name, kind.x, kind.nameY);
  ctx.restore();
}

/* 悬停小注（顶层趟）：体型维的展示出口（不入判定的替代）。挪出逐人趟——
 * 后排孩子的小注原会被后画的前排身体盖掉一角；名牌本身仍留原深度（景深语言） */
function zeichneNotiz(kind) {
  ctx.save();
  ctx.font = `10px "Kaiti", "STKaiti", "楷体", serif`;
  try { ctx.letterSpacing = '1px'; } catch (e) { /* 旧浏览器忽略 */ }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#a89f93';
  ctx.fillText(`${ART_NAME[kind.rec.art]}·${TORSO_NAME[kind.rec.torso.shape]}身`, kind.x, Math.min(kind.nameY + 14, innerHeight - 100));   // 矮手机窗钳制：前排左起孩子的小注不压左下战利品卡区
  ctx.restore();
}

// 行墨压（clip 同法）：基线 ±0.4px、alpha .9~.97——铅字压不匀的印刷感，只施给 Courier 族
// （楷体姓名牌是老师手写，不抖）。种子挂 dekoSaat（换班才重掷——klassenSeed 是递增计数器，
// 孩子进出就变，不能挂）；标签带 druck: 前缀，避开陈设的 400+ 段
function druckZeile(label, i) {
  const r = strom(dekoSaat, 'druck:' + label + i);
  return { dy: r.range(-.4, .4), a: r.range(.9, .97) };
}

function zeichneBanner(t) {
  if (!ergebnis || t > bannerBis) return;
  const rest = bannerBis - t;
  const alpha = Math.min(1, rest / .5, (2 - rest) * 4 + .2);
  const d = druckZeile('banner', 0);
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha)) * d.a;
  ctx.font = '18px "Courier New", ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#2e2839';
  const dimName = { art: '物种', kopf: '头顶', brille: '眼镜', frisur: '发型' }[ergebnis.dim];
  const detail = ergebnis.info ? `${dimName}·${ergebnis.info}` : dimName;
  const requis = ergebnis.notes?.length ? `　${ergebnis.notes.join(' ')}` : '';
  // 手机端横幅下移，避开右上角的过滤器两行（其下沿约 145）
  // 等式+notes 在窄屏必超宽（360px 仅等式就 ~410px）：maxWidth 整体压回屏内（与手机端 16px 边距一致）
  ctx.fillText(`${ergebnis.name}！(${detail}) (${ergebnis.basis}+50)×${ergebnis.mult} = ${ergebnis.punkte}${requis}`, innerWidth / 2, (innerWidth < 720 ? 164 : 92) + d.dy, innerWidth - 32);
  ctx.restore();
}

function zeichneGesamt() {
  ctx.save();
  ctx.font = '12px "Courier New", ui-monospace, monospace';
  try { ctx.letterSpacing = '2px'; } catch (e) { /*  ignore */ }
  ctx.textAlign = 'center';
  ctx.fillStyle = '#7a7268';
  const dG = druckZeile('gesamt', 0);
  ctx.globalAlpha = dG.a;
  // 手机端总分靠左，与右侧物种过滤器同一行；桌面居中在标题下
  if (innerWidth < 720) { ctx.textAlign = 'left'; ctx.fillText(`总分 ${gesamt}`, 16, 104 + dG.dy); }
  else ctx.fillText(`总分 ${gesamt}`, innerWidth / 2, 64 + dG.dy);
  // 首访教学：没拍过照且没选满时先教核心循环；选满或拍过后回到长按彩蛋
  if (phase === 'idle') {
    const dL = druckZeile('lernen', 0);
    ctx.globalAlpha = dL.a;
    ctx.textAlign = 'center';   // 窄屏总分分支改了 left，这里居中复位——否则教学文案从中线向右溢出
    ctx.fillStyle = '#a89f93';
    ctx.fillText(!abzuege.length && gewaehlt.size < 5
      ? `点孩子 选 5 个一起拍（还差 ${5 - gewaehlt.size} 个）`
      : '长按孩子 逗一下表情', innerWidth / 2, 170 + dL.dy);
  }
  ctx.restore();
}

// 班级征集令：手绘虚线小广告框（楷体）——贴在左上标题下的空白墙带，避开 banner 与右侧过滤器；
// 框走 gestrichelt 手绘逐段虚线（clip 失物框同族语言，本页曾是的机打 setLineDash 是全站唯一违和）
function zeichneZiel(t) {
  if (!ziel) return;
  const mult = 1.5 + .1 * Math.min(Math.max(zielSerie - 1, 0), 3);   // 下一拍将享的连中倍率（连中 0/1 → 底价 1.5）
  const txt = zielSerie >= 2 ? `征集令 ${ziel} ×${mult.toFixed(1)} 连中${zielSerie}` : `征集令 ${ziel} ×${mult.toFixed(1)}`;
  ctx.save();
  ctx.font = '13px "Kaiti", "STKaiti", "楷体", serif';
  try { ctx.letterSpacing = '0px'; } catch (e) { /* 旧浏览器忽略 */ }
  const bw = ctx.measureText(txt).width + 20;
  ctx.translate((innerWidth < 720 ? 16 : 34) + bw / 2, innerWidth < 720 ? 128 : 112);
  ctx.rotate(-.02);
  gestrichelt(wandPenne(t), -bw / 2, -11, bw, 22, 'zielrahmen', 10, .62, '#b0654a');
  ctx.fillStyle = '#b0654a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(txt, 0, 0);
  ctx.restore();
}

/* ================= 道具绘制 ================= */

// 道具小画统一用石墨笔（8fps 沸腾与角色一致）
function requisitStift(t) { return bleiStift(ctx, Math.floor(t * 8), 'graphite', .5); }

// 卡片几何：中央两张 170×210（窄屏随宽度收缩，320px 的手机也能并排放下）
function kartenLayout() {
  const w = Math.min(170, Math.floor((innerWidth - 76) / 2)), h = Math.round(w * 210 / 170);
  const y = innerHeight / 2 - h / 2 - 10;
  return [
    { x: innerWidth / 2 - w - 24, y, w, h },
    { x: innerWidth / 2 + 24, y, w, h },
  ];
}
function karteBei(px, py) {
  if (!draft) return -1;
  const l = kartenLayout();
  for (let i = 0; i < 2; i++) {
    const k = l[i];
    if (px >= k.x && px <= k.x + k.w && py >= k.y && py <= k.y + k.h) return i;
  }
  return -1;
}

// 卡面圆角：没有 ctx.roundRect 的旧浏览器退回 arcTo 手画，
// 免得一次 TypeError 把整个 requestAnimationFrame 循环打断
function kartonRect(x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function zeichneKarte(item, k, t, idx) {
  const st = requisitStift(t);
  const f = k.w / 170;   // 窄屏卡片收缩时，卡面内容同比缩放
  // 出现/收下的小弹跳（过冲曲线）
  const ein = Math.min(1, (t - draft.seit) / .35);
  const raus = draft.wahl === idx ? Math.min(1, (t - draft.wahlT) / .3) : 0;
  // 小弹跳：中途过冲 8%，落定回到原尺寸（命中框就是原尺寸，不能停在放大态）
  const skal = (.8 + .2 * ein + .18 * Math.sin(ein * Math.PI)) * (1 + raus * .25 * Math.sin(raus * Math.PI));
  ctx.save();
  ctx.translate(k.x + k.w / 2, k.y + k.h / 2);
  ctx.scale(skal, skal);
  // 卡面：纸白圆角卡 + 细框
  kartonRect(-k.w / 2, -k.h / 2, k.w, k.h, 10);
  ctx.fillStyle = 'rgba(246,243,237,.94)';
  ctx.fill();
  st.line([[-k.w / 2 + 8, -k.h / 2], [k.w / 2 - 8, -k.h / 2]], 1.1, { label: 300 + idx, alpha: .55 });
  st.line([[-k.w / 2 + 8, k.h / 2], [k.w / 2 - 8, k.h / 2]], 1.1, { label: 302 + idx, alpha: .55 });
  st.line([[-k.w / 2, -k.h / 2 + 8], [-k.w / 2, k.h / 2 - 8]], 1.1, { label: 304 + idx, alpha: .55 });
  st.line([[k.w / 2, -k.h / 2 + 8], [k.w / 2, k.h / 2 - 8]], 1.1, { label: 306 + idx, alpha: .55 });
  // 物件小画（96px REF 框）
  REQUISITEN[item.familie].draw(st, 0, -k.h / 2 + 66 * f, 96 * f, item.params);
  // 名字与效果
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '16px "Kaiti", "STKaiti", "楷体", serif';
  ctx.fillStyle = '#2e2839';
  ctx.fillText(REQUISITEN[item.familie].name, 0, 28 * f);
  ctx.font = '11px "Courier New", ui-monospace, monospace';
  ctx.fillStyle = '#7a7268';
  const dK = druckZeile('karte', idx);   // idx 进标签：两卡各抖各的
  ctx.globalAlpha = dK.a;
  ctx.fillText(REQUISITEN[item.familie].desc(item.params), 0, 52 * f + dK.dy);
  if (besitz.length >= 6) ctx.fillText('（收满：替换最旧）', 0, 70 * f + dK.dy);
  if (draft.wahl === idx) {
    ctx.font = '13px "Kaiti", "STKaiti", "楷体", serif';
    ctx.fillStyle = '#b0654a';
    ctx.fillText('收下了', 0, k.h / 2 - 22 * f);
  }
  ctx.restore();
}

function zeichneDraft(t) {
  if (phase !== 'draft' || !draft) return;
  // 背景压暗：聚焦到两张卡片上
  ctx.save();
  ctx.fillStyle = 'rgba(246,243,237,.72)';
  ctx.fillRect(0, 0, innerWidth, innerHeight);
  ctx.restore();
  // 提示与未点脉冲
  const warten = t - draft.seit;
  ctx.save();
  ctx.font = '13px "Kaiti", "STKaiti", "楷体", serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = warten > 4 && Math.sin(t * 5) > 0 ? '#b0654a' : '#8b8894';
  ctx.fillText(warten > 6 ? '不点就自动收左边了…' : '点 一 张 收 下 （← → 或 1 2）', innerWidth / 2, kartenLayout()[0].y - 22);
  ctx.restore();
  const l = kartenLayout();
  for (let i = 0; i < 2; i++) {
    // 2 秒后还没点：卡片轻微呼吸脉冲
    const puls = draft.wahl < 0 && warten > 2 ? 1 + Math.sin(t * 4 + i) * .012 : 1;
    ctx.save();
    ctx.translate(l[i].x + l[i].w / 2, l[i].y + l[i].h / 2);
    ctx.scale(puls, puls);
    ctx.translate(-l[i].x - l[i].w / 2, -l[i].y - l[i].h / 2);
    zeichneKarte(draft.items[i], l[i], t, i);
    ctx.restore();
  }
}

// 墨渍：两三个交叠的歪圆，形状随种子定死（干了的墨不再沸腾），24 秒内慢慢淡去；
// 马克笔痕：两三杠粗圆头短线蹭在墙上——没盖笔帽的划痕，颜色用孩子自己的淡彩池；
// 水彩痕：两三圈更大更淡的彩圆——蹭上墙的湿颜料慢慢晕开，同款随种子定形、24 秒淡去
function zeichneMauernFlecken(t) {
  for (let i = mauernFlecken.length - 1; i >= 0; i--) {
    const f = mauernFlecken[i];
    const alter = t - f.von;
    if (alter > 24) { mauernFlecken.splice(i, 1); continue; }
    // 重投影：形状随种子定死（干了的墨不重掷），只有锚点跟着架子线走
    const g = platzGeometrie(f.reihe * KINDER_PRO_REIHE);
    f.x = innerWidth * f.fx;
    f.y = g.fussY - reiheK(g) * .15;
    const alpha = .26 * (1 - alter / 24);
    if (f.media === 'marker') {
      const rgb = WASH_POOL[Math.min(WASH_POOL.length - 1, Math.floor((f.farbe ?? .5) * WASH_POOL.length))];
      const r = strom(f.seed, 'kratzen');
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${.2 * (1 - alter / 24)})`;
      const n = 2 + Math.floor(r.n() * 1.9);
      for (let j = 0; j < n; j++) {
        const laenge = 14 + r.n() * 20;
        const winkel = (r.n() - .5) * 1.1;
        const ox = (r.n() - .5) * 26, oy = (r.n() - .5) * 14;
        ctx.lineWidth = 6 + r.n() * 3;
        ctx.beginPath();
        ctx.moveTo(f.x + ox - Math.cos(winkel) * laenge / 2, f.y + oy - Math.sin(winkel) * laenge / 2);
        ctx.lineTo(f.x + ox + Math.cos(winkel) * laenge / 2, f.y + oy + Math.sin(winkel) * laenge / 2);
        ctx.stroke();
      }
      ctx.restore();
      continue;
    }
    if (f.media === 'watercolour') {
      // 低透明淡彩圆 ×3：半径 ≈ 墨渍 ×1.4、α 减半（水会晕开、颜色更淡更透）；
      // 形状只吃 f.seed + 整数 dx，不吃时间——干了的彩不重掷（同墨渍）
      const rgb = WASH_POOL[Math.min(WASH_POOL.length - 1, Math.floor((f.farbe ?? .5) * WASH_POOL.length))];
      ctx.save();
      for (const [dx, dy, r] of [[0, 0, 22], [14, 9, 13], [-12, 11, 10]]) {
        const pts = kreisPts(f.x + dx, f.y + dy, r, r * .85, 12, .18, f.seed + dx);
        ctx.beginPath();
        pts.forEach((p, j) => (j ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        ctx.closePath();
        ctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${.13 * (1 - alter / 24)})`;
        ctx.fill();
      }
      ctx.restore();
      continue;
    }
    ctx.save();
    for (const [dx, dy, r] of [[0, 0, 16], [10, 6, 9], [-9, 8, 7]]) {
      const pts = kreisPts(f.x + dx, f.y + dy, r, r * .8, 12, .22, f.seed + dx);
      ctx.beginPath();
      pts.forEach((p, j) => (j ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.closePath();
      ctx.fillStyle = `rgba(42,38,32,${alpha})`;
      ctx.fill();
    }
    ctx.restore();
  }
}

// 墙影：离场孩子的淡灰剪影——墨渍层后、孩子们之前。介质强制 graphite + globalAlpha .13：
// 报纸风「档案照重印」式的淡影；t 传 f.von 冻结 8fps 笔沸（干了的墨不再沸腾——影是记忆不是活人，
// 不呼吸不眨眼）；flach 走贴纸的扁平上色并免掉地面速写
function zeichneWandGeister(t) {
  for (let i = wandGeister.length - 1; i >= 0; i--) {
    const f = wandGeister[i];
    const alter = t - f.von;
    if (alter > 48) { wandGeister.splice(i, 1); continue; }   // 比墨渍（24s）留得久：记忆感
    const g = platzGeometrie(f.reihe * KINDER_PRO_REIHE);
    const k = reiheK(g) * .6;   // 六成高：读作章
    ctx.save();
    ctx.globalAlpha = .13 * (1 - alter / 48);
    drawDoodle(ctx, { ...f.rec, media: 'graphite', farbe: 0 }, innerWidth * f.fx, g.fussY, k, f.von,
      { face: 'ruhig', flach: true });
    ctx.restore();
  }
}

// 冲洗合影：右下角的贴纸照片堆（最新的在最上，旧的垫底偏移淡出）
// 卡面主体画进任意 ctx（离屏 memo 用）；边线 label 掺照片自己的种子（稳定、不随出栈变），
// 同帧各张照片的抖动各不相同，又不会因栈顶推移而重掷
function abZeichnen(c, st, ab, w, band, h, qt, mob) {
  const nr = ab.recs[0].seed % 49;
  // 照片纸：暖白 + 四边手绘细线
  c.fillStyle = 'rgba(251,248,241,.96)';
  c.fillRect(0, 0, w, h - band + 4);
  st.line([[8, 0], [w - 8, 0]], 1, { label: 340 + nr, alpha: .5 });
  st.line([[8, h - band + 4], [w - 8, h - band + 4]], 1, { label: 341 + nr, alpha: .5 });
  st.line([[0, 8], [0, h - band - 4]], 1, { label: 342 + nr, alpha: .5 });
  st.line([[w, 8], [w, h - band - 4]], 1, { label: 343 + nr, alpha: .5 });
  // 五人小合影：一排站着，还在轻轻呼吸；微型尺寸走扁平上色
  const kK = (w - 20) / 5 * .78;
  const fussY = h - band - 6;
  ab.recs.forEach((rec, i) => {
    // 表情各异：大多在笑，少数正经/吓一跳（doodle 词表无 staune——用 angst 的 wide 眼当「惊」）；
    // 按 rec.seed 掷 → 同一孩子在多张贴纸里表情一致（人设连续），memo 重建重掷同值稳定不闪
    const r = strom(rec.seed, 'stempel-face').n();
    drawDoodle(c, rec, 12 + (w - 24) * (i + .5) / 5, fussY, kK, qt, {
      face: ab.blinde?.[i] ? 'schlaeft' : r < .6 ? 'froh' : r < .85 ? 'ruhig' : 'angst',   // 闭眼废片优先覆盖（schlaeft 闭眼必然可见——blink 弧与笑眼在 25px 下不可分辨）；?. 兜底旧结构
      flach: true });
  });
  // 底边白带上手写牌型
  c.font = `${mob ? 9 : 10}px "Kaiti", "STKaiti", "楷体", serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = '#8b8894';
  c.fillText(ab.titel, w / 2, h - band / 2 + 1);
  // 年鉴首录/重录：白带左端一枚歪「首/再」印（朱红方框 + 楷体）；textAlign/baseline 沿用上面 titel 的居中设置
  if (ab.stempel) {
    const ss = mob ? 5 : 6.5;   // 半边长：rotate(.35) 后外扩 ×1.28，22/28 的带高里不啃上下边线
    c.save();
    c.translate(20, h - band / 2 + 1);
    c.rotate(.35);
    // 框走红笔（clip 朱红大章同族「盖出来的印」；spitz 0=恒宽——13px 微框不随短段收尖变虚）——
    // 贴纸烘一次，固定 tick 静噪、种子吃首孩：同张贴纸同印，各张各异
    makeStift(c, ab.recs[0].seed, '#b0654a', 1, 1).zug([
      { x: -ss, y: -ss }, { x: ss, y: -ss }, { x: ss, y: ss }, { x: -ss, y: ss }, { x: -ss, y: -ss },
    ], { spur: 'abstempel', w: 1.1, deckung: .9, eckig: true, spitz: 0, wackel: .4 });
    c.font = `${mob ? 7 : 9}px "Kaiti", "STKaiti", "楷体", serif`;
    c.fillStyle = '#b0654a';
    c.fillText(ab.stempel, 0, 0);
    c.restore();
  }
  // 征集令命中：相面右下一枚歪「中」印——盖章判中（clip 朱红章同族，比 banner 一行小字更有仪式感）。
  // 盖在第五个娃身上是章压照片的既定美学（clip「已核实」同款）；种子吃首孩+7 错开「首/再」印的笔噪
  if (ab.treffer) {
    const ss = mob ? 7.5 : 10;
    c.save();
    c.translate(w - 26, h - band - 14);
    c.rotate(-.22);
    makeStift(c, ab.recs[0].seed + 7, '#b0654a', 1, 1).zug([
      { x: -ss, y: -ss }, { x: ss, y: -ss }, { x: ss, y: ss }, { x: -ss, y: ss }, { x: -ss, y: -ss },
    ], { spur: 'abtreffer', w: 1.3, deckung: .88, eckig: true, spitz: 0, wackel: .5 });   // 4 角+回起点共 5 点（首/再印同款）：少第四角会画成对角线
    c.font = `${mob ? 10 : 13}px "Kaiti", "STKaiti", "楷体", serif`;
    c.fillStyle = '#b0654a';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('中', 0, 0);
    c.restore();
  }
  // 白带右端手写日期角标：拍立得在相纸边写日期的惯例
  c.save();
  c.translate(w - 16, h - band / 2 + 1);
  c.rotate(-.06);
  c.font = `${mob ? 7 : 8}px "Kaiti", "STKaiti", "楷体", serif`;
  c.fillStyle = '#a89f93';
  c.textAlign = 'right';
  c.fillText(ab.datum, 0, 0);
  c.restore();
  // 生效道具入镜：白带左端「首/再」印右侧并排画缩小版道具（≤2 枚防挤；家族去重——双灯笼只画
  // 一枚，第二枚的分已入账，图标只是纪念）。左带是「首/再」印与中位牌名之间唯一两头有界的空档；
  // 桌面 s=13 / 手机 s=10 由最高道具灯笼定（外圈半径 .5·r·s ≤ .8s，须 ≤ 半带高）
  const feld = [];
  for (const it of ab.feld ?? []) {
    if (feld.length < 2 && !feld.some((o) => o.familie === it.familie)) feld.push(it);
  }
  feld.forEach((it, i) => {
    REQUISITEN[it.familie].draw(st, mob ? 32 + i * 16 : 36 + i * 22, h - band / 2 + 1, mob ? 10 : 13, it.params);
  });
  // 顶角两片胶带
  c.fillStyle = 'rgba(214,203,182,.55)';
  c.save();
  c.translate(12, 2); c.rotate(-.35); c.fillRect(-10, -5, 26, 11);
  c.restore();
  c.save();
  c.translate(w - 12, 2); c.rotate(.35); c.fillRect(-16, -5, 26, 11);
  c.restore();
}

function zeichneAbzuege(t) {
  const n = abzuege.length;
  if (!n) return;
  const mob = innerWidth < 720;
  const w = mob ? 150 : 178, band = mob ? 22 : 28, h = w * .72 + band;
  // 内容只随 8fps 笔抖与 12fps 呼吸变（drawDoodle 内部同款量化）：烘进离屏逐帧贴回，
  // 两个刻度的边界并集约 16 次/s（原 60 次/s 全量重绘）
  const qt = Math.floor(t * 12) / 12;
  const tick8 = Math.floor(t * 8);
  const pad = 8;   // 装订边：胶带上探到负 y、边线抖动会出卡面，离屏画布得留余量
  const pw = Math.max(1, Math.round((w + pad * 2) * dpr)), ph = Math.max(1, Math.round((h + pad * 2) * dpr));
  abzuege.forEach((ab, idx) => {
    const rang = n - 1 - idx;   // 0 = 最新最上；旧的往左下垫，不出屏
    const x = innerWidth - w - (mob ? 10 : 26) - rang * 9;
    const y = (mob ? innerHeight - h - 168 : innerHeight - h - 60) + rang * 9;
    const key = `${tick8}|${qt}|${pw}x${ph}`;   // 尺寸项兼收 dpr 与 720 断点换卡宽
    let m = ab.memo;
    if (!m || m.key !== key) {
      if (!m) m = ab.memo = { cv: document.createElement('canvas'), key: '' };
      m.key = key;
      if (m.cv.width !== pw || m.cv.height !== ph) { m.cv.width = pw; m.cv.height = ph; }
      const cc = m.cv.getContext('2d');
      cc.setTransform(1, 0, 0, 1, 0, 0);
      cc.clearRect(0, 0, m.cv.width, m.cv.height);
      cc.setTransform(dpr, 0, 0, dpr, pad * dpr, pad * dpr);
      abZeichnen(cc, bleiStift(cc, tick8, 'graphite', .5), ab, w, band, h, qt, mob);
    }
    ctx.save();
    // 吐片过场：新卡从屏底滑入落位（拍立得「咔哒吐出来」那半秒）——只在贴回层做位移/旋转/透明，
    // 不碰 memo 键（烘焙内容不变）；白闪未褪的 0.22s 与前段并行，读作「闪光灯下显影」。
    // 0.45s 收尾：draft 卡片 1.1s 才弹，不打架；lder 卡 rang 换位 9px 直接就位（垫底牌无人看）
    let dy = 0, alpha = rang ? .55 : 1;
    if (ab.geboren != null && t - ab.geboren < .45) {
      const u = Math.min(1, Math.max(0, (t - ab.geboren) / .45));   // 首帧 rAF 时间戳可早于点击时刻（vsync 竞态）：Math.max 归零当 u=0 从屏底起步，不先原地闪现一帧
      const e = 1 - Math.pow(1 - u, 3);   // 先快后慢：顶出来那下最急、落定最缓
      dy = (1 - e) * 90;
      alpha *= .25 + .75 * e;
    }
    ab.zeigDy = dy;   // 调试记账（__foto 可读）：断言吐片在滑/已落定，不靠像素采样（孩子们画在贴纸前会污染墨量）
    ctx.globalAlpha = alpha;
    ctx.translate(x + w / 2, y + dy + h / 2);
    ctx.rotate((idx % 2 ? -1 : 1) * (.025 + rang * .01) + (dy > 0 ? (dy / 90) * .12 : 0));
    ctx.translate(-w / 2, -h / 2);
    ctx.drawImage(ab.memo.cv, -pad, -pad, w + pad * 2, h + pad * 2);
    ctx.restore();
  });
}

// 拍照快门：白闪一帧
function zeichneBlitz(t) {
  if (!sprungT || phase === 'idle') return;
  const d = t - sprungT;
  if (d < 0 || d > .22) return;
  ctx.save();
  ctx.globalAlpha = (1 - d / .22) * .75;
  ctx.fillStyle = '#fffef8';
  ctx.fillRect(0, 0, innerWidth, innerHeight);
  ctx.restore();
}

// 拥有栏：左下角逐个排开（~48px 小卡；手机端卡片缩小并上移，避开折行的按钮条）。
// 结算 2s 窗（banner 同拍）里生效道具点名：那几张卡随窗淡出地轻抬 3px、名下两道强调线、名字转墨色——
// 「这张照片用了哪些道具」在托盘上一眼可对（贴纸卡里入镜的 feld 与这里是同一批 besitz 引用）
function besitzLayout(i) {   // 绘制与长按命中共用一套坐标（kartenLayout/karteBei 分离式同款）
  const mob = innerWidth < 720;
  const cw = mob ? 40 : 48, ch = mob ? 40 : 56;
  return { x: 26 + i * (cw + 10), y: innerHeight - (mob ? 90 : 76), cw, ch, mob };
}
function besitzBei(px, py) {   // ±4px 容差：点名窗内卡抬 3px 也要按得中
  for (let i = 0; i < besitz.length; i++) {
    const b = besitzLayout(i);
    if (px >= b.x - 4 && px <= b.x + b.cw + 4 && py >= b.y - 4 && py <= b.y + b.ch + 4) return i;
  }
  return -1;
}
function zeichneBesitz(t) {
  if (!besitz.length) return;
  const st = requisitStift(t);
  const aktiv = (ergebnis && t < bannerBis && ergebnis.feld) ? ergebnis.feld : null;
  const fenster = aktiv ? Math.max(0, Math.min(1, (bannerBis - t) / 2)) : 0;
  besitz.forEach((item, i) => {
    const an = aktiv && aktiv.includes(item);
    const { x, y: y0, cw, ch, mob } = besitzLayout(i);
    const y = y0 - (an ? fenster * 3 : 0);
    ctx.save();
    kartonRect(x, y, cw, ch, 6);
    ctx.fillStyle = 'rgba(246,243,237,.8)';
    ctx.fill();
    ctx.restore();
    if (besitz[i] === besitzDruckItem) {   // 按住中轻压暗：长按的前 0.4s 也读得出「按到了」
      ctx.save();
      kartonRect(x, y, cw, ch, 6);
      ctx.fillStyle = 'rgba(42,38,32,.07)';
      ctx.fill();
      ctx.restore();
    }
    st.line([[x + 5, y], [x + cw - 5, y]], 1, { label: 320 + i, alpha: .4 });
    st.line([[x + 5, y + ch], [x + cw - 5, y + ch]], 1, { label: 321 + i, alpha: .4 });
    if (an) {
      st.line([[x + 4, y + ch + 3], [x + cw - 4, y + ch + 3]], 1, { label: 328 + i, alpha: .55 * fenster, eckig: true });
      st.line([[x + 8, y + ch + 6], [x + cw - 8, y + ch + 6]], .8, { label: 329 + i, alpha: .3 * fenster, eckig: true });
    }
    ctx.save();
    ctx.translate(x + cw / 2, y + ch / 2 - 3);
    REQUISITEN[item.familie].draw(st, 0, 0, mob ? 34 : 42, item.params);
    ctx.restore();
    ctx.save();
    ctx.font = (mob ? 8 : 9) + 'px "Kaiti", "STKaiti", "楷体", serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#a89f93';
    ctx.fillText(REQUISITEN[item.familie].name, x + cw / 2, y + ch - (mob ? 8 : 9));
    if (an) {   // 墨字盖灰字、alpha 随窗起灭：名字转墨与抬升/强调线同一口气衰减，窗末不再硬跳回灰
      ctx.globalAlpha = fenster;
      ctx.fillStyle = '#2e2839';
      ctx.fillText(REQUISITEN[item.familie].name, x + cw / 2, y + ch - (mob ? 8 : 9));
    }
    ctx.restore();
  });
}

/* 长按托盘卡的效果小注（顶层趟，悬停小注同层）：效果说明收进托盘后就只在结算窗见得到——
 * 长按是唯一的回看出口。一行 Courier 灰抄 draft 大卡 desc 的语言（同一句话换了个地方出现），
 * 前 .15s 淡入末 .4s 淡出；卡被 FIFO 弹出即原地清槽（indexOf 存活判定） */
function zeichneBesitzInfo(t) {
  const idx = besitz.indexOf(besitzInfo.item);
  if (idx < 0 || t > besitzInfo.bis) { besitzInfo = null; return; }
  const b = besitzLayout(idx);
  const alt = Math.min(1, (t - besitzInfo.von) / .15, (besitzInfo.bis - t) / .4);
  ctx.save();
  ctx.globalAlpha = Math.max(0, alt);
  ctx.font = '10px "Courier New", ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#7a7268';
  ctx.fillText(REQUISITEN[besitzInfo.item.familie].desc(besitzInfo.item.params),
    Math.max(64, Math.min(b.x + b.cw / 2, innerWidth - 64)), b.y - 14);   // 中心左右各钳 64：手机首卡中心 46 不出左缘、末卡长 desc 不出右缘
  ctx.restore();
}

/* 打盹传染：孩子自然入睡后 1-2s，同排最近的平静邻座 ~40% 也跟着打起盹（crowd 喷嚏传染的表情级同族）。
 * 队列照 crowd.js niesAnsteck 语义：存 kind 引用 + 绝对时刻、到点即删、fire 前重验——换班清 kinder 后
 * indexOf 得 -1 自然丢弃不悬空。防链式用最简法：只有自然 laune 分支（要求 laune 为空才进）会入队，
 * 传染设下的 laune 永远到不了入队点——一代即止，无需 crowd 的 niesKontakt 代际标记。 */
const schlafAnsteck = [];
// 同排最近的在场邻座（x = W*((i+.5)/5) 线性，同排 |Δplatz| 最小即横向最近）
function naechsterNachbar(i) {
  const reihe = Math.floor(kinder[i].platz / KINDER_PRO_REIHE);
  let best = -1, bestD = 1e9;
  kinder.forEach((k, j) => {
    if (j === i || k.zustand !== 'da') return;
    if (Math.floor(k.platz / KINDER_PRO_REIHE) !== reihe) return;
    const d = Math.abs(k.platz - kinder[i].platz);
    if (d < bestD) { bestD = d; best = j; }
  });
  return best;
}
function schlafAnsteckung(i, t) {
  const j = naechsterNachbar(i);
  if (j < 0) return;
  schlafAnsteck.push({ wer: kinder[j], von: kinder[i], bei: t + 1 + Math.random() });
}
function schlafAnsteckTick(t) {
  for (let k = schlafAnsteck.length - 1; k >= 0; k--) {
    const e = schlafAnsteck[k];
    if (t < e.bei) continue;
    schlafAnsteck.splice(k, 1);
    if (phase !== 'idle') continue;                      // 过场（拍照/换班）里不入睡
    if (e.von.laune !== 'schlaeft') continue;            // 源头已醒/被覆盖：检测发生在「仍睡着」那一刻
    const i = kinder.indexOf(e.wer);
    if (i < 0) continue;                                 // 换班把人清走了
    const n = e.wer;
    if (n.zustand !== 'da' || n.face !== 'ruhig'         // laune 段同款守卫：被选/长按换脸/小情绪/新来的怕都让位
      || gewaehlt.has(i) || n.schuechternVon || t < n.schuechternBis
      || t - n.tippVon < 2.2) continue;                  // 垫脚表演中不入睡
    if (Math.random() >= .4) continue;
    n.laune = 'schlaeft'; n.face = 'schlaeft';           // 复用既有 laune 回收：launeBis 到点主循环自动还原 ruhig
    n.launeBis = t + 2 + Math.random() * 2;
    n.naechsteLaune = n.launeBis + 7 + n.launeWuerfel() * 18;   // 醒来别立刻又掷情绪
  }
}

/* ================= 下课铃 ================= */

function glockeTick(t) {
  if (t < glockeNaechste) return;
  if (phase !== 'idle') { glockeNaechste = t + 8; return; }   // 过场中等 idle：稍后再响
  glockeBis = t + 1.2; glockeT = t;
  glockeX = innerWidth * .62; glockeY = 26;   // 顶带空白：桌面总分 y64 居中、移动端总分靠左，.62 处两边都空
  glockeNaechste = t + 40 + Math.random() * 35;
}

/* 铃本体：画布顶缘垂下一根短线的小手绘铃（窄肩宽裙的钟形轮廓+铃口+铃舌），
 * 响时绕挂点晃两下收停（摆角先急后缓、窗末归零）。架子线同层墙件，8fps 换笔同款 */
function zeichneGlocke(t) {
  if (t >= glockeBis) return;
  const dauer = t - glockeT;
  const aussch = Math.sin(dauer * 11) * .32 * Math.pow(1 - dauer / 1.2, 1.4);
  const s = wandPenne(t);
  ctx.save();
  ctx.translate(glockeX, 4);   // 挂点钉在画布顶缘
  ctx.rotate(aussch);
  s.zug([{ x: 0, y: 0 }, { x: 0, y: 10 }], { spur: 'glockeschnur', w: 1.1, farbe: TINTE, deckung: .7 });
  s.zug([
    { x: -7, y: 30 }, { x: -7.5, y: 22 }, { x: -5, y: 15 }, { x: -2, y: 11 },
    { x: 2, y: 11 }, { x: 5, y: 15 }, { x: 7.5, y: 22 }, { x: 7, y: 30 },
  ], { spur: 'glocke', w: 1.5, farbe: TINTE, deckung: .85 });
  s.zug([{ x: -8.5, y: 30.5 }, { x: 8.5, y: 30.5 }], { spur: 'glockerand', w: 1.5, farbe: TINTE, deckung: .85 });
  s.zug([{ x: 0, y: 31 }, { x: 0, y: 34.5 }], { spur: 'glockekloppel', w: 1.4, farbe: TINTE, deckung: .8 });
  ctx.restore();
}

/* ================= 主循环 ================= */

let vorige = 0;
function rahmen(now) {
  // __freezeT 是调试钩子：固定时间戳用来截指定状态
  const t = (typeof window !== 'undefined' && window.__freezeT != null) ? window.__freezeT : now / 1000;
  const dt = vorige ? Math.min(t - vorige, 0.05) : 0;
  vorige = t;

  phaseTick(t);
  schlafAnsteckTick(t);   // 打盹传染到点开火
  glockeTick(t);          // 下课铃到点就响

  // 过场位移（按绝对时间，冻结时间下也确定）
  for (const kind of kinder) {
    if (kind.zustand === 'geht') {
      kind.oy = (t - kind.seit) * innerHeight * .9;
    } else if (kind.zustand === 'kommt') {
      kind.ox = kind.ox0 * Math.max(0, 1 - (t - kind.seit) / .7);
      if (Math.abs(kind.ox) < 2) { kind.ox = 0; kind.zustand = 'da'; }
    }
    platzieren(kind);
  }

  papierSchnell();
  regale(t);
  zeichneGlocke(t);   // 下课铃挂顶带：架子线同层墙件
  zeichneRegalDeko(t);   // 架上陈设：站在空档里当布景，画在孩子之前形成层次
  zeichneMauernFlecken(t);
  zeichneWandGeister(t);   // 离场孩子的淡影钉在墙上：墨渍之后、孩子们之前   // 墨渍在墙上：贴纸之前、孩子们最后
  zeichneAbzuege(t);   // 贴纸照片贴在墙上：画在孩子们后面，人挡住贴纸而不是贴纸挡人

  // 后排先画（前排压住后排的脚，深度自然）
  const geordnet = [...kinder].sort((a, b) => (a.g.hinten ? 0 : 1) - (b.g.hinten ? 0 : 1));
  const qt = Math.floor(t * 12) / 12;
  // 被盯的是谁：每帧独立算（hoverKind 是事件驱动，指针静止恰恰是注视场景时它不刷新，不能复用）
  const sternKind = (pointer.active && phase === 'idle') ? kindBei(pointer.x, pointer.y) : null;
  for (const kind of geordnet) {
    // 眨眼计时（12fps 量化）；睡着的眼本是闭弧、blink 算了也被 face 短路——不排钟，醒来那拍多半立即补一眨（刚醒眨眨眼）
    if (qt > kind.naeBlink && kind.face !== 'schlaeft') {
      kind.blinkBis = qt + .14;
      kind.naeBlink = qt + 1.5 + kind.blinkWuerfel() * 4;
    }
    // 新来的孩子怕 2 秒，然后平静
    if (kind.face === 'angst' && kind.zustand === 'da' && t - kind.seit > 2) kind.face = 'ruhig';
    // 偶发小情绪：平静的孩子过一会儿自己笑一下/恼一下/哭一鼻子/打个盹
    // （只在平时发生；被选中或过场会把 face 改掉，情绪就识趣地退场）
    if (kind.laune) {
      if (kind.face !== kind.laune || t > kind.launeBis) {
        if (kind.face === kind.laune) kind.face = 'ruhig';
        kind.laune = null;
      }
    } else if (phase === 'idle' && kind.zustand === 'da' && kind.face === 'ruhig'
      && t - kind.tippVon > 2.2   // 垫脚表演中不塞情绪（姿态彩蛋与情绪互斥）
      && !kind.schuechternVon && t >= kind.schuechternBis   // 害羞躲视线期间也不塞（躲一半突然自己哭起来就出戏了）
      && !gewaehlt.has(kinder.indexOf(kind)) && t > kind.naechsteLaune) {
      const r = kind.launeWuerfel();
      kind.laune = r < .38 ? 'froh' : r < .6 ? 'boese' : r < .78 ? 'schlaeft' : 'weint';
      kind.face = kind.laune;
      kind.launeBis = t + 1.6 + kind.launeWuerfel() * 1.9;
      kind.naechsteLaune = kind.launeBis + 7 + kind.launeWuerfel() * 18;
      if (kind.laune === 'schlaeft') schlafAnsteckung(kinder.indexOf(kind), t);   // 入睡即排邻座延迟检测（1-2s 后且源仍睡着才开火）
    }
    // 后排垫脚偷看：独立钟（不进 laune 池——那是情绪，这是姿态；laune 表达不了「仅后排」）
    else if (kind.g && kind.g.hinten && phase === 'idle' && kind.zustand === 'da' && kind.face === 'ruhig'
      && !gewaehlt.has(kinder.indexOf(kind)) && t > kind.naechsteTipp) {
      kind.tippVon = t;
      kind.naechsteTipp = t + 14 + strom(kind.rec.seed, 'tipp').n() * 24;
    }
    // 垫脚包络：.3s 踮起（缓出=小心踮）→ 1.3s 撑住 → .3s 落回；读时算，不落状态
    const tippDt = t - kind.tippVon;
    const tipp = tippDt >= 0 && tippDt < 1.9
      ? (tippDt < .3 ? smooth(tippDt / .3)
        : tippDt > 1.6 ? smooth((1.9 - tippDt) / .3) : 1)
      : 0;
    // 害羞判定：指针停在命中域（与点选/悬停同椭圆）连续 >2s 才算「被注视」；扫过/离开即清零重计；
    // face!=='ruhig'（被选中/长按换脸/小情绪）不触发——tipp 同款守卫（ruhig 配方眼型才有瞳点，躲视线才看得见）
    const angesehen = sternKind === kind && kind.zustand === 'da' && kind.face === 'ruhig'
      && !gewaehlt.has(kinder.indexOf(kind));
    if (angesehen) {
      if (!kind.angestarrtSeit) kind.angestarrtSeit = t;
      else if (t - kind.angestarrtSeit > 2 && !kind.schuechternVon && t - kind.tippVon > 2.2) {   // 垫脚表演中不触发（laune 同款守卫）——触发会拿 hop 叠加蹲势在踮脚上，包络糊
        kind.schuechternVon = t;              // 触发：往复躲/瞄的相位零点
        kind.hopT = t; kind.hopAmp = -.07;    // 小瑟缩一下（waehle 满员「往下一蹲」-.12 的轻量版）
      }
    } else {
      kind.angestarrtSeit = 0;                // <2s 离开=白盯，重新累计
      if (kind.schuechternVon) { kind.schuechternVon = 0; kind.schuechternBis = t + .3; }   // 离开：0.3s 余韵
    }
    // 视线：指针凑近就盯着指针看，否则各自慢慢东张西望
    let zx, zy;
    if (pointer.active && kind.zustand === 'da'
      && Math.hypot(pointer.x - kind.x, pointer.y - (kind.footY - kind.k * .9)) < kind.k * 7) {
      zx = clamp((pointer.x - kind.x) / (kind.k * 2.4), -1, 1);
      zy = clamp((pointer.y - (kind.footY - kind.k)) / (kind.k * 2.4), -1, 1);
    } else {
      const w = t * .45 * kind.rec.anim.tempo + kind.rec.anim.phase;
      zx = Math.sin(w) * .65 + Math.sin(w * 2.3 + 1.6) * .35;
      zy = Math.sin(w * .8 + 2.2) * .4;
    }
    if (t < kind.kameraBis) { zx = 0; zy = 0; }   // 看镜头：视线目标归正，gleit 自带平滑转向
    else if (tipp > 0) { zx = 0; zy = 0; }        // 垫脚偷看：表演期间视线也归正（kamera > tipp > 害羞 > 指针 > 游走）
    else if (kind.schuechternVon || t < kind.schuechternBis) {
      // 害羞躲视线：1.6s 一轮——躲 1.2s + 偷瞄 0.4s（回看一眼发现还在被盯，慌忙移开）；
      // 余韵期（无相位零点）只躲不瞄；gleit 把方波边沿柔成瞟动
      if (kind.schuechternVon && (t - kind.schuechternVon) % 1.6 >= 1.2) {
        zx = clamp((pointer.x - kind.x) / (kind.k * 2.4), -1, 1);   // 偷瞄：回看指针（与跟随同式）
        zy = clamp((pointer.y - (kind.footY - kind.k)) / (kind.k * 2.4), -1, 1);
      } else {
        zx = -Math.sign(pointer.x - kind.x || 1) * .7;              // 躲：背向指针瞟开（正上方躲右）
        zy = .3;                                                     // 略垂眼更怯
      }
    }
    else if (t < glockeBis) {   // 下课铃：那 1.2s 全班看向铃（kamera > tipp > 害羞 > 铃 > 指针/游走——占着的都让铃）
      zx = clamp((glockeX - kind.x) / (kind.k * 2.4), -1, 1);
      zy = clamp((glockeY - (kind.footY - kind.k)) / (kind.k * 2.4), -1, 1);
    }
    const gleit = 1 - Math.exp(-dt * 8);
    kind.bx += (zx - kind.bx) * gleit;
    kind.by += (zy - kind.by) * gleit;
    // 弹跳：选中 .3k、拍照 .5k，正弦起落
    const hopDt = t - kind.hopT;
    const hop = hopDt >= 0 && hopDt < .7
      ? -Math.sin(hopDt / .7 * Math.PI) * kind.hopAmp * kind.k
      : 0;
    const kamera = t < kind.kameraBis;   // 摆姿势：平静脸（各自配方眼型保留瞳点，视线才看得见）+ 不眨眼
    // 魇出场墨晕：来临那 .7s，脚下一圈纸上洇开的淡墨——跟着孩子滑入（魇拖着它自己的暗），
    // 随入场淡出。形状只吃 rec.seed（kreisPts 的 wobble 不吃时间，不逐帧重掷），只有 alpha 在动；
    // 不问介质（同墙影「墙记的是人来过」的立场——是魇的氛围，不是介质渗漏）。
    // 扁椭圆（ry=.4rx 地面透视）只填不描、三片 wobble 圆叠出洇开边缘——参数全抄墙墨渍一族
    if (kind.rec.art === 'alp' && kind.zustand === 'kommt') {
      const e = t - kind.seit;
      const a = Math.min(1, e / .18) * Math.max(0, 1 - e / .7);   // .18s 洇开 → .7s 随入场收干
      if (a > 0) {
        const fluss = 1 + .12 * Math.min(1, e / .7);              // 墨缓缓往外洇一圈（+12%）
        ctx.save();
        [[0, .015, .6], [.3, .05, .33], [-.32, .065, .25]].forEach(([fx, fy, fr], j) => {
          const pts = kreisPts(kind.x + fx * kind.k, kind.footY + fy * kind.k,
            fr * kind.k * fluss, fr * kind.k * .4 * fluss, 12, .22, kind.rec.seed + j * 17);
          ctx.beginPath();
          pts.forEach((p, q) => (q ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
          ctx.closePath();
          ctx.fillStyle = `rgba(42,38,32,${.22 * a})`;
          ctx.fill();
        });
        ctx.restore();
      }
    }
    drawDoodle(ctx, kind.rec, kind.x, kind.footY, kind.k, t, { blink: kamera ? false : qt < kind.blinkBis, hop, tipp, face: kamera ? 'ruhig' : kind.face, blick: { x: kind.bx, y: kind.by } });
    zeichneName(kind);
  }
  for (const i of gewaehlt) {
    if (kinder[i].zustand === 'da') zeichneWahl(kinder[i], t);
  }
  // 悬停小注顶层趟：主循环与选中圈都画完再补——不再被后画的前排身体盖角；
  // indexOf 守卫挡掉换班清空 kinder 后 hoverKind 悬空引用旧坐标的边角
  if (phase === 'idle' && hoverKind && hoverKind.zustand === 'da'
    && kinder.indexOf(hoverKind) >= 0) zeichneNotiz(hoverKind);
  if (besitzInfo) zeichneBesitzInfo(t);

  zeichneGesamt();
  zeichneZiel(t);
  zeichneBanner(t);
  zeichneBesitz(t);
  zeichneDraft(t);
  zeichneBlitz(t);
  requestAnimationFrame(rahmen);
}

function resize() {
  dpr = Math.min(devicePixelRatio || 1, 2);   // 跨 DPI/浏览器缩放后位图不糊
  canvas.width = Math.floor(innerWidth * dpr);
  canvas.height = Math.floor(innerHeight * dpr);
  canvas.style.width = innerWidth + 'px';
  canvas.style.height = innerHeight + 'px';
  for (const kind of kinder) {
    if (kind.zustand === 'kommt') kind.ox0 = (kind.platz % KINDER_PRO_REIHE < 2.5 ? -1 : 1) * innerWidth * .3;   // 入场半途缩窗：起点按新窗宽重算，别从旧坐标凭空走入
    platzieren(kind);
  }
}
addEventListener('resize', resize);
resize();
requestAnimationFrame(rahmen);

/* 调试钩子：无头验证用 */
window.__foto = {
  waehle: (i) => waehle(kinder[i], performance.now() / 1000),
  knips: () => knips(performance.now() / 1000),
  kinder: () => kinder.map((k) => ({ platz: k.platz, zustand: k.zustand, name: k.name, art: k.rec.art, media: k.rec.media })),
  gesichter: () => kinder.map((k) => k.face).join(','),
  phase: () => phase,
  stand: () => ({ gesamt, jahrbuch: [...jahrbuch], besitz: besitz.length }),
  zuruecksetzen: () => { try { window.localStorage.removeItem(SPEICHER_KEY); } catch (e) {} gesamt = 0; jahrbuch.clear(); besitz.length = 0; },   // 无头测试用清档
  _kinder: kinder,              // 测试用：可直接改 rec.media / face
  draft: () => draftStart(performance.now() / 1000),   // 强制弹出二选一
  pickDraft: (i) => draftPick(i, performance.now() / 1000),
  besitz: () => besitz.map((b) => b.familie),
  abzuege: () => abzuege.length,
  flecken: () => mauernFlecken.length,
  jahr: () => [...jahrbuch],   // 毕业年鉴：已收录牌型（无头验证 7/7 与首录判定）
  filter,
};
