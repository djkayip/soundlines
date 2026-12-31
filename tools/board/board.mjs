// Lays the pictures and figures of one species out as documents of a Claude whiteboard:
// node tools/board/board.mjs <census.json> <pictures dir> <uploads.json: sha256 → url> <out dir>
import fs from 'node:fs'; import { createHash } from 'node:crypto';
const [census, dir, uploads, out] = process.argv.slice(2), { forms, trees } = JSON.parse(fs.readFileSync(census)), urls = JSON.parse(fs.readFileSync(uploads)), T = trees.filter((t) => t.species === 'disc'), of = (f) => T.filter((t) => t.form === f).length;
const els = [], add = (e) => { els.push(e); return `e${els.length}`; };
const text = (x, y, s, size = 'body', o = {}) => add({ type: 'text', x: Math.round(x), y: Math.round(y), text: s, size, ...o });
const image = (x, y, w, h, name, alt) => { const f = fs.readdirSync(dir).find((n) => n.startsWith(name + '.')), url = urls[createHash('sha256').update(fs.readFileSync(`${dir}/${f}`)).digest('hex')]; if (!url) throw new Error(name); return add({ type: 'image', x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), alt, src: url.replace(/^\//, '') }); };
const section = (x, y, w, h, title) => add({ type: 'container', x, y, w, h, text: title });
const W = 2000; let y = 0;

text(0, 0, '캐릭터 시트: 쌓인 원반', 'title');
text(0, 84, '원흥–지축 골짜기에 542그루가 섭니다. 전체 나무 4,737그루의 11%입니다. 역 둘레에 모여 자라고, 산에는 없습니다.\n\n**변주를 만드는 것은 너비, 키, 층 수, 꼭대기 원반의 크기입니다.** 줄기 굵기와 줄기 휘어짐은 바꿔도 눈에 거의 띄지 않습니다.\n\n**가장 큰 빈틈은 어린 나무입니다.** 394그루가 형태 4가지를 나눠 쓰고, 그중 한 형태가 252그루입니다.', 'large', { wrap: 960 });
image(1016, 0, 480, 300, 'forest-day', '낮의 숲에 선 쌓인 원반'); image(1520, 0, 480, 300, 'forest-night', '같은 자리의 밤');
text(1016, 312, '숲 속 모습, 낮 11시'); text(1520, 312, '같은 자리, 자정');

y = 520; // one gene at a time
const genes = [['radius', '너비', '12 → 31 m', '크게 바뀜'], ['height', '키', '30 → 86 m', '크게 바뀜'], ['tiers', '층 수', '3 → 9층', '크게 바뀜'], ['crown', '꼭대기 원반', '0.35 → 1.15배', '크게 바뀜'], ['alternate', '크고 작음의 리듬', '0.15 → 0.75', '조금 바뀜'], ['tilt', '기울기', '0.03 → 0.85', '조금 바뀜'], ['wander', '줄기 휘어짐', '0 → 0.16', '거의 안 보임'], ['waist', '줄기 굵기', '0.07 → 0.2', '거의 안 보임']];
section(0, y, W, 830, '1. 변주 규칙: 한 가지만 바꾸고 나머지는 그대로 (왼쪽이 가장 작은 값, 오른쪽이 가장 큰 값)');
genes.forEach(([k, name, range, how], i) => { const x = 24 + (i % 3) * 659, v = y + 24 + Math.floor(i / 3) * 262; text(x, v, `**${name}**  ${range}  ·  ${how}`); image(x, v + 32, 634, 199, `gene-${k}`, `${name}만 바꾼 다섯 그루`); });
{ const x = 24 + 2 * 659, v = y + 24 + 2 * 262, n = [0, 1, 2].map((k) => T.filter((t) => forms[t.form].genes.tint === k).length); text(x, v, '**색**  세 가지  ·  크게 바뀜'); ['분홍', '흰 보라', '하늘'].forEach((c, k) => { image(x + k * 180, v + 32, 164, 187, `tint-${k}`, `${c}색 원반`); text(x + k * 180, v + 222, `${c} ${n[k]}그루`, 'small'); }); }

y += 830 + 76; // all forms
const stage = { sapling: '어린 나무', grown: '다 자란 나무', great: '큰 나무', giant: '거목', colossus: '초거목' }, ids = [...new Set(T.map((t) => t.form))], by = (s) => ids.filter((f) => forms[f].stage === s).sort((a, b) => of(b) - of(a)), all = ['sapling', 'grown', 'great', 'giant', 'colossus'].flatMap(by);
section(0, y, W, 24 + 3 * 285 + 4, '2. 지금 숲에 서 있는 형태 27가지 전부 (크기는 맞추지 않음)');
all.forEach((f, i) => { const x = 24 + (i % 9) * 219.6, v = y + 24 + Math.floor(i / 9) * 285, many = of(f) > 100; image(x, v, 195, 223, `form-${f}`, `${stage[forms[f].stage]} 형태`); text(x, v + 230, `${stage[forms[f].stage]} · ${many ? '**' : ''}${of(f)}그루${many ? '**' : ''}`, 'body', many ? { color: 'terracotta' } : {}); });

y += 24 + 3 * 285 + 4 + 76; // sizes
section(0, y, W, 560, '3. 크기: 1.5 m에서 825 m까지');
image(24, y + 24, 640, 457, 'sizes', '초거목부터 다 자란 나무까지 같은 축척'); [[0.264, '799 m'], [0.48, '365 m'], [0.662, '149 m'], [0.776, '60 m']].forEach(([p, s]) => text(24 + 640 * p - 22, y + 490, s)); 
image(688, y + 24, 457, 457, 'sizes-near', '149미터, 60미터, 6.5미터 나무를 같은 축척으로'); [[0.369, '149 m'], [0.839, '60 m'], [0.945, '6.5 m']].forEach(([p, s]) => text(688 + 457 * p - 22, y + 490, s));
{ const edges = [0, 5, 10, 17, 30, 60, 100, 200, 300, 500, 900], x = 1185, base = y + 452; text(x, y + 24, '**키마다 몇 그루인가**  (가로: 키 m, 막대 위: 그루 수)');
  edges.slice(0, -1).forEach((lo, i) => { const n = T.filter((t) => t.height >= lo && t.height < edges[i + 1]).length, h = Math.max(6, Math.round(n * 2.3)), gap = lo === 17; add({ type: 'shape', kind: 'rect', x: x + i * 79, y: base - h, w: 60, h, color: gap ? 'orange' : 'gray', text: '' }); text(x + i * 79 + 16, base - h - 28, `${n}`); text(x + i * 79, base + 10, `${lo}–${edges[i + 1]}`, 'small'); });
  text(x + 3 * 79 - 4, base - 128, '**빈 구간**\n17–30 m'); }

y += 560 + 76; // hours and motion
section(0, y, 816, 290, '4. 하루'); [['dawn', '새벽'], ['day', '낮'], ['sunset', '노을'], ['night', '밤, 가장 밝은 순간']].forEach(([k, s], i) => { image(24 + i * 196, y + 24, 180, 210, `hour-${k}`, `${s}의 원반`); text(24 + i * 196, y + 244, s); });
section(840, y, 1160, 290, '5. 움직임: 원반이 저마다의 이음매에서 흔들림'); for (let i = 0; i < 6; i++) { image(864 + i * 188, y + 24, 172, 210, `motion-${i + 1}`, `${(i * 1.2).toFixed(1)}초의 모습`); text(864 + i * 188, y + 244, `${(i * 1.2).toFixed(1)}초`); }

y += 290 + 48; // what it tells
text(0, y, '6. 진단', 'large');
[['어린 나무가 너무 닮았습니다', '542그루 중 252그루(46%)가 형태 하나를 같이 씁니다. 걸을 때 가장 가까이 보는 크기입니다.'], ['17–30 m가 비었습니다', '14그루뿐입니다. 어린 나무에서 다 자란 나무로 바로 건너뜁니다.'], ['색이 분홍에 몰려 있습니다', '분홍 69%, 하늘 24%, 흰 보라 8%입니다.'], ['몸과 다른 색의 빛을 냅니다', '94그루(17%)는 밤에 땅에 비추는 빛이 자기 몸 색과 다릅니다. 고쳐야 할 오류로 보입니다.']].forEach(([a, b], i) => text(i * 500, y + 60, `**${a}**\n${b}`, 'body', { wrap: 460 }));

fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(`${out}/meta.json`, JSON.stringify({ v: 1, title: '소리숲길 캐릭터 시트: 쌓인 원반', order: els.map((_, i) => `e${i + 1}`) })); els.forEach((e, i) => fs.writeFileSync(`${out}/e${i + 1}.json`, JSON.stringify(e)));
console.log(els.length, 'elements, height', y + 360);
