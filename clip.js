/* 纸上的小人 · 报纸剪报 —— 寻人启事/头版双肖像/寻物启事生成器
 * 一张竖版剪报，版式由种子三路分派：寻人启事（居中一帧胸像）、头版（通栏大标题 + 并排两帧）
 * 或寻物启事（左上虚线框失物照 + 右侧特征三条与目击地点）。
 * 报头 + 日期栏 + 通栏标题 + 手绘胸像（app.js 引擎，带肩块的胸像裁切）
 * + 双栏铅字假文 + 悬赏行 + 朱红印章 + 折痕 + 撕纸边。
 * ?seed=N 同种子同剪报；「存图片」导出 PNG（纯 canvas，零依赖）。
 * 角色由 app.js 的 Head/drawHead 提供；纸面/纸纹用 papierSchnell() 离屏拓印；线条全程 8fps 沸腾。
 */
'use strict';

const TINTE = makePalette({ hautT: .5, haarT: .1, akzentT: .5, tinteT: .5 }).tinte;
const STEMPEL_ROT = '#b0654a';   // 与合影页选中圈同源的暖橘红，全页唯一一点颜色

let saat = (() => {
  const s = parseInt(new URLSearchParams(location.search).get('seed'), 10);
  return Number.isFinite(s) && s > 0 ? s : (Math.random() * 1e9) | 0;
})();

let kopf = null, kopf2 = null, kopf3 = null;
function neuesKopf(seed) {
  saat = seed;
  const h = new Head(seed);
  headCache(h);
  h.zeigeName = false;   // 名字写进标题与图注，不在脚下重复
  return h;
}
// 第二张脸（头版双肖像用）：neuesKopf 会顺手改全局种子，这里必须是纯函数
const TOTER_ZEIGER = { x: 0, y: 0, active: false };   // 头版第二人不追鼠标，安静待着
// 对框互看：点头版某一帧换表情，另一帧那张脸好奇地看过来 1.4s（crowd 围观 ZUSCHAU_ZEIGER 同款伪指针，
// 沿「看的人→点按处」方向放到 6.3·mass 远——zWach 恒 0 不放大眼、也进不了 3.4·mass 醒觉圈）
const BLICK_ZEIGER = { x: 0, y: 0, active: false };
let paarBlick = null;   // { wer, bis, x, y }：wer=看的那张脸，x/y=伪指针落点；单帧版式不记账恒 null 天然不触发
function zweitKopf(seed) {
  const h = new Head(seed);
  headCache(h);
  h.zeigeName = false;
  return h;
}
kopf = neuesKopf(saat);
kopf2 = zweitKopf(saat + 1013);
kopf2.druckMul = .8;   // 头版旁帧笔压轻一档（版画惯例：次要元素提着笔画）——只挂 kopf2 不进 zweitKopf：kopf3 来信人是主角语义
kopf3 = zweitKopf(saat + 2027);   // 读者来信的写信人：第三张纯函数脸（别占用 makeDNA 的 'layout' 相位）

/* ================= 文案池（一个 seed 一套说辞） ================= */

const BLATT_NAME = ['纸面新闻', '小人日报', '街角晚报', '铅笔快报', '朋友时报'];
const TITEL_FORM = [
  (name) => `全城寻找${name}`,
  (name) => `${name}，你在哪里？`,
  (name) => `有人见过${name}吗`,
  (name) => `寻找爱笑的${name}`,
];
const SATZ_ANFANG = ['本报讯', '通讯员称', '消息人士称', '居民称'];
const SATZ_MITTE = [
  '昨日午后连续挥手三次', '在斑马线上跳舞', '把橡皮屑堆成小山', '对着复印机看了很久',
  '画了一条很直的线', '踩着影子一路小跑', '在玻璃上写了名字', '安静看完一张报纸',
];
const SATZ_ENDE = ['，引发围观。', '，场面一度十分可爱。', '，本报将持续关注。', '，目前纸面平静。'];
// 全组合池 4×8×4=128 条：九行有放回独立抽取约 24.5% 种子出整行重复（生日悖论）——
// 改从池里部分洗牌取前九，行必不重（与 merkmale 同款手法）
const ZEILEN_ALLE = [];
for (const a of SATZ_ANFANG) for (const m of SATZ_MITTE) for (const e of SATZ_ENDE)
  ZEILEN_ALLE.push(`${a}，${m}${e}`);
const LOHN = ['悬赏：水果糖叁颗', '悬赏：橡皮半块', '悬赏：贴纸两张', '酬谢：瓜子一把'];
const STEMPEL = ['已核实', '独家', '寻人', '加急'];
// 头版（双肖像）专用文案
const DUO_TITEL_FORM = [
  (a, b) => `${a}与${b}同时现身`,
  (a, b) => `喜讯：${a}找到了${b}`,
  (a, b) => `${a}和${b}，谁先笑了？`,
  (a, b) => `本报确认：${a}认识${b}`,
  (a, b) => `${a}为${b}画了顶帽子`,
  (a, b) => `${a}与${b}平分一块橡皮`,
  (a, b) => `${a}${b}街头二重奏`,
  (a, b) => `${a}牵手${b} 全城祝福`,
];

// 「已找到」类头版标题（语义已了结，悬赏行跟着改口）：函数身份进集合，生成时带布尔标记
const DUO_GEFUNDEN_FORM = new Set([DUO_TITEL_FORM[1], DUO_TITEL_FORM[3]]);
const DUO_NOTIZ = [
  '编者按：确为朋友', '本版编辑仍在找笔', '据称二人从不吵架', '消息来源请求匿名',
  '下期预告：仍是朋友', '校对：另一位朋友', '印刷厂表示满意', '读者来电：很像',
  '中缝启事：勿投喂', '转载请注明出处',
];
const DUO_LOHN = ['悬赏：水果糖陆颗', '悬赏：橡皮一整块', '酬谢：贴纸肆张', '悬赏：瓜子两把'];
const DUO_STEMPEL = ['已核实', '独家', '号外', '首发'];
// 读者来信版（第四版式）专用文案：写信人第三脸报上见过要找的人——与寻人宇宙同一叙事
const BRIEF_TITEL_FORM = [
  (name) => `读者来信：关于${name}`,
  (name) => `读者称见过${name}`,
  (name, n3) => `${n3}来信了`,
  (name) => `一封关于${name}的信`,
];
const BRIEF_MITTE = ['昨天午后他在街角站了很久', '他帮我捡起了吹跑的报纸', '他看我的眼神像老朋友', '他在斑马线前等了一只猫过马路'];
const BRIEF_ENDE = ['后来他朝我挥了挥手。', '后来他小跑着走远了。', '后来他对着纸笑了笑。'];
const BRIEF_SCHLUSS = ['下次他再出现，我一定留住他。', '烦请转告还在找他的人。', '我把那天的报纸留下了。'];
const BRIEF_ANTWORT = ['已转告各位寻找者，悬赏照付。', '来信收悉，编辑热泪盈眶。', '已登报鸣谢，盼再来信。', '寻人启事见本期别处。'];
// 报角天气：日期栏右端一枚手绘小天气图——老报纸「今日天气」的角儿（图文同池成对掷出）
const WETTER_FORMEN = [
  { text: '今日晴', art: 'sonne' },
  { text: '今日多云', art: 'wolke' },
  { text: '今日小雨', art: 'regen' },
  { text: '今日小雪', art: 'schnee' },
  { text: '今日有风', art: 'wind' },
];
// 寻物启事（人当物寻的玩笑版式）专用文案
const VERLOREN_TITEL = [
  (name) => `${name}不见了`, (name) => `谁见过${name}`, (name) => `${name}走丢了`,
  (name) => `寻物：${name}`, (name) => `急寻${name}`, (name) => `${name}遗失启事`,
];
const MERKMALE = [
  '笑起来有酒窝', '常戴一顶帽子', '走路喜欢看云', '说话先眨一下眼',
  '口袋总装着水果糖', '爱用铅笔不用尺', '雨天从不带伞', '会把纸折成小船',
  '习惯坐靠窗的位置', '哼歌经常跑调', '笑起来先捂嘴', '鞋带总是松的',
];
const ORTE = ['图书馆三楼', '操场东侧', '文具店门口', '传达室窗台', '梧桐树底下', '楼梯转角处', '公交站长椅', '小卖部柜台'];
const VERLOREN_LOHN = ['拾到有酬：水果糖壹颗', '面谢：热茶一杯', '重谢：贴纸叁张', '拾到有酬：橡皮半块', '谢礼：手绘书签一枚', '重谢：饼干两块'];
const VERLOREN_STEMPEL = ['寻物', '急寻', '悬赏', '有偿'];

function texte(seed) {
  const r = strom(seed, 'text');
  const name = chinesischerName(strom(seed, 'name'));
  // 头版字段全部走独立 label 流且追加在末尾：不动上面 'text' 流的消费顺序，同种子寻人版文案一字不变
  let name2 = chinesischerName(strom(seed, 'name2'));
  if (name2 === name) name2 = chinesischerName(strom(seed, 'name2x'));   // 撞名换独立流重掷（~1/2200 种子）——「张伟找到了张伟」就算了
  let name3 = chinesischerName(strom(seed, 'name3'));
  if (name3 === name || name3 === name2) name3 = chinesischerName(strom(seed, 'name3x'));   // 写信人与被寻者/头版二人同款撞名守卫
  // 寻物版标题与章同词（「急寻X」配「急寻」章，~1/12 寻物种子）时章换独立流重掷——name2 撞名同款手法；
  // 重掷池滤掉已撞词（4 词池裸重掷有 1/4 撞回，滤后恒剩 3 词不空池——每标题至多含一个章词）。startsWith 收窄误伤面
  const vTitel = strom(seed, 'vTitel').pick(VERLOREN_TITEL)(name);
  let vStempel = strom(seed, 'vStempel').pick(VERLOREN_STEMPEL);
  if (vTitel.startsWith(vStempel)) vStempel = strom(seed, 'vStempelX').pick(VERLOREN_STEMPEL.filter((st) => st !== vStempel));
  // 头版「已找到」类（语义已了结，悬赏行跟着改口「酬谢已送达」）：函数身份进集合、生成时带布尔——
  // 不在绘制端做子串嗅探，改措辞不会悄悄漏判
  const duoForm = strom(seed, 'duoTitel').pick(DUO_TITEL_FORM);
  return {
    blatt: r.pick(BLATT_NAME),
    datum: `19${40 + Math.floor(r.n() * 59)} 年 ${1 + Math.floor(r.n() * 12)} 月 ${1 + Math.floor(r.n() * 28)} 日`,
    ausgabe: `第 ${1 + Math.floor(r.n() * 998)} 期`,
    titel: r.pick(TITEL_FORM)(name),
    zeilen: (() => {
      const wz = [...ZEILEN_ALLE];
      for (let i = 0; i < 9; i++) {   // 部分洗牌前九步：九行互不相同
        const j = i + Math.floor(r.n() * (wz.length - i));
        [wz[i], wz[j]] = [wz[j], wz[i]];
      }
      return wz.slice(0, 9);
    })(),
    lohn: r.pick(LOHN),
    stempel: r.pick(STEMPEL),
    name,
    name2,
    duoTitel: duoForm(name, name2),
    duoGefunden: DUO_GEFUNDEN_FORM.has(duoForm),
    duoNote: strom(seed, 'duoNote').pick(DUO_NOTIZ),
    duoLohn: strom(seed, 'duoLohn').pick(DUO_LOHN),
    duoStempel: strom(seed, 'duoStempel').pick(DUO_STEMPEL),
    // 寻物版字段：同样全部独立 label 流；特征三条用部分洗牌（Fisher-Yates 前三步）保证不重
    verlorenTitel: vTitel,
    name3,
    briefTitel: strom(seed, 'briefTitel').pick(BRIEF_TITEL_FORM)(name, name3),
    briefZeilen: (() => {
      const rb = strom(seed, 'brief');
      return [
        '编辑先生：',
        `${rb.pick(BRIEF_MITTE)}，${rb.pick(BRIEF_ENDE)}`,
        `我猜他就是你们要找的${name}。`,
        rb.pick(BRIEF_SCHLUSS),
        '祝报纸越办越好。',
      ];
    })(),
    briefAntwort: strom(seed, 'briefAntwort').pick(BRIEF_ANTWORT),
    wetterForm: strom(seed, 'wetter').pick(WETTER_FORMEN),
    merkmale: (() => {
      const r = strom(seed, 'merkmale');
      // 「常戴一顶帽子」只有胸像真戴帽才入池——特征要与肖像对得上（此前约 1/4 寻物版写着帽子配光头）
      const hutAn = kopf && kopf.dna && kopf.dna.merkmale.kopfbedeckung === 'hut';
      const w = MERKMALE.filter((m) => m !== '常戴一顶帽子' || hutAn);
      for (let i = 0; i < 3; i++) {
        const j = i + Math.floor(r.n() * (w.length - i));
        [w[i], w[j]] = [w[j], w[i]];
      }
      return w.slice(0, 3);
    })(),
    ort: strom(seed, 'vOrt').pick(ORTE),
    verlorenLohn: strom(seed, 'vLohn').pick(VERLOREN_LOHN),
    verlorenStempel: vStempel,
  };
}

/* ================= 版面 ================= */

// 竖版剪报：宽高比 0.74，居中，四周留边
function blattGeometrie() {
  const rand = 26;
  // 手机端多让的顶部 74px（导航行）同步从高度预算里扣除：矮窗纸底不再恒溢出画布 8px、铅字不再压底部按钮
  const w = Math.min(innerWidth - rand * 2, (innerHeight - rand * 2 - 40 - (innerWidth < 720 ? 74 : 0)) * .74, 600);
  const h = w / .74;
  // 手机端纸面顶端让开标题下的导航行（底部 89）；
  // 桌面窄窗时右上导航只会压到纸角的撕边空白，可读内容从报头起，不算叠
  const oben = innerWidth < 720 ? 100 : rand;
  return { x: (innerWidth - w) / 2, y: Math.max(oben, (innerHeight - 40 - h) / 2), w, h };
}

let uiStift = null, uiTick = -1;
let txMemo = { seed: -1, tx: null };          // 文案按种子记忆：不每帧重掷
let blattMemo = null;   // 整页记忆：{ cv, key, bx, by, bw, bh }——bx/by 为该记忆区在主画布设备像素坐标里的左上角，bw/bh 为 memo 的设备像素尺寸（miss 帧从主画布 1:1 截取，存图导出按同一坐标系换算）
let stempelOrt = null;  // 印章落点 { ax, ay, text }：miss 帧由版式函数记账（章不入底片，overlay 每帧盖）
let altMemo = null;    // 换报旧纸快照 { cv, bx, by, bw, bh, dpr }：必须深拷贝到独立 canvas——erfasseBlatt 复用
                       // blattMemo.cv 原地重画，存引用的话下一帧 miss 旧画面即被新纸冲掉；dpr 一并记下，换算不随 resize 漂
let portraitOrt = null;   // 肖像框记账 [{ x, y, w, h, kopf }]：版式函数 miss 帧记账（stempelOrt 同思路），点击表情连拍命中用
let titelOrt = null;    // 标题记账 { text, x, y, font, zeichen, raus, geist }：与章同思路不入底片，overlay 逐字铅字排入；宽/噪在记账时一次算定（挂 saat 不挂 tick）
let rissMemo = { key: '', pts: null };        // 撕纸边多边形同理（只随种子与尺寸变）
let fleckMemo = { saat: -1, list: null };     // 陈年锈斑同理（只随种子变；位置存纸面分数，resize 重投影）

function zeichneBlatt(t) {
  const g = blattGeometrie();
  const tick = Math.floor(t * 8);
  if (uiTick !== tick) { uiStift = makeStift(ctx, saat * 3 + 1, TINTE, 1, tick); uiTick = tick; }
  const s = uiStift;
  if (txMemo.seed !== saat) txMemo = { seed: saat, tx: texte(saat) };
  const tx = txMemo.tx;
  const P = g.x, Q = g.y, W = g.w, H = g.h;
  const p = W * .07;   // 版心边距

  // 撕纸边：外缘锯齿的多边形，填一层比纸面略亮的纸色，剪报是从报纸上撕下来的
  const rissKey = `${saat}|${Math.round(W)}|${Math.round(H)}|${Math.round(P)}|${Math.round(Q)}`;
  if (rissMemo.key !== rissKey) {
    const rand = strom(saat, 'riss');
    const esa = 3.2, es = W * .022;
    const pts = [];
    for (let i = 0; i <= Math.ceil(W / esa); i++) pts.push([P + i * esa, Q + rand.range(-es, es)]);
    for (let i = 0; i <= Math.ceil(H / esa); i++) pts.push([P + W + rand.range(-es, es), Q + i * esa]);
    for (let i = Math.ceil(W / esa); i >= 0; i--) pts.push([P + i * esa, Q + H + rand.range(-es, es)]);
    for (let i = Math.ceil(H / esa); i >= 0; i--) pts.push([P + rand.range(-es, es), Q + i * esa]);
    rissMemo = { key: rissKey, pts };
  }
  ctx.beginPath();
  rissMemo.pts.forEach((pt, i) => (i ? ctx.lineTo(pt[0], pt[1]) : ctx.moveTo(pt[0], pt[1])));
  ctx.closePath();
  ctx.fillStyle = '#fbf8f1';
  ctx.fill();
  // 纸纹回到纸片上：不透明纸色会把整页 grain 盖掉，趁路径还在补一层
  ctx.fillStyle = grainPattern;
  ctx.fill();
  // 边缘泛黄带：底边永远 + 种子随机再选一边（oben/links/rechts），两层内缩手绘线。
  // 不做四边闭环（那是裱框的几何本质），只让纸的某两边"晒久了"；锈斑家族色，
  // 单层套印严格 ≤.10/.05，压在全部墨迹之下、纸纹之上、锈斑之前。
  // 189 个撕边点喂给 zug 会被重采样成 140 点的松弛波浪——正是黄晕该有的模糊边界
  {
    const esa = 3.2;                                              // 与撕边同一根尺子
    const nW = Math.ceil(W / esa), nH = Math.ceil(H / esa);
    const es = W * .022;                                          // 撕边振幅，同 rissMemo
    const seite = strom(saat, 'randton').pick(['oben', 'links', 'rechts']);
    const unten = rissMemo.pts.slice(nW + nH + 2, 2 * nW + nH + 3);            // 底边 R→L，永远画
    const schnitt = {
      oben: rissMemo.pts.slice(0, nW + 1),                        // L→R
      links: rissMemo.pts.slice(2 * nW + nH + 3),                 // B→T（到数组尾）
      rechts: rissMemo.pts.slice(nW + 1, nW + nH + 2),            // T→B
    }[seite];
    const gelb = (seg, d) => seg.map((pt) => ({                   // 向纸心内缩 d 像素
      x: P + W / 2 + (pt[0] - P - W / 2) * (W - 2 * d) / W,
      y: Q + H / 2 + (pt[1] - Q - H / 2) * (H - 2 * d) / H,
    }));
    for (const [seg, d, a, spur] of [
      [unten, es, .10, 'randton1'], [unten, 1.8 * es, .05, 'randton2'],
      [schnitt, es, .10, 'randton1'], [schnitt, 1.8 * es, .05, 'randton2'],
    ]) s.zug(gelb(seg, d), { spur, w: 1.2, deckung: a, farbe: 'rgba(160,120,70,1)', einlagig: true });
  }
  // 陈年锈斑（foxing）：3~6 个淡锈色洇斑压在全部墨迹之下，偏下半张（铅字栏最真实）；
  // 三层不同心的洇边圆（半径带种子抖动、起角微错）——photo 墙渍 kreisPts 同族手笔，clip 不载
  // doodle.js 就地一小段；旧斑干透了，不随 8fps 沸腾——形状只吃 saat，建账时一次定死
  if (fleckMemo.saat !== saat) {
    const fr = strom(saat, 'fleck');
    fleckMemo = {
      saat,
      list: Array.from({ length: 3 + Math.floor(fr.n() * 3.99) }, () => ({
        fx: .08 + fr.n() * .84,
        fy: .3 + fr.n() * .6,
        gr: .012 + fr.n() * .022,             // 半径 ≈ 7~20px（W=600 时）
        a: .04 + fr.n() * .03,                // 斑核不超 .07：再重就成牛皮纸了
        ringe: [1, .62, .34].map(() =>        // 单位向量存形状，画时乘 gr*W*k 随纸宽缩放
          Array.from({ length: 11 }, () => {
            const w = fr.n() * Math.PI * 2;   // 起角微错：三层不同心，读作各自洇开
            const rr = 1 + (fr.n() - .5) * .5;   // 半径 ±25% 洇边
            return [Math.cos(w) * rr, Math.sin(w) * rr * .82];
          })),
      })),
    };
  }
  for (const f of fleckMemo.list) {
    const cx = P + f.fx * W, cy = Q + f.fy * H;
    f.ringe.forEach((pts, j) => {
      const r = f.gr * W * [1, .62, .34][j];
      ctx.beginPath();
      pts.forEach((p, k) => (k ? ctx.lineTo(cx + p[0] * r, cy + p[1] * r) : ctx.moveTo(cx + p[0] * r, cy + p[1] * r)));
      ctx.closePath();
      ctx.fillStyle = `rgba(160,120,70,${(f.a * [1, .8, .6][j]).toFixed(3)})`;
      ctx.fill();
    });
  }
  // 右下投影线，纸片浮在桌面的暗示——偏移量越过撕边振幅（W*.022），
  // 让线稳定落在纸外的桌面上，而不是一半压在撕边填充上读成描边
  const schattenAb = W * .022 + 2;
  s.zug([
    { x: P + W + schattenAb, y: Q + 6 }, { x: P + W + schattenAb, y: Q + H + schattenAb }, { x: P + 6, y: Q + H + schattenAb },
  ], { spur: 'schatten', w: 1.4, deckung: .12, eckig: true });

  // 报头 + 日期栏
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#2e2839';
  ctx.font = `bold ${Math.round(W * .088)}px "Courier New", ui-monospace, monospace`;
  try { ctx.letterSpacing = `${Math.round(W * .012)}px`; } catch (e) { /* 旧浏览器忽略 */ }
  const dK = druckZeile('kopf', 0);
  ctx.globalAlpha = dK.a;
  ctx.fillText(tx.blatt, P + W / 2, Q + p + W * .05 + dK.dy);
  ctx.font = `${Math.round(W * .03)}px "Courier New", monospace`;
  ctx.fillStyle = '#7a7268';
  try { ctx.letterSpacing = '1px'; } catch (e) { /* 旧浏览器忽略 */ }
  const dD = druckZeile('datum', 0);
  ctx.globalAlpha = dD.a;
  ctx.fillText(`${tx.datum} · ${tx.ausgabe} · 本报通讯员 手绘`, P + W / 2, Q + p + W * .105 + dD.dy, W - 2 * p);   // 第四参兜底：最坏种子+320 屏不溢出版心
  ctx.restore();
  // 报头下的双细线
  s.zug([{ x: P + p, y: Q + p + W * .14 }, { x: P + W - p, y: Q + p + W * .14 }], { spur: 'linie-a', w: 1.3, deckung: .8, eckig: true });
  s.zug([{ x: P + p, y: Q + p + W * .155 }, { x: P + W - p, y: Q + p + W * .155 }], { spur: 'linie-b', w: .8, deckung: .5, eckig: true });
  wetterZeichnen(s, tx, P, Q, W, p);   // 报角天气：四版式共有的老角儿

  // 版式由种子三路分派：寻人启事（单肖像）/ 头版（双肖像）/ 寻物启事（虚线框+特征），
  // 权重 4:3:3——寻人是招牌版式保多数；同种子永远是同一版
  const lz = strom(saat, 'ausgabe').n();   // 'ausgabe'：与 makeDNA 的 'layout' 流解耦，版式不挑脸的基因带
  // 权重 4:3:1:2。加第四版式不可能不动任何旧种子（四区间必吞旧区间一段）——取最小破约切分：
  // 只借走 [.7,.8) 的寻物种子当来信版（部署一日、分享链接昨日才上，受影响存量≈0），寻人/头版切点 .4/.7 原样
  if (lz < .4) zeichneSucht(t, s, tx, P, Q, W, H, p);
  else if (lz < .7) zeichneFront(t, s, tx, P, Q, W, H, p);
  else if (lz < .8) zeichneBrief(t, s, tx, P, Q, W, H, p);
  else zeichneVerloren(t, s, tx, P, Q, W, H, p);
}

/* —— 两种版式共用的三件套：双栏铅字 / 折痕 / 印章，只是落点不同 —— */

// 每行墨压：基线 ±0.4px、alpha .9~.97（铅字压不匀）。行号编进标签而非按序消费——
// 行数随窗口高变（spalten 的 passt），独立小流让每行的抖动永远属于那一行；
// 只挂 saat 不挂 tick：同种子恒定，不随 8fps 笔沸腾跳动
function druckZeile(label, i) {
  const r = strom(saat, label + i);
  return { dy: r.range(-.4, .4), a: r.range(.9, .97) };
}

// 通栏标题的套印重影：主遍足墨，第二遍只错 X .35~.7px（走纸方向的平移）——
// Y 错位会读成拖影而非套印；透明度 .08~.13 在缺墨家族里补印章 .06 与黄晕 .14 之间的档
// 通栏标题：只记账不直画——标题与章一样永不入底片，改走 overlay 逐字铅字排入（titelUeber）。
// 套印重影只给落定的字：排入中的字拖影会读成糊（Y 错位读拖影是旧注同一道理）
function titelDruck(text, x, y) {
  const zeichen = [...text].map((zi) => ({ zi, w: ctx.measureText(zi).width }));   // 此刻 ctx.font 正是各版式自己的标题字号
  titelOrt = {
    text, x, y, font: ctx.font, zeichen,
    raus: [...text].map((_, i) => {          // 每字固定微噪 ±1px：druckZeile 同语言，挂种子不随 8fps 沸腾跳
      const r = strom(saat, 'titelZi' + i);
      return { nx: r.range(-1, 1), ny: r.range(-.8, .8) };
    }),
    geist: [...text].map((_, i) => {          // 套印重影参数逐字独立流（原整行一对，拆到字上）
      const r = strom(saat, 'titelGeist' + i);
      return { dx: (r.n() < .5 ? -1 : 1) * (.35 + r.n() * .35), a: r.n() * .05 };
    }),
  };
}
// 逐字排：x 居中拆成累计左排（标题无 letterSpacing，measureText 累计与整行 center 严格等位）；
// u_i = clamp((t-wechselZeit-.35-i*.03)/.09)——每字 30ms 开排、90ms 平方缓出落稳（相邻字重叠 60ms 连续排）
function titelSatz(ziel, t) {
  const o = titelOrt;
  let x = o.x - o.zeichen.reduce((a, c) => a + c.w, 0) / 2;
  ziel.save();
  ziel.font = o.font;
  ziel.textAlign = 'left';
  ziel.textBaseline = 'middle';
  ziel.fillStyle = '#2e2839';
  o.zeichen.forEach((c, i) => {
    const u = t === undefined ? 1 : Math.min(1, Math.max(0, (t - wechselZeit - .35 - i * .03) / .09));
    if (u > 0) {
      const { nx, ny } = o.raus[i];
      ziel.globalAlpha = (.9 + .07 * (i % 2)) * u;   // 落定 .90/.97 交替：铅字压不匀，druckZeile 家族
      ziel.fillText(c.zi, x + nx, o.y + ny - 3 * (1 - u) * (1 - u));   // 上方 3px 掉落 + 固定微噪
      if (u >= 1) {                                   // 落定的字才有资格套印重影
        ziel.globalAlpha = .08 + o.geist[i].a;
        ziel.fillText(c.zi, x + nx + o.geist[i].dx, o.y + ny);
      }
    }
    x += c.w;
  });
  ziel.restore();
}

function spalten(s, tx, P, Q, W, H, p, spaltenY) {
  // 双栏铅字：栏间一道细线，行距松，铅灰色
  const spaltenH = Q + H - p * 1.2 - spaltenY;
  const gut = W * .05;
  const spW = (W - p * 2 - gut) / 2;
  const zeilenH = W * .05;
  const passt = Math.max(2, Math.floor(spaltenH / zeilenH));
  ctx.save();
  ctx.font = `${Math.round(W * .024)}px "Courier New", monospace`;
  ctx.fillStyle = '#6f6a63';
  ctx.textBaseline = 'top';
  for (let i = 0; i < passt; i++) {
    const spalte = i % 2, zeile = Math.floor(i / 2);
    const d = druckZeile('zeile', i);
    ctx.globalAlpha = d.a;
    ctx.fillText(tx.zeilen[i % tx.zeilen.length], P + p + spalte * (spW + gut), spaltenY + zeile * zeilenH + d.dy, spW);
  }
  ctx.restore();
  s.zug([
    { x: P + W / 2, y: spaltenY - zeilenH * .35 }, { x: P + W / 2, y: spaltenY + Math.ceil(passt / 2) * zeilenH - zeilenH * .2 },
  ], { spur: 'spalte', w: .8, deckung: .45, eckig: true });
}

function falte(s, P, W, fy) {
  // 一道折痕：横贯纸面的压痕与错位高光，纸片被折过又摊平（正好压过肖像）
  s.zug([{ x: P + 4, y: fy }, { x: P + W * .5, y: fy + 4 }, { x: P + W - 4, y: fy + 1 }],
    { spur: 'falte', w: 1.1, deckung: .14, eckig: true });
  s.zug([{ x: P + 4, y: fy + 2.5 }, { x: P + W - 4, y: fy + 3.5 }],
    { spur: 'falteLicht', w: .8, deckung: .09, eckig: true, farbe: '#fffdf6' });
}

/* 报角天气：版心右上角「今日XX」+ 左侧一枚手绘小图（晴/云/雨/雪/风）——老报纸放天气/零售价的老角儿。
 * 落点 y=版心顶（报头大字 x 恒居中 ≤.77W，与右角块 x≥.78W 恒不相交；与日期行垂直隔约 .04W）；
 * 纸缘毛口带（±.022W）与日期行右端（最坏 .817W 挤）都不落。图文一体入底片，8fps 沸腾自动跟跳 */
function wetterZeichnen(s, tx, P, Q, W, p) {
  const wy = Q + p + W * .012, wx0 = P + W - p;
  ctx.save();
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.font = `${Math.round(W * .022)}px "Courier New", monospace`;
  ctx.fillStyle = '#7a7268';
  try { ctx.letterSpacing = '0.5px'; } catch (e) { /* 旧浏览器忽略 */ }
  const dW = druckZeile('wetter', 0);
  ctx.globalAlpha = dW.a;
  ctx.fillText(tx.wetterForm.text, wx0, wy + dW.dy);
  const tw = ctx.measureText(tx.wetterForm.text).width;
  ctx.restore();
  const gx = wx0 - tw - W * .028, gy = wy + dW.dy, r = W * .013;
  const art = tx.wetterForm.art;
  const lin = (spur) => ({ spur, w: 1, deckung: .62 });
  if (art === 'sonne') {
    const kreis = [];
    for (let i = 0; i <= 10; i++) {
      const a = i / 10 * Math.PI * 2 + .2;
      kreis.push({ x: gx + Math.cos(a) * r * .6, y: gy + Math.sin(a) * r * .6 });
    }
    s.zug(kreis, { ...lin('wetter-s'), geschlossen: true });
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2;
      s.zug([{ x: gx + Math.cos(a) * r * .82, y: gy + Math.sin(a) * r * .82 },
        { x: gx + Math.cos(a) * r * 1.12, y: gy + Math.sin(a) * r * 1.12 }], lin('wetter-s' + i));
    }
  } else if (art === 'wolke' || art === 'regen' || art === 'schnee') {
    // 云：底缘横线 + 一道两坨的鼓包弧
    s.zug([{ x: gx - r, y: gy + r * .38 }, { x: gx - r * .3, y: gy + r * .42 }, { x: gx + r * .45, y: gy + r * .4 }, { x: gx + r * .95, y: gy + r * .36 }], { ...lin('wetter-cl'), eckig: true });
    const buckel = [];
    for (let i = 0; i <= 8; i++) {
      const u = i / 8;
      buckel.push({ x: gx - r + u * 1.95 * r, y: gy + r * .4 - Math.sin(u * Math.PI) * r * .8 - (u > .45 && u < .75 ? r * .15 : 0) });
    }
    s.zug(buckel, lin('wetter-cb'));
    if (art === 'regen') {
      for (let i = 0; i < 3; i++) s.zug([{ x: gx - r * .5 + i * r * .55, y: gy + r * .55 }, { x: gx - r * .7 + i * r * .55, y: gy + r * .95 }], lin('wetter-r' + i));
    } else if (art === 'schnee') {
      for (let i = 0; i < 3; i++) s.punkt({ x: gx - r * .45 + i * r * .55, y: gy + r * .75 }, W * .004, '#7a7268', { deckung: .6, spur: 'wetter-sn' + i });
    }
  } else {
    // 风：三道右行的波线
    for (let i = 0; i < 3; i++) {
      const wyy = gy - r * .5 + i * r * .55;
      s.zug([{ x: gx - r, y: wyy }, { x: gx - r * .3, y: wyy - r * .18 }, { x: gx + r * .4, y: wyy + r * .1 }, { x: gx + r, y: wyy - r * .08 }], lin('wetter-w' + i));
    }
  }
}

// 虚线框 gestrichelt 已收编进 app.js（photo 征集令同用；farbe 参为新增，本页失物框照旧走笔墨色）

/* 印章的红笔：主画布按 8fps 缓存（stempelUeber 每帧调），导出画布一次性现做——
 * 两张画布各自 bind，不能共用一支笔 */
let stempelFeder = null, stempelFederTick = -1;
function stempelfeder(ziel) {
  const tick = Math.floor(performance.now() / 1000 * 8);
  if (ziel === ctx) {
    if (stempelFederTick !== tick || !stempelFeder) { stempelFeder = makeStift(ziel, 4242, STEMPEL_ROT, 1, tick); stempelFederTick = tick; }
    return stempelFeder;
  }
  return makeStift(ziel, 4242, STEMPEL_ROT, 1, tick);
}

function stempel(tx, W, ax, ay, text, k = 1, ziel = ctx) {   // ziel：导出补章走 out 画布（曾画到主画布——导出 PNG 里没有章）
  // 朱红印章：压在标题右端，双框 + 楷体，微微歪；k=1.18→1 是落章的「啪」手感（overlay 用）。
  // 框走红笔（盖出来的印边不齐——wackel 是章的呼吸；双框同一 spur 同相位，读作同一枚章的两圈）；
  // .06 缺墨重影保留机画：重影本就是「套歪了」的语义，齐了反而不像套歪
  const s = stempelfeder(ziel);
  ziel.save();
  const stW = W * .14, stH = W * .1;
  ziel.translate(ax, ay);
  ziel.rotate(-.12);
  ziel.scale(k, k);
  const rahmen = (x, y, bw2, bh2, w2) => s.zug([
    { x, y }, { x: x + bw2, y }, { x: x + bw2, y: y + bh2 }, { x, y: y + bh2 }, { x, y },
  ], { spur: 'stempelrahmen', w: w2, deckung: .8, eckig: true, spitz: 0, wackel: .8 });   // spitz 0=恒宽等重；wackel .8px=胶章边缘的不齐
  rahmen(-stW / 2, -stH / 2, stW, stH, 2.2);
  rahmen(-stW / 2 + 3, -stH / 2 + 3, stW - 6, stH - 6, 1);
  ziel.strokeStyle = STEMPEL_ROT;
  ziel.globalAlpha = .06;   // 油墨不匀：内框再压一遍，斜错半像素的缺墨重影
  ziel.lineWidth = 1;
  ziel.strokeRect(-stW / 2 + 3.5, -stH / 2 + 2.5, stW - 6, stH - 6);
  ziel.globalAlpha = .8;    // 文字照旧足墨
  ziel.fillStyle = STEMPEL_ROT;
  ziel.textAlign = 'center';
  ziel.textBaseline = 'middle';
  ziel.font = `${Math.round(W * .034)}px "Kaiti", "STKaiti", "楷体", serif`;
  ziel.fillText(text || tx.stempel, 0, 1);
  ziel.restore();
}

/* —— 版式一 · 寻人启事：居中一帧大肖像（原版式原样搬入） —— */

function zeichneSucht(t, s, tx, P, Q, W, H, p) {
  // 通栏标题
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#2e2839';
  ctx.font = `bold ${Math.round(W * .062)}px "Courier New", ui-monospace, monospace`;
  titelDruck(tx.titel, P + W / 2, Q + p + W * .21);
  ctx.restore();

  // 肖像框：胸像居中（同一套 Head，带肩块），框是手绘细线
  const boxW = W * .5, boxH = W * .58;
  const boxX = P + (W - boxW) / 2, boxY = Q + p + W * .27;
  s.zug([
    { x: boxX, y: boxY }, { x: boxX + boxW, y: boxY },
    { x: boxX + boxW, y: boxY + boxH }, { x: boxX, y: boxY + boxH },
  ], { spur: 'portrait', geschlossen: true, w: 1.2, deckung: .8 });
  const bedarf = raumBedarf(kopf);
  kopf.mass = Math.min(boxW / (2 * bedarf.seite * 1.12), boxH / (bedarf.oben + 2.15));
  kopf.cx = boxX + boxW / 2;
  kopf.cy = boxY + bedarf.oben * kopf.mass + boxH * .07;
  ctx.save();
  ctx.beginPath();
  ctx.rect(boxX, boxY, boxW, boxH);
  ctx.clip();
  drawHead(ctx, kopf, t);
  ctx.restore();

  // 图注 + 悬赏行
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${Math.round(W * .03)}px "Kaiti", "STKaiti", "楷体", serif`;
  ctx.fillStyle = '#7a7268';
  ctx.fillText(`图：${tx.name}（本报通讯员手绘）`, P + W / 2, boxY + boxH + W * .035);
  ctx.fillStyle = '#2e2839';
  ctx.font = `bold ${Math.round(W * .038)}px "Courier New", monospace`;
  const dL = druckZeile('lohn', 0);   // 三版式互斥，共用一条 lohn 流
  ctx.globalAlpha = dL.a;
  ctx.fillText(tx.lohn, P + W / 2, boxY + boxH + W * .09 + dL.dy);
  ctx.restore();

  spalten(s, tx, P, Q, W, H, p, boxY + boxH + W * .13);
  falte(s, P, W, Q + H * .58);
  stempelOrt = { ax: P + W - p - W * .077, ay: Q + p + W * .225, text: tx.stempel };   // 只记账：章走 overlay 落章动画，不入底片（.225 避双细线）
  portraitOrt = [{ x: boxX, y: boxY, w: boxW, h: boxH, kopf }];
}

/* —— 版式二 · 头版：通栏大标题 + 并排两帧小肖像（第二张脸 saat+1013） —— */

function zeichneFront(t, s, tx, P, Q, W, H, p) {
  // 通栏大标题：位置不动；按字数收字号让右端止于印章左缘（P+.783W），短标题约与寻人版同号
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#2e2839';
  ctx.font = `bold ${Math.round(Math.min(W * .07, W * .55 / tx.duoTitel.length))}px "Courier New", ui-monospace, monospace`;
  titelDruck(tx.duoTitel, P + W / 2, Q + p + W * .21);
  ctx.restore();

  // 并排两帧肖像：两框加一道中缝严格居中
  const boxW = W * .4, boxH = W * .46, gut = W * .05;
  const rahmenY = Q + p + W * .27;
  const x1 = P + (W - boxW * 2 - gut) / 2, x2 = x1 + boxW + gut;
  [[x1, 'portraitA'], [x2, 'portraitB']].forEach(([bx, spur]) => {
    s.zug([
      { x: bx, y: rahmenY }, { x: bx + boxW, y: rahmenY },
      { x: bx + boxW, y: rahmenY + boxH }, { x: bx, y: rahmenY + boxH },
    ], { spur, geschlossen: true, w: 1.2, deckung: .8 });
  });
  const brust = (h, bx) => {
    const bedarf = raumBedarf(h);
    h.mass = Math.min(boxW / (2 * bedarf.seite * 1.12), boxH / (bedarf.oben + 2.15));
    h.cx = bx + boxW / 2;
    h.cy = rahmenY + bedarf.oben * h.mass + boxH * .07;
    ctx.save();
    ctx.beginPath();
    ctx.rect(bx, rahmenY, boxW, boxH);
    ctx.clip();
    drawHead(ctx, h, t);
    ctx.restore();
  };
  brust(kopf, x1);
  brust(kopf2, x2);

  // 中缝竖排编者按（canvas 没有竖排，逐字下落；冒号横躺难看，换成间隔点）
  ctx.save();
  ctx.font = `${Math.round(W * .024)}px "Kaiti", "STKaiti", "楷体", serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#7a7268';
  [...tx.duoNote].forEach((zi, i) => ctx.fillText(zi === '：' ? '·' : zi, x1 + boxW + gut / 2, rahmenY + W * .045 + i * W * .034));
  ctx.restore();

  // 图注两行：各报一人 + 通栏结论行
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${Math.round(W * .03)}px "Kaiti", "STKaiti", "楷体", serif`;
  ctx.fillStyle = '#7a7268';
  ctx.fillText(`图左：${tx.name}（本报摹绘）`, x1 + boxW / 2, rahmenY + boxH + W * .033);
  ctx.fillText(`图右：${tx.name2}（读者供图）`, x2 + boxW / 2, rahmenY + boxH + W * .033);
  ctx.fillStyle = '#2e2839';
  ctx.font = `bold ${Math.round(W * .038)}px "Courier New", monospace`;
  const dL = druckZeile('lohn', 0);   // 与寻人版共用 lohn 流：版式互斥，同种子同脾气
  ctx.globalAlpha = dL.a;
  ctx.fillText(tx.duoGefunden ? tx.duoLohn.replace(/^悬赏：|^酬谢：/, '酬谢已送达：') : tx.duoLohn,
    P + W / 2, rahmenY + boxH + W * .075 + dL.dy);   // 已找到了结：悬赏改口「酬谢已送达」（保槽换词免漏排空带）
  ctx.restore();

  spalten(s, tx, P, Q, W, H, p, rahmenY + boxH + W * .115);
  falte(s, P, W, Q + H * .47);   // 头版折痕压在两帧肖像的胸口带（避开框底的肩块裁切线）
  stempelOrt = { ax: P + W - p - W * .077, ay: Q + p + W * .215, text: tx.duoStempel };
  portraitOrt = [
    { x: x1, y: rahmenY, w: boxW, h: boxH, kopf },
    { x: x2, y: rahmenY, w: boxW, h: boxH, kopf: kopf2 },
  ];
}

/* —— 版式三 · 寻物启事：左上失物缩略照（虚线框）+ 右侧特征三条与目击地点 —— */

function zeichneVerloren(t, s, tx, P, Q, W, H, p) {
  // 通栏标题：与寻人版同字号位置，超长按字数兜底收
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#2e2839';
  ctx.font = `bold ${Math.round(Math.min(W * .062, W * .6 / tx.verlorenTitel.length))}px "Courier New", ui-monospace, monospace`;
  titelDruck(tx.verlorenTitel, P + W / 2, Q + p + W * .21);
  ctx.restore();

  // 左上小肖像：虚线框里的"失物缩略照"（证件照式满框）
  const boxW = W * .3, boxH = W * .35;
  const boxX = P + p, boxY = Q + p + W * .27;
  gestrichelt(s, boxX, boxY, boxW, boxH, 'fundrahmen', W * .03);
  const bedarf = raumBedarf(kopf);
  kopf.mass = Math.min(boxW / (2 * bedarf.seite * 1.12), boxH / (bedarf.oben + 2.15));
  kopf.cx = boxX + boxW / 2;
  kopf.cy = boxY + bedarf.oben * kopf.mass + boxH * .07;
  ctx.save();
  ctx.beginPath();
  ctx.rect(boxX, boxY, boxW, boxH);
  ctx.clip();
  drawHead(ctx, kopf, t);
  ctx.restore();

  // 右侧特征文区：三条"· 特征"楷体 + 一行最后目击
  const rx = boxX + boxW + W * .045, ry = boxY + W * .012;
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `${Math.round(W * .03)}px "Kaiti", "STKaiti", "楷体", serif`;
  ctx.fillStyle = '#2e2839';
  tx.merkmale.forEach((m, i) => {
    const d = druckZeile('merkmal', i);
    ctx.globalAlpha = d.a;
    ctx.fillText(`· ${m}`, rx, ry + i * W * .052 + d.dy, W * .515);
  });
  ctx.font = `bold ${Math.round(W * .03)}px "Courier New", monospace`;
  const dO = druckZeile('ort', 0);
  ctx.globalAlpha = dO.a;
  ctx.fillText(`最后目击：${tx.ort}`, rx, ry + 3 * W * .052 + dO.dy, W * .515);
  ctx.restore();

  // 框下图注 + 通栏酬谢行
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${Math.round(W * .026)}px "Kaiti", "STKaiti", "楷体", serif`;
  ctx.fillStyle = '#7a7268';
  ctx.fillText(`图：${tx.name}（近似）`, boxX + boxW / 2, boxY + boxH + W * .032, boxW);
  ctx.fillStyle = '#2e2839';
  ctx.font = `bold ${Math.round(W * .038)}px "Courier New", monospace`;
  const dL = druckZeile('lohn', 0);
  ctx.globalAlpha = dL.a;
  ctx.fillText(tx.verlorenLohn, P + W / 2, boxY + boxH + W * .075 + dL.dy);
  ctx.restore();

  spalten(s, tx, P, Q, W, H, p, boxY + boxH + W * .115);
  falte(s, P, W, Q + H * .44);   // 折痕压在小肖像胸口带（框高 73% 处，避开框底虚线）
  stempelOrt = { ax: P + W - p - W * .077, ay: Q + p + W * .225, text: tx.verlorenStempel };   // 同 sucht
  portraitOrt = [{ x: boxX, y: boxY, w: boxW, h: boxH, kopf }];
}

/* —— 版式四 · 读者来信：写信读者的小像（第三张脸 saat+2027）+ 楷体信文 + 编者按 ——
 * 与寻人版同宇宙：读者报上见过要找的人。楷体对铅字报是「手写信对印刷厂」的材质对比；
 * 单帧版式无对框，paarBlick 天然不触发（portraitOrt 只记一帧，q 查不到） */
function zeichneBrief(t, s, tx, P, Q, W, H, p) {
  // 通栏标题（寻人同款系统）
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#2e2839';
  ctx.font = `bold ${Math.round(W * .062)}px "Courier New", ui-monospace, monospace`;
  titelDruck(tx.briefTitel, P + W / 2, Q + p + W * .21);
  ctx.restore();

  // 写信人小像：左上小框，只呼吸眨眼的安静读者（死指针同头版第二人）
  const boxW = W * .27, boxH = W * .32;
  const boxX = P + p, boxY = Q + p + W * .27;
  s.zug([
    { x: boxX, y: boxY }, { x: boxX + boxW, y: boxY },
    { x: boxX + boxW, y: boxY + boxH }, { x: boxX, y: boxY + boxH },
  ], { spur: 'briefportrait', geschlossen: true, w: 1.2, deckung: .8 });
  const bedarf = raumBedarf(kopf3);
  kopf3.mass = Math.min(boxW / (2 * bedarf.seite * 1.12), boxH / (bedarf.oben + 2.15));
  kopf3.cx = boxX + boxW / 2;
  kopf3.cy = boxY + bedarf.oben * kopf3.mass + boxH * .07;
  ctx.save();
  ctx.beginPath();
  ctx.rect(boxX, boxY, boxW, boxH);
  ctx.clip();
  drawHead(ctx, kopf3, t);
  ctx.restore();
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${Math.round(W * .026)}px "Kaiti", "STKaiti", "楷体", serif`;
  ctx.fillStyle = '#7a7268';
  ctx.fillText(`图：${tx.name3}（读者本人）`, boxX + boxW / 2, boxY + boxH + W * .028);
  ctx.restore();

  // 信文：楷体逐字换行（中文无空格），小像右侧起、齐纸右缘；每行挂 druckZeile 压感
  const briefX = boxX + boxW + W * .04, briefRechts = P + W - p;
  const zeileH = W * .052;
  let y = boxY + W * .01;
  let zi = 0;   // 行号做压感标签：同位置的行永远同一份抖（y 值会随换行浮动，行号稳定）
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `${Math.round(W * .031)}px "Kaiti", "STKaiti", "楷体", serif`;
  ctx.fillStyle = '#2e2839';
  for (const absatz of tx.briefZeilen) {
    let rest = absatz;
    let einzug = true;   // 每段首行缩进两格
    while (rest.length) {
      const raum = briefRechts - briefX - (einzug ? W * .02 : 0);
      let n2 = rest.length;
      while (n2 > 1 && ctx.measureText(rest.slice(0, n2)).width > raum) n2--;
      const dZ = druckZeile('briefz', zi++);
      ctx.globalAlpha = dZ.a;
      ctx.fillText(rest.slice(0, n2), briefX + (einzug ? W * .02 : 0), y + dZ.dy);
      rest = rest.slice(n2);
      einzug = false;
      y += zeileH;
    }
    y += zeileH * .25;
  }
  // 落款右对齐 + 编者按（信手写、按铅字——两种字距在同一块版面上对话）
  ctx.textAlign = 'right';
  ctx.font = `${Math.round(W * .031)}px "Kaiti", "STKaiti", "楷体", serif`;
  const dV = druckZeile('briefz', zi++);
  ctx.globalAlpha = dV.a;
  ctx.fillText(`${tx.name3} 敬上`, briefRechts, y + dV.dy);
  y += zeileH * 1.1;
  ctx.textAlign = 'left';
  ctx.font = `${Math.round(W * .026)}px "Courier New", monospace`;
  ctx.fillStyle = '#7a7268';
  const dA = druckZeile('briefant', 0);
  ctx.globalAlpha = dA.a;
  ctx.fillText(`编者按：${tx.briefAntwort}`, briefX, y + dA.dy);
  ctx.restore();
  const unten = Math.max(y + W * .05, boxY + boxH + W * .08);

  spalten(s, tx, P, Q, W, H, p, unten);
  falte(s, P, W, Q + H * .44);
  stempelOrt = { ax: P + W - p - W * .077, ay: Q + p + W * .225, text: tx.stempel };   // 同 sucht：章走 overlay 不入底片
  portraitOrt = [{ x: boxX, y: boxY, w: boxW, h: boxH, kopf: kopf3 }];
}

/* ================= 主循环与按钮 ================= */

let vorige = 0;
let wechselZeit = -9;   // 上次「换一张」的时刻：新剪报 0.3s 从 94% 落定（纸是物，幅度比人小）；
                        // 别叫 wechselT——app.js 顶层已占用，classic script 共享词法域重名即整页炸
/* 整页记忆截取：miss 帧画完 zeichneBlatt 后，把剪报区域从主画布设备像素 1:1 抄进离屏——
 * pad 盖住撕边振幅（W*.022）+ 投影偏移 + 换纸过冲 2%；烘焙恒在无缩放下取样（带 wk 烘进去会二次缩放） */
function erfasseBlatt(key, g) {
  const pad = Math.ceil(g.w * .03) + 8, seit = Math.ceil(g.w * .025);
  const bx = Math.max(0, Math.round((g.x - pad) * dpr));
  const by = Math.max(0, Math.round((g.y - pad) * dpr));
  const bw = Math.min(canvas.width - bx, Math.round((g.w + pad * 2 + seit) * dpr));
  const bh = Math.min(canvas.height - by, Math.round((g.h + pad * 2 + seit) * dpr));
  const m = blattMemo && blattMemo.cv ? blattMemo : (blattMemo = { cv: document.createElement('canvas') });
  if (m.cv.width !== bw || m.cv.height !== bh) { m.cv.width = bw; m.cv.height = bh; }
  const cc = m.cv.getContext('2d');
  cc.setTransform(1, 0, 0, 1, 0, 0);
  cc.clearRect(0, 0, bw, bh);
  cc.drawImage(canvas, bx, by, bw, bh, 0, 0, bw, bh);
  return { cv: m.cv, key, bx, by, bw, bh };
}

/* 表情连拍：点中哪帧肖像，哪张脸沿 GESICHT_FOLGE 循环（日常→笑→怒→难过→困→惊→回日常）——
 * 一墙脸放大态点击同款循环；gesicht 消费在 drawHead（app.js），呼吸律自动跟档缓入（muede 慢深/staune 屏息白得） */
function gesichtWeiter(head) {
  const idx = GESICHT_FOLGE.findIndex((g) => g && head.gesicht === GESICHT_FORMEN[g]);
  const next = idx >= 0 ? (idx + 1) % GESICHT_FOLGE.length : 1;
  head.gesicht = GESICHT_FOLGE[next] ? GESICHT_FORMEN[GESICHT_FOLGE[next]] : null;
}
/* key 的表情段：换表情下一帧即 miss 重烘（avatar「点了立即换画」同款）；布尔段不够用（froh→boese 同值）须进状态名。
 * 段追加在 key 末尾——导出竞态守卫 split('|')[2] 仍是 saat 不破 */
function gesichtSchluessel(h) {
  return h.gesicht ? (GESICHT_FOLGE.find((g) => g && GESICHT_FORMEN[g] === h.gesicht) || '?') : '';
}

function rahmen(now, einmal) {
  const t = now / 1000;
  const dt = vorige ? Math.min(t - vorige, .05) : .016;
  vorige = t;
  // 胸像也轻轻呼吸/眨眼：update 驱动状态，drawHead 读它；
  // 头版第二张脸用死指针——只呼吸眨眼，不跟着鼠标转头；互看窗口内被借去看的那张脸换 BLICK_ZEIGER
  // （桌面真指针本就让被点那帧跟着鼠标，互看补的是另一半；窗口一过各回各的指针）
  const blick = paarBlick && paarBlick.bis > t ? paarBlick : null;
  BLICK_ZEIGER.active = !!blick;
  if (blick) { BLICK_ZEIGER.x = blick.x; BLICK_ZEIGER.y = blick.y; }
  kopf.update(dt, t, blick && blick.wer === kopf ? BLICK_ZEIGER : pointer);
  kopf2.update(dt, t, blick && blick.wer === kopf2 ? BLICK_ZEIGER : TOTER_ZEIGER);
  kopf3.update(dt, t, TOTER_ZEIGER);   // 写信人：安静读者，不追鼠标也没人借看（单帧版式 paarBlick 不触发）
  papierSchnell();   // 底纹离屏拓印（photo/crowd 同款）：三遍全屏 fill 换一张 drawImage
  // 整页按笔沸腾节律记忆：内容只在 tick8 或胸像微动画处变，miss 才全画、其余帧整张贴回；
  // 眨眼/嘟囔窗口（.14s / 1.2-3s）内换帧翻倍到 16fps——纯 8fps 会把眨眼采成「瞪一眼」；
  // 键带 schnell 后缀：降档瞬间 floor(t*8) 会撞升档期 floor(t*16) 的偶数值，吃掉一帧旧图
  const g = blattGeometrie();
  const geo = `${Math.round(g.x)}|${Math.round(g.y)}|${Math.round(g.w)}|${Math.round(g.h)}|${dpr}`;
  const schnell = (kopf.blinzeltBis > t || kopf.plappertBis > t
    || kopf2.blinzeltBis > t || kopf2.plappertBis > t
    || kopf3.blinzeltBis > t || kopf3.plappertBis > t) ? 2 : 1;   // 写信人的眨眼同样要 16fps 采样，否则被 8fps 采成瞪眼
  const key = `${Math.floor(t * 8 * schnell)}|${schnell}|${saat}|${geo}|${gesichtSchluessel(kopf)}|${gesichtSchluessel(kopf2)}|${gesichtSchluessel(kopf3)}`;
  const wE = Math.min(1, Math.max(0, (t - wechselZeit) / .3));
  if (!blattMemo || blattMemo.key !== key) {
    zeichneBlatt(t);   // 恒 1 倍画在主画布（不带换纸缩放）；stempel 只记账不画——底片干净
    blattMemo = erfasseBlatt(key, g);
    if (wE >= 1) {   // 稳定态：主画布已是成品，overlay 盖上即返，下帧起整张贴回
      titelUeber(t, g); stempelUeber(t, g); datumsStempelZeichnen(t);
      if (!einmal) requestAnimationFrame(rahmen); return;
    }
    papierSchnell();   // 过场：盖掉无缩放底稿，再贴缩放图——此处不画 overlay（帧尾贴回后会画，画了也是被盖的白画）
  }
  /* 旧纸斜滑出：换报 0~0.3s 间，把 altMemo 快照往左下斜移 + 顺时针微旋 + 淡出，画在下方 wk 段
   * 新纸缩放图之下。幅度要够大（.22w）：记忆垫边 17px + 新纸过冲盖 ~13px——位移小了露出来的
   * 恒是空白纸边、深色纸缘永远藏在不透明新纸底下（首轮 .085w 实测不可见）；.22w 中段即露出
   * 带字迹的真纸身，被整张抽走。首载 altMemo 为 null 天然不触发；窗过即丢快照 */
  if (altMemo) {
    // 早于起点的帧直接跳过不清快照：点击后首帧的 rAF 时间戳可能仍属点击前（vsync 先于任务），
    // 若把它当「窗已过」清掉 altMemo，滑出永远不画（实测竞态：手动绘制可见、rahmen 恒不可见的元凶）
    if (t >= wechselZeit && t - wechselZeit < .3) {
      const a = altMemo, u = (t - wechselZeit) / .3;
      ctx.save();
      ctx.globalAlpha = 1 - u;
      ctx.translate(g.x + g.w / 2 - g.w * .22 * u, g.y + g.h / 2 + g.w * .14 * u);
      ctx.rotate(.1 * u);   // ≈5.7° 顺时针：纸被抽走的自然旋向
      ctx.translate(-g.x - g.w / 2, -g.y - g.h / 2);
      ctx.drawImage(a.cv, a.bx / a.dpr, a.by / a.dpr, a.bw / a.dpr, a.bh / a.dpr);
      ctx.restore();
    } else if (t > wechselZeit + .3) {
      altMemo = null;   // 窗真正结束才丢快照（连点会重灌，见点击处理）；t<wechselZeit 的早帧保留
    }
  }
  const wk = .94 + .06 * wE + .05 * Math.sin(Math.PI * wE);   // wE=0→.94，中途≈1.02 过冲，wE=1→恰 1
  const mx = g.x + g.w / 2, my = g.y + g.h / 2;   // 锚纸中心：整张纸一起落，页底纸纹不动
  ctx.save();
  ctx.translate(mx, my);
  ctx.scale(wk, wk);
  ctx.translate(-mx, -my);
  ctx.drawImage(blattMemo.cv, blattMemo.bx / dpr, blattMemo.by / dpr, blattMemo.bw / dpr, blattMemo.bh / dpr);
  ctx.restore();
  titelUeber(t, g);
  stempelUeber(t, g);
  datumsStempelZeichnen(t);
  if (!einmal) requestAnimationFrame(rahmen);
}

/* 印章 overlay：画在整页记忆之上——换纸落定（wechselZeit+0.3s）后 0.15s 从 1.18 倍缩到 1，
 * 纸先落、章后「啪」（avatar 存档章同款手感）。首载 wechselZeit=-9，u 恒 1 → 静态章，无需特判 */
function stempelUeber(t, g) {
  if (!stempelOrt) return;
  // 章链到标题排完之后再「啪」：章压在标题右端同一行带（TODO 曾记「标题/印章撞车」），先排字后盖章顺带消解动画期撞车
  const u = Math.min(1, Math.max(0, (t - wechselZeit - .35 - (titelOrt ? titelOrt.zeichen.length * .03 + .06 : 0)) / .15));
  if (u <= 0) return;
  stempel(null, g.w, stempelOrt.ax, stempelOrt.ay, stempelOrt.text, 1 + (1 - u) * .18);
}

/* 日期墨戳 overlay：编辑部收文的「收讫」小章——灰墨单框 + Courier 日期，0.15s 1.18→1
 * 盖下（stempelUeber 同款手感），落定后静态重绘；永不入底片也不入导出（桌面交互态，非版面元素） */
let datumsStempel = [];   // { x, y, seit, dreh, text }：纸外桌面点击落点，上限 3 枚 FIFO
let datumsFeder = null, datumsFederTick = -1;   // 墨戳的灰笔：按 8fps 换（干墨也跟全站笔沸节奏）
function datumsStempelZeichnen(t) {
  const g = blattGeometrie();
  const f = Math.max(7, Math.round(g.w * .016));   // 手机小纸字号下限 7px
  const tick = Math.floor(t * 8);
  if (datumsFederTick !== tick) { datumsFeder = makeStift(ctx, 7171, '#7a7268', 1, tick); datumsFederTick = tick; }
  for (const st of datumsStempel) {
    const u = Math.min(1, Math.max(0, (t - st.seit) / .15));
    ctx.save();
    ctx.translate(st.x, st.y);
    ctx.rotate(st.dreh);
    ctx.scale(1 + (1 - u) * .18, 1 + (1 - u) * .18);
    ctx.font = `${f}px "Courier New", monospace`;
    const bw = ctx.measureText(st.text).width + f * 1.6, bh = f * 2.6;
    datumsFeder.zug([   // 框同走笔：与朱红大章同一族「盖出来的印」（wackel 小一档——灰戳本就更轻）。
      // 外层 .55 挪到 zug 之后：fillPoly 改乘法后，笔前设的 alpha 会再乘 deckung（.55×.55≈.30 框比字淡一半）
      { x: -bw / 2, y: -bh / 2 }, { x: bw / 2, y: -bh / 2 }, { x: bw / 2, y: bh / 2 }, { x: -bw / 2, y: bh / 2 }, { x: -bw / 2, y: -bh / 2 },
    ], { spur: 'datumswickel', w: 1.2, deckung: .55, eckig: true, spitz: 0, wackel: .5 });
    ctx.globalAlpha = .55;
    ctx.fillStyle = '#7a7268';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(st.text, 0, 1);
    ctx.restore();
  }
}

/* 标题逐字排入 overlay：纸落定（wechselZeit+.3s）歇半拍，+.35s 起每字 30ms 依次落铅字——
 * y 上方 3px 平方缓出 + alpha 渐入 + 每字固定微噪 ±1px。与章同模型：永不入底片，
 * 底片照旧 8fps 沸腾，排字 60fps 直绘在 memo 之上，互不打扰（动画窗 ≠ 重烘窗）。
 * 首载 wechselZeit=-9 → 全部 u=1 → 静态整行，无需特判 */
function titelUeber(t, g) {
  if (!titelOrt) return;
  if (t < wechselZeit + .35 && t - wechselZeit < 10) return;   // 纸落定前不排（首载 t-wechselZeit 巨大，放行成静态）
  titelSatz(ctx, t);
}

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(innerWidth * dpr);
  canvas.height = Math.floor(innerHeight * dpr);
  canvas.style.width = innerWidth + 'px';
  canvas.style.height = innerHeight + 'px';
  altMemo = null;   // 滑出窗内 resize：中止旧纸过场（geo 全重排后旧纸位置已无意义）
  paarBlick = null;   // 互看伪指针按旧框坐标算的落点，重排后已无意义
  datumsStempel.length = 0;   // 纸几何重排，绝对坐标的戳会漂进纸内
}
addEventListener('resize', resize);
// GPU 上下文恢复后整页记忆底片被清空——置空让下一帧 miss 重烘（app.js 层已清 papier/grain/heads）
canvas.addEventListener('contextrestored', () => { blattMemo = null; altMemo = null; });   // altMemo 同清：context 丢失后旧快照也是陈纸
resize();
requestAnimationFrame(rahmen);

document.getElementById('neues').addEventListener('click', () => {
  // 旧纸斜滑出：把屏幕上正显示的纸（恒为 blattMemo.cv——稳定态整张贴它、过场贴它的缩放图）深拷贝成独立快照；
  // 连点时拷到的也是「此刻显示的那张」，语义自洽
  if (blattMemo && blattMemo.cv) {
    const a = { cv: document.createElement('canvas'), bx: blattMemo.bx, by: blattMemo.by,
      bw: blattMemo.bw, bh: blattMemo.bh, dpr };
    a.cv.width = a.bw; a.cv.height = a.bh;
    a.cv.getContext('2d').drawImage(blattMemo.cv, 0, 0);
    altMemo = a;
  }
  kopf = neuesKopf((Math.random() * 1e9) | 0);
  kopf2 = zweitKopf(saat + 1013);   // 头版第二张脸跟着换，别让脸和文案对不上
  kopf2.druckMul = .8;   // 旁帧笔压随换报重挂（druckMul 静态不进 memo key，整报重建天然带上）
  kopf3 = zweitKopf(saat + 2027);   // 写信人也跟着换：信里说的是这张新报要找的人
  gespeichertBei = -9;   // 防抖跟着换报重置：否则「存→0.3s 换一张→0.5s 存新报」被旧时间戳静默吞（用户以为存了）
  wechselZeit = performance.now() / 1000;   // 新纸落定的起点（与 rAF 时间戳同源）
  datumsStempel.length = 0;   // 戳是对这张报的
  paarBlick = null;   // 互看也是对这张报的：旧 Head 引用滞窗 1.4s 还会让 BLICK_ZEIGER.active 说谎
  try { history.replaceState(null, '', '?seed=' + saat); } catch (e) { /* file:// 可能拒绝 */ }
});

/* 点纸外空白盖日期墨戳：纸内是版面不盖（撕边振幅带 W*.022 也算纸上）；
 * #leiste 外扩 14px 安全边距——误触按钮旁边不落章（本页无单枚撤销） */
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;   // 只收主键/触点/笔，右键不盖
  const x = e.clientX, y = e.clientY;
  // 纸内肖像：表情连拍（框矩形精确命中——版式函数记账的坐标；命中即换，不吃纸外墨戳那套判定）
  if (portraitOrt) {
    for (const p of portraitOrt) {
      if (p.kopf !== kopf && p.kopf !== kopf2 && p.kopf !== kopf3) continue;   // 换报后首个 miss 帧前的旧记账：旧头已弃，别静默换给看不见的脸
      if (x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h) {
        gesichtWeiter(p.kopf);
        // 对框互看：版上若还有另一帧（仅头版双肖像），那张脸看向点按处 1.4s——换了表情有人看热闹
        const q = portraitOrt.find((o) => o !== p && o.kopf !== p.kopf);
        if (q) {
          const dx = x - q.kopf.cx, dy = y - q.kopf.cy, d = Math.hypot(dx, dy) || 1;
          paarBlick = { wer: q.kopf, bis: performance.now() / 1000 + 1.4,
            x: q.kopf.cx + dx / d * q.kopf.mass * 6.3, y: q.kopf.cy + dy / d * q.kopf.mass * 6.3 };
        }
        return;
      }
    }
  }
  const g = blattGeometrie();
  const m = g.w * .022 + 2;
  if (x > g.x - m && x < g.x + g.w + m && y > g.y - m && y < g.y + g.h + m) return;   // 纸内（含撕边带）不触发
  const leiste = document.getElementById('leiste').getBoundingClientRect();
  if (y > leiste.top - 14 && x > leiste.left - 14 && x < leiste.right + 14) return;   // 按钮带安全边距
  const d = new Date();
  datumsStempel.push({
    x, y, seit: performance.now() / 1000, dreh: (Math.random() - .5) * .14,
    text: `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`,
  });
  if (datumsStempel.length > 3) datumsStempel.shift();
});

// 存图片：从整页记忆（blattMemo 永远是无缩放 1:1 成品）裁出导出 PNG（零依赖）；
let gespeichertBei = -9;
// 四周外扩一点，撕纸边完整入图——直接读主画布的话，换纸过场 0.3s 内点存图会得到缩放中的纸
document.getElementById('speicher').addEventListener('click', () => {
  // 连点节流（avatar 页同款）：双渲染双下载没有意义——半秒内的重复点击不重复存
  const jetzt = performance.now() / 1000;
  if (jetzt - gespeichertBei < .8) return;
  gespeichertBei = jetzt;
  // 换一张后一帧的竞态：saat 已变、memo 还是旧报纸（~16ms 窗口）——先同步驱动一帧重采，导出与文件名同一张纸；
  // einmal=单发：照常自排 rAF 的话这次直调会叠出第二条循环，往后每帧画两遍永续（rAF 回调只收时间戳一个参，天然区分直调）
  if (!blattMemo || blattMemo.key.split('|')[2] !== String(saat)) rahmen(performance.now(), true);
  if (!blattMemo) return;
  const g = blattGeometrie();
  const ex = Math.max(0, g.x - g.w * .035), ey = Math.max(0, g.y - g.w * .035);
  const ew = Math.min(innerWidth - ex, g.w * 1.07), eh = Math.min(innerHeight - ey, g.h + g.w * .07);
  // 主画布坐标 → memo 设备像素坐标换算；小视口下 memo 可能被裁窄，源区按实际取；
  // 输出 = 源 × (2/dpr)：全 dpr 下恒为 CSS 尺寸 ×2（与旧口径一致），源被裁窄时输出同比收窄、不拉伸
  const m = blattMemo;
  const sx = Math.max(0, ex * dpr - m.bx), sy = Math.max(0, ey * dpr - m.by);
  const sw = Math.max(1, Math.min(ew * dpr, m.bw - sx)), sh = Math.max(1, Math.min(eh * dpr, m.bh - sy));
  const out = document.createElement('canvas');
  out.width = Math.round(sw * 2 / dpr);
  out.height = Math.round(sh * 2 / dpr);
  const oc = out.getContext('2d');
  oc.drawImage(m.cv, sx, sy, sw, sh, 0, 0, out.width, out.height);
  // 补章：章不入底片，导出在 out 画布上以 CSS 坐标系补画一次静态章（输出 = 源 × 2/dpr，换算回 memo 基准）
  if (stempelOrt) {
    oc.setTransform(2, 0, 0, 2, -(m.bx + sx) * 2 / dpr, -(m.by + sy) * 2 / dpr);   // out=CSS裁区×2：a=2 且平移含源区偏移 sx/sy（旧式 2/dpr 只在 dpr=1 碰对，高 dpr 屏半缩错位）
    stempel(null, g.w, stempelOrt.ax, stempelOrt.ay, stempelOrt.text, 1, oc);
    oc.setTransform(1, 0, 0, 1, 0, 0);
  }
  // 补标题：标题同章不入底片，导出在 out 上以 CSS 坐标系补画一次落定整行
  if (titelOrt) {
    oc.setTransform(2, 0, 0, 2, -(m.bx + sx) * 2 / dpr, -(m.by + sy) * 2 / dpr);   // out=CSS裁区×2：a=2 且平移含源区偏移 sx/sy（旧式 2/dpr 只在 dpr=1 碰对，高 dpr 屏半缩错位）
    titelSatz(oc);
    oc.setTransform(1, 0, 0, 1, 0, 0);
  }
  out.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `papiere-zeitung-${saat}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, 'image/png');
});

// 分享：把这张报的种子拼进 URL 复制——收到的人打开就是同一张报（?seed 深链早已支持，这里补上入口）。
// file:// 下 navigator.clipboard 常被拒，临时输入框兜底一套（avatar 页同款）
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
