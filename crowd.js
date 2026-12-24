/* 纸上的小人 · 一群朋友 —— 仿 name-me（little followers）
 * app.js 只当引擎用（与合影模式同法），排版与主循环在这里：
 *   · 底部手绘滑块 1~500，非线性映射到 1~N 个可见的人，末位分数淡入；
 *   · 拖拽直接跟手，松手/键盘后 180ms 吸附到整数；
 *   · 拉满 500：全员循环起跳 + 手绘烟花，离开最大值即停；
 *   · URL 参数 ?count=N 可直接开场；人少时（≤12）报得出每个人的名字。
 */

/* ================= 站位与人群 ================= */

// 六档深度，后→前：越靠前个头越大、人数越少（站位本身按 name-me 式散点，见 platzeLegen）
const REIHEN_FAKTOR = [.6, .7, .82, .95, 1.1, 1.28];
const REIHEN_ZAHL = {
  breit: [10, 10, 9, 8, 6, 5],    // ≥1100px：48 人
  mittel: [9, 9, 8, 7, 5, 4],     // ≥720px：42 人
  schmal: [7, 7, 6, 6, 4, 4],     // 窄屏：34 人
};
const BODEN_RAUM = 158;    // 底部给滑块留的地
const TITEL_RAUM = 150;    // 顶部给标题+导航行留的天——150：容下 #zaehler 计数带（top118+行高+2.5°旋转底缘约 140）再留最坏后排深度抖动的 2-3px

let saat = (() => {   // 人群种子（换一群时重掷）；?seed=N 深链同群（avatar/clip 同法），0/负/非数字回默认 91
  const s = parseInt(new URLSearchParams(location.search).get('seed'), 10);
  return Number.isFinite(s) && s > 0 ? s : 91;
})();
let leute = [];            // Head 实例，下标 = 站位（绘制顺序：后→前）
let plaetze = [];          // { x, bodenY, mass, rang }

// 头心到脚底的世界单位（与单人排版同一个公式）
const fussWelt = (h) => {
  const k = h.dna.kopf, kopfH = k.ry * 1.9;
  return k.ry + .16 + h.dna.koerper.ratio * kopfH;
};

function platzeLegen() {
  const plan = innerWidth >= 1100 ? REIHEN_ZAHL.breit
    : innerWidth >= 720 ? REIHEN_ZAHL.mittel : REIHEN_ZAHL.schmal;
  const R = plan.length;
  const anzahl = plan.reduce((a, b) => a + b, 0);
  // 窗口变宽只会在边上长出新面孔；变窄则从队尾收回
  // （跨过 720/1100 宽度档时人数变了，站位会整体重排；同档内 resize 稳定）
  while (leute.length < anzahl) leute.push(new Head(saat + leute.length * 7));
  leute.length = anzahl;
  for (const h of leute) if (!h.tier) headCache(h);

  const rand = innerWidth * .04 + 14;
  const spanX = innerWidth - rand * 2;
  const bodenVorn = innerHeight - BODEN_RAUM;
  // 个头基准：最挤的一档也要塞得下（2.9 ≈ 平均肩宽 × 安全边）；散点比整行多浪费一成宽度
  let mass0 = Infinity;
  for (let r = 0; r < R; r++) {
    mass0 = Math.min(mass0, spanX / (plan[r] * REIHEN_FAKTOR[r] * 2.9 * 1.1));
  }
  // 天花板：最高的人（连帽子带名字）不许钻进标题区；超矮窗口（内嵌 iframe 等）兜底为正值，免得负缩放把人倒画
  let spanntMax = 0;
  for (const h of leute) if (!h.tier) spanntMax = Math.max(spanntMax, raumBedarf(h).oben + fussWelt(h) + .4);   // 动物个矮不顶天，不进身高预算
  const sumF = REIHEN_FAKTOR.slice(1).reduce((a, b) => a + b, 0);
  mass0 = Math.max(3, Math.min(mass0, (bodenVorn - TITEL_RAUM) / (.48 * sumF + spanntMax * REIHEN_FAKTOR[0])));
  // 量化约 2%：步长取 2 的幂（网格锚在绝对刻度上），同档窗口尺寸算出同一 mass0，
  // resize 不再全员重画精灵。向下取整——量化只会更小，不会重新突破标题/横向硬上限；
  // 步长不能取 mass0*.02 本身——round(x/x)=x 恒等，等于没量化
  const stufe = Math.max(.2, Math.pow(2, Math.round(Math.log2(mass0 * .02))));
  mass0 = Math.floor(mass0 / stufe) * stufe;

  /* name-me 式自由站位：深度仍按六档出发（各档人数/个头比例照旧），但位置
   * 由"中心偏置 + 碰撞拒绝"采样散开——远看是一群人围着，不再是整齐的六排。
   * 布局只取决于（种子、人数），resize 时同一张脸仍站在同一个相对位置。 */
  const quer = strom(saat + anzahl * 97, 'haufen');
  const bodenHinten = bodenVorn - .48 * sumF * mass0;
  const spanBoden = bodenVorn - bodenHinten;
  const massVon = (v) => mass0 * (REIHEN_FAKTOR[0] + (REIHEN_FAKTOR[R - 1] - REIHEN_FAKTOR[0]) * v);

  const roh = [];
  // 前排先落位（第一个朋友站前排正中），再往后排撒——中心先被占住，聚堆感更强
  for (let r = R - 1; r >= 0; r--) {
    const vb = r / (R - 1);
    for (let k = 0; k < plan[r]; k++) {
      let wahl = null, wahlStand = -1;
      for (let versuch = 0; versuch < 36; versuch++) {
        // 前排头一个：先在正中 ±6% 挑位置，领衔的朋友一定站 C 位；
        // 其余人均匀散开、再按第二个随机把幅度往中间收（边上来得稀）
        const u = (r === R - 1 && k === 0 && versuch < 12)
          ? .5 + quer.range(-1, 1) * .06
          : .5 + quer.range(-1, 1) * .5 * (1 - .34 * Math.abs(quer.range(-1, 1)));
        // 深度从本档基准出发抖动 ±0.78 档，前后排的边界糊掉
        const v = clamp(vb + quer.range(-1, 1) * .78 / (R - 1), 0, 1);
        const m = massVon(v);
        const x = rand + u * spanX;
        const bodenY = bodenHinten + v * spanBoden;
        // 分离度 = 与已落位者两轴约束里最差的一个（≥1 即肩距与遮挡双达标）
        let stand = Infinity;
        for (const s of roh) {
          const dx = Math.abs(x - s.x), dy = Math.abs(bodenY - s.bodenY);
          stand = Math.min(stand, Math.max(dx / ((m + s.mass) * 1.5), dy / ((m + s.mass) * 1.05)));
        }
        if (stand >= 1) { wahl = { x, bodenY, mass: m, v }; break; }
        // 深度跨度小于遮挡半径，多数候选注定撞车：留分离度最高的那个，叠得最轻
        if (stand > wahlStand) { wahlStand = stand; wahl = { x, bodenY, mass: m, v }; }
      }
      roh.push(wahl);
    }
  }

  // 按地面深度排序：数组序 = 绘制序（后→前），leute 里的脸按这个序认领站位
  roh.sort((a, b) => a.bodenY - b.bodenY);
  plaetze = roh.map((p) => ({ ...p, rang: 0, reihe: Math.min(R - 1, Math.round(p.v * (R - 1))) }));
  // 出场序：第一个是前排正中（头一个朋友最醒目），其余从后到前、由中间向两边
  const mitte = innerWidth / 2;
  let vorn = 0, bestD = 1e9;
  plaetze.forEach((p, i) => {
    if (p.v < .82) return;
    const d = Math.abs(p.x - mitte);
    if (d < bestD) { bestD = d; vorn = i; }
  });
  plaetze.map((p, i) => ({ i, key: i === vorn ? -1 : p.v * 1e4 + Math.abs(p.x - mitte) }))
    .sort((a, b) => a.key - b.key)
    .forEach((e, rang) => { plaetze[e.i].rang = rang; });

  /* 混物种：种子在深带（v<.38，站在人后）挑两个站位放 doodle 动物——狗/猫/兔/熊，铅笔素描介质
   * （合影页班级本就全员 doodle 物种，宇宙观一致）。深带整体包揽最靠前的出场序，从中再优先挑
   * 出场序最前的槽（深而居中）——十二三个朋友时毛朋友必然在场，不用拉到几十人才偶遇。
   * 动物不演戏不被逗不围观不报名：无 akName 天然被全部社交候选过滤跳过，站着呼吸眨眼就够 */
  {
    const tr = strom(saat + 555, 'tiere');
    const tief = plaetze.map((p, i2) => ({ i: i2, v: p.v, key: p.v * 1e4 + Math.abs(p.x - innerWidth / 2) }))
      .filter((q) => q.v < .38).sort((a, b) => a.key - b.key).slice(0, 12).map((q) => q.i);
    for (let n = 0; n < 2 && tief.length; n++) {
      const ix = tief.splice((tr.n() * tief.length) | 0, 1)[0];
      const art = ['dog', 'cat', 'rabbit', 'bear'][(tr.n() * 4) | 0];
      const rec = doodleRecipe(saat + 9000 + ix * 13, { art, media: 'graphite' });
      leute[ix] = { tier: true, rec, blinkWuerfel: strom(rec.seed, 'blinzeln').n, naeBlink: 1 + tr.n() * 4, blinkBis: 0 };
    }
  }

  // 报得上名字的前 12 人：名字带离得太近的往下错一行（名字画在人群之上，见 rahmen）
  // 逐级试 17/34/51 直到与所有已放好的名字都错开——只抬一档时三连撞会让两名字落回同一档
  const gesetzt = [];
  for (const p of plaetze.filter((q) => q.rang <= 12).sort((a, b) => a.bodenY - b.bodenY)) {
    p.nameHub = 0;
    const py = p.bodenY + p.mass * .3;
    for (let hub = 0; hub <= 51; hub += 17) {
      p.nameHub = hub;
      if (!gesetzt.some((b) => Math.abs(p.x - b.x) < 64
        && Math.abs(py + hub - (b.bodenY + b.mass * .3 + b.nameHub)) < 17)) break;
    }
    gesetzt.push(p);
  }

  plaetze.forEach((p, i) => {
    const h = leute[i];
    h.mass = p.mass;
    h.cx = p.x;
    h.cy = h.tier ? p.bodenY - p.mass * 1.6 : p.bodenY - fussWelt(h) * p.mass;
    h.nameY = p.bodenY + p.mass * .3;
  });
}

/* ================= 计数：1~500 → 1~N ================= */

// 幂次映射：小数目段灵敏（第 2 个朋友约在 51 出现），大数目段每人都值好几个
function sichtbarAus(w) {
  return 1 + (leute.length - 1) * Math.pow((w - 1) / 499, 1.65);
}
// 逆映射（幂函数严格单调，逆唯一）——键盘步进定义在「人数域」再映射回滑块值，
// 否则从 1 连按 49 次右箭头才见到第二个人（WAI-APG：非线性滑块按映射值步进）
function sichtbarEin(s) {
  const n = Math.max(1, leute.length - 1);
  return 1 + 499 * Math.pow((clamp(s, 1, leute.length) - 1) / n, 1 / 1.65);
}

let wert = 1, ziel = 1;      // wert 连续（拖拽/吸附中），ziel 是整数目标
let ziehe = false;           // 指针正握着手柄
let schnappVon = 0, schnappBis = 0, schnappT = -1;   // 松手/键盘后的整数吸附
let jetzt = 0;

function snappZu(n) {
  ziel = Math.round(clamp(n, 1, 500));
  schnappVon = wert;
  schnappBis = ziel;
  schnappT = jetzt;
}

// URL 参数 ?count=N 直接开场
{
  const n = parseInt(new URLSearchParams(location.search).get('count'), 10);
  if (n >= 1 && n <= 500) wert = ziel = n;
}

/* ================= 滑块 ================= */

const schieberEl = document.getElementById('schieber');
const zahlEl = document.getElementById('zahl');
const zaehlerEl = document.getElementById('zaehler');
const andereEl = document.getElementById('andere');

const UI_PAL = makePalette({ hautT: .5, haarT: .1, akzentT: .5, tinteT: .5 });
let schiebStift = null, schiebTick = -1;
let bodenStift = null, bodenTick = -1;   // 地面线与影子的笔（与滑块同款 8fps 沸腾）

function wertAusX(x) {
  const b = schieberEl.getBoundingClientRect();
  return 1 + 499 * clamp((x - b.left) / b.width, 0, 1);
}

schieberEl.addEventListener('pointerdown', (e) => {
  ziehe = true;
  schnappT = -1;
  schieberEl.setPointerCapture(e.pointerId);
  wert = ziel = wertAusX(e.clientX);
});
schieberEl.addEventListener('pointermove', (e) => {
  if (ziehe) wert = ziel = wertAusX(e.clientX);
});
// 触屏滚动接管 / 失焦时浏览器发 pointercancel 而非 pointerup：也要正常结束拖拽，
// 否则手柄永久卡在握住态、吸附动画失效
const endeZug = () => {
  if (!ziehe) return;
  ziehe = false;
  snappZu(wert);
};
schieberEl.addEventListener('pointerup', () => endeZug());
schieberEl.addEventListener('pointercancel', () => endeZug());
schieberEl.addEventListener('lostpointercapture', () => endeZug());
schieberEl.addEventListener('keydown', (e) => {
  if (e.key === 'Home') { e.preventDefault(); snappZu(1); return; }
  if (e.key === 'End') { e.preventDefault(); snappZu(500); return; }
  const schritt = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key];   // ±10 人：满编才 34-48 人，±50 等价 Home/End
  if (schritt === undefined) return;
  e.preventDefault();
  // 步进在人数域：当前人数 ±schritt，再逆映射回滑块值；吸附校正把取整偏差沿单调方向修掉（至多一两步）
  const n = clamp(Math.round(sichtbarAus(ziel)) + schritt, 1, leute.length);
  let w = Math.round(clamp(sichtbarEin(n), 1, 500));
  while (w < 500 && Math.round(sichtbarAus(w)) < n) w++;
  while (w > 1 && Math.round(sichtbarAus(w)) > n) w--;
  snappZu(w);   // 以已提交的整数为基准，连按不会因吸附动画在飞而走丢
});

andereEl?.addEventListener('click', () => {
  saat = Math.floor(Math.random() * 1e9);
  leute = [];
  platzeLegen();
  // 回写 URL：刷新/分享保持同一群；URLSearchParams 重组——?count 共存时只动 seed 键
  const u = new URLSearchParams(location.search);
  u.set('seed', saat);
  try { history.replaceState(null, '', '?' + u.toString()); } catch (e) { /* file:// 可能拒绝 */ }
});

// 分享：把这一群（种子+当前人数）拼进 URL 复制——收到的人打开就是同一群朋友（?seed/?count 深链早已支持，
// 这里补上入口）。file:// 下 navigator.clipboard 常被拒，临时输入框兜底一套（avatar/clip 页同款）
const teilenEl = document.getElementById('teilen');
let teilenZurueck = 0;
teilenEl?.addEventListener('click', async () => {
  const basis = location.href.split(/[?#]/)[0];
  const url = `${basis}?seed=${saat}&count=${Math.max(1, Math.round(sichtbarAus(wert)))}`;
  let ok = false;
  try { await navigator.clipboard.writeText(url); ok = true; } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = url; ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta); ta.select();
    try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
    ta.remove();
  }
  teilenEl.textContent = ok ? '已 复 制' : '复制失败';
  clearTimeout(teilenZurueck);
  teilenZurueck = setTimeout(() => { teilenEl.textContent = '分 享'; }, 1400);
});

// 点人群里的人逗他挥手：站满的人里挑椭圆命中最近的一个，一次挥手（2.2s）后自动回站立；
// 精灵 key 含 akName，换动作自动触发该人重画（庆祝期间由 feierTick 接管，无需特判）
canvas.addEventListener('click', (e) => {
  const sicht = sichtbarAus(wert);
  let best = -1, bestD = 1e9;
  for (let i = 0; i < plaetze.length; i++) {
    const p = plaetze[i], h = leute[i];
    if (clamp(sicht - p.rang, 0, 1) < 1) continue;   // 还没站稳的不逗
    if (h.tier) continue;   // 毛朋友不接逗弄（没有动作系统）——戳了没反应反而像坏了
    const dx = (e.clientX - p.x) / (p.mass * 1.8);   // 椭圆半宽：肩宽加一点余量
    const dy = (e.clientY - (p.bodenY - fussWelt(h) * p.mass * .5)) / (fussWelt(h) * p.mass * .6);
    const d = Math.hypot(dx, dy);
    if (d < 1 && d < bestD) { bestD = d; best = i; }
  }
  if (best >= 0) {
    const jetzt = performance.now() / 1000;
    // 连点节流（同单人页 waehleAktion 规则）：0.25s 过渡期内重复点同一人会把挥手起手反复重掷、冻在插值半路
    if (!(leute[best].akName === 'wave' && jetzt - leute[best].akSeit < .25)
      && !/^highfive/.test(leute[best].akName)    // 击掌是双人戏：戳走一人=另一人对空气拍，忍到 1.4s 演完
      && leute[best].akName !== 'sneeze')         // 喷嚏戳掉会静默掐灭传染判定，也忍到 1.5s 演完
      leute[best].setAktion('wave', jetzt, AKTIONEN.wave.periode);
  }
});

function schieberZeichnen(t) {
  const b = schieberEl.getBoundingClientRect();
  const tick = Math.floor(t * 8);
  if (schiebTick !== tick) {
    schiebStift = makeStift(ctx, 4242, UI_PAL.tinte, 1, tick);
    schiebTick = tick;
  }
  const U = 42;                 // 1 世界单位 = 42px，笔画粗细与头部一致的语言
  const L = b.width / U;
  const p = (wert - 1) / 499;
  const hx = L * p;
  const s = schiebStift;
  ctx.save();
  ctx.translate(b.left, b.top + b.height / 2);
  ctx.scale(U, U);
  // 轨道：上下双线围出一条槽
  s.zug([{ x: 0, y: -.12 }, { x: L, y: -.12 }], { spur: 'bahnO', w: .05, deckung: .75, eckig: true });
  s.zug([{ x: 0, y: .12 }, { x: L, y: .12 }], { spur: 'bahnU', w: .04, deckung: .5, eckig: true });
  // 刻度：1 / ¼ / ½ / ¾ / 500
  for (let i = 0; i <= 4; i++) {
    const x = L * i / 4, lang = (i === 0 || i === 4) ? .28 : .16;
    s.zug([{ x, y: .12 }, { x, y: .12 + lang }], { spur: 'tick' + i, w: .045, deckung: .6, eckig: true });
  }
  // 进度：斜排线像铅笔涂满，用的是调色板里的暖橘红
  for (let x = .12; x < hx - .1; x += .34) {
    s.zug([{ x, y: -.1 }, { x: x + .22, y: .1 }], { spur: 'schr' + (Math.round(x * 3) % 3), w: .032, deckung: .5, farbe: UI_PAL.akzent, eckig: true });
  }
  // 手柄：一个会抖的小圆钮，握住时胀一点
  const r = (ziehe ? .54 : .45) + Math.sin(t * 9) * .012;
  const kreis = [];
  for (let i = 0; i <= 14; i++) {
    const a = i / 14 * TAU;
    kreis.push({ x: hx + Math.cos(a) * r, y: Math.sin(a) * r });
  }
  s.zug(kreis, { spur: 'griff', w: .06, geschlossen: true, deckung: .95, spitz: .3 });
  s.zug([{ x: hx, y: -r * .6 }, { x: hx, y: r * .6 }], { spur: 'griffStrich', w: .05, deckung: .8, eckig: true });
  ctx.restore();
  // 端点数字（屏幕像素层，与页面 Courier 小字一致）
  ctx.save();
  ctx.font = '12px "Courier New", monospace';
  ctx.fillStyle = '#a89f93';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('1', b.left, b.top + b.height / 2 + 20);
  ctx.fillText('500', b.left + b.width, b.top + b.height / 2 + 20);
  ctx.restore();
}

let letzteZahl = -1;
function uiSync() {
  const n = Math.round(wert);
  if (n === letzteZahl) return;
  letzteZahl = n;
  zahlEl.textContent = n;
  zaehlerEl.textContent = n + ' / 500';
  schieberEl.setAttribute('aria-valuenow', n);
  schieberEl.setAttribute('aria-valuetext', Math.round(sichtbarAus(n)) + ' 个朋友（刻度 ' + n + '）');   // 本页机关是非线性映射：刻度≠人数，报真人数
}

/* ================= 庆祝：满 500 全员起跳 + 烟花 ================= */

let feier = false;
let sprungBei = 0, raketenBei = 0;
let feierRunde = 0;   // 庆祝拍计数：角色分配 (i+runde)%6 每拍轮换——修「同一人每拍永远同一动作」
const raketen = [];
let raketeSaat = 0;
const SPRUNG_PERIODE = 1.7;   // 起跳动作整周期（含落地回弹），重启要等它走完
// 庆祝重启节拍：等最慢的动作（挥手）跑完一个自然周期再全员重来，免得掐在半空
const FEIER_TAKT = Math.max(SPRUNG_PERIODE, AKTIONEN.wave.periode, AKTIONEN.dance.periode);

// 低饱和的墨水烟花：暖红、赭金、苔绿、灰紫
const KNALL = [oklch(.68, .17, 28), oklch(.74, .15, 85), oklch(.66, .13, 152), oklch(.64, .15, 300)];

function machRakete(t) {
  const r = Math.random;
  const strahlen = [];
  const n = 9 + (r() * 5 | 0);
  for (let i = 0; i < n; i++) {
    strahlen.push({ a: r() * TAU, l: .72 + r() * .38, farbe: KNALL[(r() * KNALL.length) | 0] });
  }
  return {
    x: innerWidth * (.08 + r() * .84),
    y: TITEL_RAUM + 26 + r() * Math.min(innerHeight * .3, 250),
    seit: t, dauer: .85 + r() * .45,
    radius: Math.min(innerWidth, innerHeight) * (.055 + r() * .055),
    strahlen,
    spur: 'rk' + (raketeSaat++),
  };
}

function feierTick(t) {
  const voll = wert >= 499.5;
  zaehlerEl.classList.toggle('voll', voll);   // 满 500：计数器与烟花一起换上暖橘红，拉回即复原
  if (voll && !feier) {
    feier = true;
    sprungBei = 0;
    raketenBei = 0;
  } else if (!voll) {
    if (feier) {   // true→false 只在这一帧：补一拍全员挥手告别再散，人群不再半拍被掐断冷场
      const sicht = sichtbarAus(wert);
      leute.forEach((h, i) => {
        if (h.tier) return;   // 毛朋友不参演
        if (clamp(sicht - plaetze[i].rang, 0, 1) < 1) return;   // 没站稳/不可见的不逗（同点击逗弄判据）
        h.setAktion('wave', t, AKTIONEN.wave.periode);   // 2.2s 后经引擎 akBis 自动回 stand
      });
    }
    feier = false;
    return;
  }
  // 全员周期性庆祝：多数人起跳，散着几个挥手/跳舞的，像真的在欢呼（name-me 式）
  if (t >= sprungBei) {
    leute.forEach((h, i) => {
      if (h.tier) return;   // 毛朋友不庆祝——人跳它们看着，正是动物在人群里的样子
      if (h.akBis > t + .05) return;   // 上一拍的动作还没演完：让它演完，下一拍归队
      const art = (i + feierRunde) % 6;   // 拍计数器轮换角色——同一人不再每拍永远同一动作
      const name = art === 1 ? 'wave' : art === 4 ? 'dance' : 'jump';
      // 起跳错相：每人加 taktVersatz*.5（站姿呼吸已在用的每人错相旋钮∈[0,1)）——500 人同步浪变错落起跳；
      // 未来起点引擎隐性支持（延迟窗内 motionPose f=0 定格站姿，呼吸幅度 .012 不可见）；
      // i*0.05 方案已否决：满编 25s 铺开太慢且与绘制序刚性相关
      h.setAktion(name, t + h.dna.taktVersatz * .5, AKTIONEN[name].periode);   // 各按自然周期收尾，重开时不从半空拽回
    });
    sprungBei = t + FEIER_TAKT;
    feierRunde++;   // 每拍轮转一次：6 拍里人人轮到挥手与跳舞
  }
  // 每零点几秒补一批烟花
  if (t >= raketenBei) {
    const n = 4 + (Math.random() * 3 | 0);
    for (let i = 0; i < n; i++) raketen.push(machRakete(t + Math.random() * .35));
    raketenBei = t + .72;
  }
}

/* 低人数随机小动作：滑块 ≤5 人时每 4~9s 给一个站定的可见朋友来一个小动作（挥手为主、
 * 偶尔跳/踏步）——稀疏人群不再是雕像墙。app.js 的自动动作门对 CROWD 整页关着（怕 48 人互挤），
 * 这里自设节流只挑可见站定者，精灵键含 akName 自动失效重画，akBis 到点自动回 stand */
let kleinBei = 0;
let klatsch = null;   // 进行中的击掌对（站位下标 i/j 与起拍时刻；星光层与打断守卫共用）
function kleinTick(t) {
  const sicht = sichtbarAus(wert);
  if (feier || sicht > 5.5 || ziehe) { kleinBei = t + 3; return; }   // 满编庆祝/人多大编/拖滑块时停掷并防积压
  if (t < kleinBei) return;
  kleinBei = t + 4 + Math.random() * 5;
  const kand = [];
  for (let i = 0; i < plaetze.length; i++) {
    const p = plaetze[i], h = leute[i];
    if (clamp(sicht - p.rang, 0, 1) >= 1 && h.akName === 'stand' && !h.akVon) kand.push(i);
  }
  if (!kand.length) return;
  const r = Math.random();
  if (r < .07) {   // 击掌：同排相邻、个头相近（差 12% 内掌心才对得齐）且够得着（掌心各伸 ~1.5）的两人互拍；找不到合格对回落单人链
    let bestA = -1, bestB = -1, bestDx = 1e9;
    for (let a = 0; a < kand.length; a++) for (let b = a + 1; b < kand.length; b++) {
      const pa = plaetze[kand[a]], pb = plaetze[kand[b]];
      if (pa.reihe !== pb.reihe) continue;
      if (Math.abs(pa.mass - pb.mass) > .12 * Math.min(pa.mass, pb.mass)) continue;
      const dx = Math.abs(pa.x - pb.x);
      if (dx < bestDx && dx < 1.5 * (pa.mass + pb.mass)) { bestDx = dx; bestA = a; bestB = b; }
    }
    if (bestA >= 0) {
      const [li, re] = plaetze[kand[bestA]].x < plaetze[kand[bestB]].x ? [kand[bestA], kand[bestB]] : [kand[bestB], kand[bestA]];
      leute[li].setAktion('highfiveR', t, AKTIONEN.highfiveR.periode);   // 左位者伸右臂
      leute[re].setAktion('highfiveL', t, AKTIONEN.highfiveL.periode);   // 右位者伸左臂——同一 t 同一周期，qt 量化下逐帧同步
      klatsch = { i: li, j: re, bei: t };
      return;
    }
  }
  const name = r < .48 ? 'wave' : r < .72 ? 'jump' : r < .86 ? 'walk' : r < .96 ? 'bow' : 'sneeze';   // bow 十分之一：偶见躬身谢幕；sneeze 廿五分之一：更稀有的喷嚏。pitch 会抬帽顶 .2-.3，不裁顶实靠 .95 余量——别再叠上抛
  leute[kand[(Math.random() * kand.length) | 0]].setAktion(name, t, AKTIONEN[name].periode);
}

/* 看热闹伪指针：动作起手后其余站定者看向演员（头转 ±.36 rad——视线是最强注意线索，瞳孔 1-4px 桌面后排看不清）。
 * update 的指针分支只用 active/x/y 三字段不存引用（clip TOTER_ZEIGER 同款先例）；
 * 放在 7·mass·.9≈6.3·mass 处：zWach 距离项（3.4·mass 醒觉圈）恒 0，不放大眼睛；模块级单例复用免逐帧建对象 */
const ZUSCHAU_ZEIGER = { active: true, x: 0, y: 0 };

/* 喷嚏传染：有人打出喷嚏的那一下，~35% 把同排横向最近的站定邻居排个 0.6-1.1s 延迟喷嚏。
 * 队列照烟花 raketen 的语义（绝对时刻、到点即删、feier 清残弹）；存 Head 引用不存站位下标
 * ——resize 会重排 plaetze 下标，Head 对象跨 resize 存活，缩编截掉也只是 indexOf 得 -1 丢弃。
 * niesKontakt 是代际标记：传染出的喷嚏不再传染，连锁一代即止（均值 .35 的分支过程本会自然熄灭，
 * 代际标记额外挡掉 A→B→A 往返的观感瑕疵） */
const niesAnsteck = [];
// 同排横向最近的站定邻居（同 reihe、站稳 sicht-rang≥1、akName==='stand'、!akVon）——喷嚏传染与鞠躬回礼共用
function naechsterStandNachbar(i) {
  const p = plaetze[i], sicht = sichtbarAus(wert);
  let best = -1, bestDx = 1e9;
  for (let j = 0; j < plaetze.length; j++) {
    if (j === i) continue;
    const q = plaetze[j], n = leute[j];
    if (q.reihe !== p.reihe) continue;                 // 同排
    if (clamp(sicht - q.rang, 0, 1) < 1) continue;     // 站稳（kleinTick 同款判据）
    if (n.akName !== 'stand' || n.akVon) continue;
    const dx = Math.abs(q.x - p.x);
    if (dx < bestDx) { bestDx = dx; best = j; }
  }
  return best;
}
function niesAnsteckung(i, t) {
  if (leute[i].niesKontakt) return;
  const best = naechsterStandNachbar(i);
  if (best < 0 || Math.random() >= .35) return;
  niesAnsteck.push({ h: leute[best], bei: t + .6 + Math.random() * .5 });
}
function niesAnsteckTick(t) {
  for (let k = niesAnsteck.length - 1; k >= 0; k--) {
    const e = niesAnsteck[k];
    if (t < e.bei) continue;
    niesAnsteck.splice(k, 1);
    if (feier) continue;                                // 满编庆祝接管：清残弹
    const i = leute.indexOf(e.h);
    if (i < 0) continue;                                // 跨档缩编把人收走了
    if (e.h.akName !== 'stand' || e.h.akVon) continue;  // 0.6-1.1s 里可能已被逗弄/掷中，开火前再验
    if (clamp(sichtbarAus(wert) - plaetze[i].rang, 0, 1) < 1) continue;
    e.h.niesKontakt = true;
    e.h.setAktion('sneeze', t, AKTIONEN.sneeze.periode);
  }
}

/* 鞠躬回礼：有人躬到最深那一下（起手 .57s，hold 段起点），同排横向最近的站定邻居 0.6-1.0s 后也回一躬
 * （礼尚往来，必回不掷概率——躬身无人回应反而读作失礼）。队列照 niesAnsteck 语义（Head 引用+绝对时刻、
 * 到点即删、feier 清残弹、fire 前重验、indexOf=-1 兜 resize）。gruesAb 是回礼代际标记：回礼者打出的 bow
 * 不再触发回礼——一往一返即止，不会沿一排无限链式对躬（kleinTick 4-9s 一掷且仅 ≤5 人，无需每波限量） */
const bowErwiderung = [];
function bowErwidern(i, t) {
  if (leute[i].gruesAb) return;   // 回礼的 bow 不再回礼（niesKontakt 同款守卫位）
  const best = naechsterStandNachbar(i);
  if (best < 0) return;
  bowErwiderung.push({ h: leute[best], bei: t + .6 + Math.random() * .4 });
}
function bowErwiderungTick(t) {
  for (let k = bowErwiderung.length - 1; k >= 0; k--) {
    const e = bowErwiderung[k];
    if (t < e.bei) continue;
    bowErwiderung.splice(k, 1);
    if (feier) continue;                                // 满编庆祝接管：清残弹
    const i = leute.indexOf(e.h);
    if (i < 0) continue;                                // 跨档缩编把人收走了
    if (e.h.akName !== 'stand' || e.h.akVon) continue;  // 0.6-1.0s 里可能已被逗弄/掷中，开火前再验
    if (clamp(sichtbarAus(wert) - plaetze[i].rang, 0, 1) < 1) continue;
    e.h.gruesAb = true;
    e.h.setAktion('bow', t, AKTIONEN.bow.periode * .8);   // 回礼短一拍（礼数：回躬更浅更短）：1.2s 掐在起身段，经 akVon 插值利落收直
  }
}

/* 有样学样：演员收工那一帧，还在看他的围观者约六成会在 0.6-1.0s 后复演同款一次——
 * 朋友间传染的热情（围观判定本就只在 ≤5.5 人的小群体触发，天然是「熟人学熟人」的场）。
 * 队列照 niesAnsteck 语义（Head 引用+绝对时刻、到点即删、feier 清残弹、fire 前重验、indexOf=-1 兜 resize）；
 * nachahmung 是复演代际标记：学来的动作收工不再传（一学即止，不会全班接力跳）；
 * highfiveR/L 是成对动作，单人复演读作残肢，不入可学集；被逗出来的 wave 也算——戳一下他、旁边人跟着学，页面才应人 */
const nachahmung = [];
function nachahmen(schauspieler, name, t) {
  if (name === 'highfiveR' || name === 'highfiveL') return;
  if (Math.random() >= .6) return;
  const sicht = sichtbarAus(wert);
  const kandidaten = [];
  for (let j = 0; j < leute.length; j++) {
    const n2 = leute[j];
    if (n2 === schauspieler || n2.schautAuf !== schauspieler || n2.schautBis <= t) continue;
    if (n2.akName !== 'stand' || n2.akVon) continue;
    if (clamp(sicht - plaetze[j].rang, 0, 1) < 1) continue;
    kandidaten.push(n2);
  }
  if (!kandidaten.length) return;
  nachahmung.push({ h: kandidaten[(Math.random() * kandidaten.length) | 0], name, bei: t + .6 + Math.random() * .4 });
}
function nachahmungTick(t) {
  for (let k = nachahmung.length - 1; k >= 0; k--) {
    const e = nachahmung[k];
    if (t < e.bei) continue;
    nachahmung.splice(k, 1);
    if (feier) continue;                                // 满编庆祝接管：清残弹
    const i = leute.indexOf(e.h);
    if (i < 0) continue;                                // 跨档缩编把人收走了
    if (e.h.akName !== 'stand' || e.h.akVon) continue;  // 0.6-1.0s 里可能已被逗弄/掷中，开火前再验
    if (clamp(sichtbarAus(wert) - plaetze[i].rang, 0, 1) < 1) continue;
    e.h.nachahmung = true;
    if (e.name === 'sneeze') e.h.niesKontakt = true;   // 学来的喷嚏是二手的：不再开传染链（否则 sneeze→复演→传染→复演 可隔代接力）
    e.h.setAktion(e.name, t, AKTIONEN[e.name].periode);
  }
}

let knallStift = null, knallTick = -1;

function raketenZeichnen(t) {
  if (!raketen.length) return;
  const tick = Math.floor(t * 8);
  if (knallTick !== tick) {
    knallStift = makeStift(ctx, 7331, UI_PAL.tinte, 1, tick);
    knallTick = tick;
  }
  const U = 44;
  for (let i = raketen.length - 1; i >= 0; i--) {
    const rk = raketen[i];
    const p = (t - rk.seit) / rk.dauer;
    if (p < 0) { if (!feier) raketen.splice(i, 1); continue; }   // 庆祝结束：入队未爆的残弹清掉，不再凭空炸响
    if (p >= 1) { raketen.splice(i, 1); continue; }
    const wand = 1 - Math.pow(1 - p, 3);          // 先快后慢地张开
    const fade = Math.min(1, (1 - p) * 2.4);      // 尾段淡出
    ctx.save();
    ctx.translate(rk.x, rk.y);
    ctx.scale(U, U);
    const R = rk.radius / U;
    for (const st of rk.strahlen) {
      const l = st.l * R * wand;
      const cos = Math.cos(st.a), sin = Math.sin(st.a);
      knallStift.zug(
        [{ x: cos * R * .06, y: sin * R * .06 }, { x: cos * l, y: sin * l }],
        { spur: rk.spur + st.a, w: .05, deckung: .92 * fade, farbe: st.farbe },
      );
      knallStift.punkt({ x: cos * l, y: sin * l }, .09, st.farbe, { spur: rk.spur + 'p' + st.a, deckung: fade });
    }
    ctx.restore();
  }
}

/* ================= 头部精灵缓存 =================
 * 一个人一张离屏画布：key 按 12fps 换帧（眨眼/嘟囔/动作过渡期间升到 24fps），
 * 48 人 × 60fps 的全量重算（颅骨点云投影 + 全部笔画）压成 miss 时才算，其余帧 drawImage。
 * 关键正确性：笔（stift）闭包绑着创建它的 ctx，离屏渲染前必须废弃旧笔。 */
function kopfSprite(h, p, t, namenAn) {
  const qt = Math.floor(t * 12) / 12;
  const schnell = (h.plappertBis > t || h.akVon || h.blinzeltBis > qt) ? 2 : 1;
  // 每人固定随机相位（<1/12s）：48 人的换帧时刻摊进整帧，不再是同一帧全员重画
  if (h.spritePhase === undefined) h.spritePhase = strom(h.dna.seed, 'spritePhase').n() / 12;
  const key = `${Math.floor((t + h.spritePhase) * 12 * schnell)}|${h.akName}|${namenAn ? 1 : 0}|${Math.round(p.mass * 10)}|${dpr}`;   // dpr 进键：只在跨屏拖窗/浏览器缩放（dpr 值本身变化）时才换键重画一次，平时恒定不引入 miss
  let sp = h.sprite;
  if (sp && sp.key === key) {
    // 命中也要钉锚点：mass0 量化后 resize 常不触发重画，但 h.cy 跟窗口高变了
    sp.topY = h.cy - (raumBedarf(h).oben + .95) * p.mass;
    return sp;
  }
  const sdpr = Math.min(dpr, p.reihe < 3 ? 1.25 : 1.75);   // 后排小精灵省显存
  const oben = raumBedarf(h).oben;
  const W = p.mass * 4.4;                    // 横向约束项是帽檐 ±2.1（挥腕经臂保长重投实到 ±1.9-2.1，宽肩长臂档贴边几个像素），半宽 2.2 余量极薄
  const H = (oben + fussWelt(h) + 1.55) * p.mass;   // 头顶余量 + 全身 + 脚下名字
  if (!sp) sp = h.sprite = { cv: document.createElement('canvas') };
  sp.key = key;
  sp.w = W; sp.h = H;
  sp.topY = h.cy - (oben + .95) * p.mass;    // 画布顶在屏幕上的 y（头顶余量含跳跃上抛）
  const pw = Math.max(1, Math.ceil(W * sdpr)), ph = Math.max(1, Math.ceil(H * sdpr));
  if (sp.cv.width !== pw || sp.cv.height !== ph) { sp.cv.width = pw; sp.cv.height = ph; }
  const cc = sp.cv.getContext('2d');
  cc.setTransform(sdpr, 0, 0, sdpr, 0, 0);
  cc.clearRect(0, 0, W, H);
  h.cache.stift = null; h.cache.stiftTick = -1; h.cache.stiftMass = -1;   // 换笔：笔绑着旧 ctx
  const proxy = Object.create(h);            // 只喂给 drawHead，绝不进 update()
  proxy.cx = W / 2;
  proxy.cy = h.cy - sp.topY;
  proxy.nameY = h.nameY - sp.topY;           // 名字是屏幕绝对坐标，换算进画布
  drawHead(cc, proxy, t);
  return sp;
}

/* ================= 主循环 ================= */

let vorige = 0;
function rahmen(now) {
  // __freezeT 是调试钩子：固定时间戳用来截指定状态
  const t = (typeof window !== 'undefined' && window.__freezeT != null) ? window.__freezeT : now / 1000;
  const dt = vorige ? Math.min(t - vorige, .05) : .016;
  vorige = t;
  jetzt = t;

  // 松手/键盘之后的整数吸附（180ms，先快后慢）
  if (!ziehe && schnappT >= 0) {
    const f = clamp((t - schnappT) / .18, 0, 1);
    wert = schnappVon + (schnappBis - schnappVon) * (1 - (1 - f) * (1 - f));
    if (f >= 1) { wert = schnappBis; schnappT = -1; }
  }

  papierSchnell();
  feierTick(t);
  kleinTick(t);
  niesAnsteckTick(t);
  bowErwiderungTick(t);
  nachahmungTick(t);

  // 地面线：比最前排的脚再低几像素，画在人群后面，身体自然盖住脚后的线
  const bt = Math.floor(t * 8);
  if (bodenTick !== bt) { bodenStift = makeStift(ctx, 555, UI_PAL.tinte, 1, bt); bodenTick = bt; }
  const bodenY = innerHeight - BODEN_RAUM + 5;
  const sicht = sichtbarAus(wert);
  // 人多地陷：十几个朋友往上，地面线中点被慢慢压弯最多 6px——满编压到最低，
  // 与全员起跳同框（wert 拖拽中连续，拱度实时渐变；驱动量是 sicht 实际可见人数——
  // wert 刻度 80 时实际只见约 3 人，按刻度驱动 3 个人就开始塌，与「人多才地陷」不符）
  bodenStift.zug(
    [{ x: innerWidth * .04, y: bodenY }, { x: innerWidth * .5, y: bodenY + 3 + 3 * clamp((sicht - 14) / 34, 0, 1) }, { x: innerWidth * .96, y: bodenY }],
    { spur: 'bodenlinie', w: 1.4, deckung: .6, eckig: true });

  // 人群：站位顺序已是后→前，直接按序画，前排自然盖住后排的脚
  const namenAn = sicht <= 12.5;   // 朋友还叫得出名字的时候，报上名来
  for (let i = 0; i < plaetze.length; i++) {
    const p = plaetze[i], h = leute[i];
    const alpha = clamp(sicht - p.rang, 0, 1);
    if (alpha <= 0) continue;
    // 混物种支路：毛朋友只呼吸眨眼——地面接触交给 drawDoodle 自带的 zeichneBoden
    // （不另画三线影，免得双接地记号），个头取深排邻居的六成（1.65k≈0.6×人高：大狗大熊的尺码）
    if (h.tier) {
      const qt = Math.floor(t * 12) / 12;
      if (qt > h.naeBlink) { h.blinkBis = qt + .14; h.naeBlink = qt + 2 + h.blinkWuerfel() * 5; }
      if (alpha < 1) ctx.globalAlpha = alpha;
      drawDoodle(ctx, h.rec, p.x, p.bodenY, p.mass * 2.9, t, { blink: qt < h.blinkBis, face: 'ruhig' });
      ctx.globalAlpha = 1;
      continue;
    }
    // 看热闹：窗口内自己仍站定、演员还在演（含收尾 0.25s 回位插值段——动作没停稳观众不看半拍戏）且仍可见
    // → 传伪指针让头转向演员；真指针凑到 3.4·mass 醒觉圈内时让位
    // （优先级：指针近身 > 看热闹 > 指针跟随 > 游走）；观众自己一动（回礼/传染/被逗）窗口条件自动失效；
    // 演员可见度一并验：滑块快速拉低后演员已淡出（不可见者 update 停跑、akName 冻在非 stand 不能自愈），
    // 不验的话观众会朝空位转头至多 2.2s
    const darstellerIx = h.schautAuf ? leute.indexOf(h.schautAuf) : -1;
    const zuschauert = h.schautBis > t && h.akName === 'stand' && !h.akVon
      && darstellerIx >= 0 && (h.schautAuf.akName !== 'stand' || h.schautAuf.akVon)
      && clamp(sicht - plaetze[darstellerIx].rang, 0, 1) > 0;
    if (zuschauert && !(pointer.active && Math.hypot(pointer.x - h.cx, pointer.y - h.cy) < h.mass * 3.4)) {
      ZUSCHAU_ZEIGER.x = h.schautAuf.cx + (Math.sign(h.schautAuf.cx - h.cx) || 1) * h.mass * 6.3;
      ZUSCHAU_ZEIGER.y = h.schautAuf.cy;
      h.update(dt, t, ZUSCHAU_ZEIGER);
    } else {
      h.update(dt, t, pointer);
    }
    // 看热闹触发：动作起手 .25s 后（过渡插值完、动作可读），其余可见站定者看向演员 2.2s
    // （头弹簧 0.5-1s 转到位、看完自动转回；观众是「全部」可见站定者而非仅同排——同排判据会漏掉独占一排的前排正中）
    if (h.akName !== 'stand' && !h.akVon && t - h.akSeit > .25 && !h.geschaut) {
      h.geschaut = true;
      if (sicht <= 5.5 && !feier) {
        for (let j = 0; j < plaetze.length; j++) {
          if (j === i) continue;
          const q2 = plaetze[j], n2 = leute[j];
          if (clamp(sicht - q2.rang, 0, 1) < 1) continue;
          if (n2.akName !== 'stand' || n2.akVon || n2.schautBis > t) continue;
          n2.schautAuf = h; n2.schautBis = t + 2.2;
        }
      }
    }
    if (h.akName === 'stand') h.geschaut = false;   // 回到站定即重置（下一次动作再触发一轮围观）
    // 有样学样的帧沿：动作回 stand 那一拍 = 收工——还在被看的演员请围观者稍后复演同款（学来的不传、庆祝中不学）
    if (h.letzterAk === undefined) h.letzterAk = h.akName;
    if (h.akName === 'stand' && h.letzterAk !== 'stand') {
      if (!h.nachahmung && !feier) nachahmen(h, h.letzterAk, t);
      h.nachahmung = false;   // 代际标记用完即清，下一个自己的动作重新可学
    }
    h.letzterAk = h.akName;
    // 打喷嚏：打出来那一下（起手 .63s，pose 前顿段起点）闭一下眼；blinzeltBis 顺手把精灵换帧率提到 24fps
    if (h.akName === 'sneeze') {
      if (!h.niesBl && t - h.akSeit > .63) { h.niesBl = true; h.blinzeltBis = t + .14; niesAnsteckung(i, t); }
    } else { h.niesBl = false; h.niesKontakt = false; }   // 离开 sneeze 即清「传染代」标记
    // 鞠躬回礼：躬到最深（起手 .57s，hold 段起点）那一下，请同排最近站定邻居稍后回一躬
    if (h.akName === 'bow') {
      if (!h.bowBl && t - h.akSeit > .57) { h.bowBl = true; bowErwidern(i, t); }
    } else { h.bowBl = false; h.gruesAb = false; }   // 离开 bow 即清「已触发/回礼代」标记
    h.zeigeName = false;   // 名字改在人群之上统一画（循环后），不再被前排身体盖住
    if (alpha < 1) ctx.globalAlpha = alpha;
    // 脚下影子：三根短斜线，跳起时人离地、影子钉在原地并收窄变淡；lean 让影子跟着微斜（人歪影子歪）
    const pose = h.motionPose(t);   // 纯函数，update 里每帧已算过一次；此处复用姿态的 lean 通道
    const dy = h.akName === 'jump' ? pose.dy : 0;
    const schrumpf = 1 - Math.max(0, -dy) * .7;
    const le = pose.lean * p.mass * .25;   // dance 峰值 ±.14 → ±~2px；wave .05、walk .03 顺带 ≤1px 微斜
    const sh = (y) => le * (p.bodenY + 3.5 - y) / 1.5;   // 绕影子块中心均匀斜率：三根线读作整体转了个小角度（上端跟肩走）
    for (let f = 0; f < 3; f++) {
      const fo = (f - 1) * .12;
      bodenStift.zug([
        { x: p.x + (fo - .1) * p.mass * schrumpf + sh(p.bodenY + 2 + f), y: p.bodenY + 2 + f },
        { x: p.x + (fo + .1) * p.mass * schrumpf + sh(p.bodenY + 3 + f), y: p.bodenY + 3 + f },
      ], { spur: `schatten${i}-${f}`, w: 1, deckung: .22 * schrumpf, eckig: true });
    }
    // 舞者脚下地板被踩得咚咚响（单人页 boing 同款语言）：短横中点随 bounce 下凹 .8px、
    // 0.25s 渐入——群舞去同步后各人踩各的拍子，地板跟着各响各的
    if (h.akName === 'dance') {
      const qt = Math.floor((t - h.akSeit) * 12) / 12;
      const tempo = .92 + (h.dna.taktVersatz ?? 0) * .16;   // 与 AKTIONEN.dance.pose 同式
      const boing = Math.abs(Math.sin(qt * tempo / 1.9 * TAU * 2)) * .8
        * Math.min(1, Math.max(0, t - h.akSeit) / .25);   // max(0)：feier 起点是未来时刻，起跳前不许线上拱
      bodenStift.zug([
        { x: p.x - 1.15 * p.mass, y: p.bodenY + .35 * boing },
        { x: p.x, y: p.bodenY + .02 * p.mass + boing },
        { x: p.x + 1.15 * p.mass, y: p.bodenY + .35 * boing },
      ], { spur: `boing${i}`, w: 1.4, deckung: .5, eckig: true });
    }
    // 精灵缓存命中即贴图；未命中才整颗头重画（12fps 换帧，翻书感不变）
    const sp = kopfSprite(h, p, t, namenAn);
    ctx.drawImage(sp.cv, Math.round(p.x - sp.w / 2), Math.round(sp.topY), sp.w, sp.h);
    // 喷嚏飞沫：打出来那一下头前下方三短线两点墨星，.3s 散开淡出——画在精灵外的屏幕层，不会顶边裁切
    if (h.akName === 'sneeze') {
      const u = t - h.akSeit - .63;
      if (u >= 0 && u < .3) {
        const pr = u / .3, weich = 1 - Math.pow(1 - pr, 3);   // 先快后慢（烟花同款包络）
        const ox = p.x, oy = h.cy + p.mass * .4;
        const spreiz = [.6, 0, -.6], fall = [.38, .62, .38];
        for (let f = 0; f < 3; f++) {
          const rx = spreiz[f] * p.mass * (.14 + .34 * weich), ry = fall[f] * p.mass * (.14 + .34 * weich);
          bodenStift.zug([{ x: ox + rx, y: oy + ry }, { x: ox + rx * 1.28, y: oy + ry * 1.3 }],
            { spur: `nies${i}-${f}`, w: 1, deckung: .5 * (1 - pr), eckig: true });
        }
        bodenStift.punkt({ x: ox + .48 * p.mass * (.2 + .3 * weich), y: oy + .52 * p.mass * (.2 + .34 * weich) }, p.mass * .022, UI_PAL.tinte, { spur: `niesp${i}a`, deckung: .4 * (1 - pr) });
        bodenStift.punkt({ x: ox - .48 * p.mass * (.2 + .3 * weich), y: oy + .52 * p.mass * (.2 + .34 * weich) }, p.mass * .017, UI_PAL.tinte, { spur: `niesp${i}b`, deckung: .4 * (1 - pr) });
      }
    }
    ctx.globalAlpha = 1;
  }
  // 名字画在人群之上：可见人数少时才报名，淡入与人同步，样式与单人页一致
  if (namenAn) {
    ctx.save();
    ctx.font = `13px "Kaiti", "STKaiti", "楷体", serif`;
    try { ctx.letterSpacing = '2px'; } catch (e) { /* 旧浏览器忽略 */ }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#8b8894';
    for (let i = 0; i < plaetze.length; i++) {
      const p = plaetze[i];
      const alpha = clamp(sicht - p.rang, 0, 1);
      if (alpha <= 0) continue;
      if (leute[i].tier) continue;   // 毛朋友不报名——名字是给叫得出的人的
      if (alpha < 1) ctx.globalAlpha = alpha;
      ctx.fillText(leute[i].dna.name, p.x, p.bodenY + p.mass * .3 + (p.nameHub || 0));
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
  // 击掌星光：命中那一下（起拍 +.39s）两人中点绽四道短芒+两粒墨点，.3s 散开淡出（先快后慢，喷嚏飞沫同款包络）
  if (klatsch) {
    const pi = plaetze[klatsch.i], pj = plaetze[klatsch.j];
    if (!pi || !pj || !leute[klatsch.i] || !leute[klatsch.j]) klatsch = null;   // 跨档缩编把下标截没了（resize 也顺手清，双保险）
    else if (leute[klatsch.i].akName !== 'highfiveR' || leute[klatsch.j].akName !== 'highfiveL') klatsch = null;   // 有人被打断即熄星，不对空气放烟花
    else {
      const u = t - klatsch.bei - .39;
      if (u >= 0 && u < .3) {
        const pr = u / .3, weich = 1 - Math.pow(1 - pr, 3);
        // 双方可见度取弱者：双双被拖出可见域就不放鬼火，半淡出时星光跟着人淡
        const sichtbar = Math.min(clamp(sicht - pi.rang, 0, 1), clamp(sicht - pj.rang, 0, 1));
        if (sichtbar > 0) {
          const kx = (pi.x + pj.x) / 2, ky = (pi.bodenY + pj.bodenY) / 2 - 4.5 * (pi.mass + pj.mass) / 2;   // 掌心约定：离地 4.5 世界单位（个头相近门保证两人掌高一致）
          const str = (pi.mass + pj.mass) / 2 * (.1 + .22 * weich);
          for (let f = 0; f < 4; f++) {
            const ax = f % 2 ? .8 : -.8, ay = f < 2 ? -.65 : .65;
            bodenStift.zug([{ x: kx + ax * str * .45, y: ky + ay * str * .45 }, { x: kx + ax * str, y: ky + ay * str }],
              { spur: `klatsch${f}`, w: 1, deckung: .55 * (1 - pr) * sichtbar, eckig: true });
          }
          bodenStift.punkt({ x: kx + .95 * str, y: ky - .3 * str }, (pi.mass + pj.mass) / 2 * .02, UI_PAL.tinte, { spur: 'klatschp1', deckung: .4 * (1 - pr) * sichtbar });
          bodenStift.punkt({ x: kx - .95 * str, y: ky + .35 * str }, (pi.mass + pj.mass) / 2 * .016, UI_PAL.tinte, { spur: 'klatschp2', deckung: .4 * (1 - pr) * sichtbar });
        }
      }
      if (t - klatsch.bei > AKTIONEN.highfiveR.periode) klatsch = null;
    }
  }
  raketenZeichnen(t);
  schieberZeichnen(t);
  uiSync();
  requestAnimationFrame(rahmen);
}

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(innerWidth * dpr);
  canvas.height = Math.floor(innerHeight * dpr);
  canvas.style.width = innerWidth + 'px';
  canvas.style.height = innerHeight + 'px';
  platzeLegen();
  klatsch = null;   // 重排会打乱站位下标（跨档缩编还会截断 leute）——击掌状态作废，星光层另有下标空值双保险
  raketen.length = 0;   // 绝对像素残弹随 resize 作废，≤.72s 后新批按新窗坐标补上（庆祝结束清残弹同语义）
}
addEventListener('resize', resize);
// GPU 上下文恢复后精灵底片被清空——置空让下一帧 miss 重烘（app.js 层已清 papier/grain/heads）
canvas.addEventListener('contextrestored', () => leute.forEach((h) => {
  if (h.tier) return;   // 动物直绘无精灵无缓存，上下文恢复后下一帧照画
  h.sprite = undefined; h.cache.stift = null; h.cache.stiftCtx = null;
}));
resize();
requestAnimationFrame(rahmen);

/* 调试钩子：无头验证用 */
window.__menge = {
  v: 2,
  set: (n) => snappZu(n),
  zieh: (n) => { wert = ziel = clamp(n, 1, 500); },   // 跳过吸附动画
  wert: () => wert,
  sichtbar: () => sichtbarAus(wert),
  leute: () => leute.length,
  plaetze: () => plaetze.map((p) => ({ rang: p.rang, x: Math.round(p.x), bodenY: Math.round(p.bodenY), v: +p.v.toFixed(2), mass: Math.round(p.mass) })),
  feier: () => feier,
  raketen: () => raketen.length,
};
