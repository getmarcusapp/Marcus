#!/usr/bin/env node
/**
 * Render static 9:16 image ads (1080x1920) for Meta Reels and Stories.
 *
 *   node scripts/static-ads.js              render all ads
 *   node scripts/static-ads.js evening      render one or more by key
 *   node scripts/static-ads.js --list       list the keys
 *
 * Each ad is a small HTML page drawn by headless Chrome, so it uses the real
 * brand: the wordmark PNG, the gold skull, Cinzel and Inter from node_modules,
 * the hero paintings, and real app screens. No image model is called.
 *
 * RULES THAT CARRY OVER from scripts/ad.js and the Meta test:
 * - The offer line is fixed (OFFER). "No card" is only true of the days
 *   before the trial, so never shorten it to "12 days, no card".
 * - ® on the wordmark, never on Marcus Aurelius.
 * - Quotes on an ad must pass the quote checker, with the citation shown.
 * - Keep every word inside the Reels safe zone: nothing in the top 14%
 *   (y < 270) or the bottom 35% (y > 1250). Pictures may run into both.
 *
 * App screens come from shorts-out/ads/app-screens/ (gitignored). They are
 * captured from the simulator; see the meta-ads-test notes for how.
 *
 * Output: shorts-out/ads/static/<key>.png, copied to ~/Downloads/marcus-ads/9x16/.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'shorts-out/ads/static');
const COPY = path.join(os.homedir(), 'Downloads/marcus-ads/9x16');
const SCREENS = path.join(ROOT, 'shorts-out/ads/app-screens');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const url = (p) => 'file://' + path.join(ROOT, p);
const FONTS = 'node_modules/@expo-google-fonts';
const OFFER = 'Nearly two weeks free. No card to start.';

const CSS = `
@font-face{font-family:Cinzel;src:url(${url(`${FONTS}/cinzel/400Regular/Cinzel_400Regular.ttf`)})}
@font-face{font-family:Inter;font-weight:300;src:url(${url(`${FONTS}/inter/300Light/Inter_300Light.ttf`)})}
@font-face{font-family:Inter;font-weight:300;font-style:italic;src:url(${url(`${FONTS}/inter/300Light_Italic/Inter_300Light_Italic.ttf`)})}
@font-face{font-family:Inter;font-weight:400;src:url(${url(`${FONTS}/inter/400Regular/Inter_400Regular.ttf`)})}
@font-face{font-family:Inter;font-weight:500;src:url(${url(`${FONTS}/inter/500Medium/Inter_500Medium.ttf`)})}
*{margin:0;padding:0;box-sizing:border-box}
body{width:1080px;height:1920px;overflow:hidden;background:#0a0a0a;color:#F0F0F0;font-family:Inter;position:relative}
.wm{position:absolute;top:290px;left:96px;display:flex;align-items:flex-start;gap:6px}
.wm img{height:46px} .wm sup{font-family:Inter;font-size:20px;color:#C8C8C8;margin-top:-4px}
.skull{position:absolute;top:278px;right:96px;height:74px}
.h{font-family:Cinzel;font-weight:400;font-size:92px;line-height:1.08;letter-spacing:-0.5px}
.sub{font-weight:300;font-size:40px;line-height:1.4;color:#C8C8C8}
.quote{font-weight:300;font-style:italic;line-height:1.3}
.eyebrow{font-weight:500;font-size:24px;letter-spacing:5px;text-transform:uppercase;color:#FFCE82}
.offer{font-weight:400;font-size:30px;color:#A0A0A0;margin-top:26px}
.txt{position:absolute;left:96px;right:96px}
.phone{position:absolute;left:260px;width:560px;border-radius:64px;overflow:hidden;border:10px solid #1c1c1c;box-shadow:0 0 0 2px #363636}
.phone img{width:100%;display:block}
.paint{position:absolute;left:0;width:1080px;object-fit:cover}
.fade{position:absolute;left:0;width:1080px}
`;

const WORDMARK = `<div class="wm"><img src="${url('assets/marcus-wordmark.png')}"><sup>&reg;</sup></div>`;
const SKULL = `<img class="skull" src="${url('assets/skull-gold.png')}">`;
const offer = `<div class="offer">${OFFER}</div>`;
const phone = (screen, top) => `
<div class="phone" style="top:${top}px"><img src="file://${path.join(SCREENS, screen)}"></div>
<div class="fade" style="top:1500px;height:420px;background:linear-gradient(transparent,#0a0a0a 80%)"></div>`;

const ADS = {
  'no-streaks': {
    screens: ['evening.png'],
    html: `${WORDMARK}
<div class="txt" style="top:470px"><div class="h">No streaks.<br>No badges.<br>No shame.</div>
<div class="sub" style="margin-top:40px">A daily Stoic practice that measures character, not checkmarks.</div>${offer}</div>
${phone('evening.png', 1020)}`,
  },
  // "About five minutes" is what the evening journal itself says (5 steps).
  evening: {
    html: `<img class="paint" src="${url('assets/heroes/journal-evening.jpg')}" style="top:0;height:960px;object-position:30% 50%">
<div class="fade" style="top:0;height:960px;background:linear-gradient(#0a0a0add,#0a0a0a00 28%,#0a0a0a00 55%,#0a0a0a)"></div>
${WORDMARK}
<div class="txt" style="top:860px"><div class="eyebrow">The evening review</div>
<div class="h" style="margin-top:28px">How did I act today?</div>
<div class="sub" style="margin-top:32px">Set your intention each morning. Examine your conduct each night. About five minutes.</div>${offer}</div>`,
  },
  // Checker verdict: misattributed (Ryan Holiday's 2014 title, after Meditations V.20).
  'fake-quote': {
    html: `${WORDMARK}${SKULL}
<div class="txt" style="top:520px">
<div class="quote" style="font-size:70px;line-height:1.2;white-space:nowrap"><span style="text-decoration:line-through;text-decoration-color:#CBA164;text-decoration-thickness:6px">&ldquo;The obstacle is the way.&rdquo;</span></div>
<div class="eyebrow" style="margin-top:30px;color:#A0A0A0">Marcus Aurelius?</div>
<div class="sub" style="margin-top:56px">He never wrote it. It&rsquo;s the title of a 2014 book.</div>
<div class="h" style="margin-top:90px;font-size:70px">Every quote in Marcus is sourced.</div>${offer}</div>`,
  },
  // Checker verdict: verified, Meditations X.16, Rendall.
  'be-it': {
    html: `<img class="paint" src="${url('assets/heroes/review.jpg')}" style="top:860px;height:1060px;object-position:50% 30%;opacity:.85">
<div class="fade" style="top:860px;height:1060px;background:linear-gradient(#0a0a0a,#0a0a0a00 35%,#0a0a0a00 70%,#0a0a0a)"></div>
${WORDMARK}${SKULL}
<div class="txt" style="top:470px">
<div class="quote" style="font-size:62px;line-height:1.32">&ldquo;No more mere talk of what the good man should&nbsp;be. Be&nbsp;it!&rdquo;</div>
<div class="eyebrow" style="margin-top:36px">Marcus Aurelius &middot; Meditations X.16</div>
<div class="h" style="margin-top:80px;font-size:64px">Become someone you respect.</div>${offer}</div>`,
  },
  'no-account': {
    screens: ['home.png'],
    html: `${WORDMARK}
<div class="txt" style="top:470px"><div class="h">No account.<br>No feed.<br>Just the practice.</div>
<div class="sub" style="margin-top:40px">${OFFER}</div></div>
${phone('home.png', 960)}`,
  },
};

function render(key) {
  const ad = ADS[key];
  for (const s of ad.screens || []) {
    if (!fs.existsSync(path.join(SCREENS, s))) {
      throw new Error(`${key}: missing ${path.join(SCREENS, s)}. Capture the app screens first.`);
    }
  }
  const html = path.join(OUT, `${key}.html`);
  const png = path.join(OUT, `${key}.png`);
  fs.writeFileSync(html, `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>${ad.html}</body></html>`);
  fs.rmSync(png, { force: true });
  spawnSync(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files',
    '--force-device-scale-factor=1', '--window-size=1080,1920', '--virtual-time-budget=3000',
    `--screenshot=${png}`, 'file://' + html,
  ], { stdio: 'ignore' });
  if (!fs.existsSync(png)) throw new Error(`${key}: Chrome did not write ${png}`);
  fs.copyFileSync(png, path.join(COPY, `${key}.png`));
  console.log(`${key}: ${path.relative(ROOT, png)}`);
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--list')) return console.log(Object.keys(ADS).join('\n'));
  const keys = args.length ? args : Object.keys(ADS);
  const bad = keys.filter((k) => !ADS[k]);
  if (bad.length) throw new Error(`unknown ad: ${bad.join(', ')} (try --list)`);
  if (!fs.existsSync(CHROME)) throw new Error(`Chrome not found at ${CHROME}; set CHROME=`);
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(COPY, { recursive: true });
  keys.forEach(render);
}

try { main(); } catch (e) { console.error(e.message); process.exit(1); }
