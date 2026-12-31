// The third part of a character sheet, how new species arise: node tools/board/board-split.mjs <pictures dir> <uploads.json> <out dir> [first id] [y]
import fs from 'node:fs'; import { createHash } from 'node:crypto';
const [dir, uploads, out, first = 314, top = 6720] = process.argv.slice(2), urls = JSON.parse(fs.readFileSync(uploads)), D = JSON.parse(fs.readFileSync(`${dir}/split.json`));
const els = [], add = (e) => { els.push(e); return `e${+first + els.length - 1}`; };
const text = (x, y, s, size = 'body', o = {}) => add({ type: 'text', x: Math.round(x), y: Math.round(y), text: s, size, ...o });
const image = (x, y, w, h, name, alt) => { const url = urls[createHash('sha256').update(fs.readFileSync(`${dir}/${name}.webp`)).digest('hex')]; if (!url) throw new Error(name); return add({ type: 'image', x: Math.round(x), y: Math.round(y), w, h, alt, src: url.replace(/^\//, '') }); };
const section = (y, h, title) => add({ type: 'container', x: 0, y, w: 2000, h, text: title });
let y = +top;

text(0, y, '새로운 종이 태어나는 길 (제안)', 'title');
text(0, y + 84, '처음에는 같은 종끼리만 DNA를 나눕니다. 새 종은 프로그램이 정하지 않습니다. 떨어져 살던 두 무리 사이에서 **2세가 더는 살아남지 못하게 될 때 저절로 두 종이 됩니다.**\n\n**방문자가 진화의 방향을 바꿉니다.** 씨앗을 부지런히 나르면 한 종으로 남고, 발길이 뜸한 땅에서 새 종이 태어납니다.\n\n**갈라짐은 처음에는 되돌릴 수 있고, 오래되면 굳습니다.** 시험에서 60세대 떨어졌던 무리는 다시 만나자 하나로 남았고, 300세대 떨어졌던 무리는 대부분 다른 종이 됐습니다.', 'large', { wrap: 1500 });

y += 510; // the way there
section(y, 220, '13. 한 종에서 두 종까지');
const steps = ['**한 종**\n어디서든 만나면\n2세가 자람', '**떨어져 삶**\n씨앗이 드물게만\n오감', '**몸이 달라짐**\n땅마다 다른 몸이\n살아남음', '**갈라지는 중**\n섞인 2세가 약해지고\n닮은 짝을 고름', '**다른 종**\n섞인 2세가 남을 확률이\n10분의 1 아래로', '**새 이름**\n계통도에 가지가 생기고\n캐릭터 시트를 새로 만듦'], ids = steps.map((s, i) => add({ type: 'shape', kind: 'rounded', x: 24 + i * 334, y: y + 28, w: 250, h: 116, color: i === 4 ? 'yellow' : 'gray', size: 'body', text: s }));
ids.slice(1).forEach((id, i) => add({ type: 'arrow', from: ids[i], to: id, fromSide: 'right', toSide: 'left' }));
text(24, y + 164, '여기부터 "갈라지는 중"까지는 다시 만나면 한 종으로 돌아갈 수 있습니다.'); text(24 + 4 * 334, y + 164, '여기부터는 다시 만나도 거의 돌아가지 않습니다.');

y += 220 + 76; // what is known, and what it becomes here
const rows = [['갈라지는 원리', '실제 연구', '이 세계의 규칙'],
  ['땅이 몸을 고름', '서로 다른 환경의 자연선택이 새 종을 만드는 흔한 길이라고 정리함 [1]', '역 앞, 산비탈, 물가마다 살아남기 좋은 몸이 다름'],
  ['때가 어긋남', '로드하우섬의 야자 두 종은 한 섬에 살면서 꽃 피는 때가 달라 섞이지 않음. 떨어져 살다 갈라졌다는 반론도 있음 [2]', '씨앗을 맺는 시각이 DNA에 있음. 새벽에 맺는 집안과 밤에 맺는 집안은 만나지 못함'],
  ['찾아오는 이가 바뀜', '물꽈리아재비의 꽃 색 유전자 하나를 바꾸자 벌이 74배, 다른 쪽은 벌새가 68배 더 찾아옴 [3]', '나는 방문자는 높은 나무의 씨앗을, 걷는 방문자는 낮은 나무의 씨앗을 주로 나름'],
  ['섞인 2세가 약함', '떨어져 쌓인 변화끼리는 서로 맞지 않고, 그런 짝은 시간에 비례하는 것보다 빠르게, 눈덩이처럼 늘어남 [4]', '숨은 유전자가 다를수록, 그 제곱에 따라 2세가 싹트지 못함'],
  ['섞이지 않으려 함', '드럼불꽃은 가까운 다른 종과 겹쳐 사는 곳에서만 꽃 색이 달라져 잡종이 줄어듦 [5]', '짝을 고르는 까다로움도 물려줌. 잡종이 약한 경계에서 더 까다로운 집안이 남음'],
  ['DNA가 통째로 두 배', '꽃 피는 식물에서 종이 갈라진 사건의 약 15%, 고사리는 약 31%에서 일어남 [6]', '아주 드물게 잡종의 DNA가 네 벌이 됨. 한 세대 만에 새 종이 되는 지름길'],
  ['경계는 흐릿함', '동물 61쌍을 비교하니 유전자 차이 0.5–2% 구간은 한 종인지 두 종인지 가르기 어려움 [7]', '딱 자르지 않고 "갈라지는 중"이라는 상태를 두고 화면에도 보여 줌']];
section(y, 470, '14. 실제 연구에서 가져온 일곱 가지 원리');
add({ type: 'table', x: 24, y: y + 24, cols: Object.fromEntries([240, 860, 850].map((w, i) => [`c${i + 1}`, { at: i + 1, w }])), rows: Object.fromEntries(rows.map((r, i) => [`r${i + 1}`, { at: i + 1, ...Object.fromEntries(r.map((v, k) => [`c${k + 1}`, v])) }])) });
text(0, y + 486, '[1] [Schluter 2009](https://www.zoology.ubc.ca/~schluter/reprints/schluter%202009%20science%20-%20evidence%20for%20ecological%20speciation%20and%20alternative.pdf)   [2] [Savolainen 외 2006](https://www.nature.com/articles/nature04566), 반론 [Stuessy 2006](https://doi.org/10.1038/nature05216)   [3] [Bradshaw, Schemske 2003](https://www.nature.com/articles/nature02106)   [4] [Orr의 눈덩이 이론을 다룬 논문](https://pmc.ncbi.nlm.nih.gov/articles/PMC5419482)   [5] [Hopkins, Rausher 2011](https://www.nature.com/articles/nature09641)   [6] [Wood 외 2009](https://pubmed.ncbi.nlm.nih.gov/19667210/)   [7] [Roux 외 2016](https://pmc.ncbi.nlm.nih.gov/articles/PMC5189939/)', 'body', { wrap: 1960 });

y += 470 + 140; // the trial
const W = 300, H = 343, col = (i) => 24 + i * 330.4, g = D.genes, m = (n) => `${g[n].height.toFixed(0)} m, ${g[n].tiers}층, 너비 ${g[n].radius.toFixed(0)} m`;
section(y, 470, '15. 분화 시험: 세 땅에 60그루씩, 씨앗 5%만 오가며 400세대 (실제 식물 코드, 모두 같은 축척)');
[['ancestor', '**조상**', m('ancestor')], ['slope', '**산비탈 종**', m('slope')], ['station', '**역 앞 종**', m('station')], ['water', '**물가 종**', m('water')], ['hybrid', '**잡종** (산비탈 × 역 앞)', `같은 종의 2세에 견주어 ${Math.round(D.hybrid * 100)}%만 살아남음`], ['double', '**네 벌이 된 잡종** (상상)', '25% 크고 줄기가 굵음. 부모 어느 쪽과도 섞이지 않는 새 종']].forEach(([n, a, b], i) => { image(col(i), y + 24, W, H, `split-${n}`, a.replaceAll('*', '')); text(col(i), y + 378, `${a}\n${b}`, 'body', { wrap: W }); });

y += 470 + 76; // what decides it. Figures: eight runs of each kind with three pairs of stands, 400 generations; those that meet again: 150 more
section(y, 420, '16. 무엇이 분화를 정하는가: 조건마다 8번 돌려 24쌍 중 몇 쌍이 다른 종이 됐나');
[['**오가는 씨앗의 비율** (땅이 서로 다를 때, 400세대)', [['0%', 24], ['5%', 24], ['15%', 21], ['30%', 2], ['50%', 0]], '10개 중 3개쯤 오가면 거의 갈라지지 않습니다.'], ['**씨앗 5%가 오갈 때** (400세대)', [['다른 땅', 24], ['같은 땅', 0]], '땅이 같으면 조금만 오가도 한 종으로 남습니다.'], ['**떨어져 있던 세대 수** (다시 만나 30%씩 오간 뒤 150세대)', [['60', 0], ['150', 2], ['300', 21]], '일찍 만나면 하나로 남고, 늦으면 이미 다른 종입니다.']].forEach(([name, bars, say], k) => { const x = [24, 760, 1290][k]; text(x, y + 24, name);
  bars.forEach(([at, n], i) => { const h = Math.max(3, n * 9); add({ type: 'shape', kind: 'rect', x: x + i * 110, y: y + 312 - h, w: 80, h, color: 'gray', text: '' }); text(x + i * 110 + 30, y + 312 - h - 28, `${n}`); text(x + i * 110 + 14, y + 322, at); }); text(x, y + 364, say, 'body', { wrap: 620 }); });

text(0, y + 436, '**시험의 한계:** 변이가 생기는 빈도, 땅이 몸을 고르는 세기, "10분의 1"이라는 선은 가정한 값이라 세대 수는 그에 따라 달라집니다. 시험에는 땅, 숨은 유전자, 닮은 짝 고르기만 넣었고, 까다로움은 거의 자라지 않았습니다. 씨앗 맺는 때, 나르는 방문자의 차이, 두 배가 된 DNA는 아직 시험하지 않았습니다.', 'body', { wrap: 1500 });

y += 420 + 130; // what follows
text(0, y, '17. 새 종이 태어나면', 'large');
[['몸의 한계가 다시 열립니다', '새 종의 지금 몸이 새 기준이 되고, 거기서 다시 20%씩 넓혀 갑니다. 갈라질 때마다 조상에게 없던 몸이 나올 수 있습니다.'], ['계통도가 자랍니다', '어느 종에서, 언제, 어느 땅에서 갈라졌는지 남깁니다. 사라진 종도 가지로 남습니다.'], ['종의 수를 정합니다', '한 종이 여러 갈래로 늘면 기기가 버티지 못합니다. 자리가 차면 새 종은 다른 종이 비운 땅에서만 자랍니다.'], ['시간은 우리가 정합니다', '시험에서 분화까지 걸린 시간은 가운데 값이 약 300세대입니다. 한 세대가 1시간이면 약 2주, 하루면 약 10달입니다. 변이가 빠르면 더 짧아집니다.']].forEach(([a, b], i) => text(i * 500, y + 60, `**${a}**\n${b}`, 'body', { wrap: 460 }));

fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true }); els.forEach((e, i) => fs.writeFileSync(`${out}/e${+first + i}.json`, JSON.stringify(e)));
console.log(els.length, 'elements, last', `e${+first + els.length - 1}`, 'until', y + 200);
