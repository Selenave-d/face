/* 纸上的小人 · 头像 —— 随机头像生成器
 * 方形舞台上一幅手绘胸像（无名字）：眨眼、呼吸、眼神跟指针走，线条 8fps 沸腾。
 * ?seed=N 同种子同头像；「存头像」导出 512×512 PNG；
 * window.__avatarPNG 常备当前头像的 dataURL，供自动化（paper-avatar skill）直接取用。
 */
'use strict';

const TINTE = makePalette({ hautT: .5, haarT: .1, akzentT: .5, tinteT: .5 }).tinte;

let saat = (() => {
  const s = parseInt(new URLSearchParams(location.search).get('seed'), 10);
  return Number.isFinite(s) && s > 0 ? s : (Math.random() * 1e9) | 0;
})();

function neuesKopf(seed) {
  saat = seed;
  const h = new Head(seed);
  headCache(h);
  h.zeigeName = false;   // 头像不要名字
  return h;
}
let kopf = neuesKopf(saat);

let uiStift = null, uiTick = -1;

// 方形舞台：居中偏上，避开顶部标题（手机端导航更高，多让）、动作行与底部按钮；
// 手机端手势按钮折两行更高，底边预算 216→266——横屏/矮窗不再压到按钮；
// 120 下限只在窗口装得下时生效（比 266 预算还矮的横屏：不虚构空间，舞台跟着缩）
function buehne() {
  const s = Math.max(Math.min(120, innerHeight - (innerWidth < 720 ? 262 : 212)), Math.min(innerWidth - 32, innerHeight - (innerWidth < 720 ? 266 : 216)));
  const yMin = innerWidth < 720 ? 150 : 78;
  return { s, x: (innerWidth - s) / 2, y: Math.max(yMin, (innerHeight - 62 - s) / 2) };
}

function zeichneBuehne(t) {
  const tick = Math.floor(t * 8);
  if (uiTick !== tick) { uiStift = makeStift(ctx, saat * 7 + 3, TINTE, 1, tick); uiTick = tick; }
  const b = buehne();
  // 一张略亮的纸片 + 手绘方框（不透明纸色会盖掉整页 grain，补一层纸纹）
  ctx.fillStyle = '#fbf8f1';
  ctx.fillRect(b.x, b.y, b.s, b.s);
  if (grainPattern) { ctx.fillStyle = grainPattern; ctx.fillRect(b.x, b.y, b.s, b.s); }
  uiStift.zug([
    { x: b.x, y: b.y }, { x: b.x + b.s, y: b.y },
    { x: b.x + b.s, y: b.y + b.s }, { x: b.x, y: b.y + b.s },
  ], { spur: 'rahmen', geschlossen: true, w: 1.4, deckung: .8 });
  // 内圈印框：证件照卡纸上再压一道细线（3.5px 内偏，独立噪声表——两次套印的手感）
  uiStift.zug([
    { x: b.x + 3.5, y: b.y + 3.5 }, { x: b.x + b.s - 3.5, y: b.y + 3.5 },
    { x: b.x + b.s - 3.5, y: b.y + b.s - 3.5 }, { x: b.x + 3.5, y: b.y + b.s - 3.5 },
  ], { spur: 'rahmen2', geschlossen: true, w: 1, deckung: .35 });
  // 四角裁切线：一张待裁切的证件照底片（导出走 avatarPNG，不带这些印刷标记）
  const cm = 4, cl = 11;   // 外偏与线长都收在舞台两侧 ≥16px 的余量内
  [[b.x, b.y, 1, 1], [b.x + b.s, b.y, -1, 1], [b.x, b.y + b.s, 1, -1], [b.x + b.s, b.y + b.s, -1, -1]]
    .forEach(([ex, ey, sx, sy], i) => {
      uiStift.zug([{ x: ex - sx * cm, y: ey - sy * cm }, { x: ex - sx * (cm + cl), y: ey - sy * cm }],
        { spur: `beschnitt-h${i}`, w: 1, deckung: .5, eckig: true });
      uiStift.zug([{ x: ex - sx * cm, y: ey - sy * cm }, { x: ex - sx * cm, y: ey - sy * (cm + cl) }],
        { spur: `beschnitt-v${i}`, w: 1, deckung: .5, eckig: true });
    });
  // 档案号小注：舞台下居中一枚灰字——拍立得日期角标同族的印刷语言（导出 avatarPNG 在画布底补同款一枚）
  ctx.save();
  ctx.fillStyle = '#a89f93';
  ctx.font = '10px "Courier New", ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(`№ ${String(saat % 10000).padStart(4, '0')}`, b.x + b.s / 2, b.y + b.s + 4);   // 补零到四位：卡纸语言里编号宽度不随种子跳变
  ctx.restore();
  // 胸像：与一墙脸同一套裁切（带肩块），按帽子/发量自适应缩放
  const bedarf = raumBedarf(kopf);
  kopf.mass = b.s / (bedarf.oben + 2.25);
  kopf.cx = b.x + b.s / 2;
  kopf.cy = b.y + bedarf.oben * kopf.mass + b.s * .07;
  drawHead(ctx, kopf, t);
  return b;
}

// 存档印章：点「存头像」后 1.2 秒，舞台右下角盖一枚朱红「存」章——
// 前 0.15s 从 1.18 倍缩到 1（盖下去的手感），末 0.35s 淡出；导出走 avatarPNG 的离屏画布，不会带上它。
// 画在整页记忆之上（1.2s 窗口内连续变化，不进底片）
function stempelZeichnen(t, b) {
  if (t >= stempelBis) return;
  const rest = stempelBis - t;
  const k = 1 + Math.max(0, (rest - 1.05) / .15) * .18;
  ctx.save();
  ctx.translate(b.x + b.s - 40, b.y + b.s - 34);
  ctx.rotate(-.14);
  ctx.scale(k, k);
  ctx.globalAlpha = .85 * Math.min(1, rest / .35);
  ctx.strokeStyle = '#b0654a';
  ctx.lineWidth = 2;
  ctx.strokeRect(-15, -11, 30, 22);
  ctx.lineWidth = 1;
  ctx.strokeRect(-12.5, -8.5, 25, 17);
  ctx.fillStyle = '#b0654a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '14px "Kaiti", "STKaiti", "楷体", serif';
  ctx.fillText('存', 0, 1);
  ctx.restore();
}

/* ================= 导出：512×512 PNG ================= */

function avatarPNG() {
  const PX = 512;
  const out = document.createElement('canvas');
  out.width = PX; out.height = PX;
  const oc = out.getContext('2d');
  oc.fillStyle = '#fbf8f1';
  oc.fillRect(0, 0, PX, PX);
  // 导出也带纸纹；个别环境不允许跨画布用 pattern 时保持纯色
  try { if (grainPattern) { oc.fillStyle = grainPattern; oc.fillRect(0, 0, PX, PX); } } catch (e) { /* 纯色即可 */ }
  const bedarf = raumBedarf(kopf);
  // 笔闭包绑 ctx：离屏渲染前作废旧笔；渲染后同样作废，主画布下一帧重绑
  kopf.cache.stift = null; kopf.cache.stiftTick = -1; kopf.cache.stiftMass = -1;
  const cx0 = kopf.cx, cy0 = kopf.cy, mass0 = kopf.mass;
  const blinz0 = kopf.blinzeltBis, plapp0 = kopf.plappertBis;
  const yaw0 = kopf.yaw, gesicht0 = kopf.gesicht ?? null;
  const pitch0 = kopf.pitch;
  const blickX0 = kopf.blickX, blickY0 = kopf.blickY;
  const amp0 = kopf.atemAmpMul;
  kopf.blinzeltBis = 0; kopf.plappertBis = 0;   // 快照不拍眨眼/嘟嘴的瞬间
  kopf.yaw = 0; kopf.pitch = 0;                 // 也拍正面：锁「看左」或挂笑时导出不该是侧脸/表情照；pitch 同归一——存图时指针必在下方按钮上，会带 1.6-4° 俯角入照
  kopf.atemAmpMul = 1;                          // 表情呼吸律的残留幅度也归一（muede 1.3 倍会带着 pitch 倾斜入照）
  kopf.blickX = 0; kopf.blickY = 0;             // 视线也回中：锁看左/右时瞳孔不再斜视入照
  kopf.mass = PX / (bedarf.oben + 2.25);
  kopf.cx = PX / 2;
  kopf.cy = bedarf.oben * kopf.mass + PX * .07;
  kopf.gesicht = null;   // 表情也卸下：挂笑/怒/困时导出必须是证件照不是表情照（a45417f 加 pitch 归零时误删此行，存还 gesicht0 在下文）
  drawHead(oc, kopf, performance.now() / 1000);
  // 底部档案号角标：舞台同款 №（同字体同灰），补进导出——存下来的头像保住卡纸编号。
  // 布局预算 2.25 > 肩底 unten≈1.5-1.65：最坏种子（爆炸头+高颅）肩底也在 y≈478，
  // 底部恒有 ≥32px 净纸带，小字钉 PX-15 基线不碰肩块
  oc.fillStyle = '#a89f93';
  oc.font = `${Math.round(PX * .023)}px "Courier New", ui-monospace, monospace`;
  oc.textAlign = 'center';
  oc.textBaseline = 'alphabetic';
  oc.fillText(`№ ${String(saat % 10000).padStart(4, '0')}`, PX / 2, PX - PX * .03);
  kopf.cx = cx0; kopf.cy = cy0; kopf.mass = mass0;
  kopf.blinzeltBis = blinz0; kopf.plappertBis = plapp0;
  kopf.yaw = yaw0; kopf.pitch = pitch0; kopf.gesicht = gesicht0;
  kopf.blickX = blickX0; kopf.blickY = blickY0;
  kopf.atemAmpMul = amp0;
  kopf.cache.stift = null; kopf.cache.stiftTick = -1; kopf.cache.stiftMass = -1;
  return out.toDataURL('image/png');
}

function frisch() {   // 换头像/初次加载后刷新导出缓存
  try { window.__avatarPNG = avatarPNG(); } catch (e) { window.__avatarPNG = null; }
}

/* ================= 主循环与按钮 ================= */

let vorige = 0;
// 整页记忆（clip blattMemo 同款）：舞台+裁切线+档案号 miss 帧全画后设备像素 1:1 截进离屏，
// 其余帧整张贴回——胸像全量 drawHead 是全页最贵单项，六页最后一个整页直绘热点收口。
// 表情开关进键（点了立即换画）；存档章 1.2s 连续动画画在记忆之上不进底片
let buehnenMemo = null;

function erfasseBuehne(key, b) {
  const pad = 16, unten = 18;   // 裁切线外伸 15px、档案号行到 b.y+b.s+16
  const bx = Math.max(0, Math.round((b.x - pad) * dpr));
  const by = Math.max(0, Math.round((b.y - pad) * dpr));
  const bw = Math.min(canvas.width - bx, Math.round((b.s + pad * 2) * dpr));
  const bh = Math.min(canvas.height - by, Math.round((b.s + pad + unten) * dpr));
  const m = buehnenMemo && buehnenMemo.cv ? buehnenMemo : (buehnenMemo = { cv: document.createElement('canvas') });
  if (m.cv.width !== bw || m.cv.height !== bh) { m.cv.width = bw; m.cv.height = bh; }
  const cc = m.cv.getContext('2d');
  cc.setTransform(1, 0, 0, 1, 0, 0);
  cc.clearRect(0, 0, bw, bh);
  cc.drawImage(canvas, bx, by, bw, bh, 0, 0, bw, bh);
  return { cv: m.cv, key, bx, by, bw, bh };
}

canvas.addEventListener('contextrestored', () => { buehnenMemo = null; });   // GPU 恢复后底片被清空，下一帧重采

function rahmen(now) {
  const t = now / 1000;
  const dt = vorige ? Math.min(t - vorige, .05) : .016;
  vorige = t;
  kopf.update(dt, t, pointer);
  gesichtTick(t);
  hookSync();
  gesichtKnopfe();
  papierSchnell();   // 底纹离屏拓印（photo/crowd 同款）：三遍全屏 fill 换一张 drawImage
  const b = buehne();
  const schnell = (kopf.blinzeltBis > t || kopf.plappertBis > t) ? 2 : 1;   // 眨眼/嘟囔窗 16fps，纯 8fps 会把眨眼采成瞪眼
  const key = `${Math.floor(t * 8 * schnell)}|${schnell}|${saat}|${kopf.gesicht ? 1 : 0}`
    + `|${Math.round(b.x)}|${Math.round(b.y)}|${Math.round(b.s)}|${dpr}`;
  if (!buehnenMemo || buehnenMemo.key !== key) {
    zeichneBuehne(t);
    buehnenMemo = erfasseBuehne(key, b);
    stempelZeichnen(t, b);
    requestAnimationFrame(rahmen); return;   // 主画布已是成品
  }
  ctx.drawImage(buehnenMemo.cv, buehnenMemo.bx / dpr, buehnenMemo.by / dpr, buehnenMemo.bw / dpr, buehnenMemo.bh / dpr);
  stempelZeichnen(t, b);
  requestAnimationFrame(rahmen);
}

/* ================= 面部表情与小动作（逗它） =================
 * 表情与视线是持续开关（留存）：点了就一直保持，换表情或按「回神」才解除；
 * 说话/眨眼是一次性小演出。
 * 表情 = 覆写引擎的五官选型（head.gesicht，app.js 的 drawHead 会读）；
 * 视线/犯困 = 每帧在 update() 之后覆写状态，回神后由引擎弹簧自然拉回。 */
/* 表情表 GESICHT_FORMEN 由 app.js 提供（头像页与一墙脸放大视图共用） */
let gesichtForm = null;    // 当前持续表情（null = 日常）
let blickZiel = null;      // 当前持续视线（null = 自在张望）

const einmal = {};         // 一次性演出：说话/眨眼

function gesichtAktion(art) {
  const t = performance.now() / 1000;
  if (art === 'sprich') einmal.sprichBis = t + 1.5;
  else if (art === 'blinz') einmal.blinzPlan = [t + .05, t + .45, t + .9];
  else if (art === 'aufwachen') {   // 回神：清表情、清视线、掐掉进行中的一句话/三连眨（「换一个」同款清法）
    gesichtForm = null; blickZiel = null;
    kopf.gesicht = null;
    einmal.sprichBis = 0; einmal.blinzPlan = null;
    setTimeout(frisch, 1300);       // 等弹簧回到日常再刷新导出快照
  } else if (GESICHT_FORMEN[art]) {   // 表情开关：再点一次取消
    gesichtForm = gesichtForm === art ? null : art;
    kopf.gesicht = gesichtForm ? GESICHT_FORMEN[gesichtForm] : null;
    setTimeout(frisch, 200);   // （原犯困等 1300ms 是死分支：schlaefrig 是静态笔划、导出又强制无表情）
  } else if (art === 'links' || art === 'rechts' || art === 'front') {
    const ziel = art === 'front' ? { x: 0, y: 0 } : { x: art === 'links' ? -.55 : .55, y: 0 };
    blickZiel = (blickZiel && blickZiel.x === ziel.x && blickZiel.y === ziel.y) ? null : ziel;   // 再点取消
    setTimeout(frisch, 1300);   // 转头到位/回中都给弹簧时间
  }
}

function gesichtTick(t) {
  const qt = Math.floor(t * 12) / 12;
  if (t < (einmal.sprichBis || 0)) kopf.plappertBis = qt + .12;
  // while 而非 if：后台标签页恢复时过期项一轮清空，只眨一次（if 会拖出连续三帧闭眼）
  while (einmal.blinzPlan && einmal.blinzPlan.length && qt >= einmal.blinzPlan[0] - .02) {
    kopf.blinzeltBis = qt + .14;
    einmal.blinzPlan.shift();
  }
  if (blickZiel) {
    kopf.yaw += (blickZiel.x - kopf.yaw) * .14;
    kopf.pitch += (blickZiel.y - kopf.pitch) * .14;
    kopf.blickX += (blickZiel.x * 1.6 - kopf.blickX) * .2;
  }
}

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(innerWidth * dpr);
  canvas.height = Math.floor(innerHeight * dpr);
  canvas.style.width = innerWidth + 'px';
  canvas.style.height = innerHeight + 'px';
}
addEventListener('resize', resize);
resize();
requestAnimationFrame(rahmen);
setTimeout(frisch, 100);   // 首帧画完再导出

document.getElementById('neues').addEventListener('click', () => {
  kopf = neuesKopf((Math.random() * 1e9) | 0);
  gesichtForm = null; blickZiel = null;   // 新人不继承旧表情
  einmal.sprichBis = 0; einmal.blinzPlan = null;   // 也不继承旧演出
  gespeichertBei = -9;   // 防抖跟着换人重置：否则「存→0.3s 换一个→0.5s 存新人」被旧时间戳静默吞（用户以为存了）
  try { history.replaceState(null, '', '?seed=' + saat); } catch (e) { /* file:// 可能拒绝 */ }
  setTimeout(frisch, 100);
});

// 存档印章的显示期限与按钮文字还原计时
let stempelBis = 0;
let speicherTextZurueck = 0;

let gespeichertBei = -9;   // 存图防抖：连点会双渲染双下载（文件夹里多一个 (1).png 副本）——0.8s 内的重复点击不重复存；换人即重置（见 neues）
document.getElementById('speicher').addEventListener('click', () => {
  const jetzt = performance.now() / 1000;
  if (jetzt - gespeichertBei < .8) return;
  gespeichertBei = jetzt;
  const url = avatarPNG();          // 永远现算：不吃可能过期的延迟快照
  window.__avatarPNG = url;
  const a = document.createElement('a');
  a.href = url;
  a.download = `papier-avatar-${saat}.png`;
  a.click();
  // 反馈：舞台盖「存」章 + 按钮短促变字（连点防抖：只还原最后一次）；
  // 章顺延不重置——淡出到一半再点不会瞬间弹大复原
  stempelBis = Math.max(stempelBis, performance.now() / 1000 + 1.2);
  const btn = document.getElementById('speicher');
  btn.textContent = '已 存 下';
  clearTimeout(speicherTextZurueck);
  speicherTextZurueck = setTimeout(() => { btn.textContent = '存 头 像'; }, 1400);
});

// 分享：把当前这张脸的种子拼进 URL 复制——收到的人打开就是同一张脸（?seed 深链早已支持，这里补上入口）。
// file:// 下 navigator.clipboard 常被拒，临时输入框兜底一套
const teilenEl = document.getElementById('teilen');
let teilenZurueck = 0;
teilenEl.addEventListener('click', async () => {
  const basis = location.href.split(/[?#]/)[0];
  const url = `${basis}?seed=${saat}`;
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

// 逗它：按钮触发（表情/视线为开关，主按钮样式的「回神」清空），点画布随机来一个
const GESTEN = ['sprich', 'blinz', 'froh', 'boese', 'traurig', 'muede', 'staune', 'links', 'rechts', 'front'];   // staune 第六表情同步进点画布随机手势；front=看镜头（证件照位）不占热键——1-9 已满（键位即按钮行序）、0 固定回神
const gesichtKnopfListe = [...document.querySelectorAll('#gesichte button')];
gesichtKnopfListe.forEach((b) => {
  b.addEventListener('click', () => gesichtAktion(b.dataset.g));
});
canvas.addEventListener('click', () => gesichtAktion(GESTEN[(Math.random() * GESTEN.length) | 0]));

// 表情键盘热键：1-9 按 GESTEN 顺序对应前九枚手势按钮、0 回神（键位即按钮排列顺序，看着按钮就能盲按）；
// Escape 同义回神——一墙脸放大态 Esc「清表情回日常」的同款肌肉记忆，本页无其它 Esc 消费者。
// repeat 拦长按连发（表情/视线是开关，连按会闪烁翻转）；Ctrl/Cmd/Alt 组合是浏览器快捷键，放行
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') { gesichtAktion('aufwachen'); return; }
  const i = '1234567890'.indexOf(e.key);
  if (i >= 0) gesichtAktion(i < 9 ? GESTEN[i] : 'aufwachen');
});

// 开关态同步到按钮样式（按钮列表已缓存，不每帧查询）
function gesichtKnopfe() {
  for (const b of gesichtKnopfListe) {
    const g = b.dataset.g;
    if (g === 'sprich' || g === 'blinz' || g === 'aufwachen') {   // 瞬时动作不是开关：不挂 aria-pressed（挂了=读屏把它当永远弹起的切换钮）
      b.classList.remove('an');
      b.removeAttribute('aria-pressed');
      continue;
    }
    const an = g === gesichtForm || (blickZiel && ((g === 'links' && blickZiel.x < 0) || (g === 'rechts' && blickZiel.x > 0)
      || (g === 'front' && blickZiel.x === 0 && blickZiel.y === 0)));
    b.classList.toggle('an', !!an);
    b.setAttribute('aria-pressed', an ? 'true' : 'false');   // 读屏同享激活态，不只靠颜色
  }
}

// 调试钩子：无头验证用（每帧刷新的纯状态对象，读取无副作用）
window.__avatar = { saat: 0, yaw: 0, wach: 1, plappertBis: 0, blinzeltBis: 0, gesicht: '', blick: 0 };
function hookSync() {
  const h = window.__avatar;
  h.saat = saat; h.yaw = kopf.yaw; h.wach = kopf.wach;
  h.plappertBis = kopf.plappertBis; h.blinzeltBis = kopf.blinzeltBis;
  h.gesicht = gesichtForm || '';
  h.blick = blickZiel ? blickZiel.x : 0;   // 视线锁定态：左 -.55 / 右 +.55 / 中 0（无头验证用）
}
