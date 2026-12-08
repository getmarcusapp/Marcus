#!/usr/bin/env node
// The quote study's chart, and its share card, drawn from the study's dataset.
//
// WHY. The study is the one page on the site written to be cited, and it was
// all prose and a table: nothing a writer could lift into a post, and a share
// preview that showed only the title. This draws the finding once, as an image
// anyone may reuse with a link, and as the card a shared link shows.
//
// Every number is computed from public/data/stoic-quote-study-2026-11.csv, the
// same file the article is checked against (check.js, quoteStudy), so the
// picture cannot drift from the data. The wording beside each bar is fixed
// here, and check.js holds it to the article's own table.
//
//   node scripts/build-study-chart.js     writes public/img/charts/*.png and public/og/<slug>.png
//
// Rendered with headless Chrome, which is what scripts/shorts.js uses.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SLUG = 'fake-stoic-quotes-study';
const CSV = path.join(ROOT, 'public', 'data', 'stoic-quote-study-2026-11.csv');
const CHART = path.join(ROOT, 'public', 'img', 'charts', SLUG + '.png');
const CARD = path.join(ROOT, 'public', 'og', SLUG + '.png');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

// id in the dataset -> the line as the article's table gives it, who it is
// credited to, and where it comes from.
const LINES = {
  'precious-privilege': ['“…think of what a precious privilege it is to be alive…”', 'Marcus Aurelius', 'Elbert Hubbard, 1913'],
  'everything-we-hear-is-an-opinion': ['“Everything we hear is an opinion, not a fact…”', 'Marcus Aurelius', 'no ancient source'],
  'gem-friction': ['“A gem cannot be polished without friction…”', 'Seneca', 'an anonymous proverb'],
  'ranks-of-the-insane': ['“The object of life is not to be on the side of the majority…”', 'Marcus Aurelius', 'Leo Tolstoy, 1904'],
  'luck-preparation': ['“Luck is what happens when preparation meets opportunity.”', 'Seneca', 'a twentieth-century American saying'],
  'not-what-happens': ['“It’s not what happens to you, but how you react to it…”', 'Epictetus', 'a modern paraphrase'],
  'greater-the-difficulty': ['“The greater the difficulty, the more glory in surmounting it.”', 'Epictetus', 'Charles de Saint-Evremond'],
};

function numbers() {
  const rows = fs.readFileSync(CSV, 'utf8').trim().split('\n').slice(1).map(l => l.slice(1, -1).split('","'));
  const read = rows.filter(r => r[3] === 'read');
  const bad = read.filter(r => r[5]);
  const per = {};
  for (const r of bad) for (const id of r[5].split('; ')) per[id] = (per[id] || 0) + 1;
  for (const id of Object.keys(per)) if (!LINES[id]) throw new Error('no wording for ' + id);
  // Largest first; ties keep the order of LINES, which is the article's.
  const order = Object.keys(LINES).filter(id => per[id]).sort((a, b) => per[b] - per[a]);
  return { read: read.length, bad: bad.length, pct: Math.round(100 * bad.length / read.length), bars: order.map(id => [id, per[id]]) };
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const BASE = 'margin:0;background:#0d0d0f;color:#e8e4dc;font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;overflow:hidden';

function chartHtml(n) {
  const max = n.bars[0][1];
  const bars = n.bars.map(([id, count]) => {
    const [line, who, source] = LINES[id];
    return '<div class="row"><div class="lab"><div class="q">' + esc(line) + '</div>' +
      '<div class="s">credited to ' + esc(who) + ' · ' + esc(source) + '</div></div>' +
      '<div class="track"><div class="bar" style="width:' + (100 * count / max).toFixed(1) + '%"></div><span class="n">' + count + '</span></div></div>';
  }).join('');
  return '<!doctype html><meta charset="utf-8"><style>body{' + BASE + ';width:1200px;height:700px}' +
    '.top{border-top:6px solid #c9a961;padding:38px 56px 0}' +
    'h1{font-family:Georgia,serif;font-weight:400;font-size:38px;line-height:1.2;margin:0 0 10px}' +
    '.sub{font-size:19px;color:rgba(232,228,220,.72);margin:0 0 6px}.sub b{color:#c9a961;font-weight:600}' +
    '.axis{font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:#c9a961;margin:26px 0 10px;display:flex}' +
    '.axis span:first-child{width:640px}' +
    '.row{display:flex;align-items:center;height:62px;border-top:1px solid rgba(201,169,97,.16)}' +
    '.lab{width:640px;padding-right:24px;box-sizing:border-box}.q{font-family:Georgia,serif;font-style:italic;font-size:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.s{font-size:14px;color:rgba(232,228,220,.62);margin-top:3px}' +
    '.track{flex:1;display:flex;align-items:center}.bar{height:22px;background:#c9a961;border-radius:0 3px 3px 0;max-width:calc(100% - 44px)}' +
    '.n{font-size:19px;font-weight:600;margin-left:10px}' +
    '.foot{position:absolute;left:56px;right:56px;bottom:22px;font-size:14px;color:rgba(232,228,220,.55);display:flex;justify-content:space-between}' +
    '</style><div class="top"><h1>One in four top “Stoic quotes” pages publishes a fake</h1>' +
    '<p class="sub"><b>' + n.bad + ' of ' + n.read + '</b> pages in the top search results print a documented misattribution as genuine (' + n.pct + '%).</p>' +
    '<div class="axis"><span>The line, and where it really comes from</span><span>Pages carrying it</span></div>' + bars + '</div>' +
    '<div class="foot"><span>Top 40 results for ten searches, sampled November 12, 2026. Some pages carry more than one.</span><span>getmarcus.app/' + SLUG + '</span></div>';
}

function cardHtml(n) {
  return '<!doctype html><meta charset="utf-8"><style>body{' + BASE + ';width:1200px;height:630px}' +
    '.w{border-top:6px solid #c9a961;height:624px;padding:0 80px;display:flex;align-items:center;gap:56px}' +
    '.big{font-family:Georgia,serif;font-size:210px;line-height:1;color:#c9a961;flex:0 0 auto}.big small{font-size:92px}' +
    '.eye{font-size:21px;letter-spacing:4.5px;text-transform:uppercase;color:#c9a961;margin:0 0 22px}' +
    'h1{font-family:Georgia,serif;font-weight:400;font-size:50px;line-height:1.2;margin:0 0 22px}' +
    'p{font-size:23px;line-height:1.4;color:rgba(232,228,220,.72);margin:0}' +
    '.foot{position:absolute;left:80px;bottom:32px;font-size:17px;letter-spacing:1.5px;color:#c9a961}' +
    '</style><div class="w"><div class="big">' + n.pct + '<small>%</small></div><div><div class="eye">A study</div>' +
    '<h1>of top “Stoic quotes” pages publish a fake</h1><p>' + n.bad + ' of ' + n.read + ' pages in the top search results, read one by one.</p></div></div>' +
    '<div class="foot">getmarcus.app</div>';
}

function shot(html, out, w, h, scale) {
  const tmp = path.join(require('os').tmpdir(), 'marcus-study-' + path.basename(out) + '.html');
  fs.writeFileSync(tmp, html);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=' + scale,
    `--window-size=${w},${h}`, `--screenshot=${out}`, 'file://' + tmp], { stdio: 'ignore' });
  fs.rmSync(tmp);
}

function build() {
  const n = numbers();
  shot(chartHtml(n), CHART, 1200, 700, 2);
  shot(cardHtml(n), CARD, 1200, 630, 1);
  console.log(`Study chart: ${n.bad} of ${n.read} (${n.pct}%), ${n.bars.length} lines -> ${path.relative(ROOT, CHART)}, ${path.relative(ROOT, CARD)}`);
}

module.exports = { numbers, LINES, SLUG, chartHtml, cardHtml };
if (require.main === module) build();
