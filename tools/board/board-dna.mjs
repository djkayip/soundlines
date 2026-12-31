// The DNA half of a character sheet, set under the first: node tools/board/board-dna.mjs <pictures dir> <uploads.json: sha256 → url> <out dir> [first id] [y]
import fs from 'node:fs'; import { createHash } from 'node:crypto';
const [dir, uploads, out, first = 164, top = 3600] = process.argv.slice(2), urls = JSON.parse(fs.readFileSync(uploads)), D = JSON.parse(fs.readFileSync(`${dir}/dna.json`));
const els = [], add = (e) => { els.push(e); return `e${+first + els.length - 1}`; };
const text = (x, y, s, size = 'body', o = {}) => add({ type: 'text', x: Math.round(x), y: Math.round(y), text: s, size, ...o });
const image = (x, y, w, h, name, alt) => { const url = urls[createHash('sha256').update(fs.readFileSync(`${dir}/${name}.webp`)).digest('hex')]; if (!url) throw new Error(name); return add({ type: 'image', x: Math.round(x), y: Math.round(y), w, h, alt, src: url.replace(/^\//, '') }); };
const section = (y, h, title) => add({ type: 'container', x: 0, y, w: 2000, h, text: title }), dot = (x, y, color, d = 18) => add({ type: 'shape', kind: 'ellipse', x: Math.round(x - d / 2), y: Math.round(y - d / 2), w: d, h: d, color, text: '' });
let y = +top;

text(0, y, 'DNA와 진화 (제안)', 'title');
text(0, y + 84, '두 나무가 DNA를 나누고, 조금 달라진 2세가 저마다의 땅에 맞춰 갈라져 나가는 구조입니다.\n\n**DNA는 유전자 35개와 숨은 유전자 120개를 두 벌로 담습니다.** 부모에게서 한 벌씩 받고, 겉으로는 두 벌의 평균이 나타납니다. 지금 코드도 값을 두 번 뽑아 평균 내므로, 이렇게 바꿔도 지금 숲의 인상은 이어집니다.\n\n**생김새만 물려주면 진화하지 않습니다.** 사는 곳, 한살이, 만남, 변이까지 함께 물려주어야 땅마다 다른 길이 생깁니다.', 'large', { wrap: 1500 });

y += 430; // how it goes round
section(y, 176, '7. DNA가 도는 길: 방문자가 꽃가루받이를 맡습니다');
const steps = ['어른 나무가 씨앗을 맺음\n두 벌 중 한 벌만 담음', '방문자가 씨앗을 모아\n다른 나무 곁으로 옮김', '두 나무의 한 벌씩이\n만나 새 두 벌이 됨', '옮겨 적다가 가끔\n틀림: 돌연변이', '땅이 맞으면 싹이 트고\n아니면 씨앗으로 남음', '자라서 어른이 되면\n다시 씨앗을 맺음'], ids = steps.map((s, i) => add({ type: 'shape', kind: 'rounded', x: 24 + i * 334, y: y + 36, w: 250, h: 104, color: 'gray', size: 'body', text: s }));
ids.slice(1).forEach((id, i) => add({ type: 'arrow', from: ids[i], to: id, fromSide: 'right', toSide: 'left' }));

y += 176 + 76; // what is in it
const rows = [['묶음', '유전자', '담는 정보', '쌓인 원반에서는', '지금 코드에서는'],
  ['몸', '8', '키, 층 수, 너비, 크고 작음의 리듬, 꼭대기 원반, 기울기, 줄기 굵기, 줄기 휘어짐', '1번 칸의 범위에서 시작. 세대가 지나면 20%까지 넘어설 수 있음', '있음. 나무마다 새로 뽑고 물려주지 않음'],
  ['결', '1', '같은 치수라도 원반마다 어느 쪽으로 기우는지 정하는 번호', '부모 한쪽의 것을 그대로 받아 집안의 인상이 이어짐', '있음. 물려주지 않음'],
  ['색', '1', '드러난 색과 숨은 색', '분홍이 하늘을, 하늘이 흰 보라를 가림. 숨은 색은 손주에서 다시 나타남', '자라는 자리와 우연이 정함'],
  ['움직임과 빛', '3', '흔들리는 크기, 빠르기, 밤에 숨 쉬는 주기', '이음매마다 흔들림. 빛은 4–10초에 한 번 숨 쉼', '종과 키가 정하고, 주기는 무작위'],
  ['사는 곳', '8', '역, 길, 물, 경사마다 좋아하는 값과 견디는 폭', '역 가까운 평지를 좋아함. 폭이 넓은 집안은 변두리로 퍼짐', '종 전체가 똑같음'],
  ['한살이', '5', '자라는 빠르기, 어른이 되는 때, 다 자란 키, 수명, 씨앗 수', '느리게 자라 오래 살고 씨앗은 적음', '없음'],
  ['만남', '4', '씨앗을 맺는 시각, 씨앗이 닿는 거리, 닮은 짝을 고르는 정도, 까다로움', '역 둘레에 모여 있어 가까운 친척끼리 만나기 쉬움. 다른 짝을 고르게 함', '없음'],
  ['변이', '2+120', '얼마나 자주, 얼마나 크게 달라지는지. 겉에 드러나지 않고 쌓이는 숨은 유전자', '드물고 작게. 숨은 유전자가 많이 달라지면 서로 다른 종이 됨 (14번)', '없음'],
  ['소리', '3', '음높이, 음색, 박자', '자리만 비워 둠. 원반 하나가 음 하나가 될 수 있음', '없음. 소리는 나중 단계']];
section(y, 640, '8. DNA에 담을 정보: 9묶음, 유전자 35개와 숨은 유전자 120개');
add({ type: 'table', x: 24, y: y + 24, cols: Object.fromEntries([150, 100, 600, 660, 440].map((w, i) => [`c${i + 1}`, { at: i + 1, w }])), rows: Object.fromEntries(rows.map((r, i) => [`r${i + 1}`, { at: i + 1, ...Object.fromEntries(r.map((v, k) => [`c${k + 1}`, v])) }])) });

y += 640 + 76; // where it lives
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
section(y, 296, '9. 좋아하는 땅: 지금 코드에 적힌 쌓인 원반의 취향 (막대가 높을수록 잘 자람)');
[['역에서 떨어진 거리 (m)', [0, 100, 200, 300, 400, 500], (d) => Math.exp(-((d / 260) ** 2)) ** 0.8], ['길에서 떨어진 거리 (m)', [0, 20, 28, 36, 44, 60], (d) => smooth(24, 48, d)], ['땅의 경사 (도)', [0, 8, 16, 24, 30, 36], (d) => Math.max(0, 1 - 1.4 * Math.tan((d * Math.PI) / 180))]].forEach(([name, at, f], k) => { const x = 24 + k * 440;
  text(x, y + 24, `**${name}**`); at.forEach((d, i) => { const h = Math.max(3, Math.round(150 * f(d))); add({ type: 'shape', kind: 'rect', x: x + i * 62, y: y + 226 - h, w: 48, h, color: 'gray', text: '' }); text(x + i * 62 + 8, y + 236, `${d}`, 'small'); }); });
text(1344, y + 24, '**DNA로 옮기면** 봉우리의 자리가 "좋아하는 값", 봉우리의 너비가 "견디는 폭"이 됩니다. 2세마다 봉우리가 조금씩 움직여, 산비탈을 견디는 집안이나 물가로 내려가는 집안이 생깁니다.\n\n지금은 542그루가 모두 같은 봉우리를 쓰고, 산에는 서지 못합니다.', 'body', { wrap: 620 });

y += 296 + 76; // a cross
const col = (i) => 24 + i * 219.6, W = 195, H = 223;
section(y, 620, '10. 교배 시험: 실제 식물 코드로 키운 2세 (모두 같은 축척, 보기 쉬운 여섯을 고름)');
const a = image(col(0), y + 24, W, H, 'parent-a', '키 크고 좁은 분홍 원반'), b = image(col(1), y + 24, W, H, 'parent-b', '낮고 넓은 흰 보라 원반'); text(col(0), y + 254, '**부모 1** · 키 크고 좁음\n숨은 색: 하늘'); text(col(1), y + 254, '**부모 2** · 낮고 넓음\n숨은 색 없음');
for (let k = 1; k <= 6; k++) image(col(k + 2), y + 24, W, H, `child-${k}`, `두 부모의 ${k}번째 2세`);
add({ type: 'arrow', from: [col(1) + W + 24, y + 135], to: [col(3) - 24, y + 135], label: '2세 여섯' });
['형제', '형제, 숨은 하늘이 나타남', '형제', '형제', '**돌연변이:** 너비가 줄어듦', '**돌연변이:** 기울기가 커짐'].forEach((s, k) => text(col(k + 3), y + 254, s, 'body', { wrap: 200 }));
{ const names = [['height', '키'], ['tiers', '층 수'], ['radius', '너비'], ['alternate', '크고 작음의 리듬'], ['crown', '꼭대기 원반'], ['tilt', '기울기'], ['waist', '줄기 굵기'], ['wander', '줄기 휘어짐']], x0 = 190, span = 760, v0 = y + 368;
  text(24, v0 - 32, '**몸 유전자 8개** (왼쪽이 가장 작은 값)'); [['purple', '부모 1'], ['blue', '부모 2'], ['green', '마지막 2세']].forEach(([c, s], i) => { dot(450 + i * 130, v0 - 21, c); text(466 + i * 130, v0 - 32, s); });
  names.forEach(([n, s], i) => { const v = v0 + 16 + i * 27; text(24, v - 11, s); add({ type: 'shape', kind: 'rect', x: x0, y: v - 2, w: span, h: 4, color: '#dcdce2', text: '' }); [[0, 'purple'], [1, 'blue'], [7, 'green']].forEach(([k, c]) => dot(x0 + span * D.shares[k][n], v, c)); });
  text(1040, v0 - 32, '**읽는 법**\n형제는 모두 두 부모의 사이에 놓이지만 서로 다릅니다. 두 벌 가운데 어느 쪽을 받을지가 유전자마다 따로 정해지기 때문입니다.\n\n분홍 부모와 흰 보라 부모 사이에서 하늘색이 나왔습니다. 부모 1이 숨기고 있던 색입니다.\n\n돌연변이는 유전자 한 벌이 100번에 6번쯤 바뀌게 했습니다. 하나만 바뀌어도 마지막 2세처럼 꼭대기가 눈에 띄게 기웁니다.', 'body', { wrap: 900 }); }

y += 620 + 76; // three lines
section(y, 366, '11. 진화 시험: 같은 조상 60그루를 세 땅에 두고 16세대 (땅마다 어떤 몸과 색이 유리한지는 시험용 가정)');
const t = D.told, h = (n) => t[n].at(-1).genes; [['station', '역 앞', '빽빽해서 빛을 향해 위로', (g) => `가늘고 높아집니다. ${t.station[0].genes.height.toFixed(0)} m, ${t.station[0].genes.tiers}층에서 ${g.height.toFixed(0)} m, ${g.tiers}층으로.`], ['slope', '산비탈', '바람을 피해 낮게', (g) => `낮고 굵어지고 원반이 줄어듭니다. ${g.height.toFixed(0)} m, ${g.tiers}층. 흰 보라 집안만 남았습니다.`], ['water', '물가', '넓은 자리를 차지하며 밖으로', (g) => `접시가 크게 펼쳐집니다. 너비 ${t.water[0].genes.radius.toFixed(0)} m에서 ${g.radius.toFixed(0)} m로. 거의 모두 하늘색입니다.`]].forEach(([n, s, why, say], k) => { const x = 24 + k * 659; text(x, y + 24, `**${s}**  ${why}`); image(x, y + 56, 634, 199, `line-${n}`, `${s} 집안의 네 세대`); ['조상', '3세대', '8세대', '16세대'].forEach((g, i) => text(x + 634 * (0.125 + i * 0.25) - 22, y + 264, g)); text(x, y + 306, say(h(n)), 'body', { wrap: 620 }); });

y += 366 + 48; // rules it needs
text(0, y, '12. 지켜야 할 규칙', 'large');
[['계통의 뼈대는 남습니다', '넓은 접시로 끝나고, 원반이 서로 뚫지 않고, 이음매에서 흔들리는 것은 DNA 밖에 둡니다. 새 종으로 갈라져도 쌓인 원반의 후손으로 읽힙니다.'], ['얻는 만큼 잃습니다', '키가 크면 늦게 어른이 되고, 층이 많으면 씨앗이 적습니다. 이 대가가 없으면 시험처럼 모두 한쪽 끝까지 가서 멈춥니다.'], ['계보는 따로 적습니다', '번호, 두 부모, 세대, 태어난 자리와 때입니다. 물려주지 않는 기록이며, 옮긴 방문자가 누구인지는 남기지 않습니다.'], ['2세는 무겁습니다', `지금은 542그루가 형태 27가지를 나눠 씁니다. 2세는 저마다 새 형태라 다 자라면 한 그루에 약 ${(D.weight.bytes / 1e6).toFixed(0)} MB입니다. 한 번에 사는 수를 정해야 합니다.`]].forEach(([a, b], i) => text(i * 500, y + 60, `**${a}**\n${b}`, 'body', { wrap: 460 }));

fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true }); els.forEach((e, i) => fs.writeFileSync(`${out}/e${+first + i}.json`, JSON.stringify(e)));
fs.writeFileSync(`${out}/meta.json`, JSON.stringify({ order: [...Array.from({ length: 154 }, (_, i) => `e${i + 1}`), ...els.map((_, i) => `e${+first + i}`)] })); console.log(els.length, 'elements, last', `e${+first + els.length - 1}`, 'until', y + 200);
