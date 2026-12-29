/**
 * What a visitor on foot is told when their place or direction cannot be had: why, and what to press, in the words of
 * their own phone and browser. A page cannot open a phone's settings, so it has to be said. Knows no DOM.
 */

const APPS = /KAKAOTALK|NAVER\(inapp|DaumApps|Instagram|FBA[NV]|\bLine\/|; wv\)/i; // a page opened inside one of these seldom gets leave to use the sensors
const BROWSERS = [[/SamsungBrowser/, '삼성 인터넷'], [/Whale/, '웨일'], [/Edg/, 'Edge'], [/FxiOS|Firefox/, 'Firefox'], [/CriOS|Chrome/, 'Chrome']]; // most call themselves Chrome as well, so that comes last

/** @returns {{phone:'iphone'|'ipad'|'android'|null, browser:string|null, inside:boolean}}  `browser`: its name; null if unknown */
export function deviceOf({ userAgent: ua, maxTouchPoints = 0, standalone = false }) {
  const phone = /iPhone|iPod/.test(ua) ? 'iphone' : /iPad/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1) ? 'ipad' : /Android/.test(ua) ? 'android' : null, apple = phone === 'iphone' || phone === 'ipad';
  const browser = BROWSERS.find(([mark]) => mark.test(ua))?.[1] ?? (/Safari/.test(ua) || (apple && standalone) ? 'Safari' : null);
  return { phone, browser, inside: !!phone && (APPS.test(ua) || (apple && !standalone && !/Safari/.test(ua))) };
}

/**
 * @param {'denied'|'weak'|'motion'} why  leave to know the place was refused, no signal reached the phone, or leave to use the motion sensors was refused
 * @param {boolean} again  whether it has been tried once more in vain
 * @param {string} home  where one stands meanwhile
 * @returns {{title:string, text?:string, steps?:string[], buttons:[string, string][]}}  each button: what it does (HUD.js), and its name
 */
export function helpFor(why, { phone, browser, inside }, again = false, home = '원흥역') {
  const stay = ['stay', why === 'motion' ? '이대로 둘러보기' : `${home}에서 둘러보기`];
  if (inside && why !== 'weak') return { title: '이 앱 안에서는 걷기가 잘 되지 않아요', text: `${phone === 'android' ? 'Chrome' : 'Safari나 Chrome'}에서 열어 주세요. 주소를 복사해 주소창에 붙여 넣으면 돼요.`, buttons: [['copy', '주소 복사'], stay] };
  if (why === 'weak') return { title: '위치 신호를 찾지 못했어요', text: phone ? '하늘이 트인 곳으로 나가 잠시 기다려 주세요. 신호가 잡히면 저절로 그 자리로 옮겨 가요.' : '이 컴퓨터의 위치를 알 수 없어요. 걷기는 휴대폰에서 가장 잘 돼요.', buttons: [['retry', '다시 시도'], stay] };
  if (why === 'motion') return { title: '방향 센서가 꺼져 있어요', steps: ["아래 '새로고침'을 누르세요.", "'걷기 시작'을 누르세요.", "동작 및 방향 접근을 물어보면 '허용'을 누르세요."], buttons: [['reload', '새로고침'], stay] };
  const steps = [], back = `이 화면으로 돌아와 '${again ? '새로고침' : '다시 시도'}'를 누르고, 물어보면 '허용'을 누르세요.`;
  if (phone === 'android') {
    steps.push("화면 맨 위를 쓸어내려 '위치'를 켜세요.", "주소창 왼쪽의 아이콘을 누르고 '권한'에서 '위치'를 허용하세요.");
    if (again) steps.push(`휴대폰의 '설정' 앱에서 ${browser ? `'${browser}'` : '지금 쓰는 브라우저'} 앱을 찾아, '권한'에서 '위치'를 허용하세요.`);
  } else if (phone) {
    steps.push(`${phone === 'ipad' ? '아이패드' : '아이폰'}의 '설정' 앱에서 '개인정보 보호 및 보안'을 누르고, '위치 서비스'를 켜세요.`,
      `아래 앱 목록에서 ${browser === 'Safari' ? "'Safari 웹 사이트'" : browser ? `'${browser}'` : '지금 쓰는 브라우저'} 항목을 찾아 누르세요.`, "'앱을 사용하는 동안'을 고르고, '정확한 위치'를 켜세요.");
    if (again && browser === 'Safari') steps.push("Safari 주소창의 페이지 메뉴에서 '웹 사이트 설정'을 열고, '위치'를 '허용'으로 바꾸세요.");
  } else steps.push("주소창 옆의 아이콘을 눌러 이 사이트의 '위치'를 허용하세요.");
  return { title: again ? '아직 위치가 꺼져 있어요' : '위치가 꺼져 있어요', steps: [...steps, back], buttons: [again ? ['reload', '새로고침'] : ['retry', '다시 시도'], stay] };
}
