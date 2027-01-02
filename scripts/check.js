#!/usr/bin/env node
/**
 * Repo checks.  `npm run check`
 *
 * Every check here exists because the bug it catches actually happened, and was
 * found by a throwaway script that then got deleted. This file is where those
 * stop being throwaway.
 *
 *   copy-counts       "Six guided meditations" survived in five places after a
 *                     seventh shipped; "Four Stoic prompts" described a morning
 *                     journal that had had five for months.
 *   quote-duplicates  Epictetus Enchiridion 5 appeared on two screens in two
 *                     different translations. Saved-line identity is a text
 *                     hash, so it would have stored as two entries.
 *   pool-duplicates   The 374-passage daily reading pool had never been looked
 *                     at. 46 of its entries were an exact repeat, a second
 *                     translation of a passage already there, or a truncated
 *                     twin of a fuller line, so the "random" daily reading
 *                     repeated itself far more often than the count implied.
 *   stoic-books       bookIds are hand-written strings joining into
 *                     constants/library.js. A typo silently renders no books.
 *   asset-refs        A require() pointing at a missing file breaks the bundle
 *                     at runtime, not at build.
 *   chronology        The Stoics list is ordered by date and the grid relies on
 *                     it. Musonius was ahead of Seneca and Cato was last.
 *   saved-logic       The resurfacing loop is date maths nobody can eyeball:
 *                     frequency, coverage, and stability within a day.
 *
 * Exits 1 if anything fails, so it can gate a commit or CI.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

// Evaluate a module's data exports without a bundler. Strips import lines and
// the export keyword, and rewrites require('x') to the literal '__ASSET__x' so
// asset paths survive as inspectable strings instead of throwing.
function evalExports(file, names) {
  let src = read(file)
    .replace(/^\s*import[^;]+;$/gm, '')
    .replace(/export\s+const\s+/g, 'const ')
    .replace(/export\s+function\s+/g, 'function ')
    .replace(/export\s+async\s+function\s+/g, 'async function ')
    .replace(/require\(\s*'([^']+)'\s*\)/g, "'__ASSET__$1'");
  src += `\n;module.exports = { ${names.join(', ')} };`;
  const m = { exports: {} };
  new Function('module', 'exports', src)(m, m.exports);
  return m.exports;
}

// .jsx files cannot be evaluated (JSX, default exports, component bodies), so
// for those the array literal is extracted and evaluated on its own.
function extractLiteral(file, name, { optional = false } = {}) {
  const src = read(file);
  const m = src.match(new RegExp(`const ${name} = ([\\[{][\\s\\S]*?\\n(?:\\]|\\}));`));
  // Optional groups return null when absent, so deliberately removing a quote
  // surface does not break the check. Only a group that is supposed to exist
  // and has gone missing should be an error.
  if (!m) {
    if (optional) return null;
    throw new Error(`could not find ${name} in ${file}`);
  }
  return new Function(`return ${m[1]}`)();
}

const NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const WORD_FOR = Object.fromEntries(Object.entries(NUM_WORDS).map(([w, n]) => [n, w]));
// The visible copy carries HTML entities (&middot;, &#275;) where the JSON-LD
// carries the character itself, so both sides must be decoded before comparing.
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };
function decodeEntities(t) {
  return String(t)
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

const norm = t => String(t).replace(/[“”"'‘’]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

// Word-bigram Dice coefficient. Catches what a character-diff misses: a
// truncated twin ("Very little is needed to make a happy life." beside the
// full sentence) scores low on character overlap because the lengths differ,
// but high here because every bigram of the short one is in the long one.
function similarity(a, b) {
  const grams = s => {
    const w = s.split(' ');
    return new Set(w.slice(0, -1).map((x, i) => `${x} ${w[i + 1]}`));
  };
  const A = grams(a), B = grams(b);
  if (!A.size || !B.size) return a === b ? 1 : 0;
  let shared = 0;
  for (const g of A) if (B.has(g)) shared++;
  return (2 * shared) / (A.size + B.size);
}

// norm() keeps punctuation, which is right for exact-match work but wrong here:
// two translations differ in commas and dashes long before they differ in words.
const passageKey = t => norm(t).replace(/\\n/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

// Two entries may legitimately share a ref when a section holds more than one
// distinct aphorism. Listed by ref, with the count that is correct for it.
// Meditations V.16 holds two separate sayings: the soul takes the dye of its thoughts, and 'where life is possible, so is right life'.
const SHARED_REFS = { 'Seneca|Letters 1.3': 2, 'Epictetus|Enchiridion 1': 2, 'Marcus Aurelius|Meditations V.16': 2 };

// Pairs that score above the threshold but are genuinely different passages.
// Each is here because it was read and judged, not because it was noisy.
const DISTINCT_PAIRS = [
  ['if you wish to be loved love', 'if you wish to be beautiful practice beautiful deeds'],
  ['wonder is the beginning of wisdom', 'knowing yourself is the beginning of all wisdom'],
  ['the goal of life is living in agreement with nature', 'the goal of life is to live in accordance with reason'],
];

// ── checks ──────────────────────────────────────────────────────────────────

function copyCounts() {
  const fail = [];
  const medSrc = read('lib/meditationPlayer.js');
  const block = medSrc.slice(medSrc.indexOf('export const MEDITATIONS = {'), medSrc.indexOf('export const MEDITATIONS_LIST'));
  const medCount = [...block.matchAll(/^\s{4}id: '([^']+)'/gm)].length;
  const medTitles = [...block.matchAll(/^\s{4}title: '([^']+)'/gm)].map(m => m[1]);

  const { morningPrompts, eveningPrompts } = evalExports('constants/journalPrompts.js', ['morningPrompts', 'eveningPrompts']);
  const expected = {
    meditations: medCount,
    'morning prompts': morningPrompts.length,
    'evening prompts': eveningPrompts.length,
  };

  // `sessions` is here because the howto describes the meditations as "Seven
  // short audio sessions" without using the word meditation at all — the exact
  // phrasing that let a stale count survive a review.
  // `movements` is here because the journal archive's empty state counted the
  // evening in movements rather than prompts, which is how it went on claiming
  // four a full release after the evening became five.
  const CLAIM = /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d+)\s+((?:[A-Za-z]+\s+){0,2}?)(meditations?|prompts?|sessions?|movements?)\b/gi;
  const FILES = ['app/howto.jsx', 'app/onboarding.jsx', 'app/meditate.jsx', 'app/imagery.jsx', 'app/journal-history.jsx', 'app/review.jsx', 'public/index.html'];

  for (const file of FILES) {
    const src = read(file);
    for (const m of src.matchAll(CLAIM)) {
      const [full, numRaw, middle, noun] = m;
      const num = NUM_WORDS[numRaw.toLowerCase()] ?? Number(numRaw);
      if (!Number.isFinite(num)) continue;
      // "One artwork per meditation" counts artworks, not meditations.
      if (/\bper\b/i.test(middle)) continue;
      const before = src.slice(Math.max(0, m.index - 120), m.index).toLowerCase();
      let key = null;
      if (/meditation/i.test(noun)) key = 'meditations';
      else if (/session/i.test(noun)) { if (/audio|meditat|voiced/i.test(`${middle} ${before}`)) key = 'meditations'; }
      else if (/prompt|movement/i.test(noun)) {
        // Both nouns need a morning/evening anchor before they count, which
        // also keeps IV · Body's "sleep, movement, food" out of the tally.
        //
        // Look FORWARD first. "Five movements each evening" puts the anchor
        // after the count, and reading only backwards found the neighbouring
        // morning string instead — or, when the window was too short to reach
        // it, gave up and passed the claim silently.
        const ahead = `${middle} ${src.slice(m.index, m.index + 80)}`.toLowerCase();
        const ctx = /morning|evening/.test(ahead) ? ahead : `${middle} ${before}`;
        if (ctx.includes('morning')) key = 'morning prompts';
        else if (ctx.includes('evening')) key = 'evening prompts';
      }
      if (!key) continue;
      if (num !== expected[key]) {
        fail.push(`${file}: "${full.trim()}" claims ${num} ${key}, but there are ${expected[key]} (should read "${WORD_FOR[expected[key]] ?? expected[key]} ${noun}")`);
      }
    }
  }

  // Every meditation must be enumerated where meditations are listed. Prose
  // legitimately drops the leading article, so accept either form.
  for (const file of ['app/howto.jsx', 'public/index.html']) {
    const src = read(file);
    for (const title of medTitles) {
      if (!src.includes(title) && !src.includes(title.replace(/^The\s+/i, ''))) {
        fail.push(`${file}: does not mention the meditation "${title}"`);
      }
    }
  }
  return fail;
}

// The daily reading pool was never checked, and it had drifted badly: 46 of
// its 374 passages were the same text twice, or the same passage in a second
// translation, or a truncated twin of a fuller line. Nothing surfaced it
// because quoteDuplicates() only ever compared the small hand-picked memento
// groups against each other and never opened this file.
// The misattributions page and the Learn hub each spell the size of the list
// out in prose, and both went on saying "Twenty" long after it reached
// twenty-five. On the one page whose whole subject is checking claims, a wrong
// number is the worst one to carry. build-attribution.js derives its own from
// the data now; the Learn hub is a hand-written list that cannot, so it is
// guarded here. Only "quotation(s)" is matched, never "quotes": the page links
// out to Sadler's "10 fake quotes" lists, whose counts are not ours.
function misattributionCount() {
  const fail = [];
  const { MISATTRIBUTIONS } = evalExports('constants/misattributions.js', ['MISATTRIBUTIONS']);
  const n = MISATTRIBUTIONS.length;

  const TEENS = { thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
  const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  const wordNum = raw => {
    const w = String(raw).toLowerCase();
    if (NUM_WORDS[w] !== undefined) return NUM_WORDS[w];
    if (TEENS[w] !== undefined) return TEENS[w];
    const [t, u] = w.split('-');
    if (TENS[t] !== undefined) return TENS[t] + (u ? (NUM_WORDS[u] ?? 0) : 0);
    return Number(w);
  };

  const NUMBER = '(?:\\d+|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:-[a-z]+)?|[a-z]+)';
  const CLAIM = new RegExp('\\b(' + NUMBER + ')\\s+((?:[a-z]+\\s+){0,2}?)quotations?\\b', 'gi');

  const FILES = [
    'scripts/build-attribution.js',
    'scripts/build-learn.js',
    'public/misattributed-stoic-quotes.html',
    'public/learn.html',
  ];
  let checked = 0;
  for (const file of FILES) {
    for (const m of read(file).matchAll(CLAIM)) {
      const num = wordNum(m[1]);
      // "these quotations", "many quotations" — not a count.
      if (!Number.isFinite(num)) continue;
      checked++;
      if (num !== n) {
        fail.push(`${file}: claims ${m[1]} ${m[2]}quotations; constants/misattributions.js has ${n}`);
      }
    }
  }
  // A silent zero would mean the phrasing changed and this stopped watching.
  if (!checked) {
    fail.push('no count of the misattributions was found in any surface — the phrasing changed and this check is no longer watching anything');
  }

  return fail;
}

// The nightly newsletter has a reserve bank for the days the generator cannot
// produce something publishable, and on 2026-08-31 it was unreachable: a repeat
// draft threw, the catch around generateEdition called process.exit(1), and
// that walked past both the retry loop and the reserve bank underneath it. The
// guard that fires most often was the one guaranteeing no edition and no email.
// The 2026-08-29 edition had already been lost the same way and nobody noticed
// for two days, because from an inbox a failed run looks like a quiet one.
// The newsletter was paused on 2026-10-07. While PUBLISH_ARCHIVE is false the
// site must carry no trace of it: a signup form for a newsletter that never
// sends is worse than no form, and a footer link into a removed archive is a
// dead end on every page.
function newsletterPaused() {
  const fail = [];
  const src = read('scripts/build-archive.js');
  const on = /const PUBLISH_ARCHIVE = true/.test(src);
  if (!on && !/const PUBLISH_ARCHIVE = false/.test(src)) return ['scripts/build-archive.js: no PUBLISH_ARCHIVE switch'];
  if (on) return fail;
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  for (const f of walk(path.join(ROOT, 'public')).filter(f => /\.(html|txt|xml)$/.test(f))) {
    const t = fs.readFileSync(f, 'utf8');
    const rel = path.relative(ROOT, f);
    if (/beehiiv/i.test(t)) fail.push(`${rel}: still embeds the Beehiiv signup form`);
    if (/\bnewsletter\b/i.test(t)) fail.push(`${rel}: still mentions the newsletter`);
    if (/href="\/meditations[\/"]|getmarcus\.app\/meditations\b/.test(t)) fail.push(`${rel}: still links to the paused /meditations archive`);
  }
  if (fs.existsSync(path.join(ROOT, 'public', 'meditations'))) fail.push('public/meditations/: the archive is paused but its pages are still published');
  if (require(path.join(ROOT, 'scripts', 'site-footer.js')).LINKS.some(([h]) => h === '/meditations')) {
    fail.push('scripts/site-footer.js: the footer still links to /meditations');
  }
  const redirects = (JSON.parse(read('vercel.json')).redirects || []).map(r => r.source);
  if (!redirects.includes('/meditations') || !redirects.includes('/meditations/:path*')) {
    fail.push('vercel.json: /meditations is not redirected, so links in sent editions would 404');
  }
  return fail;
}

function newsletterFallback() {
  const fail = [];
  const gen = read('scripts/generate-newsletter.js');

  // Slice the CATCH, not the try. A first pass took everything up to the first
  // closing brace, which is the end of the `try`, so the arm testing for the
  // exit passed against code that still had it.
  const after = gen.slice(gen.indexOf('g = await generateEdition(dateStr);'));
  const catchStart = after.indexOf('catch');
  const catchBody = after.slice(catchStart, after.indexOf('\n    }', catchStart)).replace(/\/\/[^\n]*/g, '');
  if (/process\.exit\(/.test(catchBody)) {
    fail.push('scripts/generate-newsletter.js: a failed generation exits instead of retrying, which skips the retry loop and the reserve bank below it');
  }

  // A crash must not look like a quiet day. `.catch(console.error)` logs and
  // then falls off the end, which exits 0 and turns the workflow green.
  if (/run\(\)\.catch\(console\.error\)/.test(gen)) {
    fail.push('scripts/generate-newsletter.js: an unhandled throw exits 0, so the workflow reports success on a dead generator');
  }

  // Every path that ends with nothing staged has to say so.
  if (!/emailFailure\(/.test(gen)) {
    fail.push('scripts/generate-newsletter.js: no failure notice, so a night with no edition is silent');
  }

  const reserves = JSON.parse(read('scripts/reserve-editions.json'));
  const bank = Array.isArray(reserves) ? reserves : reserves.editions || [];
  if (bank.length < 3) {
    fail.push(`scripts/reserve-editions.json: only ${bank.length} reserve edition(s); the fallback needs a real bank to draw from`);
  }

  const wf = read('.github/workflows/newsletter.yml');
  if (!/if:\s*failure\(\)[\s\S]{0,400}notify-failure\.js/.test(wf)) {
    fail.push('.github/workflows/newsletter.yml: no failure notification step, so a run that dies before the generator is silent');
  }

  return fail;
}

// The reserve bank is eight canned editions the newsletter falls back on, and
// it turned out to be the worst-governed content in the repo. It bypassed the
// repeat guard entirely (that lives inside generateEdition, which the reserve
// path never calls), so it was picked at random from a fixed pool: every
// duplicated theme in the whole 62-edition archive was a reserve edition, and
// "On what we control" shipped three times. Nothing downstream ever wrote
// corrections back into it either, so two defects Gio fixed by hand on
// 2026-08-29 shipped again verbatim on 2026-09-09, and a quote on our OWN
// published misattributions list sat in it for two months.
function reserveBank() {
  const fail = [];
  const bank = JSON.parse(read('scripts/reserve-editions.json'));
  const gen = read('scripts/generate-newsletter.js');

  // 1. No reserve edition may carry a quote we have publicly called false.
  const { MISATTRIBUTIONS } = evalExports('constants/misattributions.js', ['MISATTRIBUTIONS']);
  const norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const key = t => norm(t).split(' ').slice(0, 10).join(' ');
  const listed = new Map(MISATTRIBUTIONS.map(m => [key(m.text), m]));
  for (const r of bank) {
    const m = listed.get(key(r.quote));
    if (m) {
      fail.push(`scripts/reserve-editions.json: "${r.theme}" quotes ${m.credited}, which our own list says is ${m.actual || 'unsourced'}`);
    }
  }

  // 2. The reserve pick must clear the same guard a generated edition does,
  //    and must not be random.
  const tail = gen.slice(gen.indexOf('Falling back to reserve bank'));
  if (/Math\.random\(\)/.test(tail)) {
    fail.push('scripts/generate-newsletter.js: the reserve edition is still picked at random, which is what shipped the same one three times');
  }
  if (!/assertNotRepeat\(r, history\)/.test(tail)) {
    fail.push('scripts/generate-newsletter.js: reserve editions bypass the repeat guard');
  }
  if (!/assertQuoteNotMisattributed/.test(tail)) {
    fail.push('scripts/generate-newsletter.js: reserve editions bypass the misattributed-quote gate');
  }

  // 3. The gate has to run on generated editions too, not only the fallback.
  //    Slice to the END of generateEdition, not to the reserve section: the
  //    gate's own function definition sits between the two, so a wider span
  //    matches the definition and passes even when the call is gone.
  const genStart = gen.indexOf('async function generateEdition');
  const genPath = gen.slice(genStart, gen.indexOf('return { text: text, edition: edition };', genStart));
  if (!/assertQuoteNotMisattributed\(edition\);/.test(genPath)) {
    fail.push('scripts/generate-newsletter.js: generated editions are not checked against the misattributions list');
  }

  // 4. Lifted source text was the single most frequent defect across editions
  //    42-62. verifySource already holds the page text, so the check is free.
  if (!/longestSharedRun/.test(gen)) {
    fail.push('scripts/generate-newsletter.js: no verbatim-overlap check, so source prose can ship as the newsletter\'s own');
  }

  // 5. A bank this small cannot absorb an indefinite run of failures. Warn
  //    while it still has room rather than on the night it runs out.
  const cooldown = Number((gen.match(/RESERVE_COOLDOWN_DAYS = (\d+)/) || [])[1] || 0);
  if (!cooldown) {
    fail.push('scripts/generate-newsletter.js: no reserve cooldown, so a spent edition can run again immediately');
  }
  if (bank.length < 8) {
    fail.push(`scripts/reserve-editions.json: only ${bank.length} reserve editions for a ${cooldown}-day cooldown`);
  }

  return fail;
}

function poolDuplicates() {
  const fail = [];
  const q = evalExports('constants/quotes.js', ['morningQuotes', 'mementoMoriQuotes']);

  // Both pools app/index.jsx reads: morningQuotes backs the daily reading,
  // mementoMoriQuotes the sealed-day screen. There is deliberately no third
  // array — a dead eveningQuotes sat here unrendered for months, and text
  // nothing displays drifts out of sync without anyone noticing.
  const live = [];
  for (const name of ['morningQuotes', 'mementoMoriQuotes']) {
    for (const entry of q[name] || []) live.push({ pool: name, text: entry.text, author: entry.author, ref: entry.ref, key: passageKey(entry.text) });
  }

  const allowed = new Set(DISTINCT_PAIRS.map(([a, b]) => [a, b].sort().join('\0')));
  const seen = new Map();
  for (const item of live) {
    if (seen.has(item.key)) {
      fail.push(`${item.pool}: identical to ${seen.get(item.key)} — "${item.text.slice(0, 52)}…"`);
    } else {
      seen.set(item.key, item.pool);
    }
  }
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      if (live[i].key === live[j].key) continue;
      if (similarity(live[i].key, live[j].key) <= 0.40) continue;
      if (allowed.has([live[i].key, live[j].key].sort().join('\0'))) continue;
      fail.push(
        `near-duplicate passage (${live[i].pool}/${live[j].pool}):\n        "${live[i].text.slice(0, 62)}"\n        "${live[j].text.slice(0, 62)}"`
      );
    }
  }

  // Citation-level duplicates. This is the only check that sees the same
  // passage in two genuinely different translations — wording comparison
  // scores those near zero, which is how three renderings of Letters 71.3 and
  // two of On the Shortness of Life 1.3 survived every earlier pass. Only
  // entries carrying a ref participate; an uncited entry is not an error, it
  // is a passage nobody has pinned down yet.
  const byRef = new Map();
  for (const item of live) {
    if (!item.ref) continue;
    const k = `${item.author}|${item.ref}`;
    byRef.set(k, (byRef.get(k) || 0) + 1);
  }
  for (const [k, n] of byRef) {
    const allow = SHARED_REFS[k] || 1;
    if (n > allow) fail.push(`${k.replace('|', ' · ')}: ${n} entries cite this passage, expected ${allow}`);
  }

  // The emotions screen owns Enchiridion 5 permanently. A copy in the rotating
  // pool means one passage with two homes, which is what saved-line hashing
  // stores as two entries.
  const emotions = extractLiteral('app/emotions.jsx', 'MEMENTO', { optional: true });
  if (emotions) {
    const k = passageKey(emotions.text);
    for (const item of live) {
      if (item.key === k || similarity(item.key, k) > 0.40) {
        fail.push(`${item.pool} repeats the emotions screen's passage — "${item.text.slice(0, 52)}…"`);
      }
    }
  }
  return fail;
}

// poolDuplicates covers constants/quotes.js. The daily reading corpus in
// constants/stoicQuotes.js had never been checked at all, and carried two
// passages twice: Enchiridion 5 in two translations, and Seneca Letters 2 with
// and without its second sentence. On a themed quote page both copies land in
// the same list, one above the other.
function corpusDuplicates() {
  const fail = [];
  const { STOIC_QUOTES } = evalExports('constants/stoicQuotes.js', ['STOIC_QUOTES']);
  const norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  const ids = new Set();
  for (const q of STOIC_QUOTES) {
    if (ids.has(q.id)) fail.push(`constants/stoicQuotes.js: duplicate id ${q.id}`);
    ids.add(q.id);
  }

  // Same author, work and citation, with one quote a prefix of the other, is
  // the same passage twice rather than two passages from one chapter.
  const by = {};
  for (const q of STOIC_QUOTES) {
    const k = [q.author, q.work, q.source].join('|');
    (by[k] = by[k] || []).push(q);
  }
  for (const group of Object.values(by)) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = norm(group[i].quote), b = norm(group[j].quote);
        const same = a === b || (a.length > 40 && b.startsWith(a.slice(0, 40))) || (b.length > 40 && a.startsWith(b.slice(0, 40)));
        if (same) {
          fail.push(`constants/stoicQuotes.js: ${group[i].id} and ${group[j].id} are the same passage (${group[i].author}, ${group[i].work} ${group[i].source})`);
        }
      }
    }
  }

  // The work field must not contradict the id, which is how a quote labelled
  // Enchiridion 5 came to carry the id epictetus-discourses-2-5-*.
  for (const q of STOIC_QUOTES) {
    const work = norm(q.work).split(' ')[0];
    if (work && /^(enchiridion|discourses|meditations)$/.test(work) && q.id.includes('-') && !norm(q.id).includes(work)) {
      const other = ['enchiridion', 'discourses', 'meditations'].find(w => w !== work && norm(q.id).includes(w));
      if (other) fail.push(`constants/stoicQuotes.js: ${q.id} says ${other} but its work is ${q.work}`);
    }
  }

  return fail;
}

// The themed quote pages are generated from the corpus by hand-picked id, so
// the two ways they can rot are a page referencing an id that has been removed
// (the builder exits on that, but only if it is run) and a page quietly going
// thin or duplicating another. The whole argument for these pages is that every
// line carries chapter and verse; a page of five, four of which are on another
// page, is the thin-content pattern this site has twice declined.
function themePages() {
  const fail = [];
  const { PAGES } = require(path.join(ROOT, 'scripts', 'build-themes.js'));
  const { STOIC_QUOTES } = evalExports('constants/stoicQuotes.js', ['STOIC_QUOTES']);
  const byId = new Map(STOIC_QUOTES.map(q => [q.id, q]));

  const seen = new Map();
  for (const page of PAGES) {
    for (const id of page.ids) {
      if (!byId.has(id)) {
        fail.push(`scripts/build-themes.js: /stoic-quotes/${page.slug} references ${id}, which is not in the corpus`);
        continue;
      }
      seen.set(id, (seen.get(id) || 0) + 1);
      // Every quote on these pages must be citable. That is the entire pitch.
      const q = byId.get(id);
      if (!q.source) fail.push(`constants/stoicQuotes.js: ${id} has no source, so it cannot appear on a sourced-quotes page`);
    }
    if (page.ids.length < 7) {
      fail.push(`scripts/build-themes.js: /stoic-quotes/${page.slug} has only ${page.ids.length} passages`);
    }
    if (new Set(page.ids).size !== page.ids.length) {
      fail.push(`scripts/build-themes.js: /stoic-quotes/${page.slug} lists the same passage twice`);
    }
    for (const built of [path.join(ROOT, 'public', 'stoic-quotes', page.slug + '.html')]) {
      if (!fs.existsSync(built)) fail.push(`public/stoic-quotes/${page.slug}.html has not been built`);
    }
  }

  // A passage on three pages means the pages are not really distinct.
  for (const [id, n] of seen) {
    if (n > 2) fail.push(`scripts/build-themes.js: ${id} appears on ${n} theme pages`);
  }

  // And the sitemap has to know about them.
  const xml = read('public/sitemap.xml');
  for (const page of PAGES) {
    if (!xml.includes('/stoic-quotes/' + page.slug)) {
      fail.push(`public/sitemap.xml: /stoic-quotes/${page.slug} is missing`);
    }
  }

  return fail;
}

// The quote checker is the one page here that renders a verdict, so it is the
// one page where being wrong is expensive. These cases run the real matcher
// against the real corpus: a line we have published as false must come back
// false, a line we have cited must come back cited, and a line we do not hold
// must come back as "we cannot find it" rather than as "fake".
// The ChatGPT/Claude app (api/mcp.js) answers from its own copy of the
// library and its own copy of the matcher. Three ways that goes wrong, all
// silent: the data falls behind the constants, the matcher drifts from the
// site's, or the server stops speaking the protocol. Any of them means the app
// tells someone a real quote is unknown, or a fake one is fine.
function mcpServer() {
  const fail = [];
  const { source, OUT } = require(path.join(ROOT, 'scripts', 'build-mcp-data.js'));
  if (!fs.existsSync(OUT) || fs.readFileSync(OUT, 'utf8') !== source()) {
    fail.push('api/_data/quotes.js is out of date with constants/; run node scripts/build-mcp-data.js');
  }
  // Parity with the site's matcher, on everything we hold and some we do not.
  const { CLIENT, loadModule } = require(path.join(ROOT, 'scripts', 'build-quote-checker.js'));
  const { STOIC_QUOTES } = loadModule('stoicQuotes.js', ['STOIC_QUOTES']);
  const { MISATTRIBUTIONS } = loadModule('misattributions.js', ['MISATTRIBUTIONS']);
  const D = {
    corpus: STOIC_QUOTES.map(q => [q.quote, q.author, q.work, q.source || '']),
    mis: MISATTRIBUTIONS.map(m => [m.text, m.credited, m.actual || '', m.note, m.confidence, m.id]),
  };
  const site = new Function('D', CLIENT.slice(CLIENT.indexOf('function norm'), CLIENT.indexOf('var elInput')) +
    '; return {norm,stripAttr,best};')(D);
  const siteVerdict = raw => {
    const input = site.norm(site.stripAttr(raw));
    if (input.split(' ').length < 2) return 'short';
    const m = site.best(input, D.mis, r => r[0]), v = site.best(input, D.corpus, r => r[0]);
    if (m.score >= 0.82) return 'misattributed';
    if (v.score >= 0.82) return 'verified';
    return Math.max(m.score, v.score) >= 0.45 ? 'close' : 'not_found';
  };
  const lib = new Function(read('api/_lib/match.js').replace(/export\s+function/g, 'function') +
    '; return { verdict };')();
  const appData = {
    corpus: STOIC_QUOTES.map(q => ({ quote: q.quote })),
    mis: MISATTRIBUTIONS.map(m => ({ text: m.text })),
  };
  const inputs = [
    ...STOIC_QUOTES.map(q => q.quote),
    ...MISATTRIBUTIONS.flatMap(m => [m.text, m.text + ' — ' + m.credited]),
    "It's not what happens to you but how you react to it",
    'The obstacle is the way',
    'A screaming comes across the sky.',
    'Know thyself',
    'Waste no more time arguing what a good man should be',
  ];
  for (const t of inputs) {
    const a = siteVerdict(t), b = lib.verdict(t, appData).kind;
    if (a !== b) fail.push(`api/_lib/match.js: the app says "${b}" where the site says "${a}" for "${t.slice(0, 50)}"`);
  }
  // The server itself, loaded as the ES module Vercel runs.
  const probe = `
    const { handle } = await import(${JSON.stringify(path.join(ROOT, 'api', 'mcp.js'))});
    const call = (name, args) => handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, 'probe');
    console.log(JSON.stringify({
      init: handle({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18' } }),
      tools: handle({ jsonrpc: '2.0', id: 0, method: 'tools/list' }),
      fake: call('check_quote', { quote: 'What we do in life echoes in eternity. — Marcus Aurelius' }),
      unknown: call('check_quote', { quote: 'A screaming comes across the sky.' }),
      empty: call('check_quote', {}),
      find: call('find_quotes', { topic: 'grief', author: 'Seneca' }),
      note: handle({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    }));`;
  const r = require('child_process').spawnSync(process.execPath, ['--input-type=module', '--no-warnings', '-e', probe], { encoding: 'utf8' });
  let o;
  try { o = JSON.parse(r.stdout); } catch { return fail.concat(['api/mcp.js: does not load as an ES module: ' + String(r.stderr).trim().split('\n').slice(-1)[0]]); }
  if (o.init.result.protocolVersion !== '2025-06-18') fail.push('api/mcp.js: initialize does not echo a supported protocol version');
  const tools = o.tools.result.tools;
  if (tools.map(t => t.name).join() !== 'check_quote,find_quotes') fail.push('api/mcp.js: tools/list is not check_quote and find_quotes');
  if (tools.some(t => !t.annotations || t.annotations.readOnlyHint !== true)) fail.push('api/mcp.js: a tool is not marked read-only');
  if (o.fake.result.structuredContent.verdict !== 'misattributed' || !/utm_source=probe/.test(o.fake.result.content[0].text)) {
    fail.push('api/mcp.js: the Gladiator line does not come back misattributed with a tagged source link');
  }
  if (o.unknown.result.structuredContent.verdict !== 'not_found' || !/not a verdict/.test(o.unknown.result.content[0].text)) {
    fail.push('api/mcp.js: a line we do not hold must come back not_found and say it is not a verdict');
  }
  if (!o.empty.result.isError) fail.push('api/mcp.js: a missing quote is not reported as a tool error');
  if (!(o.find.result.structuredContent.quotes || []).length) fail.push('api/mcp.js: find_quotes finds nothing for grief by Seneca');
  if (o.note !== null) fail.push('api/mcp.js: a notification got a reply');
  // The setup page states the library's size; it must be the size served.
  const page = fs.existsSync(path.join(ROOT, 'public', 'quote-checker-for-ai.html'))
    ? read('public/quote-checker-for-ai.html') : '';
  if (!page) fail.push('public/quote-checker-for-ai.html has not been built (the directories require it)');
  else if (!page.includes(STOIC_QUOTES.length + ' cited passages') || !page.includes(MISATTRIBUTIONS.length + ' <a href="/misattributed-stoic-quotes">')) {
    fail.push('public/quote-checker-for-ai.html states a library size the server does not have; run node scripts/build-ai-checker.js');
  }
  return fail;
}

// Articles that cover a misattribution say so with an `entry:` line, and the
// attribution page links to them from that. A typo there would drop the link
// silently, so every declared entry must exist and appear linked.
function articleEntries() {
  const fail = [];
  const { loadMisattributions } = require(path.join(ROOT, 'scripts', 'find-misquotes.js'));
  const ids = new Set(loadMisattributions().map(e => e.id));
  const hub = read('public/misattributed-stoic-quotes.html');
  const dir = path.join(ROOT, 'content', 'articles');
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.md'))) {
    const head = fs.readFileSync(path.join(dir, f), 'utf8').split('\n---\n')[0];
    const entry = (head.match(/^entry:\s*(\S+)/m) || [])[1];
    const slug = (head.match(/^slug:\s*(\S+)/m) || [])[1];
    if (!entry) continue;
    if (!ids.has(entry)) fail.push(`content/articles/${f}: entry "${entry}" is not in constants/misattributions.js`);
    else if (!hub.includes('href="/' + slug + '"')) fail.push(`public/misattributed-stoic-quotes.html: does not link ${entry} to /${slug}; rebuild it`);
  }
  return fail;
}

// The widget and the app talk through one App Group. If its identifier
// differs anywhere, the widget silently shows its fallback forever, so all
// four places must agree. And the widget is handed quotes by date, so the
// date helper must agree with the one the Practice screen uses today.
function widgetSetup() {
  const fail = [];
  const app = JSON.parse(read('app.json')).expo;
  const groups = (app.ios.entitlements || {})['com.apple.security.application-groups'] || [];
  const group = groups[0];
  if (!group) return ['app.json: no App Group entitlement, so the widget can never read the app\'s quotes'];
  if (!/APP_GROUP = "/.test(read('targets/widget/MarcusWidget.swift')) || !read('targets/widget/MarcusWidget.swift').includes(`"${group}"`)) {
    fail.push(`targets/widget/MarcusWidget.swift: App Group is not ${group}`);
  }
  if (!read('lib/widget.js').includes(`'${group}'`)) fail.push(`lib/widget.js: App Group is not ${group}`);
  if (!/application-groups': config\.ios\.entitlements/.test(read('targets/widget/expo-target.config.js'))) {
    fail.push('targets/widget/expo-target.config.js: the widget does not take its App Group from app.json');
  }
  if ((app.ios.entitlements || {})['com.apple.developer.in-app-payments']) {
    fail.push('app.json: the Apple Pay entitlement is back; App Review rejects builds that declare it without using it');
  }
  const src = read('constants/quotes.js').replace(/export\s+(const|function)/g, '$1');
  const m = {};
  new Function('m', src + ';m.q={morningQuotes,getDailyQuote,getQuoteForDate}')(m);
  if (m.q.getQuoteForDate(m.q.morningQuotes, new Date()) !== m.q.getDailyQuote(m.q.morningQuotes)) {
    fail.push('constants/quotes.js: getQuoteForDate(today) disagrees with getDailyQuote, so the widget would show a different quote from the app');
  }
  // Every day of a year, through both daylight-saving changes, must move to
  // the next quote: no day repeated, none skipped. (The cycle restarts on
  // January 1 by design, so the loop stays inside one year.)
  const pool = m.q.morningQuotes;
  for (let i = 1; i < 365; i++) {
    // The app is handed the plain rendering of an entry; find the entry by
    // the translation it was rendered from.
    const at = q => pool.findIndex(p => p.text === (q.sourceText || q.text));
    const a = at(m.q.getQuoteForDate(pool, new Date(2026, 0, i)));
    const b = at(m.q.getQuoteForDate(pool, new Date(2026, 0, i + 1)));
    if (b !== (a + 1) % pool.length) {
      fail.push(`constants/quotes.js: the quote for ${new Date(2026, 0, i + 1).toDateString()} does not follow the day before`);
      break;
    }
  }
  return fail;
}

// Popular paraphrases the October audit replaced with the translators' own
// words. They slipped back in once, hard-coded on the welcome screen, so the
// screens and the homepage are searched for them directly.
function noKnownParaphrases() {
  const PARAPHRASES = [
    'Waste no more time arguing',
    'When you have failed, return again',
    // Not Frankl (Covey, by way of Rollo May). Retired from the copy in
    // November even where it went uncredited: this brand can't echo it.
    'stimulus and response',
  ];
  const files = [
    ...fs.readdirSync(path.join(ROOT, 'app')).filter(f => f.endsWith('.jsx') && f !== 'settings-developer.jsx').map(f => 'app/' + f),
    ...fs.readdirSync(path.join(ROOT, 'components')).filter(f => f.endsWith('.jsx')).map(f => 'components/' + f),
    'public/index.html',
  ];
  const fail = [];
  for (const f of files) {
    const text = read(f);
    for (const p of PARAPHRASES) if (text.toLowerCase().includes(p.toLowerCase())) fail.push(`${f}: "${p}…" is retired wording (a paraphrase or a misattribution)`);
  }
  return fail;
}

// A citation prints as "work section", so a section that repeats the work
// reads "Letters to Lucilius Letters 26.10". Worse, a section naming a
// different work than the work field cites the wrong book, which is how one
// passage from On Tranquillity of Mind came to be labelled Letters to Lucilius.
function corpusCitations() {
  const src = read('constants/stoicQuotes.js').replace(/export\s+(const|function)/g, '$1');
  const m = {};
  new Function('m', src + ';m.q=STOIC_QUOTES')(m);
  const WORKS = ['Letters', 'Letter', 'Discourses', 'Enchiridion', 'Meditations', 'Apology', 'Crito', 'On Tranquillity',
    'On Anger', 'On Providence', 'On the Shortness', 'Nicomachean', 'Tusculan', 'Essays', 'Analects', 'Tao Te Ching',
    'Bhagavad Gita', 'Dhammapada', 'Consolation', 'Politics', 'On Friendship', 'On Duties'];
  const fail = [];
  for (const q of m.q) {
    const s = String(q.source || '');
    const w = WORKS.find(x => s.startsWith(x + ' '));
    if (w) fail.push(`constants/stoicQuotes.js ${q.id}: source "${s}" starts with a work name; the work belongs in work ("${q.work}")`);
  }
  return fail;
}

function quoteChecker() {
  const fail = [];
  const { CLIENT, loadModule, SLUG } = require(path.join(ROOT, 'scripts', 'build-quote-checker.js'));
  const { STOIC_QUOTES } = loadModule('stoicQuotes.js', ['STOIC_QUOTES']);
  const { MISATTRIBUTIONS } = loadModule('misattributions.js', ['MISATTRIBUTIONS']);
  const D = {
    corpus: STOIC_QUOTES.flatMap(q => [[q.quote, q.author, q.work, q.source || '', q.translator || ''],
      ...(q.alts || []).map(a => [a.text, q.author, q.work, q.source || '', a.translator])]),
    mis: MISATTRIBUTIONS.map(m => [m.text, m.credited, m.actual || '', m.note, m.confidence, m.id]),
  };
  const body = CLIENT.slice(CLIENT.indexOf('function norm'), CLIENT.indexOf('var elInput'));
  let norm, stripAttr, best;
  try {
    ({ norm, stripAttr, best } = new Function('D', body + '; return {norm,stripAttr,best};')(D));
  } catch (e) {
    return ['scripts/build-quote-checker.js: the client matcher could not be evaluated — ' + e.message];
  }
  const verdict = raw => {
    const input = norm(stripAttr(raw));
    if (input.split(' ').length < 2) return 'short';
    const m = best(input, D.mis, r => r[0]);
    const v = best(input, D.corpus, r => r[0]);
    if (m.score >= 0.82) return 'misattributed';
    if (v.score >= 0.82) return 'verified';
    return Math.max(m.score, v.score) >= 0.45 ? 'close' : 'unknown';
  };

  // Every published misattribution must be caught, pasted plainly and pasted
  // the way people actually paste them, with the attribution still attached.
  for (const m of MISATTRIBUTIONS) {
    if (verdict(m.text) !== 'misattributed') {
      fail.push(`quote checker: "${String(m.text).slice(0, 44)}" is on our list but does not come back as misattributed`);
    }
    if (verdict(m.text + ' \u2014 ' + m.credited) !== 'misattributed') {
      fail.push(`quote checker: "${String(m.text).slice(0, 40)}" is missed when the attribution is pasted with it`);
    }
  }

  // Every cited passage must come back cited.
  for (const q of STOIC_QUOTES) {
    if (verdict(q.quote) !== 'verified') {
      fail.push(`quote checker: ${q.id} is in the corpus but does not come back as verified`);
    }
    // Long's and Hays's wording of a passage must still verify after the app
    // moved Marcus to Rendall: that is what people paste.
    for (const a of q.alts || []) {
      if (verdict(a.text) !== 'verified') fail.push(`quote checker: ${q.id} in ${a.translator}'s wording does not come back as verified`);
    }
  }

  // And the answer for something we do not hold must not be a verdict.
  const strangers = [
    'The only thing we never get enough of is love, and the only thing we never give enough of is love.',
    'A screaming comes across the sky.',
    'All happy families are alike; each unhappy family is unhappy in its own way.',
  ];
  for (const t of strangers) {
    const got = verdict(t);
    if (got === 'verified' || got === 'misattributed') {
      fail.push(`quote checker: a line we do not hold came back as "${got}" — "${t.slice(0, 40)}"`);
    }
  }

  if (!fs.existsSync(path.join(ROOT, 'public', SLUG + '.html'))) {
    fail.push(`public/${SLUG}.html has not been built`);
  }
  return fail;
}

// Every builder used to hand-write its own footer, and they had drifted into
// eight different link sets. The consequence was quiet: /check-a-stoic-quote
// and /stoic-quotes shipped reachable from exactly one page on the site, so a
// reader could not find them and a crawler had almost no reason to. Pages
// nobody links to are pages nobody reads, however good they are.
// Two things that were absent from the whole site and are invisible when they
// are missing: a focus ring, and a social card.
//
// The focus ring, because on a near-black background the browser default is
// close to invisible, so keyboard users could not see where they were. The
// cards, because build-og.js exists precisely so a shared link says something,
// and the seven newest pages, including the checker whose results are
// shareable by URL, were going out as bare previews.
function polish() {
  const fail = [];
  const pages = [];
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.html')) pages.push([p, fs.readFileSync(p, 'utf8')]);
    }
  };
  walk(path.join(ROOT, 'public'));

  for (const [p, html] of pages) {
    const rel = path.relative(ROOT, p);
    // Editions pull the rule from the linked stylesheet rather than inline.
    if (!/focus-visible/.test(html) && !/archive\.css/.test(html)) {
      fail.push(`${rel}: no visible focus style, so it cannot be navigated by keyboard`);
    }

    // A skip link pointing at nothing is worse than no skip link: it promises
    // a keyboard user an escape from the header and does not deliver one.
    const hasSkip = html.includes('href="#main"');
    const hasTarget = html.includes('id="main"');
    if (!hasSkip) fail.push(`${rel}: no skip link`);
    else if (!hasTarget) fail.push(`${rel}: skip link points at #main, which is not on the page`);

    // Fonts must not block first paint. The noscript copy is supposed to be a
    // synchronous stylesheet, so it is stripped before looking.
    const noNoscript = html.replace(/<noscript>[\s\S]*?<\/noscript>/g, '');
    for (const tag of noNoscript.match(/<link[^>]*fonts\.googleapis\.com\/css2[^>]*>/g) || []) {
      if (tag.includes('rel="preload"') || tag.includes('media="print"')) continue;
      if (tag.includes('rel="stylesheet"')) {
        fail.push(`${rel}: loads fonts with a render-blocking stylesheet`);
      }
    }
  }

  // Every indexed page needs a card, and the card has to exist on disk.
  const xml = read('public/sitemap.xml');
  const locs = [...xml.matchAll(/<loc>https:\/\/getmarcus\.app(\/[^<]*)<\/loc>/g)].map(m => m[1]);
  for (const loc of locs) {
    const rel = loc === '/' ? 'index' : loc.replace(/^\//, '');
    const file = fs.existsSync(path.join(ROOT, 'public', rel + '.html'))
      ? path.join(ROOT, 'public', rel + '.html')
      : path.join(ROOT, 'public', rel, 'index.html');
    if (!fs.existsSync(file)) continue;
    const html = fs.readFileSync(file, 'utf8');
    // Any card is fine as long as the file is on disk. An earlier version
    // accepted only /og/ paths and so flagged all twelve figure pages, which
    // use the portrait: a better picture for a person than a typographic card.
    const m = html.match(/og:image" content="https:\/\/getmarcus\.app(\/[^"]+)"/);
    if (!m) {
      fail.push(`${loc} has no og:image, so sharing it produces a bare preview`);
      continue;
    }
    if (!fs.existsSync(path.join(ROOT, 'public', m[1].replace(/^\//, '')))) {
      fail.push(`${loc} points at ${m[1]}, which is not on disk`);
    }
  }

  return fail;
}

// Nine articles carry a painting from the app's gallery. Two things have to
// hold: the file has to exist, and the credit has to be printed. This site
// argues that a quotation without a citation has not been checked by anyone,
// and an uncredited image is the same claim in another medium.
function artwork() {
  const fail = [];
  const { ART, BY_SLUG, GRIDS, artFor } = require(path.join(ROOT, 'scripts', 'site-artwork.js'));

  // Every figcaption on the page, with tags stripped, so a labelled grid
  // caption (<b>Wisdom</b>Caravaggio, ...) reads the same as a plain one.
  const captions = html => (html.match(/<figcaption>[\s\S]*?<\/figcaption>/g) || [])
    .map(c => c.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());

  const expected = [];                         // [slug, artKey]
  for (const [slug, key] of Object.entries(BY_SLUG)) {
    if (GRIDS[slug]) continue;                 // grids are checked below
    expected.push([slug, key]);
  }
  for (const [slug, rows] of Object.entries(GRIDS)) {
    for (const [, key] of rows) expected.push([slug, key]);
  }

  const bySlug = {};
  for (const [slug, key] of expected) (bySlug[slug] = bySlug[slug] || []).push(key);

  for (const [slug, keys] of Object.entries(bySlug)) {
    const page = path.join(ROOT, 'public', slug + '.html');
    if (!fs.existsSync(page)) {
      fail.push(`scripts/site-artwork.js: ${slug} has artwork but no page`);
      continue;
    }
    const html = fs.readFileSync(page, 'utf8');
    const caps = captions(html);
    for (const key of keys) {
      const a = ART[key];
      if (!a) { fail.push(`scripts/site-artwork.js: ${slug} maps to ${key}, which has no entry`); continue; }
      if (!fs.existsSync(path.join(ROOT, 'public', 'img', 'art', a.file))) {
        fail.push(`public/img/art/${a.file} is missing, but ${slug} renders it`);
      }
      if (!html.includes('/img/art/' + a.file)) {
        fail.push(`public/${slug}.html: ${key} is mapped but not rendered`);
      }
      // The credit must be VISIBLE, not only in alt text. A first version
      // looked for the artist anywhere on the page and passed with the caption
      // deleted, because the same string sits in alt.
      if (!caps.some(c => c.includes(a.artist))) {
        fail.push(`public/${slug}.html: renders ${key} with no visible credit to ${a.artist}`);
      }
    }
    // The lead painting sits just under the title, so it is the page's largest
    // above-the-fold image: lazy-loading it delays Largest Contentful Paint.
    // It must be marked as the priority image instead; anything else lazy.
    if (!/loading="lazy"|fetchpriority="high"/.test(html)) {
      fail.push(`public/${slug}.html: the artwork is neither lazy-loaded nor marked as the priority image`);
    }
  }

  // Nothing in the folder should be unused: these are ~100KB each.
  const used = new Set(expected.map(([, key]) => ART[key] && ART[key].file).filter(Boolean));
  const dir = path.join(ROOT, 'public', 'img', 'art');
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir)) {
      if (f.endsWith('.jpg') && !used.has(f)) {
        fail.push(`public/img/art/${f} is shipped but never rendered`);
      }
    }
  }
  return fail;
}

// skull-gold.png is 500x677. Every <img> that gives it a square width and
// height squashes it unless something restores the aspect, and two builders
// shipped exactly that: a visibly warped logo in the nav and the CTA of every
// page they generate. Seven other builders happened to write object-fit on
// their own class, which is why it went unnoticed.
function logoAspect() {
  const fail = [];
  const png = fs.readFileSync(path.join(ROOT, 'public', 'skull-gold.png'));
  const natural = png.readUInt32BE(16) / png.readUInt32BE(20);

  const walk = d => {
    const out = [];
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) out.push(...walk(f));
      else if (e.name.endsWith('.html')) out.push(f);
    }
    return out;
  };

  for (const file of walk(path.join(ROOT, 'public'))) {
    const html = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file);
    // The global guard, an external stylesheet, or a per-class rule all count.
    const guarded = html.includes('img[src="/skull-gold.png"]{object-fit:contain}') || /archive\.css/.test(html);
    for (const tag of html.match(/<img[^>]*skull-gold\.png[^>]*>/g) || []) {
      const w = (tag.match(/width="(\d+)"/) || [])[1];
      const h = (tag.match(/height="(\d+)"/) || [])[1];
      if (!w || !h) continue;
      const ratio = Number(w) / Number(h);
      if (Math.abs(ratio - natural) / natural <= 0.05) continue;   // honest dimensions
      if (/object-fit:\s*contain/.test(tag)) continue;             // inline
      const cls = (tag.match(/class="([a-z-]+)"/) || [])[1];
      if (cls && new RegExp('\\.' + cls + '\\{[^}]*object-fit:contain').test(html)) continue;
      if (guarded) continue;
      fail.push(`${rel}: the logo is ${w}x${h} against a natural ${natural.toFixed(3)} ratio, with nothing restoring it`);
    }
  }
  return fail;
}

// The misquote detector. Two things have to stay true.
//
// It must never flag our own attribution page as a target: that page quotes
// all 26 in order to correct them, and a tool that cannot tell "publishes this
// as genuine" from "explains this is not genuine" would have us writing to
// people who already agree with us, which is the fastest way to become the
// thing it exists to avoid.
//
// And it must stay a research tool. The value of the outreach is that a person
// read the page; the moment this can send, that is gone.
function misquoteDetector() {
  const fail = [];
  const det = require(path.join(ROOT, 'scripts', 'find-misquotes.js'));
  const list = det.loadMisattributions();

  // Our own page: every entry present, every one classed as already correct.
  const own = det.norm(det.visibleText(read('public/misattributed-stoic-quotes.html')));
  let found = 0;
  for (const e of list) {
    const hit = det.analyse(e, own);
    if (!hit) { fail.push(`find-misquotes: "${String(e.text).slice(0, 40)}" is on our page but not detected`); continue; }
    found++;
    if (!hit.namesTrueSource) {
      fail.push(`find-misquotes: our own page is flagged as a target for ${e.id}`);
    }
  }
  if (found !== list.length) {
    fail.push(`find-misquotes: detected ${found} of ${list.length} entries on our own page`);
  }

  // A source with no distinguishing token would always read as a target.
  for (const e of list) {
    if (e.actual && det.sourceTokens(e).length === 0) {
      fail.push(`find-misquotes: ${e.id} has a source but no usable token, so it can never be seen as corrected`);
    }
  }

  // Every printed query has to be a usable phrase search. Truncating at a fixed
  // character count cut six of them mid-word ("...is not an act, but a h"),
  // which is not a phrase any search engine will match.
  const qsrc = read('scripts/find-misquotes.js');
  const body = qsrc.slice(qsrc.indexOf('function queries'), qsrc.indexOf('function report'));
  let printed = [];
  try {
    printed = new Function(body + '; return queries;')()(list).split('\n');
  } catch (e) {
    fail.push('scripts/find-misquotes.js: the query builder could not be evaluated — ' + e.message);
  }
  for (const line of printed) {
    const m = line.match(/^\s+"([^"]+)"/);
    if (!m) continue;
    const phrase = m[1];
    // A trimmed phrase must end on a whole word from the original entry.
    const source = list.find(e => String(e.text).replace(/["“”]/g, '').startsWith(phrase.slice(0, 20)));
    if (!source) continue;
    const full = String(source.text).replace(/["“”]/g, '');
    if (!full.startsWith(phrase)) {
      fail.push(`scripts/find-misquotes.js: query "${phrase.slice(-24)}" is not a prefix of its entry`);
      continue;
    }
    // Mid-word means the cut did not land on a space. Testing for a short
    // trailing token instead flags phrases that end on a real word ("but a",
    // "privilege it"), which is what a first version of this did.
    const next = full[phrase.length];
    if (next !== undefined && next !== ' ' && next !== '.') {
      fail.push(`scripts/find-misquotes.js: query ends mid-word — "...${phrase.slice(-26)}"`);
    }
  }

  // It researches. It does not contact.
  const src = read('scripts/find-misquotes.js');
  for (const [pat, why] of [
    [/nodemailer/, 'can send mail'],
    [/method:\s*['"]POST['"]/, 'makes POST requests'],
    [/smtp/i, 'references SMTP'],
  ]) {
    if (pat.test(src)) fail.push(`scripts/find-misquotes.js: ${why}; this is a research tool and the sending stays human`);
  }

  return fail;
}

// The outreach pipeline. It touches other people's sites and handles their
// contact addresses, so the things that must stay true are about conduct as
// much as correctness.
// A page must describe itself the same way everywhere.
//
// This has now been wrong twice. The homepage carried its title in four places
// (<title>, og:title, twitter:title and the WebSite schema name) and a rename
// would have updated one. /misattributed-stoic-quotes had a schema headline
// still reading "The Stoic Quotes That Are Not Stoic" after the <title>
// changed, so the page offered Google one name for a rich result and another
// for the tab.
//
// The rule is deliberately narrow: og:title must match twitter:title, and an
// Article headline must match the <title> with any " | Marcus" suffix removed.
//
// It does NOT require the social title to match the page title. The first
// version did, and it flagged twelve Stoic pages plus /about, all of them
// correct: those pages give a share card a human hook ("Cato the Younger —
// Senator and exemplar") and search a descriptive title ("Cato the Younger —
// Life, Teaching and Where to Start"). That is two audiences, not two stories.
// A check that fires on good work trains you to ignore it.
function selfDescription() {
  const fail = [];
  const strip = t => String(t).replace(/\s*\|\s*Marcus\s*$/, '').trim();
  const dec = t => String(t)
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&').replace(/&mdash;/g, '\u2014').replace(/&nbsp;/g, ' ');

  const pages = fs.readdirSync(path.join(ROOT, 'public'))
    .filter(f => f.endsWith('.html'))
    .map(f => 'public/' + f);
  for (const d of ['stoic-quotes', 'stoics']) {
    const dir = path.join(ROOT, 'public', d);
    if (fs.existsSync(dir)) {
      for (const f of fs.readdirSync(dir)) {
        if (f.endsWith('.html')) pages.push('public/' + d + '/' + f);
      }
    }
  }

  for (const rel of pages) {
    const src = read(rel);
    const title = (src.match(/<title>([^<]*)<\/title>/) || [])[1];
    if (!title) continue;
    const og = (src.match(/<meta property="og:title" content="([^"]*)"/) || [])[1];
    const tw = (src.match(/<meta name="twitter:title" content="([^"]*)"/) || [])[1];
    if (og && tw && dec(og) !== dec(tw)) {
      fail.push(`${rel}: og:title and twitter:title disagree ("${dec(og)}" vs "${dec(tw)}")`);
    }
    const bare = strip(dec(title));
    // Article / SoftwareApplication headline vs the title.
    for (const m of src.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      let data;
      try { data = JSON.parse(m[1]); } catch { continue; }
      const nodes = Array.isArray(data) ? data : (data['@graph'] || [data]);
      for (const node of nodes) {
        if (!node || node['@type'] !== 'Article' || !node.headline) continue;
        if (strip(node.headline) !== bare) {
          fail.push(`${rel}: schema headline "${node.headline}" does not match the title "${bare}"`);
        }
      }
    }
  }
  return fail;
}

// The shorts claim, on screen, that every quotation was checked. So a script
// whose hook has drifted from the misattribution entry, or whose payoff is not
// word for word in the checked library, must fail here before it can fail in
// public. An unverified payoff is allowed to exist but must be flagged, since
// the renderer refuses it without --allow-unverified.
function longformScripts() {
  const fail = [];
  const { LONGFORM } = require(path.join(ROOT, 'scripts', 'longform-scripts.js'));
  const { validate, srt } = require(path.join(ROOT, 'scripts', 'longform.js'));
  for (const lf of LONGFORM) {
    for (const p of validate(lf)) fail.push(`scripts/longform-scripts.js ${lf.id}: ${p}`);
  }
  // The validator has to bite, or a passing check means nothing: a reworded
  // hook and a payoff that is not in the library must both be refused.
  const bent = JSON.parse(JSON.stringify(LONGFORM[0]));
  const ch = bent.chapters.find(c => c.segments.some(s => s.quote));
  ch.segments.find(s => s.quote).quote += ' Probably.';
  bent.chapters[0].segments.push({ payoff: 'aurelius-meditations-5-20-impediment', excerpt: 'The obstacle is the way.', cite: '' });
  const got = validate(bent);
  if (!got.some(p => /word for word/.test(p))) fail.push('scripts/longform.js: validate() accepted a reworded quote');
  if (!got.some(p => /verbatim/.test(p))) fail.push('scripts/longform.js: validate() accepted a payoff that is not in stoicQuotes.js');
  // Captions file: cues in order, never overlapping, in SRT's own time format.
  const cues = srt([
    { seg: { say: 'Epictetus was born a slave in the first century, and taught philosophy in Greece.' }, start: 61.5,
      words: 'Epictetus was born a slave in the first century, and taught philosophy in Greece.'.split(' ')
        .map((t, i) => ({ text: t, start: i * 0.4, end: i * 0.4 + 0.35 })) },
  ]).trim().split(/\n\n/);
  const times = cues.map(c => c.split('\n')[1]);
  if (!times.every(t => /^\d\d:\d\d:\d\d,\d{3} --> \d\d:\d\d:\d\d,\d{3}$/.test(t))) fail.push('scripts/longform.js: srt() times are not HH:MM:SS,mmm');
  const sec = t => { const [h, m, r] = t.split(':'); return h * 3600 + m * 60 + Number(r.replace(',', '.')); };
  for (let i = 1; i < times.length; i++) {
    if (sec(times[i].split(' --> ')[0]) < sec(times[i - 1].split(' --> ')[1])) fail.push('scripts/longform.js: srt() cues overlap');
  }
  if (!times[0].startsWith('00:01:01,500')) fail.push(`scripts/longform.js: srt() first cue starts at ${times[0]}, expected 00:01:01,500`);
  return fail;
}

function shortsScripts() {
  const fail = [];
  const { SHORTS } = require(path.join(ROOT, 'scripts', 'shorts-scripts.js'));
  const { validate } = require(path.join(ROOT, 'scripts', 'shorts.js'));
  for (const s of SHORTS) {
    for (const p of validate(s)) {
      if (!p.startsWith('UNVERIFIED')) fail.push(`scripts/shorts-scripts.js ${s.id}: ${p}`);
    }
    for (const seg of s.segments) {
      if (seg.unverified && !validate(s).some(p => p.startsWith('UNVERIFIED'))) {
        fail.push(`scripts/shorts.js: ${s.id} has an unverified payoff that validate() does not flag`);
      }
    }
  }
  // Descriptions are pasted into YouTube as-is, so a missing source must read
  // as a sentence, never as "null".
  const { describeEntry } = require(path.join(ROOT, 'scripts', 'shorts.js'));
  const { loadMisattributions } = require(path.join(ROOT, 'scripts', 'find-misquotes.js'));
  for (const e of loadMisattributions()) {
    if (/\b(null|undefined)\b/.test(describeEntry(e))) fail.push(`scripts/shorts.js: the description for ${e.id} prints "${describeEntry(e).slice(-40)}"`);
  }
  // Captions. The first renders showed "It's from Gladiator, the" with the
  // article stranded from its noun, and split "Marcus / Aurelius" and the title
  // of Millman's novel across two cards.
  const { chunk } = require(path.join(ROOT, 'scripts', 'shorts.js'));
  const STRAND = /\b(a|an|the|of|to|in|by|for|and|with|from)$/i;
  for (const s of SHORTS) {
    for (const seg of s.segments) {
      if (!seg.say) continue;
      const cards = chunk(seg.say);
      for (const c of cards) {
        if (STRAND.test(c)) fail.push(`scripts/shorts.js ${s.id}: caption card ends on a word that needs what follows: "${c}"`);
      }
      for (let i = 1; i < cards.length; i++) {
        if (/\b(Marcus|Dan|Will|Elbert|Russell)$/.test(cards[i - 1]) && /^[A-Z]/.test(cards[i])) {
          fail.push(`scripts/shorts.js ${s.id}: a name is split across caption cards: "${cards[i - 1]}" / "${cards[i]}"`);
        }
      }
    }
  }
  if (chunk("It's from Gladiator, the 2000 film.").some(c => STRAND.test(c))) {
    fail.push('scripts/shorts.js: chunk() strands "the" again, the exact bug the first render had');
  }
  if (chunk('It is from Way\u00a0of\u00a0the\u00a0Peaceful\u00a0Warrior, a novel.').some(c => /^of\b|Way$/.test(c))) {
    fail.push('scripts/shorts.js: chunk() splits a title bound with non-breaking spaces');
  }

  // The listening check must pass a spelled-out number and catch an invented
  // phrase. Both cases come from a real transcript of the Hubbard line.
  const { diffWords } = require(path.join(ROOT, 'scripts', 'shorts.js'));
  const line = "It's Elbert Hubbard, an American publisher, 1913.";
  const same = diffWords(line, "It's Elbert Hubbard, an American publisher, nineteen thirteen");
  if (same.missing.length || same.extra.length) fail.push('scripts/shorts.js: listen flags "nineteen thirteen" as different from "1913"');
  const off = diffWords(line, 'it actually comes from Elbert Hubbard, an American publisher from 1913');
  if (!off.extra.includes('actually')) fail.push('scripts/shorts.js: listen misses words the voice added');
  if (!diffWords('the line got attached', 'the lion got attached').missing.includes('line')) {
    fail.push('scripts/shorts.js: listen misses a substituted word ("line" heard as "lion")');
  }

  // Prove the guard bites: a paraphrased hook and a paraphrased payoff.
  const probe = JSON.parse(JSON.stringify(SHORTS[0]));
  probe.segments = probe.segments.map(x => x.quote ? { quote: 'What we do in life echoes forever.' } : x);
  if (!validate(probe).some(p => /word for word/.test(p))) {
    fail.push('scripts/shorts.js: a paraphrased hook passed validation');
  }
  const probe2 = JSON.parse(JSON.stringify(SHORTS[0]));
  probe2.segments = probe2.segments.map(x => x.payoff ? { ...x, excerpt: 'Fame never lasts.' } : x);
  if (!validate(probe2).some(p => /verbatim/.test(p))) {
    fail.push('scripts/shorts.js: a paraphrased payoff passed validation');
  }
  return fail;
}

function outreachPipeline() {
  const fail = [];
  const src = read('scripts/outreach.js');
  const o = require(path.join(ROOT, 'scripts', 'outreach.js'));
  const list = require(path.join(ROOT, 'scripts', 'find-misquotes.js')).loadMisattributions();

  // 1. It drafts. It does not send. Ever.
  for (const [pat, why] of [
    [/nodemailer/, 'can send mail'],
    [/smtp/i, 'references SMTP'],
    [/sendmail|mailgun|sendgrid|postmark|ses\.send/i, 'references a mail service'],
  ]) {
    if (pat.test(src)) fail.push(`scripts/outreach.js: ${why}; the sending stays human`);
  }

  const ignoreLines = () => read('.gitignore').split('\n').map(l => l.trim());
  // 2. A search key must be loadable from a gitignored file, and that file must
  //     actually be ignored. The example file must never carry a real key.
  for (const f of ['.env.local']) {
    if (!ignoreLines().some(l => l === f)) fail.push(`.gitignore: ${f} is not ignored, and it holds an API key`);
  }
  // The example must not read as "copy me over .env.local": that file already
  // holds RevenueCat, Beehiiv and Expo keys, and cp would destroy them. This
  // check exists because I told Gio to run exactly that command.
  if (fs.existsSync(path.join(ROOT, '.env.local.example'))) {
    const ex0 = read('.env.local.example');
    if (/^\s*#\s*Copy to \.env\.local/im.test(ex0) || !/APPEND/i.test(ex0)) {
      fail.push('.env.local.example: tells the reader to copy over .env.local, which would destroy the keys already in it');
    }
  }
  if (fs.existsSync(path.join(ROOT, '.env.local.example'))) {
    const ex = read('.env.local.example');
    // [ \t]* rather than \s*: \s crosses the newline, so a blank KEY= matched
    // the '#' starting the next line and the example flagged itself.
    for (const m of ex.matchAll(/^[ \t]*(?:export[ \t]+)?([A-Z0-9_]*KEY)[ \t]*=[ \t]*(\S+)/gm)) {
      fail.push(`.env.local.example: ${m[1]} has a value in it; the example file must be blank`);
    }
  }

  // 2b. Other people's addresses never enter the repo.
  for (const f of ['outreach-state.json', 'outreach.md']) {
    if (!ignoreLines().some(l => l === f)) {
      fail.push(`.gitignore: ${f} is not ignored, and it holds other people's contact addresses`);
    }
  }

  // 3. robots.txt is consulted before fetching anyone's page.
  // Both fetch loops must be guarded. A looser test for the mere presence of
  // `await allowed(url)` passed with the guard removed from the run loop,
  // because findContact also calls it.
  const guards = (src.match(/if \(!\(await allowed\(url\)\)\)/g) || []).length;
  if (guards < 2) {
    fail.push(`scripts/outreach.js: only ${guards} of the two fetch loops checks robots.txt before requesting a page`);
  }
  if (!/User-Agent/.test(src) || !/getmarcus\.app/.test(src)) {
    fail.push('scripts/outreach.js: the crawler does not identify itself');
  }

  // 4. The junk filter must be anchored, not a substring match. A bare
  //    "example" discarded editor@example-quotes.test in testing.
  const legit = ['editor@example-quotes.test', 'hello@examplemedia.com', 'contact@stoicdomain.org'];
  const junk = ['noreply@wix.com', 'yourname@example.com', 'postmaster@anything.com', 'logo@2x.png',
    // A theme vendor scraped from a WordPress footer. Writing to the company
    // that sells the theme about a quotation on a customer's site is careless.
    'support@pencidesign.com', 'hello@elementor.com', 'support@themeforest.net'];
  for (const a2 of legit) if (o.isJunk(a2)) fail.push(`scripts/outreach.js: the junk filter discards a legitimate address, ${a2}`);
  for (const a2 of junk) if (!o.isJunk(a2)) fail.push(`scripts/outreach.js: the junk filter keeps ${a2}`);

  // 5. The draft's count is derived. A typed number is the stale-count bug
  //    that had /about claiming twenty for months.
  const sample = o.draft({ entry: list[0] }, 'https://example.org/x');
  if (!sample.includes('one of ' + list.length + ' that did not survive')) {
    fail.push(`scripts/outreach.js: the draft does not state the live count of ${list.length}`);
  }
  if (/\.\./.test(sample)) fail.push('scripts/outreach.js: the draft contains a doubled full stop');
  if (!sample.includes(list[0].id)) fail.push('scripts/outreach.js: the draft does not link the specific entry');

  // 6. A permanent failure must be terminal. Batch two of the real run spent 7
  //    of its 20 slots re-fetching the same seven URLs that had already
  //    returned 403 or been disallowed in batch one, because the pending
  //    filter only tested for `verifiedAt` and a failure record has none.
  //
  //    Tested through isTerminal rather than by reading the source, because
  //    the first version of this arm asserted the presence of the string
  //    'PERMANENT' and passed while the filter still ignored it.
  if (typeof o.isTerminal !== 'function') {
    fail.push('scripts/outreach.js: does not export isTerminal, so this cannot be checked');
  } else {
    const cases = [
      [{ error: 'HTTP 403' }, true, 'a 403'],
      [{ error: 'HTTP 404' }, true, 'a 404'],
      [{ skipped: 'robots.txt', attempts: 1 }, true, 'a robots.txt refusal'],
      [{ error: 'timeout', attempts: 1 }, false, 'a first timeout'],
      [{ error: 'timeout', attempts: 2 }, true, 'a second timeout'],
      [{ error: 'HTTP 502', attempts: 1 }, false, 'a first 502'],
      [{ verifiedAt: 'x', targets: 0 }, true, 'an already-verified page'],
      [{ sent: true }, true, 'a page already written to'],
      [undefined, false, 'a page never touched'],
    ];
    for (const [rec, want, label] of cases) {
      if (o.isTerminal(rec) !== want) {
        fail.push(`scripts/outreach.js: isTerminal treats ${label} as ` +
          (want ? 'retryable, so --limit is eaten by old failures' : 'terminal, so a recoverable page is abandoned'));
      }
    }
  }

  // 7. Hosts we cannot read must be filtered at the point of use, not only at
  //    discovery: 23 candidates were already in state before the rule existed.
  if (!o.EXCLUDE.some(x => x === 'medium.com')) {
    fail.push('scripts/outreach.js: Medium is not excluded, and it 403s every request we make');
  }
  //     The other direction, which is the dangerous one. An over-broad
  //     exclusion removes a real target forever and nothing reports the loss.
  //     I was one step from excluding quote-database sites as a class, which
  //     would have silently discarded wisdomquotes.com: three documented
  //     errors on one page and a named human, the strongest letter this tool
  //     has produced. These hosts must stay reachable.
  if (!Array.isArray(o.DELIBERATELY_INCLUDED) || !o.DELIBERATELY_INCLUDED.length) {
    fail.push('scripts/outreach.js: DELIBERATELY_INCLUDED is missing, so nothing guards against over-exclusion');
  } else {
    for (const host of o.DELIBERATELY_INCLUDED) {
      const url = 'https://www.' + host + '/some-page';
      const hit = o.EXCLUDE.find(x => url.includes(x));
      if (hit) {
        fail.push(`scripts/outreach.js: EXCLUDE pattern "${hit}" blocks ${host}, which is a real target and must stay reachable`);
      }
    }
    // And the exclusions that exist must actually bite, or the list is decoration.
    for (const host of ['redbubble.com', 'steemit.com', 'instagram.com', 'brainly.com',
                        'quoteinvestigator.com', 'en-wikiquote-org.translate.goog']) {
      if (!o.EXCLUDE.some(x => ('https://www.' + host + '/p').includes(x))) {
        fail.push(`scripts/outreach.js: ${host} is not excluded, and no correction is possible there`);
      }
    }
  }
  //     Exercised through selectPending, not by grepping the run loop: the
  //     first version of this test looked for the string 'EXCLUDE.some' in a
  //     slice of the source and passed with the exclusion deleted, because the
  //     slice still held an unrelated line that mentioned it.
  if (typeof o.selectPending !== 'function') {
    fail.push('scripts/outreach.js: does not export selectPending, so slot selection cannot be checked');
  } else {
    const urls = [
      'https://medium.com/@a/x',            // blocked host
      'https://good.example/a',             // fresh
      'https://good.example/b',             // permanently failed
      'https://good.example/c',             // one timeout, retryable
      'https://good.example/d',             // already verified
    ];
    const sites = {
      'https://good.example/b': { error: 'HTTP 403' },
      'https://good.example/c': { error: 'timeout', attempts: 1 },
      'https://good.example/d': { verifiedAt: 'x', targets: 0 },
    };
    const r = o.selectPending(urls, sites, 10);
    if (r.pending.includes('https://medium.com/@a/x')) {
      fail.push('scripts/outreach.js: selectPending spends a slot on a host that 403s every request');
    }
    if (r.blocked !== 1) fail.push(`scripts/outreach.js: selectPending counted ${r.blocked} blocked hosts, expected 1`);
    if (r.pending.includes('https://good.example/b')) {
      fail.push('scripts/outreach.js: selectPending retries a permanent failure, so --limit is eaten by old failures');
    }
    if (r.pending.includes('https://good.example/d')) {
      fail.push('scripts/outreach.js: selectPending re-fetches an already-verified page');
    }
    if (!r.pending.includes('https://good.example/a')) {
      fail.push('scripts/outreach.js: selectPending skips a fresh candidate');
    }
    if (!r.pending.includes('https://good.example/c')) {
      fail.push('scripts/outreach.js: selectPending abandons a page after one transient failure');
    }
    // The limit is a cap on pages touched, and the remainder must be reported
    // rather than silently dropped.
    const r2 = o.selectPending(urls, sites, 1);
    if (r2.pending.length !== 1) fail.push('scripts/outreach.js: selectPending ignores --limit');
    if (r2.queued !== 1) fail.push(`scripts/outreach.js: selectPending reported ${r2.queued} queued, expected 1`);
  }

  // 8. The discovery query must exclude the debunkers. A phrase-plus-author
  //    search ranks pages explaining a misattribution above pages committing
  //    one: 15 of the first 40 candidates came back 'already correct'.
  const q = o.queryFor(list[0]);
  for (const t of ['-misattributed', '-misquote']) {
    if (!q.includes(t)) fail.push(`scripts/outreach.js: the discovery query does not exclude ${t.slice(1)} pages`);
  }
  if (!/-site:medium\.com/.test(q)) {
    fail.push('scripts/outreach.js: the discovery query does not exclude medium.com at the source');
  }
  if (!q.startsWith('"')) fail.push('scripts/outreach.js: the query no longer leads with the phrase search');

  //     Two query shapes, and the second must NOT name the credited author.
  //     Naming the author is what surfaces the attribution investigations
  //     rather than the pages committing the error; the bare phrase is the
  //     only shape that finds a blog innocently reprinting the line.
  if (typeof o.queryVariants !== 'function') {
    fail.push('scripts/outreach.js: does not export queryVariants');
  } else {
    const entry = list.find(e => String(e.text).split(/\s+/).length >= 6) || list[0];
    const variants = o.queryVariants(entry);
    if (variants.length < 2) {
      fail.push('scripts/outreach.js: only one query shape, so discovery is capped at what one phrasing can see');
    } else {
      const who = String(entry.credited).split(',')[0];
      if (!variants[0].includes('"' + who + '"')) {
        fail.push('scripts/outreach.js: the author-qualified query no longer names the author');
      }
      if (variants[1].includes('"' + who + '"')) {
        fail.push('scripts/outreach.js: the second query shape still names the credited author, so it returns the same debunkers as the first');
      }
      for (const v of variants) {
        if (!v.includes('-misattributed')) {
          fail.push('scripts/outreach.js: a query shape does not exclude the debunker vocabulary');
        }
      }
    }
  }

  //     The single-finding letter must wrap too. draft() predated
  //     wrapIndented and never got it, so thirty-three of the forty-nine real
  //     letters carried the source note as one unbroken 200-character line
  //     while the grouped letters wrapped at 76. Every line-length assertion
  //     here exercised a grouped letter, so nothing caught it.
  {
    const one = o.draft({ entry: list[0] }, 'https://example.org/a-fairly-long-path-to-a-quote-page');
    const wide = one.split('\n').filter(t => {
      const trimmed = t.trim();
      if (/^https?:\/\/\S+$/.test(trimmed)) return false;
      return t.length > 78;
    });
    if (wide.length) {
      fail.push(`scripts/outreach.js: ${wide.length} prose line(s) of the single-finding letter exceed 78 characters, e.g. "${wide[0].slice(0, 44)}..."`);
    }
  }

  // 9. One letter per site, not one per error. wisdomquotes.com carries three
  //    documented misattributions on a single page, and the first version
  //    mapped draft() over them, which would have sent one address three
  //    nearly identical emails.
  const three = ['closing-time', 'luck-preparation', 'gem-friction']
    .map(id => list.find(e => e.id === id)).filter(Boolean);
  if (three.length !== 3) {
    fail.push('scripts/check.js: the three entries this arm needs are no longer all in the list');
  } else if (typeof o.draftForSite !== 'function') {
    fail.push('scripts/outreach.js: does not export draftForSite');
  } else {
    const url = 'https://wisdomquotes.com/seneca-quotes/';
    const letter = o.draftForSite(three.map(entry => ({ entry })), url);
    if ((letter.match(/^Subject:/gm) || []).length !== 1) {
      fail.push('scripts/outreach.js: a page with three errors produces more than one email to the same address');
    }
    for (const e of three) {
      if (!letter.includes('#' + e.id)) {
        fail.push(`scripts/outreach.js: the grouped letter omits ${e.id}, so one of the errors goes unreported`);
      }
    }
    if (!/Three quotations/.test(letter)) {
      fail.push('scripts/outreach.js: the grouped letter does not say how many errors it found');
    }
    // Plain-text email. Anything past ~78 arrives with a scrollbar.
    //
    // A line holding nothing but a URL is exempt. The entry links run to 77
    // characters on the longest id, and wrapping one would break it into
    // something a reader cannot click or copy, which is worse than a long
    // line. So the budget applies to prose, and a URL is atomic.
    const overlong = t => {
      const trimmed = t.trim();
      if (/^https?:\/\/\S+$/.test(trimmed)) return false;
      return t.length > 78;
    };
    const long = letter.split('\n').filter(overlong);
    if (long.length) {
      fail.push(`scripts/outreach.js: ${long.length} line(s) of the letter exceed 78 characters, e.g. "${long[0].slice(0, 40)}..."`);
    }

    //     One letter per DOMAIN as well as per page. socratic-method.com has
    //     eight candidate pages, which in crawl order would have produced
    //     eight letters to one webmaster.
    if (typeof o.draftForDomain !== 'function') {
      fail.push('scripts/outreach.js: does not export draftForDomain');
    } else {
      const pages = [
        { url: 'https://socratic-method.com/a', targets: [{ entry: three[0] }] },
        { url: 'https://socratic-method.com/b', targets: [{ entry: three[1] }, { entry: three[2] }] },
      ];
      const dl = o.draftForDomain(pages);
      if ((dl.match(/^Subject:/gm) || []).length !== 1) {
        fail.push('scripts/outreach.js: a domain with two affected pages produces more than one letter');
      }
      for (const e of three) {
        if (!dl.includes('#' + e.id)) {
          fail.push(`scripts/outreach.js: the domain letter omits ${e.id}`);
        }
      }
      for (const u of ['https://socratic-method.com/a', 'https://socratic-method.com/b']) {
        if (!dl.includes(u)) fail.push(`scripts/outreach.js: the domain letter does not say which page carries the error (${u} missing)`);
      }
      const dlong = dl.split('\n').filter(overlong);
      if (dlong.length) {
        fail.push(`scripts/outreach.js: ${dlong.length} prose line(s) of the domain letter exceed 78 characters`);
      }
      //     Occurrences and distinct entries are different numbers, and the
      //     letter uses both. "Three lines across the site" counts
      //     occurrences: one quote on two pages is two lines and both need
      //     fixing. "of 26 that did not survive" counts distinct entries in
      //     the audit. quoteambition.com repeated precious-privilege on two
      //     pages and the letter claimed "eight of 26" when seven of the
      //     twenty-six were involved. A letter arguing that someone else's
      //     number is wrong cannot carry one of its own.
      const dup = [
        { url: 'https://d.example/1', targets: [{ entry: three[0] }, { entry: three[1] }] },
        { url: 'https://d.example/2', targets: [{ entry: three[0] }] },
      ];
      const dupLetter = o.draftForDomain(dup);
      if (!/Three lines across/.test(dupLetter)) {
        fail.push('scripts/outreach.js: the domain letter does not count repeated lines as separate occurrences');
      }
      if (!/two of \d+ that did not survive/.test(dupLetter)) {
        const claim = (dupLetter.match(/\w+ of \d+ that did not survive/) || ['(none)'])[0];
        fail.push(`scripts/outreach.js: the letter claims "${claim}" for two distinct entries repeated across pages; the "of N" count must be distinct entries`);
      }

      // A domain with one affected page must read as a page letter, not gain a
      // pointless "across one page" framing.
      const single = o.draftForDomain([{ url: 'https://one.example/p', targets: [{ entry: three[0] }] }]);
      if (single !== o.draftForSite([{ entry: three[0] }], 'https://one.example/p')) {
        fail.push('scripts/outreach.js: a single-page domain does not fall back to the page letter');
      }
      if (o.draftForDomain([]) !== '') {
        fail.push('scripts/outreach.js: draftForDomain invents a letter for a domain with no findings');
      }
      // Hostname grouping, not registrable domain: two Substack authors are
      // two people who share a platform.
      if (o.domainKey('https://a.substack.com/p') === o.domainKey('https://b.substack.com/p')) {
        fail.push('scripts/outreach.js: domainKey merges two different authors on one platform');
      }
      if (o.domainKey('https://www.x.com/a') !== o.domainKey('https://x.com/b')) {
        fail.push('scripts/outreach.js: domainKey treats www and bare host as different sites');
      }
    }
    if (/ that did\n?$|^not survive/m.test(letter)) {
      fail.push('scripts/outreach.js: the closing sentence wraps mid-phrase');
    }
  }

  //     Send order. Thirty letters to write by hand in crawl order is thirty
  //     coin flips about what to do first.
  if (typeof o.sendOrder !== 'function') {
    fail.push('scripts/outreach.js: does not export sendOrder, so the ready list cannot be ranked');
  } else {
    const site = (entries, extra) => Object.assign({ entries, emails: [], form: null, page: null }, extra);
    const rows = [
      ['https://d/', site(['closing-time'], { page: '/contact' })],
      ['https://a/', site(['closing-time', 'luck-preparation', 'gem-friction'], { page: '/contact' })],
      ['https://b/', site(['closing-time'], { emails: ['x@y.com'] })],
      ['https://c/', site(['closing-time'], { form: '/c' })],
    ];
    // Captured BEFORE any call to sendOrder. The first version of the in-place
    // assertion below read this after the ranking call above, so a sendOrder
    // that sorted its argument had already reordered `rows` and the comparison
    // passed trivially.
    const untouched = rows.map(r => r[0]).join();
    const order = o.sendOrder(rows, list).map(r => r[0]);
    if (order[0] !== 'https://a/') {
      fail.push('scripts/outreach.js: sendOrder does not put the page carrying three errors first');
    }
    if (order.indexOf('https://b/') > order.indexOf('https://c/')) {
      fail.push('scripts/outreach.js: sendOrder ranks a contact form above a published address');
    }
    if (order[order.length - 1] !== 'https://d/') {
      fail.push('scripts/outreach.js: sendOrder does not sort the hand-work case last');
    }
    // Ranking must not mutate or drop rows.
    if (o.sendOrder(rows, list).length !== rows.length) {
      fail.push('scripts/outreach.js: sendOrder changes how many sites are listed');
    }
    if (rows.map(r => r[0]).join() !== untouched) {
      fail.push('scripts/outreach.js: sendOrder sorts its argument in place, so the caller order changes underneath it');
    }
  }

  //     report and export must agree on how many sites are ready. They had
  //     drifted: readyGroups filtered hosts we cannot act on and report kept
  //     its own copy of the grouping that did not, so the same state produced
  //     "52 ready" from one and 49 from the other.
  if (typeof o.readyGroups === 'function' && typeof o.report === 'function') {
    const fake = {
      candidates: {},
      sites: {
        'https://good.example/a': { targets: 1, entries: ['closing-time'], emails: ['x@y.com'], form: null, page: null },
        // A host on EXCLUDE. Nothing can be done about it, so neither the
        // report nor the export may offer it as work.
        'https://redbubble.com/i/shirt': { targets: 1, entries: ['closing-time'], emails: ['z@w.com'], form: null, page: null },
      },
    };
    const groups = o.readyGroups(fake);
    const text = o.report(fake);
    if (groups.some(g => g.site.includes('redbubble'))) {
      fail.push('scripts/outreach.js: readyGroups offers a host from EXCLUDE as work');
    }
    if (/redbubble/.test(text)) {
      fail.push('scripts/outreach.js: report offers a host from EXCLUDE as work');
    }
    const claimed = Number((text.match(/^(\d+) site\(s\) ready/m) || [])[1]);
    if (claimed !== groups.length) {
      fail.push(`scripts/outreach.js: report says ${claimed} sites ready and readyGroups says ${groups.length}; they must be the same answer`);
    }
  }

  // 10. The letter is derived from the stored entry ids at report time, not
  //     read from a copy frozen into state when the page was crawled. While
  //     state was the source of truth, a change to the wording reached only
  //     pages crawled after it.
  if (typeof o.letterForDomain !== 'function') {
    fail.push('scripts/outreach.js: does not export letterForDomain');
  } else {
    const derived = o.letterForDomain([['https://x.example/p', {
      entries: ['closing-time'],
      drafts: ['STALE COPY FROZEN AT CRAWL TIME'],
    }]]);
    if (derived.includes('STALE COPY')) {
      fail.push('scripts/outreach.js: report reads the draft stored in state, so copy changes never reach pages already crawled');
    }
    if (!derived.includes('#closing-time')) {
      fail.push('scripts/outreach.js: letterFor does not rebuild the letter from the stored entry ids');
    }
  }

  return fail;
}

function siteNav() {
  const fail = [];
  const { ITEMS } = require(path.join(ROOT, 'scripts', 'site-nav.js'));

  // Match the HEADER nav only. A first pass looked for any `<nav class="`,
  // which flagged the article pager, the Stoic pager and the library jump
  // links: three legitimate navs that have nothing to do with this.
  const BUILDERS = {
    articles: 'ar', attribution: 'mq', learn: 'ln', library: 'lib', about: 'ab',
    stoics: 'st', themes: 'tq', 'quote-checker': 'qc', archive: 'dm',
  };
  for (const [b, prefix] of Object.entries(BUILDERS)) {
    const src = read('scripts/build-' + b + '.js');
    if (new RegExp('<nav class="' + prefix + '-nav"').test(src)) {
      fail.push(`scripts/build-${b}.js: still hand-writes its header nav instead of calling navHtml`);
    }
    if (!/navHtml\(/.test(src)) {
      fail.push(`scripts/build-${b}.js: does not use the shared nav`);
    }
  }

  for (const [href] of ITEMS) {
    const rel = href.replace(/^\//, '');
    if (!fs.existsSync(path.join(ROOT, 'public', rel + '.html')) &&
        !fs.existsSync(path.join(ROOT, 'public', rel, 'index.html'))) {
      fail.push(`scripts/site-nav.js: links to ${href}, which is not built`);
    }
  }

  // A child page needs the section link more than the hub does: it is the way
  // back up. Omitting self-links is right for the footer and wrong here.
  for (const [page, section] of [['public/stoic-quotes/death.html', '/stoic-quotes'],
                                 ['public/stoics/seneca.html', '/stoics']]) {
    const nav = (read(page).match(/<nav[\s\S]*?<\/nav>/) || [''])[0];
    if (!nav.includes('href="' + section + '"')) {
      fail.push(`${page}: its nav has no link back up to ${section}`);
    }
  }

  // /stoic-quotes is the hub for the whole cluster, not only the themed pages.
  // It shipped with no link at all to the checker.
  const hub = read('public/stoic-quotes/index.html').replace(/<(nav|footer)[\s\S]*?<\/\1>/g, '');
  for (const href of ['/check-a-stoic-quote', '/misattributed-stoic-quotes']) {
    if (!hub.includes('href="' + href + '"')) {
      fail.push(`public/stoic-quotes/index.html: the hub does not link to ${href}`);
    }
  }

  // Every generated page needs a working mobile menu. The first fix for the
  // bar wrapping on phones was to hide the two section links below 720px,
  // which solved the height by making half the site unreachable on a phone:
  // only the hand-written homepage had a menu to reveal them from.
  const built = read('public/check-a-stoic-quote.html');
  for (const [needle, why] of [
    ['-nav-toggle', 'no mobile menu button'],
    ['aria-expanded="false"', 'the menu button does not report its state'],
    ['aria-controls=', 'the menu button is not associated with its panel'],
  ]) {
    if (!built.includes(needle)) fail.push(`public/check-a-stoic-quote.html: ${why}`);
  }
  const navSrc = read('scripts/site-nav.js');
  if (/-nav-secondary/.test(navSrc)) {
    fail.push('scripts/site-nav.js: still hides section links on phones instead of putting them in the menu');
  }

  // The shared chrome has to come LAST in each stylesheet. It was injected at
  // the top, so every builder's own `.xx-nav-right{display:flex}` sat after it
  // at equal specificity and won, the `display:none` inside the media query
  // never applied, and the panel was permanently open on every phone with a
  // toggle that appeared to do nothing.
  const walk = d => {
    const out = [];
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) out.push(...walk(f));
      else if (e.name.endsWith('.html')) out.push(f);
    }
    return out;
  };
  for (const file of walk(path.join(ROOT, 'public'))) {
    const css = (fs.readFileSync(file, 'utf8').match(/<style>([\s\S]*?)<\/style>/) || [])[1];
    if (!css) continue;
    const prefix = (css.match(/\.([a-z]+)-nav-right/) || [])[1];
    if (!prefix) continue;
    const mq = css.lastIndexOf('@media (max-width:720px)');
    if (mq < 0) {
      fail.push(`${path.relative(ROOT, file)}: no mobile menu rules`);
      continue;
    }
    const bare = [...css.matchAll(new RegExp('(?<![-\\w])\\.' + prefix + '-nav-right\\{display:flex;align-items:center', 'g'))].map(m => m.index);
    if (bare.length && Math.max(...bare) > mq) {
      fail.push(`${path.relative(ROOT, file)}: the builder's nav rule comes after the shared chrome, so the mobile menu cannot close`);
    }
  }

  // The homepage keeps its own landing-page nav, and it has TWO menus: the
  // desktop bar in .nav-links, and a separate #mobile-menu that the hamburger
  // actually opens. Adding a link to the first and not the second is invisible
  // on desktop and wrong on every phone, which is exactly what happened.
  const home = read('public/index.html');
  for (const [label, pat] of [
    ['desktop nav', /<div class="nav-links">[\s\S]*?<\/div>/],
    ['mobile menu', /<div[^>]*id="mobile-menu"[\s\S]*?<\/div>/],
  ]) {
    const block = (home.match(pat) || [''])[0];
    if (!block) {
      fail.push(`public/index.html: could not find the ${label}`);
      continue;
    }
    for (const href of ['/learn', '/stoic-quotes']) {
      if (!block.includes('href="' + href + '"')) {
        fail.push(`public/index.html: the ${label} has no link to ${href}`);
      }
    }
  }

  return fail;
}

function siteFooter() {
  const fail = [];
  const { LINKS } = require(path.join(ROOT, 'scripts', 'site-footer.js'));

  // Every builder takes its footer from the shared module.
  const BUILDERS = ['articles', 'attribution', 'learn', 'library', 'about', 'stoics', 'themes', 'quote-checker', 'archive', 'ai-checker'];
  for (const b of BUILDERS) {
    const src = read('scripts/build-' + b + '.js');
    if (/<footer class="/.test(src)) {
      fail.push(`scripts/build-${b}.js: still hand-writes a footer instead of calling footerHtml`);
    }
    if (!/footerHtml\(/.test(src)) {
      fail.push(`scripts/build-${b}.js: does not use the shared footer`);
    }
  }

  // Every destination in the shared footer must actually exist.
  for (const [href] of LINKS) {
    if (href === '/') continue;
    const rel = href.replace(/^\//, '');
    const direct = path.join(ROOT, 'public', rel + '.html');
    const dir = path.join(ROOT, 'public', rel, 'index.html');
    if (!fs.existsSync(direct) && !fs.existsSync(dir)) {
      fail.push(`scripts/site-footer.js: links to ${href}, which is not built`);
    }
  }

  // MARCUS is a registered mark, and the notice has to travel with it: a
  // registrant who gives no notice cannot recover damages. Every page, and the
  // app's own About section, says whose it is and where it is registered.
  const { TRADEMARK_LINE } = require(path.join(ROOT, 'scripts', 'site-footer.js'));
  const noticed = [];
  const walkAll = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walkAll(p);
      else if (e.name.endsWith('.html')) noticed.push(p);
    }
  };
  walkAll(path.join(ROOT, 'public'));
  for (const p of noticed) {
    if (!fs.readFileSync(p, 'utf8').includes(TRADEMARK_LINE)) {
      fail.push(`${path.relative(ROOT, p)}: does not carry the trademark notice`);
    }
  }
  if (!read('app/settings.jsx').includes(TRADEMARK_LINE.replace('&reg;', '®'))) {
    fail.push('app/settings.jsx: the About section does not carry the trademark notice');
  }

  // And the two newest pages must be reachable from a serious share of the
  // site, not from one page. This is the number that was wrong.
  const pages = [];
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.html')) pages.push(fs.readFileSync(p, 'utf8'));
    }
  };
  walk(path.join(ROOT, 'public'));
  for (const href of ['/check-a-stoic-quote', '/stoic-quotes', '/misattributed-stoic-quotes']) {
    const n = pages.filter(h => h.includes('href="' + href + '"')).length;
    if (n < 20) fail.push(`${href} is linked from only ${n} page(s); it was orphaned on one once already`);
  }

  // The homepage is hand-maintained and is the page most likely to be left behind.
  const home = read('public/index.html');
  for (const href of ['/learn', '/stoic-quotes', '/check-a-stoic-quote', '/misattributed-stoic-quotes']) {
    if (!home.includes('href="' + href + '"')) {
      fail.push(`public/index.html does not link to ${href}`);
    }
  }

  // Who publishes the site: one description, in scripts/site-org.js. The
  // homepage repeats it by hand, so it is compared here field for field, and
  // no page may describe the organization under a second id.
  const { ORG, ORG_ID } = require(path.join(ROOT, 'scripts', 'site-org.js'));
  let homeOrg = null;
  for (const m of home.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    let data;
    try { data = JSON.parse(m[1]); } catch (e) { fail.push('public/index.html: structured data does not parse: ' + e.message); continue; }
    homeOrg = homeOrg || (data['@graph'] || [data]).find(n => n['@type'] === 'Organization');
    if (/&amp;/.test(m[1])) fail.push('public/index.html: structured data holds an HTML-escaped "&amp;" in a link, which breaks the link');
  }
  if (!homeOrg) fail.push('public/index.html: no Organization in the structured data');
  else if (JSON.stringify(homeOrg) !== JSON.stringify(ORG)) {
    fail.push('public/index.html: the Organization differs from scripts/site-org.js');
  }
  for (const f of ['public/about.html', 'public/best-stoic-apps.html']) {
    if (fs.existsSync(path.join(ROOT, f)) && !read(f).includes('"legalName":"' + ORG.legalName + '"')) {
      fail.push(`${f}: the Organization does not name ${ORG.legalName}`);
    }
  }
  // An article shows its date, and shows the one its structured data states.
  for (const e of fs.readdirSync(path.join(ROOT, 'public'))) {
    if (!e.endsWith('.html')) continue;
    const h = read('public/' + e);
    if (!/<article class="ar-main"/.test(h)) continue;
    const want = (h.match(/"dateModified":"([^"]+)"/) || [])[1];
    const shown = (h.match(/<time datetime="([^"]+)">/) || [])[1];
    const tag = (h.match(/article:modified_time" content="([^"]+)"/) || [])[1];
    if (!want || shown !== want || tag !== want) {
      fail.push(`public/${e}: the date on the page (${shown}) or in its meta tag (${tag}) is not the one its structured data states (${want})`);
    }
  }

  const stray = pages.filter(h => /getmarcus\.app\/?#org"/.test(h)).length;
  if (stray) fail.push(`${stray} page(s) still describe the organization under the old "#org" id, not ${ORG_ID}`);

  return fail;
}

function quoteDuplicates() {
  const fail = [];
  // Every rotating group is optional now. Quote surfaces have been removed
  // deliberately — the More hero, then the journal and weekly-review epigraphs —
  // so an absent array is a product decision, not a bug. The check's job is to
  // catch DUPLICATES among whatever surfaces exist, not to insist a particular
  // set of them does. EMOTIONS is a single object rather than an array.
  const raw = [
    ['MORNING_MEMENTOS', extractLiteral('app/journal.jsx', 'MORNING_MEMENTOS', { optional: true })],
    ['EVENING_MEMENTOS', extractLiteral('app/journal.jsx', 'EVENING_MEMENTOS', { optional: true })],
    ['WEEKLY_MEMENTOS', extractLiteral('app/review.jsx', 'WEEKLY_MEMENTOS', { optional: true })],
    ['MORE_MEMENTOS', extractLiteral('app/more.jsx', 'MORE_MEMENTOS', { optional: true })],
    ['EMOTIONS', [extractLiteral('app/emotions.jsx', 'MEMENTO', { optional: true })].filter(Boolean)],
  ];
  const groups = raw.filter(([, list]) => Array.isArray(list) && list.length);

  const byText = new Map(), byAttr = new Map();
  for (const [name, list] of groups) {
    for (const q of list) {
      const kt = norm(q.text), ka = norm(q.attr);
      if (byText.has(kt)) fail.push(`${name}: same TEXT as ${byText.get(kt)} — "${String(q.text).slice(0, 50)}…"`);
      else byText.set(kt, name);
      // Attribution matters independently: one passage in two translations has
      // different text but the same source, and the text hash cannot see it.
      if (byAttr.has(ka)) fail.push(`${name}: same SOURCE as ${byAttr.get(ka)} — ${q.attr}`);
      else byAttr.set(ka, name);
    }
  }
  return fail;
}

function stoicBooks() {
  const fail = [];
  const { STOICS } = evalExports('constants/stoics.js', ['STOICS']);
  const { READING_LIST } = evalExports('constants/library.js', ['READING_LIST']);
  const ids = new Set(READING_LIST.map(b => b.id));
  for (const s of STOICS) {
    for (const id of s.bookIds) {
      if (!ids.has(id)) fail.push(`constants/stoics.js: ${s.name} references book "${id}", which is not in READING_LIST`);
    }
  }
  return fail;
}

function assetRefs() {
  const fail = [];
  for (const file of ['constants/stoics.js', 'lib/meditationPlayer.js']) {
    const src = read(file);
    for (const m of src.matchAll(/require\(\s*'(\.\.\/[^']+)'\s*\)/g)) {
      const rel = m[1].replace(/^\.\.\//, '');
      if (!fs.existsSync(path.join(ROOT, rel))) {
        fail.push(`${file}: require('${m[1]}') — file does not exist`);
      }
    }
  }
  return fail;
}

function chronology() {
  const fail = [];
  const { STOICS } = evalExports('constants/stoics.js', ['STOICS']);
  // Start-year with sign. "c. 4 BC–65 AD" is -4; "c. 334–262 BC" is -334 (the
  // trailing BC governs both); "c. 3rd century AD" has no year at all.
  const startYear = dates => {
    const cent = dates.match(/(\d+)(?:st|nd|rd|th)\s+century/i);
    if (cent) return (Number(cent[1]) - 1) * 100 + 50;
    const nums = [...dates.matchAll(/\d+/g)];
    if (!nums.length) return null;
    const first = Number(nums[0][0]);
    const after = dates.slice(nums[0].index);
    const bcAt = after.search(/BC/i), adAt = after.search(/AD/i);
    const isBC = bcAt >= 0 && (adAt < 0 || bcAt < adAt);
    return isBC ? -first : first;
  };
  const sections = [...new Set(STOICS.map(s => s.section))];
  for (const section of sections) {
    const items = STOICS.filter(s => s.section === section);
    let prev = null, prevName = null;
    for (const s of items) {
      const y = startYear(s.dates);
      if (y === null) { prev = null; continue; }
      if (prev !== null && y < prev) {
        fail.push(`constants/stoics.js [${section}]: ${s.name} (${s.dates}) comes after ${prevName}, but is earlier`);
      }
      prev = y; prevName = s.name;
    }
  }
  return fail;
}

function faqSchema() {
  const fail = [];
  const src = read('public/index.html');

  // The FAQ exists twice: as visible HTML, and inside the FAQPage JSON-LD added
  // during the SEO pass. Editing one and not the other leaves Google reading a
  // different answer than visitors see, which is exactly the mismatch
  // structured data gets penalised for — and nothing about a build would ever
  // complain.
  const blocks = [...src.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  let faqPage = null;
  for (const b of blocks) {
    let parsed;
    try {
      parsed = JSON.parse(b[1]);
    } catch (e) {
      fail.push(`public/index.html: JSON-LD block does not parse — ${e.message}`);
      continue;
    }
    const nodes = parsed['@graph'] || [parsed];
    for (const n of nodes) if (n['@type'] === 'FAQPage') faqPage = n;
  }
  if (!faqPage) {
    fail.push('public/index.html: no FAQPage found in the JSON-LD');
    return fail;
  }

  const strip = t => decodeEntities(String(t).replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  const schema = new Map(
    (faqPage.mainEntity || []).map(q => [strip(q.name), strip(q.acceptedAnswer && q.acceptedAnswer.text)]),
  );

  const visible = new Map();
  const re = /class="faq-question"[^>]*>([\s\S]*?)<\/div>\s*<div class="faq-answer">([\s\S]*?)<\/div>/g;
  for (const m of src.matchAll(re)) visible.set(strip(m[1]), strip(m[2]));

  if (!visible.size) {
    fail.push('public/index.html: could not read any visible FAQ pairs — the markup shape changed, so this check is blind');
    return fail;
  }
  if (visible.size !== schema.size) {
    fail.push(`public/index.html: ${visible.size} visible FAQ entries but ${schema.size} in the FAQPage schema`);
  }

  for (const [q, a] of visible) {
    if (!schema.has(q)) {
      fail.push(`public/index.html: FAQ "${q.slice(0, 55)}…" is on the page but missing from the schema`);
    } else if (schema.get(q) !== a) {
      fail.push(`public/index.html: FAQ answer differs between the page and the schema — "${q.slice(0, 55)}…"`);
    }
  }
  for (const q of schema.keys()) {
    if (!visible.has(q)) {
      fail.push(`public/index.html: FAQ "${q.slice(0, 55)}…" is in the schema but not on the page`);
    }
  }
  return fail;
}

// The daily reading must never serve a passage the user has already been given.
// This shipped broken: store/db.js built its history entry by hand and omitted
// quote_id, while app/read.jsx read `r.quote_id` and dropped falsy values, so
// the exclude list was always empty and the no-repeat filter did nothing at
// all. Nothing failed loudly — the reading just repeated. Checked here because
// the two halves live in different files and neither looks wrong alone.
function readingUniqueness() {
  const fail = [];

  // 1. History must persist the id the filter runs on.
  const db = read('store/db.js');
  const entry = db.slice(db.indexOf('export async function addToReadingHistory'));
  // Strip comments first: an earlier version of this check matched the word
  // quote_id inside the comment explaining why it must be there, so deleting
  // the actual field still passed.
  const body = entry
    .slice(entry.indexOf('const entry = {'), entry.indexOf('};'))
    .replace(/\/\/[^\n]*/g, '');
  if (!/\bquote_id\s*:/.test(body)) {
    fail.push('store/db.js: addToReadingHistory drops quote_id — the daily reading no-repeat filter silently does nothing');
  }

  // 2. The reader must exclude the WHOLE history, not a recent window, and
  //    must cope with rows written before quote_id was stored.
  const rd = read('app/read.jsx');
  if (/history\.slice\(0,\s*\d+\)\s*\.map\(r => r\.quote_id\)/.test(rd)) {
    fail.push('app/read.jsx: only a recent window of readings is excluded — older passages can be served again');
  }
  if (!/idForQuoteText/.test(rd)) {
    fail.push('app/read.jsx: no text fallback for history rows saved before quote_id existed');
  }

  // 3. The pool is finite, so excluding everything must still return a full
  //    slate of candidates, and must release the OLDEST seen first.
  const { STOIC_QUOTES, selectCandidates } = evalExports(
    'constants/stoicQuotes.js', ['STOIC_QUOTES', 'selectCandidates']
  );
  const ids = STOIC_QUOTES.map(q => q.id);
  const limit = 24;
  for (const seen of [0, 60, ids.length - 1, ids.length]) {
    const excludeIds = ids.slice(0, seen);
    const got = selectCandidates({ excludeIds, limit });
    if (got.length < limit) {
      fail.push(`constants/stoicQuotes.js: only ${got.length}/${limit} candidates with ${seen} seen — the reading would run dry`);
    }
    // Whatever comes back must not be something seen recently.
    const recent = new Set(excludeIds.slice(0, Math.max(0, ids.length - limit)));
    const repeats = got.filter(q => recent.has(q.id));
    if (repeats.length) {
      fail.push(`constants/stoicQuotes.js: ${repeats.length} recently-seen passages offered with ${seen} seen`);
    }
  }

  return fail;
}

function savedLogic() {
  const fail = [];
  const { lineId, resurfacedLine, buildGroups } = evalExports('lib/saved.js', ['lineId', 'resurfacedLine', 'buildGroups']);

  // One passage, several wordings: a line hearted in last month's translation
  // must still show as saved when the passage returns in new words.
  const g = buildGroups([['Old wording of a line.', 'New wording of it.'], ['New wording of it.', null, 'A third wording.'], ['Alone.', undefined], ['Another passage.', 'Its plain form.']]);
  const ids = t => (g.get(lineId(t)) || [lineId(t)]);
  if (!ids('Old wording of a line.').includes(lineId('A third wording.')) || !ids('A third wording.').includes(lineId('Old wording of a line.'))) fail.push('lib/saved.js: wordings of one passage that meet through a shared wording are not treated as the same passage');
  if (ids('Old wording of a line.').includes(lineId('Its plain form.'))) fail.push('lib/saved.js: two different passages are being treated as one');
  if (ids('Alone.').length !== 1) fail.push('lib/saved.js: a line with one wording should stand alone');
  const savedSrc = read('lib/saved.js').replace(/\/\/.*$/gm, '');
  if (!/q\.text, q\.plain\]/.test(savedSrc) || !/q\.quote, q\.plain, \.\.\.\(q\.alts/.test(savedSrc)) fail.push('lib/saved.js: the passage groups no longer cover the plain renderings and the other translations');
  if (!/const existing = cache\.findIndex\(l => ids\.includes\(l\.id\)\)/.test(savedSrc) || !/setSaved\(list\.some\(l => ids\.includes\(l\.id\)\)\)/.test(savedSrc) || !/cache\.some\(l => ids\.includes\(l\.id\)\)/.test(savedSrc)) fail.push('lib/saved.js: the heart matches on exact wording again, so a line saved before a rewording shows as unsaved and can be stored twice');


  // Identity must survive whitespace and curly quotes, or the same line saved
  // from two screens stores twice.
  const a = lineId('The impediment to action advances action.');
  const b = lineId('  The  impediment to action advances action. ');
  const c = lineId('“The impediment to action advances action.”');
  if (a !== b) fail.push('lib/saved.js: lineId is not whitespace-insensitive');
  if (a !== c) fail.push('lib/saved.js: lineId is not quote-style-insensitive');

  // Below the threshold it must never fire, or a thin collection just repeats.
  const few = Array.from({ length: 4 }, (_, i) => ({ text: `line${i}` }));
  let hits = 0;
  for (let d = 0; d < 30; d++) if (resurfacedLine(few, new Date(2026, 7, 1 + d))) hits++;
  if (hits) fail.push(`lib/saved.js: resurfaced ${hits} times with only 4 saved lines (should never)`);

  // Frequency, coverage, and stability within a day.
  const many = Array.from({ length: 6 }, (_, i) => ({ text: `line${i}` }));
  const seen = new Set(); hits = 0;
  for (let d = 0; d < 30; d++) {
    const r = resurfacedLine(many, new Date(2026, 7, 1 + d));
    if (r) { hits++; seen.add(r.text); }
  }
  if (hits < 8 || hits > 12) fail.push(`lib/saved.js: resurfaced ${hits}/30 days, expected about 10 (one in three)`);
  if (seen.size !== many.length) fail.push(`lib/saved.js: only ${seen.size} of ${many.length} lines appeared in 30 days — the walk is not covering the collection`);

  const morning = resurfacedLine(many, new Date(2026, 7, 3, 9, 0));
  const evening = resurfacedLine(many, new Date(2026, 7, 3, 21, 30));
  const same = (morning && evening && morning.text === evening.text) || (!morning && !evening);
  if (!same) fail.push('lib/saved.js: resurfaced line differs within one day — the Practice screen would flicker');

  // Keeping a line must not disturb the walk. The cache is newest-first, so
  // indexing it directly moved every existing entry down a slot on each save
  // and replayed a line the user had just been shown: measured at 4 cycles
  // between two showings where a collection of 6 owes 6. Every save day in
  // the window is tried, because whether it bit depended on where in the walk
  // the save landed.
  const dayAt = n => new Date(2026, 0, 1 + n, 12, 0);
  const mkLine = (text, n) => ({ id: text, text, savedAt: dayAt(n).toISOString() });
  const kept = ['A', 'B', 'C', 'D', 'E', 'F'].map((t, i) => mkLine(t, i * 4));
  const newestFirst = [...kept].reverse();
  const walkWith = cacheFor => {
    const out = [];
    for (let d = 20; d <= 140; d++) {
      const r = resurfacedLine(cacheFor(d), dayAt(d));
      if (r) out.push({ d, text: r.text });
    }
    return out;
  };
  const undisturbed = walkWith(() => newestFirst);
  for (let saveDay = 24; saveDay <= 60; saveDay++) {
    const grown = [mkLine('NEW', saveDay), ...newestFirst];
    const after = walkWith(d => (d >= saveDay ? grown : newestFirst));

    // A line kept today cannot change which line was due last week.
    const upToSave = x => x.d < saveDay;
    if (after.filter(upToSave).map(x => x.text).join(' ')
        !== undisturbed.filter(upToSave).map(x => x.text).join(' ')) {
      fail.push(`lib/saved.js: saving on day ${saveDay} rewrote the walk that had already happened before it`);
      break;
    }

    // And nothing may come back sooner than the collection is big.
    const seq = after.map(x => x.text);
    const lastAt = {};
    let tight = null;
    for (let i = 0; i < seq.length; i++) {
      const prev = lastAt[seq[i]];
      if (prev !== undefined && i - prev < kept.length) tight = `${seq[i]} again after ${i - prev}`;
      lastAt[seq[i]] = i;
    }
    if (tight) {
      fail.push(`lib/saved.js: saving on day ${saveDay} replays a line too soon (${tight} cycles, ${kept.length} kept)`);
      break;
    }
  }

  return fail;
}

// A saved entry must record the questions it was asked. If any read surface
// goes back to looking a past answer's prompt up live by index, rewording a
// prompt silently re-labels every entry already written — an answer sitting
// beneath a question its author never saw. See the WHAT WAS ASKED note in
// constants/journalPrompts.
function promptSnapshot() {
  const fail = [];
  const { morningPrompts, eveningPromptsInOrder, snapshotPrompts, askedPrompt } =
    evalExports('constants/journalPrompts.js',
      ['morningPrompts', 'eveningPromptsInOrder', 'snapshotPrompts', 'askedPrompt']);

  // Both wizard shapes: morning keys by array index, evening carries the
  // storage key through a display reorder. A prompt reaching the snapshot
  // without an answerKey would be dropped, and its question lost.
  const keyed = morningPrompts.map((p, i) => ({ ...p, answerKey: i }));
  for (const [label, set] of [['morning', keyed], ['evening', eveningPromptsInOrder]]) {
    const qs = snapshotPrompts(set);
    if (Object.keys(qs).length !== set.length) {
      fail.push(`snapshotPrompts covered ${Object.keys(qs).length} of ${set.length} ${label} prompts`);
    }
    for (const p of set) {
      if (qs[p.answerKey]?.num !== p.num || qs[p.answerKey]?.q !== p.q) {
        fail.push(`snapshotPrompts lost the label or question for ${label} ${p.num}`);
      }
    }
  }

  const live = keyed[1];
  const withSnap = { qs: { 1: { num: 'II · Old', q: 'The old question?' } } };
  const asked = askedPrompt(withSnap, live, 1);
  if (asked.q !== 'The old question?' || asked.num !== 'II · Old') {
    fail.push('askedPrompt ignored the snapshot and returned the live prompt');
  }
  if (asked.hint !== live.hint) {
    fail.push('askedPrompt froze the hint — teaching material must stay current');
  }
  if (askedPrompt({}, live, 1)?.q !== live.q) {
    fail.push('askedPrompt did not fall back to the live prompt for a pre-snapshot entry');
  }
  if (askedPrompt(withSnap, undefined, 1)?.q !== 'The old question?') {
    fail.push('askedPrompt dropped the snapshot when the live prompt was gone');
  }

  // Reviews key their answers by field name rather than index, but carry the
  // same record and the same hazard.
  const { reviewPrompts } = evalExports('constants/reviewPrompts.js', ['reviewPrompts']);
  const rqs = snapshotPrompts(reviewPrompts.map(p => ({ ...p, answerKey: p.key })));
  for (const p of reviewPrompts) {
    if (rqs[p.key]?.q !== p.q) fail.push(`snapshotPrompts lost the question for review ${p.key}`);
  }

  // The weekly review kept a second copy of its prompts in the archive editor
  // and the two drifted, asking different questions for one stored answer.
  // Neither file may hard-code a question again.
  for (const file of ['app/review.jsx', 'components/ReviewEntryEditor.jsx']) {
    const src = read(file);
    for (const p of reviewPrompts) {
      if (src.includes(`>${p.q}<`)) fail.push(`${file}: hard-codes the ${p.key} question instead of reading constants/reviewPrompts`);
    }
  }

  // The surfaces that write or read the record.
  const wiring = [
    ['app/journal.jsx', /qs:\s*snapshotPrompts\(/, 'saves without snapshotting the questions'],
    ['app/journal-history.jsx', /askedPrompt\(entry,/, 'renders past labels live instead of from the snapshot'],
    ['components/JournalEntryEditor.jsx', /askedPrompt\(entry,/, 'edits under live prompts instead of the snapshot'],
    ['app/review.jsx', /qs:\s*snapshotPrompts\(/, 'seals a review without snapshotting the questions'],
    ['components/ReviewEntryEditor.jsx', /askedPrompt\(entry,/, 'edits reviews under live prompts instead of the snapshot'],
  ];
  for (const [file, re, why] of wiring) {
    if (!re.test(read(file))) fail.push(`${file}: ${why}`);
  }

  return fail;
}

// III · Pattern asks what patterns you are noticing, which is the one question
// in the app that cannot be answered from memory. The review used to load the
// week's journals and keep only uniqueDaysJournaled, throwing the words away,
// so the prompt was asking for recall and calling it reflection. If the entries
// stop reaching the screen the prompt quietly becomes dishonest again.
function weekReadBack() {
  const fail = [];
  const src = read('app/review.jsx');

  if (!/setWeekEntries\(weekJournals\)/.test(src)) {
    fail.push('app/review.jsx: the week\'s journals are loaded but never kept');
  }
  const rendered = [...src.matchAll(/<WeekInYourWords\b/g)].length;
  if (rendered < 2) {
    fail.push(`app/review.jsx: renders the read-back ${rendered} time(s); expected the landing and the Pattern step`);
  }
  if (!/isPattern && <WeekInYourWords/.test(src)) {
    fail.push('app/review.jsx: the read-back is not on the Pattern step, which is the one that needs it');
  }

  // The hint points at the panel. If the panel moved, the hint is a lie.
  const { reviewPromptByKey } = evalExports('constants/reviewPrompts.js', ['reviewPromptByKey']);
  const hint = reviewPromptByKey.challenges?.hint || '';
  if (!/week in your words/i.test(hint)) {
    fail.push('constants/reviewPrompts.js: III · Pattern no longer tells the user to read the week back');
  }

  return fail;
}

// Sitemap health. Two failures worth catching, both silent:
//
// A missing lastmod costs a crawl-scheduling hint, and this file shipped with
// 38 of 40 URLs lacking one while carrying changefreq and priority, which
// Google ignores. Worse is a lastmod that is not true: stamp all 40 pages with
// the newest edition date and every page claims to change daily, which teaches
// Google to disregard the field entirely. So: every URL dated, and not all of
// them dated the same day the newsletter last ran.
//
// The IndexNow key file must also match the key the submitter sends, or every
// batch is rejected and the script's caller sees nothing.
function sitemapHealth() {
  const fail = [];
  const xml = read('public/sitemap.xml');
  const blocks = [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(m => m[1]);
  if (!blocks.length) return ['public/sitemap.xml has no <url> entries'];

  const dated = [];
  for (const b of blocks) {
    const loc = (b.match(/<loc>(.*?)<\/loc>/) || [])[1];
    const lm = (b.match(/<lastmod>(.*?)<\/lastmod>/) || [])[1];
    if (!lm) fail.push(`sitemap: ${loc} has no <lastmod>`);
    else if (!/^\d{4}-\d{2}-\d{2}/.test(lm)) fail.push(`sitemap: ${loc} has a malformed <lastmod> "${lm}"`);
    else dated.push(lm.slice(0, 10));
  }

  // If every page shares one date, lastmod has become a site-wide stamp again.
  // Legitimately possible only if the whole site really was built in a day, and
  // it no longer is.
  if (dated.length > 5 && new Set(dated).size === 1) {
    fail.push(`sitemap: all ${dated.length} URLs claim lastmod ${dated[0]}; lastmod is a site-wide stamp, not a per-page date`);
  }

  // A generated page changes when either its data or its builder changes.
  // Dating it by the data alone is silently wrong for prose edits, which is
  // how /misattributed-stoic-quotes carried a lastmod three weeks older than
  // the paragraph a reader could see on it.
  const archive = read('scripts/build-archive.js');
  const GENERATED = [
    ['/library', 'constants/library.js', 'scripts/build-library.js'],
    ['/misattributed-stoic-quotes', 'constants/misattributions.js', 'scripts/build-attribution.js'],
    ['/stoics', 'constants/stoics.js', 'scripts/build-stoics.js'],
  ];
  for (const [page, data, builder] of GENERATED) {
    if (!archive.includes(builder)) {
      fail.push(`scripts/build-archive.js: ${page} is not dated from ${builder}, so editing its copy would not move its lastmod`);
    }
    if (new RegExp(`gitDate\\('${data.replace('.', '\\.')}'\\)`).test(archive)) {
      fail.push(`scripts/build-archive.js: ${page} is dated from ${data} alone — use newestDate so a builder edit counts too`);
    }
  }

  // The nightly job rebuilds the sitemap. It has to commit it as well, or the
  // rebuild is discarded and /meditations claims to be older than the editions
  // it already lists.
  const workflow = read('.github/workflows/newsletter.yml');
  const staged = (workflow.match(/git add ([^\n]*)/) || [])[1] || '';
  if (/build-archive\.js/.test(workflow) && !staged.includes('public/sitemap.xml')) {
    fail.push('.github/workflows/newsletter.yml: build-archive.js rewrites public/sitemap.xml but the publish step does not stage it, so every nightly rebuild is thrown away');
  }

  const src = read('scripts/indexnow.js');
  const key = (src.match(/const KEY = '([^']+)'/) || [])[1];
  if (!key) fail.push('scripts/indexnow.js: no KEY found');
  else {
    const p = path.join(ROOT, 'public', `${key}.txt`);
    if (!fs.existsSync(p)) fail.push(`public/${key}.txt is missing, so every IndexNow submission would be rejected`);
    else if (fs.readFileSync(p, 'utf8').trim() !== key) fail.push(`public/${key}.txt does not contain the key`);
  }

  return fail;
}

// A field locked for non-subscribers is editable={false}, but iOS still lets
// it take focus, which raises its Done/Next bar over the tab bar and strands
// the user. Every input gated on hasAccess must also refuse the tap and drop
// its accessory bar while locked.
function lockedInputs() {
  const out = [];
  const files = ['app', 'components'].flatMap(d => fs.readdirSync(path.join(ROOT, d))
    .filter(n => n.endsWith('.jsx')).map(n => d + '/' + n));
  for (const file of files) {
    for (const blk of read(file).match(/<TextInput\b[\s\S]*?\/>/g) || []) {
      if (!/editable=\{[^}]*hasAccess/.test(blk)) continue;
      const line = read(file).slice(0, read(file).indexOf(blk)).split('\n').length;
      if (!/pointerEvents=\{hasAccess \? 'auto' : 'none'\}/.test(blk))
        out.push(`${file}:${line} locked input still takes the tap (add pointerEvents)`);
      if (/inputAccessoryViewID=/.test(blk) && !/inputAccessoryViewID=\{[^}]*hasAccess/.test(blk))
        out.push(`${file}:${line} locked input still attaches its Done/Next bar`);
    }
  }
  return out;
}

// EAS builds the uploaded native project (ios/ is not easignored), so its
// version, not app.json's, is what reaches Apple. A prebuild done before a
// version bump shipped build 27 as an already-live 1.5.1 (rejected, ITMS-90062).
function nativeVersion() {
  const pbx = path.join(ROOT, 'ios/Marcus.xcodeproj/project.pbxproj');
  if (!fs.existsSync(pbx)) return [];
  const want = JSON.parse(read('app.json')).expo.version;
  const found = [...new Set([...fs.readFileSync(pbx, 'utf8').matchAll(/MARKETING_VERSION = ([^;]+);/g)].map(m => m[1]))];
  return found.filter(v => v !== want)
    .map(v => `ios/ project is at ${v} but app.json says ${want}: run npx expo prebuild -p ios --clean`);
}

function compassCopy() {
  const fail = [];

  const { DEFAULT_COMPASS, COMPASS_QUESTIONS, COMPASS_FIELDS, isAppWrittenCompassText } =
    evalExports('constants/compassFields.js',
      ['DEFAULT_COMPASS', 'COMPASS_QUESTIONS', 'COMPASS_FIELDS', 'isAppWrittenCompassText']);

  const KEYS = ['why', 'overcome', 'aspire'];

  // 1. Every seed string the app has ever written must stay recognisable.
  //    notifications.js quotes a Compass line back on the lock screen only
  //    when the user wrote it, so a default that stops being recognised gets
  //    pushed at the user as if it were their own words. HEAD is the witness:
  //    change DEFAULT_COMPASS without appending the old text to
  //    PAST_COMPASS_DEFAULTS and this fails on the very commit that does it.
  let head = null;
  try {
    head = require('child_process')
      .execSync('git show HEAD:constants/compassFields.js', { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (e) { /* no git, or the file is new — nothing to compare against */ }
  if (head) {
    const m = head.match(/const DEFAULT_COMPASS = (\{[\s\S]*?\n\});/);
    if (m) {
      const previous = new Function(`return ${m[1]}`)();
      for (const key of KEYS) {
        const was = previous[key];
        if (was && !isAppWrittenCompassText(was)) {
          fail.push(`constants/compassFields.js: the previous ${key} default is no longer recognised as app-written — append it to PAST_COMPASS_DEFAULTS or notifications will quote it back to existing users as their own`);
        }
      }
    }
  }

  // 2. Nothing else may hold its own copy of the seed text. store/db.js used
  //    to carry a second, divergent set inside getCompass().
  const db = read('store/db.js');
  const getCompassBody = db.slice(db.indexOf('export async function getCompass()'));
  const bodyEnd = getCompassBody.indexOf('\n}');
  const prose = getCompassBody.slice(0, bodyEnd).match(/'[^']{60,}'/g);
  if (prose) {
    fail.push(`store/db.js: getCompass() hardcodes ${prose.length} line(s) of Compass prose — it must fall back to DEFAULT_COMPASS`);
  }

  // 3. The default guard must not be an equality test against the current
  //    default, which only ever recognises the newest copy.
  const notif = read('notifications.js');
  if (/===\s*DEFAULT_COMPASS\[/.test(notif)) {
    fail.push('notifications.js: compares against DEFAULT_COMPASS by equality — older seed text stored on existing devices would pass as the user\'s own');
  }
  if (!/isAppWrittenCompassText/.test(notif)) {
    fail.push('notifications.js: no app-written check before quoting a Compass line on the lock screen');
  }

  // 4. Both surfaces must ask the same question. The onboarding walkthrough
  //    and /compass each used to phrase these independently, so a user wrote
  //    an answer to one question and was shown another one forever after.
  const compass = read('app/compass.jsx');
  for (const key of KEYS) {
    const q = COMPASS_QUESTIONS[key];
    if (!q || !/\?$/.test(q)) {
      fail.push(`constants/compassFields.js: COMPASS_QUESTIONS.${key} is missing or is not a question`);
      continue;
    }
    if (compass.includes(`"${q}"`) || compass.includes(`'${q}'`)) {
      fail.push(`app/compass.jsx: the ${key} question is written out literally — import it from COMPASS_QUESTIONS or the two screens will drift`);
    }
    if (!new RegExp(`question:\\s*COMPASS_QUESTIONS\\.${key}\\b`).test(compass)) {
      fail.push(`app/compass.jsx: the ${key} tab does not ask COMPASS_QUESTIONS.${key}`);
    }
    const field = COMPASS_FIELDS.find(f => f.key === key);
    if (!field) {
      fail.push(`constants/compassFields.js: COMPASS_FIELDS has no ${key} entry`);
    } else if (field.sub !== q) {
      fail.push(`constants/compassFields.js: the onboarding walkthrough asks "${field.sub}" for ${key} where /compass asks "${q}"`);
    }
  }

  // 5. A seed answer has to answer its question in that question's grammar.
  //    All three used to open "I want to…", which answers "what do you want?"
  //    and modelled the wrong shape for the user about to write their own.
  if (/^I want to\b/.test(DEFAULT_COMPASS.aspire || '')) {
    fail.push('constants/compassFields.js: the aspire default answers "Who am I becoming?" with a want, not a person');
  }
  if (/^I want to\b/.test(DEFAULT_COMPASS.overcome || '')) {
    fail.push('constants/compassFields.js: the overcome default answers "What pattern in myself…?" with a want, not a named pattern');
  }
  for (const key of KEYS) {
    if (!String(DEFAULT_COMPASS[key] || '').trim()) {
      fail.push(`constants/compassFields.js: DEFAULT_COMPASS.${key} is empty`);
    }
  }

  // 6. The daily reading is chosen against the Compass server-side, and the
  //    prompt lets the reflection echo its language back. Seed text reaching
  //    it means the reading is personalised against the app's own words and
  //    can quote them at the user on day one.
  const rd = read('app/read.jsx');
  if (!/isAppWrittenCompassText/.test(rd)) {
    fail.push('app/read.jsx: the reading prompt does not screen app-written Compass text out');
  }
  if (/\$\{compass[.?]*\.?(why|overcome|aspire)\}/.test(rd)) {
    fail.push('app/read.jsx: raw Compass fields are interpolated into the reading prompt — onboarding seed text would reach the model as the user\'s own');
  }

  return fail;
}

// ── runner ──────────────────────────────────────────────────────────────────

// The quote study publishes a rate and the dataset behind it. If someone
// re-exports the CSV, or edits a number in the write-up, the two must still
// agree: a study whose headline cannot be recomputed from its own data is the
// kind of sourcing the page criticises. The article also promises not to name
// the small sites it counted, so none of their hosts may appear in it.
function quoteStudy() {
  const fail = [];
  const csv = read('public/data/stoic-quote-study-2026-11.csv').trim().split('\n').slice(1)
    .map(l => l.slice(1, -1).split('","'));
  const md = read('content/articles/35-fake-stoic-quotes-study.md');
  const readRows = csv.filter(r => r[3] === 'read');
  const bad = readRows.filter(r => r[5]);
  const strict = readRows.filter(r => r[5].split('; ').some(id => id && id !== 'not-what-happens'));
  const pct = n => Math.round(100 * n / readRows.length);
  const must = [
    `- **Distinct pages in the top 40 results:** ${csv.length}`,
    `- **Pages we could read:** ${readRows.length}`,
    `- **Pages that publish a documented fake as genuine:** ${bad.length} (${pct(bad.length)}%)`,
    `- **The same, leaving out the Epictetus paraphrase:** ${strict.length} (${pct(strict.length)}%)`,
    `- **Pages carrying more than one:** ${bad.filter(r => r[5].includes(';')).length}`,
    `- **Pages that name the true source or flag the doubt:** ${readRows.filter(r => r[6]).length}`,
  ];
  for (const line of must) if (!md.includes(line)) fail.push('quote study: the article does not say "' + line + '", which is what the dataset gives');
  const per = {};
  for (const r of bad) for (const id of r[5].split('; ')) per[id] = (per[id] || 0) + 1;
  const counts = (md.split('## The fakes we found')[1] || '').split('\n## ')[0].split('\n')
    .filter(l => /\| \d+ \|$/.test(l)).map(l => +l.match(/\| (\d+) \|$/)[1]).sort((a, b) => b - a);
  const want = Object.values(per).sort((a, b) => b - a);
  if (counts.join() !== want.join()) fail.push(`quote study: the table of fakes counts ${counts.join()} pages, the dataset gives ${want.join()}`);
  // The Google cross-check has its own file and its own sentence.
  const g = read('public/data/stoic-quote-study-2026-11-google.csv').trim().split('\n').slice(1).map(l => l.slice(1, -1).split('","'));
  const gRead = g.filter(r => r[3] === 'read'), gBad = gRead.filter(r => r[5]);
  for (const line of [`and ${g.length} distinct pages.`, `Of the ${gRead.length} we could read, ${gBad.length} carry a fake. That is ${Math.round(100 * gBad.length / gRead.length)} percent`]) {
    if (!md.includes(line)) fail.push('quote study: the article does not say "' + line + '", which is what the Google dataset gives');
  }
  const top = readRows.filter(r => +r[1] <= 10), topBad = top.filter(r => r[5]);
  const topLine = `Of the ${top.length} readable pages that ranked in the top ten for some search, ${topBad.length} carry a fake, which is ${Math.round(100 * topBad.length / top.length)} percent.`;
  if (!md.includes(topLine)) fail.push('quote study: the article does not say "' + topLine + '"');
  // The chart and the share card are drawn from the same file (build-study-
  // chart.js). Hold the picture to the article: same headline numbers, same
  // counts per line, wording that appears in the article's own table, and a
  // card that build-og.js will not draw over.
  const sc = require(path.join(ROOT, 'scripts', 'build-study-chart.js'));
  const n = sc.numbers();
  if (n.bad !== bad.length || n.read !== readRows.length) fail.push('quote study: the chart counts ' + n.bad + ' of ' + n.read + ', the dataset gives ' + bad.length + ' of ' + readRows.length);
  if (n.bars.map(b => b[1]).join() !== want.join()) fail.push('quote study: the chart bars are ' + n.bars.map(b => b[1]).join() + ', the dataset gives ' + want.join());
  for (const html of [sc.chartHtml(n), sc.cardHtml(n)]) {
    if (!html.includes(bad.length + ' of ' + readRows.length) || !html.includes(String(pct(bad.length)))) fail.push('quote study: the chart or card does not show ' + bad.length + ' of ' + readRows.length);
  }
  const plain = t => t.toLowerCase().replace(/[’]/g, "'").replace(/[“”…"]|\.\.\./g, '').replace(/\.$/, '').trim();
  const table = plain((md.split('## The fakes we found')[1] || '').split('\n## ')[0]);
  for (const [id] of n.bars) {
    const [line, who] = sc.LINES[id];
    const row = table.split('\n').find(l => l.includes(plain(line)));
    if (!row) fail.push('quote study: the chart words "' + id + '" differently from the article\'s table');
    else if (!row.includes('| ' + who.toLowerCase() + ' |')) fail.push('quote study: the chart credits "' + id + '" to ' + who + ', the table does not');
  }
  if (!md.includes('](/img/charts/' + sc.SLUG + '.png)')) fail.push('quote study: the article does not show its chart');
  for (const f of ['public/img/charts/' + sc.SLUG + '.png', 'public/og/' + sc.SLUG + '.png']) {
    if (!fs.existsSync(path.join(ROOT, f))) fail.push('quote study: ' + f + ' is missing; run node scripts/build-study-chart.js');
  }
  const card = fs.existsSync(path.join(ROOT, 'public/og/' + sc.SLUG + '.png')) && fs.readFileSync(path.join(ROOT, 'public/og/' + sc.SLUG + '.png'));
  if (card && (card.readUInt32BE(16) !== 1200 || card.readUInt32BE(20) !== 630)) fail.push('quote study: the share card is not 1200x630');
  if (!require(path.join(ROOT, 'scripts', 'build-og.js')).OWN_CARD.includes(sc.SLUG)) fail.push('quote study: build-og.js would draw over the study\'s own share card');
  // No share card may show the quotation marks that wrap a title in frontmatter.
  for (const a of require(path.join(ROOT, 'scripts', 'build-og.js')).articles()) {
    if (/^["'].*["']$/.test(a.title)) fail.push('share card for ' + a.slug + ' would show the frontmatter quotes around its title');
  }
  const NAMED = /(^|\.)(goodreads|azquotes|dailystoic)\.com$/;
  for (const r of bad) {
    const h = new URL(r[0]).hostname.replace(/^www\./, '');
    if (!NAMED.test(h) && md.includes(h.split('.').slice(-2)[0])) fail.push(`quote study: the article names ${h}, a site it promises not to name`);
  }
  return fail;
}

// Ad measurement (Meta), added January 2027 when Gio chose to be able to
// attribute ad spend. What must stay true: nothing a person wrote can reach
// Meta, the app never asks to track across apps, the client token stays out of
// this public repository, and the site says what the app does. The last arm
// exists because Meta's SDK throws at start-up when the native project has the
// SDK but no client token, which would be a crash on launch for every user.
function adMeasurement() {
  const fail = [];
  const pkg = JSON.parse(read('package.json'));
  if (!pkg.dependencies['react-native-fbsdk-next']) return fail;
  const meta = read('lib/meta.js');
  const metaCode = meta.replace(/\/\/.*$/gm, '');
  if (/logEvent|logPurchase|logPushNotificationOpen|setUserData|setUserID|AppLink|LoginManager|AccessToken/.test(metaCode)) fail.push('lib/meta.js: sends a custom event or user data to Meta; it may only start the SDK and hand RevenueCat the anonymous id');
  if (!/setAdvertiserTrackingEnabled\(false\)/.test(metaCode) || !/setAdvertiserIDCollectionEnabled\(false\)/.test(metaCode)) fail.push('lib/meta.js: advertiser tracking and advertising-id collection must both be switched off before the SDK starts');
  if (/setAdvertiserTrackingEnabled\(true\)|setAdvertiserIDCollectionEnabled\(true\)|requestTrackingPermission/.test(metaCode)) fail.push('lib/meta.js: turns tracking on or asks for the tracking permission');
  if (!/IS_TEST_BUILD\) return/.test(metaCode)) fail.push('lib/meta.js: development and beta builds must not report installs to Meta');
  const sourceFiles = ['app', 'components', 'lib', 'store', 'constants'].flatMap(d =>
    fs.existsSync(path.join(ROOT, d))
      ? fs.readdirSync(path.join(ROOT, d), { recursive: true }).filter(f => /\.(js|jsx)$/.test(String(f))).map(f => d + '/' + f)
      : []);
  for (const f of sourceFiles) {
    if (f === 'lib/meta.js') continue;
    if (/react-native-fbsdk-next/.test(read(f))) fail.push(f + ': imports the Meta SDK; only lib/meta.js may');
  }
  const cfg = read('app.config.js');
  if (!/iosUserTrackingPermission: false/.test(cfg) || !/advertiserIDCollectionEnabled: false/.test(cfg) || !/isAutoInitEnabled: false/.test(cfg)) fail.push('app.config.js: the Meta plugin must keep the tracking prompt off, the advertising id uncollected, and auto-start off');
  for (const f of ['app.config.js', 'app.json', 'lib/meta.js']) {
    if (/clientToken['"]?\s*:\s*['"][0-9a-f]{20,}['"]/i.test(read(f)) || /META_CLIENT_TOKEN\s*=\s*['"]?[0-9a-f]{20,}/i.test(read(f))) fail.push(f + ': contains the Meta client token; it belongs in .env.local only');
  }
  if (/NSUserTrackingUsageDescription/.test(read('app.json'))) fail.push('app.json: declares the tracking permission; Marcus does not ask for it');
  const policy = read('public/privacy.html');
  if (!/Meta/.test(policy) || !/does not ask for permission to track you/.test(policy) || !/never sends anything you have written/.test(policy)) fail.push('public/privacy.html: must name Meta, say nothing written is sent, and say the app does not ask to track');
  const home = read('public/index.html');
  if ((home.match(/the app tells Meta that it was installed/g) || []).length !== 2) fail.push('public/index.html: the privacy answer (visible and in the schema) must mention the Meta measurement');
  const plist = path.join(ROOT, 'ios', 'Marcus', 'Info.plist');
  if (fs.existsSync(plist)) {
    const x = fs.readFileSync(plist, 'utf8');
    const val = k => (x.match(new RegExp('<key>' + k + '</key>\\s*<string>([^<]*)</string>')) || [])[1];
    const appId = (cfg.match(/META_APP_ID = '(\d+)'/) || [])[1];
    if (val('FacebookAppID') !== appId) fail.push('ios/Marcus/Info.plist: FacebookAppID is missing or wrong; add META_CLIENT_TOKEN to .env.local and re-run expo prebuild');
    if (!val('FacebookClientToken')) fail.push('ios/Marcus/Info.plist: no FacebookClientToken; the SDK would crash the app at launch. Add META_CLIENT_TOKEN to .env.local and re-run expo prebuild');
    if (/NSUserTrackingUsageDescription/.test(x)) fail.push('ios/Marcus/Info.plist: declares the tracking permission');
  }
  return fail;
}


// The introduction: a new user meets one part of the practice per day they
// show up (lib/intro.js). What can go wrong: a day that asks for more than it
// says, a "tomorrow" that is not what opens tomorrow, a reminder for a part
// that is still closed, a calendar that punishes a missed day, an existing
// user dragged into it, or the old wall of onboarding growing back.
function introduction() {
  const fail = [];
  const src = read('lib/intro.js');
  if (/^\s*import /m.test(src)) fail.push('lib/intro.js: must stay pure (no imports) so this check can run it');
  const I = evalExports('lib/intro.js', ['INTRO_DAYS', 'INTRO_PLAN', 'introDayFor', 'introFinishesOn', 'withDay', 'openOn', 'rowsOn', 'journalIsShort', 'introDayDone', 'doneCopy', 'introReminders', 'remindersForDay', 'planFor']);
  if (I.INTRO_PLAN.length !== I.INTRO_DAYS || I.INTRO_PLAN.some((d, i) => d.day !== i + 1)) fail.push('lib/intro.js: the plan must have one entry per day, in order');
  // Day one is small, and stays small.
  if (I.rowsOn(1).join() !== 'reading,morning') fail.push(`lib/intro.js: day one opens [${I.rowsOn(1)}]; it must be the reading and one question, nothing more`);
  if (!I.introDayDone(1, { reading: true, morning: true })) fail.push('lib/intro.js: day one is not done after the reading and the one question');
  for (let d = 1; d < I.INTRO_DAYS; d++) if (!I.journalIsShort(d)) fail.push(`lib/intro.js: the journal is the full five prompts on day ${d}`);
  // A part, once open, stays open, and each day opens something.
  for (let d = 2; d <= I.INTRO_DAYS; d++) {
    const before = I.openOn(d - 1), now = I.openOn(d);
    if (before.some(p => !now.includes(p))) fail.push(`lib/intro.js: something open on day ${d - 1} is closed on day ${d}`);
    if (now.length <= before.length) fail.push(`lib/intro.js: day ${d} opens nothing new`);
  }
  // "Opens tomorrow" is true: it names what the next day's title is about.
  const NAMES = { evening: /evening/i, compass: /compass/i, meditation: /meditation/i, fullJournal: /full journal/i };
  for (let d = 1; d < I.INTRO_DAYS; d++) {
    for (const part of I.planFor(d + 1).opens) {
      if (!NAMES[part] || !NAMES[part].test(I.planFor(d).tomorrow)) fail.push(`lib/intro.js: day ${d} says tomorrow opens "${I.planFor(d).tomorrow}", but day ${d + 1} opens ${part}`);
    }
  }
  if (!/full practice/i.test(I.planFor(I.INTRO_DAYS).tomorrow)) fail.push('lib/intro.js: the last day must say the full practice opens tomorrow');
  // Days are days shown up, never calendar days; and it ends once.
  let st = { days: [], ended: false };
  const days = ['Mon', 'Tue', 'Sat', 'Sun'];           // a gap in the middle costs nothing
  days.forEach((t, i) => {
    if (I.introDayFor(st, t) !== i + 1) fail.push(`lib/intro.js: the ${i + 1}th day shown up is not day ${i + 1}`);
    st = I.withDay(st, t);
    if (I.introDayFor(st, t) !== i + 1 || I.withDay(st, t).days.length !== st.days.length) fail.push('lib/intro.js: opening the app twice in a day moves the introduction on');
  });
  if (I.introDayFor(st, 'Next') !== null || !I.introFinishesOn(st, 'Next') || I.introFinishesOn(st, 'Sun')) fail.push('lib/intro.js: the introduction does not end on the first open after its last day');
  if (I.introDayFor(null, 'Mon') !== null || I.introDayFor({ days: ['Mon'], ended: true }, 'Mon') !== null || I.introFinishesOn(null, 'Mon')) fail.push('lib/intro.js: someone with no introduction (every existing user) is put into one');
  // Copy: no selling, no em dashes, and the done card names tomorrow.
  const copy = [];
  for (const d of I.INTRO_PLAN) copy.push(d.title, d.sub, d.tomorrow, I.doneCopy(d.day).title, I.doneCopy(d.day).body);
  for (const t of copy) {
    if (/—/.test(t)) fail.push(`lib/intro.js: "${t}" has an em dash`);
    if (/[$£€]|\btrial\b|subscri|upgrade|unlock|premium/i.test(t)) fail.push(`lib/intro.js: "${t}" sells. The introduction introduces`);
  }
  for (let d = 1; d < I.INTRO_DAYS; d++) if (!I.doneCopy(d).body.toLowerCase().includes(I.planFor(d).tomorrow.toLowerCase().split(',')[0].replace(/^(your|the|guided) /, ''))) fail.push(`lib/intro.js: day ${d}'s done card does not name what opens tomorrow`);
  // Reminders only for parts that are open.
  for (let d = 1; d <= I.INTRO_DAYS; d++) {
    const r = I.introReminders(d), open = I.openOn(d);
    if (r.compassEnabled !== open.includes('compass') || r.eveningEnabled !== open.includes('evening') || r.reviewEnabled || !r.morningEnabled) fail.push(`lib/intro.js: day ${d}'s reminders do not match what is open`);
  }
  const full = I.introReminders(I.INTRO_DAYS + 1);
  if (!full.compassEnabled || !full.eveningEnabled || !full.reviewEnabled) fail.push('lib/intro.js: the full practice does not turn its reminders on');
  const D = { morningEnabled: true, eveningEnabled: false, compassEnabled: false, reviewEnabled: false, morningHour: 7 };
  const s1 = I.remindersForDay(1, null, D);
  if (!s1 || s1.eveningEnabled || s1.introDay !== 1) fail.push('lib/intro.js: day one\'s reminder settings are wrong');
  const s2 = I.remindersForDay(2, { ...s1, morningEnabled: false, morningHour: 6 }, D);
  if (!s2 || !s2.eveningEnabled || s2.morningEnabled !== false || s2.morningHour !== 6) fail.push('lib/intro.js: a new day overrode a reminder choice the person made in Settings');
  if (I.remindersForDay(2, s2, D) !== null) fail.push('lib/intro.js: reminders are rewritten on every open, not once a day');

  // Wiring.
  const code = f => read(f).replace(/\/\/.*$/gm, '');
  const ob = code('app/onboarding.jsx');
  const steps = (ob.split('const steps = [')[1] || '').split('];')[0];
  if ((steps.match(/Step /g) || []).length !== 2) fail.push('app/onboarding.jsx: onboarding is no longer two screens. Everything else is introduced a day at a time');
  const begin = (ob.split('function BeginStep')[1] || '').split('\nconst s = ')[0];
  const words = (begin.match(/<Text[^>]*>([\s\S]*?)<\/Text>/g) || []).join(' ').replace(/<[^>]+>|\{[^}]*\}/g, ' ').split(/\s+/).filter(Boolean).length;
  if (words > 90) fail.push(`app/onboarding.jsx: the second onboarding screen has grown to ${words} words; it was cut down because nobody needs the tour before the first minute`);
  const ent = code('lib/useEntitlement.js');
  if (!/status\.isActive \? null : await advanceIntro\(\)/.test(ent)) fail.push('lib/useEntitlement.js: the introduction is advanced for someone with a plan, or not at all');
  if (!/if \(intro\?\.finished\) await startFreeDay\(\)/.test(ent)) fail.push('lib/useEntitlement.js: the full practice does not begin (as the free day) when the introduction ends');
  const home = code('app/index.jsx');
  if (!/if \(introDay != null\) \{\s*return \(\s*<IntroPractice/.test(home)) fail.push('app/index.jsx: Practice does not show the introduction view on an introduction day');
  // `which` repeats the day as text: the analytics tool only averages a number,
  // so the day each person stopped on was unreadable from `day` alone.
  if (!/track\('intro_day', \{ day: introDay, which: 'day-' \+ introDay \}\)/.test(home) || /track\('intro_[a-z_]+', \{(?! day: introDay(?:, which: 'day-' \+ introDay)? \})/.test(home)) fail.push('app/index.jsx: the introduction events must carry the day number, as a number and as text, and nothing else');
  const view = code('components/IntroPractice.jsx');
  if (!/Opens tomorrow/.test(view) || !/onSkip/.test(view) || !/Start the full practice/.test(view)) fail.push('components/IntroPractice.jsx: the view must name what opens tomorrow and offer the way out');
  if (/paywall|trial|[$£€]\s?\d/i.test(view.replace(/Start the full practice/g, ''))) fail.push('components/IntroPractice.jsx: the introduction view sells');
  const j = code('app/journal.jsx');
  if (!/introShort = introDay != null && journalIsShort\(introDay\)/.test(j) || !/setShortForm\(introShort\)/.test(j)) fail.push('app/journal.jsx: the journal is not the one-question form during the introduction');
  if (!/if \(introDay == null\) maybeAskHealthPermission\(\)/.test(j)) fail.push('app/journal.jsx: the Health prompt interrupts the introduction');
  // The Foundations letters wait: no letter, and so no Dispatch nudge, until
  // the introduction is over, including for someone who subscribes out of it.
  const fo = code('lib/foundations.js');
  if (!/if \(!start && \(\(await introRunning\(\)\) \|\| \(await AsyncStorage\.getItem\('has_onboarded'\)\) !== 'true'\)\) \{\s*return \{[^}]*unlockedCount: 0/.test(fo)) fail.push('lib/foundations.js: the Foundations letters start during the introduction, a letter a day on top of the part a day');
  if (!/if \(status\.isActive\) await endIntro\(\)/.test(ent)) fail.push('lib/useEntitlement.js: subscribing does not end the introduction, so the letters would wait forever');
  if (!/state\.held\s*\?\s*'These begin with the full practice/.test(code('app/foundations-list.jsx'))) fail.push('app/foundations-list.jsx: during the introduction the letters page still says one unlocks each day of the first week');
  if (/in your first week/.test(read('public/dispatches.json'))) fail.push('public/dispatches.json: the welcome notice promises letters in the first week, which is not true during the introduction');
  // The paywall, reached out of or after the introduction, says first that
  // the 7 free days are still to come; and its price line follows the plan chosen.
  const pw = code('app/paywall.jsx');
  if (!/introContext && selectedPackage !== 'lifetime' \? 'Your next 7 days\\nare free'/.test(pw) || !/skippingIntro = params\?\.from === 'intro'/.test(pw)) fail.push('app/paywall.jsx: someone leaving or finishing the introduction is not told up front that the 7-day trial is still theirs');
  if (!/router\.push\('\/paywall\?from=intro'\)/.test(home)) fail.push('app/index.jsx: the introduction\'s way out does not tell the paywall where the person came from');
  if (!/priceLine\(selectedPackage,/.test(pw) || /\{annualPrice \? `7 days free, then \$\{annualPrice\}\/year\.`/.test(pw)) fail.push('app/paywall.jsx: the line under the headline names the yearly price whichever plan is selected');
  // The free day is what the introduction ends in. Declining the paywall
  // mid-introduction must not spend it, or say that it will.
  if (!/const intro = await AsyncStorage\.getItem\('intro'\);\s*if \(intro && JSON\.parse\(intro\)\.ended !== true\) return false;/.test((ent.split('export async function startFreeDay')[1] || '').split('\n}')[0])) fail.push('lib/useEntitlement.js: the free day can be spent while the introduction is still running, so the full day promised at its end is already gone');
  if (!/introDay != null \? 'Not yet\. Back to the introduction'\s*: freeDay === 'available'/.test(pw)) fail.push('app/paywall.jsx: during the introduction the decline button offers a free day that is not being given');
  // The header on the reading, journal and Compass screens shows, and leads
  // to, only the parts that are open that day.
  const ph = code('components/PracticeHeader.jsx');
  if (!/const open = introDay != null \? openOn\(introDay\) : null;/.test(ph) || !/open \? STEPS\.filter\(st => open\.includes\(st\.key\) \|\| st\.key === current\) : STEPS/.test(ph)) fail.push('components/PracticeHeader.jsx: during the introduction the step header shows all four steps and its arrows lead to parts that are not open yet');
  const lay = code('app/_layout.jsx');
  if (!/name="emotions"[\s\S]{0,80}href: introDay != null \? null/.test(lay) || !/name="meditate"[\s\S]{0,140}openOn\(introDay\)\.includes\('meditation'\)/.test(lay)) fail.push('app/_layout.jsx: tabs that are not open yet are showing during the introduction');
  return fail;
}

// The guest pass: a member gives a friend a free month (lib/guestPass.js). It
// is an Apple offer code behind one link, so what can go wrong is all in the
// words and the gate: a friend surprised by a charge, a price that is wrong in
// their country, a pass offered by someone who has not paid themselves, a link
// to a page that does not exist, or an event that says who shared with whom.
function guestPass() {
  const fail = [];
  const src = read('lib/guestPass.js');
  if (/^\s*import /m.test(src)) fail.push('lib/guestPass.js: must stay pure (no imports) so this check can run it');
  const { GUEST_PASS_URL, GUEST_PASS, guestPassMessage, canShareGuestPass } =
    evalExports('lib/guestPass.js', ['GUEST_PASS_URL', 'GUEST_PASS', 'guestPassMessage', 'canShareGuestPass']);
  if (GUEST_PASS_URL !== 'https://getmarcus.app/guest') fail.push('lib/guestPass.js: the pass link is not getmarcus.app/guest');
  if (!guestPassMessage().includes(GUEST_PASS_URL)) fail.push('lib/guestPass.js: the share message does not carry the link');
  const copy = [...Object.values(GUEST_PASS), guestPassMessage()];
  for (const c of copy) {
    if (/[$£€]|\d+\.\d\d|\bper (year|month)\b/i.test(c)) fail.push(`lib/guestPass.js: "${c}" names a price. It differs by country; Apple shows the right one`);
    if (/—/.test(c)) fail.push(`lib/guestPass.js: "${c}" has an em dash`);
    if (/30[- ]day/i.test(c)) fail.push(`lib/guestPass.js: "${c}" says 30 days; the offer is one calendar month`);
  }
  if (!/unless they cancel/i.test(GUEST_PASS.terms) || !/yearly plan/i.test(GUEST_PASS.terms)) fail.push('lib/guestPass.js: the terms must say a paid yearly plan follows unless the guest cancels');
  if (!/not subscribed .*before/i.test(GUEST_PASS.terms)) fail.push('lib/guestPass.js: the terms must say the pass is for new subscribers');
  const can = o => canShareGuestPass({ hasAccess: true, isFreeDay: false, isLifetime: false, subscriptionPeriod: 'NORMAL', ...o });
  if (!can({}) || !can({ isLifetime: true, subscriptionPeriod: null })) fail.push('lib/guestPass.js: a paying subscriber or lifetime member cannot share a pass');
  if (can({ subscriptionPeriod: 'TRIAL' }) || can({ isFreeDay: true }) || can({ hasAccess: false }) || can({ subscriptionPeriod: null }) || can({ hasAccess: null })) {
    fail.push('lib/guestPass.js: someone without a paid plan of their own (trial, free day, no access, beta override) is offered a pass to give');
  }
  const screen = read('app/guest-pass.jsx').replace(/\/\/.*$/gm, '');
  const sharer = read('lib/shareGuestPass.js').replace(/\/\/.*$/gm, '');
  for (const [f, src2] of [['app/guest-pass.jsx', screen], ['lib/shareGuestPass.js', sharer]]) {
    for (const m of src2.matchAll(/track\(([^)]*)\)/g)) {
      if (!/^'guest_pass_(viewed|shared)'$/.test(m[1].trim())) fail.push(`${f}: track(${m[1]}) sends more than a count`);
    }
  }
  // Shared from two places; both must go through the one function, so the
  // words and the count cannot drift apart.
  for (const f of ['app/guest-pass.jsx', 'app/index.jsx']) {
    const s2 = read(f);
    if (!/onPress=\{shareGuestPass\}/.test(s2) || /Share\.share\(\{ message: guestPassMessage/.test(s2)) fail.push(`${f}: the pass is not shared through lib/shareGuestPass.js`);
  }
  if (!/unless they cancel/i.test(GUEST_PASS.termsShort) || !/yearly plan/i.test(GUEST_PASS.termsShort) || !/GUEST_PASS\.termsShort/.test(read('app/index.jsx'))) fail.push('Practice shares the pass in one tap, so it must say there that a yearly plan follows unless the guest cancels');
  if (!/canShareGuestPass\(/.test(screen) || !/canShare \? \(/.test(screen) || !/GUEST_PASS\.notYet/.test(screen)) fail.push('app/guest-pass.jsx: the share button is not gated, so anyone who reaches the screen (from a Dispatch) can give a pass');
  if (!/Share\.sharedAction/.test(sharer)) fail.push('app/guest-pass.jsx: a dismissed share sheet would be counted as a share');
  if (!/name="guest-pass"/.test(read('app/_layout.jsx'))) fail.push('app/_layout.jsx: the guest-pass screen is not registered, so it would appear as a tab');
  for (const f of ['app/more.jsx', 'app/index.jsx']) {
    const s = read(f);
    if (!/canShareGuestPass\(/.test(s) || !/canShare && \(/.test(s) || /canShare = true/.test(s)) fail.push(`${f}: the guest pass is not gated by canShareGuestPass`);
  }
  // The member simulation (settings-developer) is how the pass is reviewed
  // without a purchase. It must never count in a shipped build: read only
  // inside the dev/beta block, and removed at launch in production.
  const ent = read('lib/useEntitlement.js');
  const devBlock = (ent.split('if (DEV_OVERRIDES_ENABLED) {')[1] || '').split('const status = await getSubscriptionStatus()')[0];
  if (!/getItem\(DEV_MEMBER_KEY\)/.test(devBlock) || ent.split('getItem(DEV_MEMBER_KEY)').length !== 2) fail.push('lib/useEntitlement.js: the member simulation is read outside the dev/beta block, so a stored flag could grant membership in production');
  if (!/multiRemove\(\[[^\]]*'dev_member_as', 'dev_new_user'\]/.test(read('app/_layout.jsx')) || !/DEV_MEMBER_KEY = 'dev_member_as'/.test(ent)) fail.push('app/_layout.jsx: a production launch does not clear the member simulation flag');
  // The page behind the link.
  const g = require(path.join(ROOT, 'scripts', 'build-guest.js'));
  const pagePath = path.join(ROOT, 'public', 'guest.html');
  if (!fs.existsSync(pagePath)) return fail.concat('public/guest.html is missing; run node scripts/build-guest.js');
  const page = fs.readFileSync(pagePath, 'utf8');
  if (!/^[A-Z0-9]{4,}$/.test(g.GUEST_CODE)) fail.push('scripts/build-guest.js: the guest code is not a plain offer code');
  const want = `https://apps.apple.com/redeem?ctx=offercodes&id=${g.APP_ID}&code=${g.GUEST_CODE}`;
  if (g.APP_ID !== '6789749038' || !page.includes('href="' + want + '"')) fail.push('public/guest.html: the redeem button does not open Apple\'s offer-code sheet for this app and code');
  if (!page.includes(g.TERMS)) fail.push('public/guest.html: the terms on the page are not the ones in build-guest.js; rebuild it');
  if (!/unless you cancel/.test(g.TERMS) || !/yearly plan/.test(g.TERMS) || !/not subscribed to Marcus before/.test(g.TERMS)) fail.push('scripts/build-guest.js: the terms must say a yearly plan follows unless cancelled, and that the pass is for new subscribers');
  if (/[$£€]\s?\d/.test(page.replace(/<script[\s\S]*?<\/script>/g, ''))) fail.push('public/guest.html: names a price; Apple shows the right one per country');
  if (!/<meta name="robots" content="noindex/.test(page)) fail.push('public/guest.html: must be noindex, it is a door for people handed a link');
  if (read('public/sitemap.xml').includes('/guest<')) fail.push('public/sitemap.xml lists /guest, which is noindex');
  if (!fs.existsSync(path.join(ROOT, 'public', 'og', 'guest.png'))) fail.push('public/og/guest.png is missing; run node scripts/build-og.js');
  return fail;
}

// The cancel question is asked of people on their way out, so the ways it can
// go wrong are all unkind: asking someone whose card failed why they left,
// asking a subscriber, asking twice, turning the screen into a plea to stay,
// or sending what they typed somewhere the privacy promise says it never goes.
function cancelSurvey() {
  const fail = [];
  const { cancelState, CANCEL_REASONS } = evalExports('lib/cancelSurvey.js', ['cancelState', 'CANCEL_REASONS']);
  const base = { isActive: true, willRenew: false, periodType: 'TRIAL', expirationDate: '2026-12-01T00:00:00Z', unsubscribeDetectedAt: '2026-11-25T00:00:00Z', billingIssueDetectedAt: null };
  const cases = [
    ['a cancelled trial', base, 'trial'],
    ['a cancelled trial that has since expired', { ...base, isActive: false }, 'trial'],
    ['a cancelled paid subscription', { ...base, periodType: 'NORMAL' }, 'paid'],
    ['no purchase at all', null, null],
    ['a renewing subscriber', { ...base, willRenew: true, unsubscribeDetectedAt: null }, null],
    ['a failed card', { ...base, billingIssueDetectedAt: '2026-11-24T00:00:00Z' }, null],
    ['an expired failed card', { ...base, isActive: false, unsubscribeDetectedAt: null, billingIssueDetectedAt: '2026-11-24T00:00:00Z' }, null],
    ['a lifetime purchase', { ...base, expirationDate: null, unsubscribeDetectedAt: null }, null],
    ['someone who cancelled and resubscribed', { ...base, willRenew: true }, null],
  ];
  for (const [name, ent, want] of cases) {
    const got = cancelState(ent);
    if ((got && got.stage) !== want && !(got === null && want === null)) {
      fail.push(`lib/cancelSurvey.js: ${name} should give ${want === null ? 'no survey' : want}, gave ${got ? got.stage : 'no survey'}`);
    }
  }
  const lib = read('lib/cancelSurvey.js');
  const claim = (lib.split('export async function claimCancelSurvey')[1] || '').split('\nexport ')[0];
  if (!/getItem\(SHOWN_KEY\)\) return null/.test(claim) || !/setItem\(SHOWN_KEY/.test(claim)) {
    fail.push('lib/cancelSurvey.js: claimCancelSurvey no longer marks the question as shown, so it would be asked again');
  }
  // Analytics promises never to carry anything a person wrote.
  const tracked = (lib.match(/track\('cancel_reason',[^)]*\)/) || [''])[0];
  if (!tracked) fail.push('lib/cancelSurvey.js: the reason is no longer counted in analytics');
  if (/note/.test(tracked)) fail.push('lib/cancelSurvey.js: the typed note is being sent to analytics, which promises never to carry what a user wrote');

  const screen = read('app/cancel-survey.jsx');
  if (!/>Skip</.test(screen)) fail.push('app/cancel-survey.jsx: there is no Skip');
  for (const word of ['paywall', 'discount', 'offer', 'resubscribe', 'Are you sure']) {
    if (new RegExp(word, 'i').test(screen.replace(/\/\/.*$/gm, ''))) fail.push(`app/cancel-survey.jsx: mentions "${word}". This screen asks one question and sells nothing`);
  }
  if (!/without your name or email/.test(screen)) fail.push('app/cancel-survey.jsx: the note field no longer says where the answer goes');
  if (!/name="cancel-survey"/.test(read('app/_layout.jsx'))) fail.push('app/_layout.jsx: cancel-survey is not registered, so it would appear as a tab');

  // The report labels answers by id. A reason the report does not know prints
  // as a bare id; a renamed id orphans every answer already recorded.
  const labels = extractLiteral('scripts/cancel-reasons.js', 'LABELS');
  for (const r of CANCEL_REASONS) {
    if (labels[r.id] !== r.label) fail.push(`scripts/cancel-reasons.js: LABELS.${r.id} does not match the app's wording "${r.label}"`);
  }
  for (const id of ['price', 'usage', 'expectation', 'missing', 'trying', 'other']) {
    if (!CANCEL_REASONS.some(r => r.id === id)) fail.push(`lib/cancelSurvey.js: reason id "${id}" is gone; answers already recorded under it would stop matching`);
  }
  return fail;
}

// 1.5.4 made two promises. The first session asks for nothing: no paywall
// between onboarding and the first practice, and a sealed free day that points
// at tomorrow, not at a price. And the usage counts that now ride on the
// decision events are counts: small whole numbers, never anything a person
// wrote, never anything that could identify them.
function firstSession() {
  const fail = [];
  const code = f => read(f).replace(/\/\/.*$/gm, '');
  const ob = code('app/onboarding.jsx');
  const finish = (ob.split('async function handleFinish')[1] || '').split('\n  const steps')[0];
  if (/paywall/.test(finish)) fail.push('app/onboarding.jsx: onboarding ends on the paywall again. The first session asks for nothing');
  // Since the introduction (lib/intro.js) onboarding starts that, not the free
  // day: the free day begins when the introduction ends (the introduction arm).
  if (!/startIntro\(\)/.test(finish)) fail.push('app/onboarding.jsx: onboarding no longer starts the introduction, so a new user would land on locked fields');
  if (!/router\.replace\('\/'\)/.test(finish)) fail.push('app/onboarding.jsx: onboarding no longer ends on Practice');

  const home = code('app/index.jsx');
  const card = (home.split('sealedFreeCard]}')[1] || '').split('</TouchableOpacity>')[0];
  if (!card) fail.push('app/index.jsx: the sealed free-day card is gone');
  if (/paywall|trial|free for|subscribe/i.test(card)) fail.push('app/index.jsx: the sealed free-day card is selling again. It gives a reason to come back; the offer waits for day two');
  if (!/Remind me tomorrow/.test(card)) fail.push('app/index.jsx: the sealed free-day card no longer offers tomorrow\'s reminder');
  if (!/claimDayTwoPaywall\(\)/.test(home)) fail.push('app/index.jsx: the day-two offer is gone, so nobody is ever asked');
  if (!/isFreeDay[\s\S]{0,400}Start your 7-day trial/.test(home)) fail.push('app/index.jsx: the free-day banner is gone, so someone who wants to subscribe on day one cannot find how');

  const usage = code('lib/usage.js');
  const counts = (usage.split('export async function usageCounts')[1] || '').split('\nexport ')[0];
  const ret = (counts.match(/return \{([\s\S]*?)\n    \};/) || [])[1] || '';
  const keys = [...ret.matchAll(/^\s*([a-z_]+):\s*(.*?),?$/gm)].map(m => [m[1], m[2]]);
  // letters_read (Nov 2026): how many Foundations letters were read, to learn
  // whether the people who start a trial or pay are the ones who read them.
  const want = ['days_sealed', 'entries', 'readings', 'meditations', 'letters_read', 'days_since_first_open', 'took_free_day'];
  if (keys.map(k => k[0]).join() !== want.join()) fail.push(`lib/usage.js: usageCounts returns [${keys.map(k => k[0]).join(', ')}], expected [${want.join(', ')}]. Reports read these keys; a new one needs a reason`);
  for (const [k, v] of keys) {
    if (!/cap\(/.test(v) && !/\? 1 : 0$/.test(v)) fail.push(`lib/usage.js: ${k} is not capped, so it could single out one long-time user`);
  }
  if (/\.(text|body|content|note|answer|trigger|reaction|title)\b/.test(counts)) fail.push('lib/usage.js: usageCounts reads what a person wrote. It may count entries, never read them');
  if (/getAppUserID|appUserID|identif/i.test(usage)) fail.push('lib/usage.js: an identifier is travelling with the counts');
  if (!/const CAP = (\d+)/.test(usage) || Number(RegExp.$1) > 50) fail.push('lib/usage.js: the cap on counts is missing or too high to be coarse');

  if (!/trackWithUsage\(selectedPackage === 'lifetime' \? 'lifetime_purchased' : 'trial_started'/.test(code('app/paywall.jsx'))) fail.push('app/paywall.jsx: a trial start no longer carries the usage counts');
  if (!/track\('cancel_reason',[^\n]*usageCounts\(\)/.test(code('lib/cancelSurvey.js'))) fail.push('lib/cancelSurvey.js: the cancel answer no longer carries the usage counts');
  for (const ev of ['trial_converted', 'renewal_off']) {
    if (!new RegExp(`trackWithUsage\\('${ev}'`).test(usage)) fail.push(`lib/usage.js: ${ev} is no longer reported`);
  }
  if (!/noteSubscriptionMoments\(\)/.test(home)) fail.push('app/index.jsx: nothing calls noteSubscriptionMoments, so conversions and cancellations go uncounted');
  if (!/noteMeditation\(\)/.test(code('lib/meditationPlayer.js'))) fail.push('lib/meditationPlayer.js: meditations are no longer counted');
  if (!/noteFirstOpen\(\)/.test(code('app/_layout.jsx'))) fail.push('app/_layout.jsx: the first open is no longer remembered');
  const letters = code('app/foundations.jsx');
  const lr = (letters.match(/track\('letter_read', \{([^}]*)\}/) || [])[1] || '';
  if (!/letter: letterNum/.test(lr) || !/which: 'letter-' \+ letterNum/.test(lr) || !/first: r\.first \? 1 : 0/.test(lr) || !/read: r\.read/.test(lr) || !/day: Math\.min\(30,/.test(lr)) fail.push('app/foundations.jsx: letter_read no longer says which letter, whether it was a first reading, how many are read, or the day (capped)');
  if (!/if \(r\.finished\) track\('foundations_finished'/.test(letters)) fail.push('app/foundations.jsx: finishing the Foundations series is no longer counted');
  if (!/finished: first && read\.length >= FOUNDATIONS_LETTERS\.length/.test(code('lib/foundations.js'))) fail.push('lib/foundations.js: the series would be counted as finished on a re-read, or never');
  return fail;
}

// The morning journal may hand a person their own earlier answer to keep. It
// must never answer for them. The ways this goes wrong are all quiet: an
// evening prompt carrying yesterday's examination into today, a sentence
// starter saved as if it were an answer, today's entry offered back as "last
// time", a kept answer passing in the archive as freshly written, or the
// short form becoming the default.
function carryForward() {
  const fail = [];
  const cf = evalExports('lib/carryForward.js', ['isBlank', 'writtenAnswers', 'earlierAnswers', 'EARLIER_MAX', 'weekRepeats', 'lastAnswers', 'priorEntries', 'keptKeys', 'stillKept', 'whenLead', 'withStarter', 'STARTERS_UNTIL']);
  const { morningPrompts, eveningPrompts } = evalExports('constants/journalPrompts.js', ['morningPrompts', 'eveningPrompts']);
  const lib = read('lib/carryForward.js');
  if (/^\s*import /m.test(lib) || /AsyncStorage|track\(/.test(lib)) fail.push('lib/carryForward.js: must stay pure (no imports, storage or analytics) so this check can run it');

  for (const p of eveningPrompts) {
    if (p.carry) fail.push(`constants/journalPrompts.js: evening prompt "${p.num}" carries. An evening answer examines one day and is false on the next`);
  }
  if (morningPrompts.filter(p => p.short).length !== 1 || !morningPrompts[0].short) fail.push('constants/journalPrompts.js: the morning short form is exactly one prompt, I · Discern');
  const eveShort = eveningPrompts.filter(p => p.short);
  if (eveShort.length !== 1 || eveShort[0].order !== 0) fail.push('constants/journalPrompts.js: the evening short form is exactly one prompt, the first one shown (I · Examine), so the full journal continues in order from it');
  for (const p of [...morningPrompts, ...eveningPrompts]) {
    for (const st of p.starters || []) {
      if (/[.!?]\s*$/.test(st)) fail.push(`constants/journalPrompts.js: starter "${st}" under ${p.num} ends like a finished sentence. A starter opens an answer; it is never one`);
      if (st.trim().split(/\s+/).length > 6) fail.push(`constants/journalPrompts.js: starter "${st}" under ${p.num} is long enough to be an answer`);
      if (/—/.test(st)) fail.push(`constants/journalPrompts.js: starter "${st}" has an em dash`);
      if (!cf.isBlank(st, p.starters)) fail.push(`lib/carryForward.js: the starter "${st}" alone counts as an answer`);
    }
    if ((p.starters || []).length && !cf.isBlank(p.starters.join('\n'), p.starters)) fail.push(`lib/carryForward.js: ${p.num} with every starter tapped and nothing written counts as an answer`);
  }

  const prompts = morningPrompts.map((p, i) => ({ ...p, answerKey: i }));
  const now = new Date(2026, 10, 28, 8, 0);
  const at = (daysAgo, h = 7) => new Date(2026, 10, 28 - daysAgo, h, 0).toISOString();
  const journals = [
    { id: 'today', type: 'morning', date: at(0), answers: { 0: 'today, already saved' } },
    { id: 'y', type: 'morning', date: at(1), answers: { 0: 'My effort. Not the outcome.', 2: 'I keep postponing ' } },
    { id: 'eve', type: 'evening', date: at(1, 21), answers: { 0: 'evening words', 1: 'evening words' } },
    { id: 'old', type: 'morning', date: at(9), answers: { 0: 'older', 1: 'My brother. Patience.', 2: 'The tax return.' } },
  ];
  const last = cf.lastAnswers(journals, 'morning', prompts, now);
  if (last[0]?.text !== 'My effort. Not the outcome.') fail.push(`lib/carryForward.js: the last Discern answer should be yesterday's, got "${last[0]?.text}" (today's own entry must never be offered back)`);
  if (last[1]?.text !== 'My brother. Patience.') fail.push('lib/carryForward.js: a prompt skipped yesterday should fall back to the most recent day it was answered');
  if (last[2]?.text !== 'The tax return.') fail.push('lib/carryForward.js: a starter-only answer was offered back as something the person wrote');
  if (last[3] || last[4]) fail.push('lib/carryForward.js: an answer was offered for a prompt never answered');
  if (JSON.stringify(last).includes('evening words')) fail.push('lib/carryForward.js: an evening answer was offered in the morning journal');
  if (Object.keys(cf.lastAnswers(journals, 'evening', eveningPrompts.map((p, i) => ({ ...p, answerKey: i })), now)).length) fail.push('lib/carryForward.js: the evening journal is offering earlier answers');
  // Swiping back: every distinct earlier answer once, newest first, never today's.
  const week = [
    { id: 't', type: 'morning', date: at(0), answers: { 0: 'today' } },
    { id: 'a', type: 'morning', date: at(1), answers: { 0: 'My effort.' } },
    { id: 'b', type: 'morning', date: at(2), answers: { 0: 'my  effort. ' } },
    { id: 'c', type: 'morning', date: at(3), answers: { 0: 'The talk with Sam.' } },
    { id: 'd', type: 'morning', date: at(20), answers: { 0: 'Only my judgments.', 1: 'Today I will meet ' } },
    ...Array.from({ length: 20 }, (_, i) => ({ id: 'x' + i, type: 'morning', date: at(30 + i), answers: { 0: 'old ' + i } })),
  ];
  const back = cf.earlierAnswers(week, 'morning', prompts, now);
  const texts = (back[0] || []).map(e => e.text);
  if (texts.slice(0, 3).join('|') !== 'My effort.|The talk with Sam.|Only my judgments.') fail.push(`lib/carryForward.js: earlier answers should be distinct and newest first, got [${texts.slice(0, 4).join(' | ')}]`);
  if (texts.includes('today')) fail.push('lib/carryForward.js: today\'s own entry is among the earlier answers');
  if (back[0] && back[0][0].date !== at(1)) fail.push('lib/carryForward.js: a repeated answer should carry the most recent day it was written');
  if (texts.length !== cf.EARLIER_MAX || !(cf.EARLIER_MAX >= 5 && cf.EARLIER_MAX <= 20)) fail.push(`lib/carryForward.js: earlier answers should stop at EARLIER_MAX, a small number; got ${texts.length}`);
  if (back[1]) fail.push('lib/carryForward.js: a starter-only field appears among the earlier answers');
  if (!cf.keptKeys({ 0: 'only my judgments.'.replace('o', 'O') }, back)[0] || cf.keptKeys({ 0: 'Something new.' }, back)[0]) fail.push('lib/carryForward.js: an older answer chosen by swiping back should be marked kept, and a new one should not');
  // The weekly review shows an answer kept all week once, where it first appears.
  const wk = cf.weekRepeats([
    { id: 'w3', type: 'morning', date: at(1), answers: { 0: 'My effort.', 1: 'New today.' } },
    { id: 'w1', type: 'morning', date: at(3), answers: { 0: 'My effort.' } },
    { id: 'w2', type: 'morning', date: at(2), answers: { 0: ' my  effort. ', 2: 'My effort.' } },
    { id: 'e2', type: 'evening', date: at(2, 21), answers: { 0: 'My effort.' } },
  ]);
  if (wk.w1.count !== 0 || !wk.w2.repeated[0] || wk.w2.repeated[2] || !wk.w3.repeated[0] || wk.w3.repeated[1] || wk.w3.count !== 1) fail.push('lib/carryForward.js: weekRepeats should mark an answer repeated only after its first appearance, per question');
  if (wk.e2.count !== 0) fail.push('lib/carryForward.js: weekRepeats treated an evening answer as a repeat of a morning one');
  const weekView = read('components/WeekInYourWords.jsx');
  if (!/weekRepeats\(entries\)/.test(weekView) || !/\.filter\(\(\{ key \}\) => !repeats\[entry\.id \|\| entry\.date\]\?\.repeated\[key\]\)/.test(weekView)) fail.push('components/WeekInYourWords.jsx: a kept answer is shown again on every day it was kept');
  if (!/kept from earlier in the week/.test(weekView)) fail.push('components/WeekInYourWords.jsx: an entry no longer says it held answers over, so those days look emptier than they were');
  if (cf.priorEntries(journals, 'morning', now) !== 2) fail.push('lib/carryForward.js: priorEntries should count earlier entries of the same type and not today\'s');

  const kept = cf.keptKeys({ 0: '  My effort.  Not the outcome. ', 1: 'My brother. Patience, and the truth.' }, last);
  if (!kept[0] || kept[1]) fail.push('lib/carryForward.js: keptKeys should mark an answer kept word for word, and only that');
  const after = cf.stillKept({ 0: true, 1: true }, { 0: 'a', 1: 'b' }, { 0: 'a', 1: 'b, changed' });
  if (!after[0] || after[1]) fail.push('lib/carryForward.js: an answer edited in the archive is still marked as kept');
  const w = cf.writtenAnswers({ 0: 'In my control today: ', 1: 'Today I will meet my brother', 2: '   ' }, prompts);
  if (Object.keys(w).join() !== '1') fail.push(`lib/carryForward.js: writtenAnswers kept [${Object.keys(w)}]; only the answer with words of the person's own should be saved`);
  if (cf.whenLead(at(1, 23), now) !== 'Yesterday you wrote' || cf.whenLead(at(3), now) !== 'On Wednesday you wrote' || cf.whenLead(at(25), now) !== 'On November 3 you wrote') fail.push('lib/carryForward.js: whenLead names the wrong day');
  if (cf.withStarter('', 'A: ') !== 'A: ' || cf.withStarter('A: mine\n', 'B: ') !== 'A: mine\nB: ') fail.push('lib/carryForward.js: withStarter should start a field or add a new line');
  if (!(cf.STARTERS_UNTIL >= 1 && cf.STARTERS_UNTIL <= 5)) fail.push('lib/carryForward.js: starters are for the first few entries only');

  const screen = read('app/journal.jsx').replace(/\/\/.*$/gm, '');
  if (!/answers: written,/.test(screen)) fail.push('app/journal.jsx: the entry is saved without dropping starter-only fields');
  if (!/entry\.kept = kept/.test(screen)) fail.push('app/journal.jsx: a kept answer is no longer marked on the entry, so the archive cannot tell it from one written that day');
  if (!/const canSave = answeredCount > 0/.test(screen) || !/answeredCount = Object\.keys\(written\)/.test(screen)) fail.push('app/journal.jsx: an entry with nothing written can be completed');
  if (!/useState\(false\);\s*\n[\s\S]{0,200}const \[last, setLast\]/.test(screen) || !/const \[shortForm, setShortForm\] = useState\(false\)/.test(screen)) fail.push('app/journal.jsx: the short form must start off; it is chosen, never the default');
  const begin = (screen.match(/onPress=\{\(\) => \{ haptics\.tap\(\); setShortForm\((\w+)\); setOpenPrompt\(0\); \}\}\s*>\s*<Text style=\{\[s\.editBtnText/) || [])[1];
  // `introShort` is false for everyone outside the new-user introduction (the introduction arm holds its definition).
  if (begin !== 'false' && begin !== 'introShort') fail.push('app/journal.jsx: the main Begin button no longer opens the full journal');
  const offer = (screen.split('{offer && (')[1] || '').split('{starters.length')[0];
  const strip = read('components/EarlierAnswers.jsx').replace(/\/\/.*$/gm, '');
  if (!/options=\{options\}/.test(offer) || !/\[prompt\.answerKey\]: chosen\.text/.test(offer) || !/const options = last\[prompt\.answerKey\]/.test(screen) || !/const earlier = options\[at\]/.test(screen)) fail.push('app/journal.jsx: "Still true today" no longer fills the field with the person\'s own earlier answer');
  if (!/const shown = options\[at\]/.test(strip) || !/\{shown\.text\}/.test(strip) || !/onKeep\(shown\)/.test(strip)) fail.push('components/EarlierAnswers.jsx: the answer kept is no longer the answer showing');
  if (/numberOfLines|slice\(0,|substring|ScrollView|height:/.test(strip)) fail.push('components/EarlierAnswers.jsx: an earlier answer is being cut off or boxed to a fixed height. It shows in full, at its own height');
  const saved = (screen.match(/track\('journal_saved',[^\n]*/) || [''])[0];
  if (/written|answers|\.text|earlier/.test(saved.replace('Object.keys(kept).length', ''))) fail.push('app/journal.jsx: journal_saved is sending something a person wrote. It may carry counts only');
  if (!/entry\.kept\?\.\[idx\]/.test(read('app/journal-history.jsx'))) fail.push('app/journal-history.jsx: the archive no longer shows which answers were kept');
  if (!/stillKept\(/.test(read('components/JournalEntryEditor.jsx'))) fail.push('components/JournalEntryEditor.jsx: editing an entry no longer clears the kept mark from a changed answer');
  return fail;
}

// The app shows each translated passage in plain modern English written for
// it (`plain`), beside the named translation it was rendered from. That is
// only honest while a few things hold: the rendering belongs to a real,
// checked passage; a line written in English is never reworded; the wording
// is not lifted from a modern copyrighted translation; and the same passage
// reads the same on every screen.
function plainRenderings() {
  const fail = [];
  const { morningQuotes, mementoMoriQuotes, appQuote, getQuoteForDate } = evalExports('constants/quotes.js', ['morningQuotes', 'mementoMoriQuotes', 'appQuote', 'getQuoteForDate']);
  const { STOIC_QUOTES } = evalExports('constants/stoicQuotes.js', ['STOIC_QUOTES']);
  const rows = [
    ...[...morningQuotes, ...mementoMoriQuotes].map(q => ({ where: 'constants/quotes.js', text: q.text, plain: q.plain, author: q.author, translator: q.translator, alts: [] })),
    ...STOIC_QUOTES.map(q => ({ where: 'constants/stoicQuotes.js', text: q.quote, plain: q.plain, author: q.author, translator: q.translator, alts: q.alts || [] })),
  ];
  // Wrote in English, or reach us only in a modern translation still in
  // copyright: quoted as published, never reworded.
  const AS_WRITTEN = ['The Serenity Prayer', 'Ian Maclaren', 'Voltaire', 'Will Durant', 'Winston Churchill', 'Ralph Waldo Emerson', 'Henry David Thoreau', 'Viktor Frankl', 'Pierre Hadot', 'Iris Murdoch', 'James Stockdale', 'Simone Weil', 'Hannah Arendt', 'Maya Angelou', 'Friedrich Nietzsche'];
  const MODERN = ['Gregory Hays', 'Robert Dobbin', 'Stephen Mitchell', 'Gia-fu Feng & Jane English', 'D. C. Lau', 'Narada Thera', 'A. C. Bhaktivedanta Swami Prabhupada', 'Robin Hard', 'Robin Campbell', 'Martin Hammond', 'Robin Waterfield'];
  const words = t => String(t).toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  const squash = t => words(t).join(' ');
  const overlap = (a, b) => { const A = new Set(words(a)), B = new Set(words(b)); let n = 0; for (const w of A) if (B.has(w)) n++; return n / Math.max(1, Math.min(A.size, B.size)); };
  const byPassage = new Map();
  let count = 0;
  for (const r of rows) {
    if (r.plain == null) continue;
    count++;
    const label = `${r.where}: "${String(r.plain).slice(0, 50)}…"`;
    if (typeof r.plain !== 'string' || !r.plain.trim()) { fail.push(`${label} is empty`); continue; }
    if (!r.text || !String(r.text).trim()) fail.push(`${label} has no source translation beside it`);
    if (AS_WRITTEN.includes(r.author)) fail.push(`${label} rewords ${r.author}, who is quoted as written`);
    if (MODERN.includes(r.translator)) fail.push(`${label} sits on a modern copyrighted translation (${r.translator}); render from a public-domain text or leave it`);
    if (squash(r.plain) === squash(r.text)) fail.push(`${label} is the same as its source; drop the plain field`);
    if (/\b(thou|thee|thy|thine|hath|doth|ye|unto|whence|wherefore|nought|anon|loth)\b/i.test(r.plain)) fail.push(`${label} still has archaic wording`);
    if (/—|--/.test(r.plain)) fail.push(`${label} has an em dash`);
    const ratio = words(r.plain).length / Math.max(1, words(r.text).length);
    if (words(r.text).length >= 12 && (ratio < 0.55 || ratio > 1.6)) fail.push(`${label} is ${ratio.toFixed(2)}x the length of its source; a clause was probably dropped or added`);
    for (const alt of r.alts) {
      if (MODERN.includes(alt.translator) && words(alt.text).length >= 8 && overlap(r.plain, alt.text) > 0.85 && squash(r.plain).length > 40) fail.push(`${label} is nearly ${alt.translator}'s wording, which is in copyright`);
    }
    const key = squash(r.text);
    if (byPassage.has(key) && byPassage.get(key) !== r.plain) fail.push(`${label} differs from the rendering of the same passage elsewhere`);
    byPassage.set(key, r.plain);
  }
  // Marcus Aurelius is where a modern translation is easiest to echo without
  // meaning to: Hays is the wording most people carry in their heads. Eight
  // renderings were found too close to his on first review (Nov 2026). Where
  // the comparison text is on disk (scripts/.corpus is not committed), no
  // rendering of Marcus may share a run of six words with it.
  const haysPath = path.join(ROOT, 'scripts', '.corpus', 'hays-vreeman.txt');
  if (fs.existsSync(haysPath)) {
    const run = t => String(t).toLowerCase().replace(/[’']/g, '').replace(/[^a-z]+/g, ' ').trim().split(' ');
    const hays = ' ' + run(fs.readFileSync(haysPath, 'utf8')).join(' ') + ' ';
    for (const r of rows) {
      if (!r.plain || r.author !== 'Marcus Aurelius') continue;
      const ws = run(r.plain);
      for (let i = 0; i + 6 <= ws.length; i++) {
        const g = ws.slice(i, i + 6).join(' ');
        if (hays.includes(' ' + g + ' ')) { fail.push(`${r.where}: "${r.plain.slice(0, 50)}…" shares "${g}" with the Hays translation, which is in copyright`); break; }
      }
    }
  }
  if (count < 150) fail.push(`only ${count} entries carry a plain rendering; the app would be showing the old translations again`);

  const sample = morningQuotes.find(q => q.plain);
  const shown = appQuote(sample);
  if (shown.text !== sample.plain || shown.sourceText !== sample.text || appQuote(shown) !== shown || appQuote(sample) !== shown) fail.push('constants/quotes.js: appQuote should give the plain rendering, keep the source beside it, and return the same object each time');
  if (sample.text === sample.plain) fail.push('constants/quotes.js: appQuote changed the entry it was given; the checked translation must stay intact');
  const plainPool = [sample];
  if (getQuoteForDate(plainPool, new Date(2026, 0, 1)).text !== sample.plain) fail.push('constants/quotes.js: the daily quote is not shown in its plain rendering');
  const reading = read('app/read.jsx').replace(/\/\/.*$/gm, '');
  if (!/const shownQuote = q => q\.plain \|\| q\.quote/.test(reading) || (reading.match(/result\.quote = shownQuote\(/g) || []).length !== 2 || /result\.quote = canonical2?\.quote/.test(reading)) fail.push('app/read.jsx: the daily reading no longer shows the plain rendering of the passage it chose');
  if (!/quote: "\$\{shownQuote\(c\)\}"/.test(reading)) fail.push('app/read.jsx: the reflection is being written about one wording while the screen shows another');
  if (!/q\.plain \? \[\[normaliseQuote\(q\.plain\), q\.id\]\]/.test(reading)) fail.push('app/read.jsx: a reading saved in its plain wording can no longer be traced to its passage, so it could be served twice');
  if (!/sourceQuotes\.map\(appQuote\)/.test(read('lib/widget.js'))) fail.push('lib/widget.js: the widget would show a different wording from the app');
  // While the app shows wording of its own, three places have to say so: the
  // About page, the in-app help, and the checkers, which must recognise a line
  // shared from the app and name it as the app's rendering, never a translator's.
  if (!/own wording is labelled as ours/.test(read('scripts/build-about.js')) || !/labelled as ours/.test(read('public/about.html'))) fail.push('the About page no longer says the app shows passages in its own rendering');
  if (/quotations keep the wording their translator used/.test(read('public/about.html'))) fail.push('public/about.html: still says every quotation keeps its translator\'s wording, which the app no longer does');
  if (!/These renderings are ours\. They are not the words of any published translator/.test(read('app/howto.jsx'))) fail.push('app/howto.jsx: the help screen no longer says the wording is the app\'s own');
  const aw = require(path.join(ROOT, 'scripts', 'app-wordings.js'));
  const pool = aw.poolPassages();
  if (pool.length < 50 || !pool.some(p => p.plain)) fail.push('scripts/app-wordings.js: the daily-quote pool is missing from the checkers, so a quote shared from the app would come back "not in our library"');
  const checker = read('public/check-a-stoic-quote.html');
  const anyPlain = STOIC_QUOTES.find(q => q.plain), anyPool = pool.find(p => p.plain);
  for (const [what, text] of [['a corpus passage', anyPlain.plain], ['a daily-pool passage', anyPool.plain]]) {
    if (!checker.includes(JSON.stringify(text).slice(1, -1))) fail.push(`public/check-a-stoic-quote.html: does not know the app's rendering of ${what}; rebuild with node scripts/build-quote-checker.js`);
  }
  if (!/in the Marcus app&rsquo;s wording/.test(checker) || !/They are ours, not a published translation/.test(checker)) fail.push('public/check-a-stoic-quote.html: a match on the app\'s rendering is not labelled as the app\'s');
  const mcpData = read('api/_data/quotes.js');
  if (!mcpData.includes('"app": true') || !/"extra": \[/.test(mcpData)) fail.push('api/_data/quotes.js: the connector does not know the app\'s renderings; rebuild with node scripts/build-mcp-data.js');
  if (!/a\.app \? \{ published:/.test(read('api/_lib/match.js')) || !/if \(q\.published\)/.test(read('api/mcp.js')) || !/not a published translation/.test(read('api/mcp.js'))) fail.push('api/mcp.js: a match on the app\'s rendering is answered as if it were a translator\'s words');
  for (const [file, src] of [['app/index.jsx', read('app/index.jsx')], ['app/read.jsx', read('app/read.jsx')]]) {
    if (/trans(lated|\.)? by|translator/i.test(src.replace(/\/\/.*$/gm, ''))) fail.push(`${file}: credits a translator beside a quote. The plain renderings are ours and must not be credited to anyone else`);
  }
  return fail;
}

// A trial gets three notices of its own. They are only worth having if they
// are quiet and true: none on a day the person already came back, none for
// someone who cancelled, none that sells, none naming a letter that is not
// there. And the offer screen may promise a reminder only when one can arrive.
function trialWeek() {
  const fail = [];
  const { trialWeekPlan, TRIAL_WEEK_IDS, TRIAL_DAYS } = evalExports('lib/trialWeek.js', ['trialWeekPlan', 'TRIAL_WEEK_IDS', 'TRIAL_DAYS']);
  if (/^\s*import /m.test(read('lib/trialWeek.js'))) fail.push('lib/trialWeek.js: must stay pure (no imports) so this check can run it');
  const start = new Date(2026, 11, 1, 14, 30);                       // trial begins Dec 1, 2:30pm
  const end = new Date(start.getTime() + TRIAL_DAYS * 864e5).toISOString();
  const list = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'].map((num, i) => ({ num, title: 'Letter title ' + (i + 1) }));
  const plan = (now, extra = {}) => trialWeekPlan({ expirationDate: end, willRenew: true, now, letters: { daysSinceStart: 0, read: [1], list }, ...extra });
  const d = p => p.map(n => `${n.id}@${n.date.getMonth() + 1}/${n.date.getDate()} ${n.date.getHours()}h`).join(', ');

  const day1 = plan(start);
  if (d(day1) !== 'trial-day-2@12/2 9h, trial-day-3@12/3 9h, trial-day-4@12/4 9h') fail.push(`lib/trialWeek.js: on day one the week should be planned for the next three mornings, got [${d(day1)}]`);
  if (!/Letter II, Letter title 2, is ready/.test(day1[0]?.body || '')) fail.push('lib/trialWeek.js: day two should name the Foundations letter that unlocks that morning');
  if (/Letter/.test(plan(start, { letters: { daysSinceStart: 0, read: [1, 2], list } })[0]?.body || '')) fail.push('lib/trialWeek.js: day two names a letter that has already been read');
  if (/Letter/.test(plan(start, { letters: { daysSinceStart: 20, read: [], list } })[0]?.body || '')) fail.push('lib/trialWeek.js: day two names a letter when the series has no letter left to unlock');
  if (/Letter/.test(plan(start, { letters: null })[0]?.body || '') || plan(start, { letters: null }).length !== 3) fail.push('lib/trialWeek.js: without Foundations state the week should still be planned, with no letter named');
  const day3 = plan(new Date(2026, 11, 3, 7, 0));
  if (d(day3) !== 'trial-day-4@12/4 9h') fail.push(`lib/trialWeek.js: opening the app on day three should leave only later days, never today's or a past one; got [${d(day3)}]`);
  if (plan(start, { willRenew: false }).length) fail.push('lib/trialWeek.js: someone who turned renewal off is still being sent trial notices');
  // A guest pass is a month. The week's notices must not fire on it, at its
  // start or in its last week (where counting back from the end would say "day two").
  const monthEnd = new Date(start.getTime() + 31 * 864e5).toISOString();
  const month = now => trialWeekPlan({ expirationDate: monthEnd, startDate: start.toISOString(), willRenew: true, now, letters: null });
  if (month(start).length || month(new Date(start.getTime() + 25 * 864e5)).length) fail.push('lib/trialWeek.js: a month-long free period (the guest pass) is being sent the trial week\'s notices');
  if (trialWeekPlan({ expirationDate: monthEnd, willRenew: true, now: start, letters: null }).length) fail.push('lib/trialWeek.js: a free period with more than a week left is being sent the trial week\'s notices');
  if (plan(start, { startDate: start.toISOString() }).length !== 3) fail.push('lib/trialWeek.js: a real week-long trial lost its notices once a start date was passed');
  if (!/startDate: status\.startDate/.test(read('lib/useEntitlement.js')) || !/startDate: entitlement\?\.latestPurchaseDate/.test(read('store/purchases.js'))) fail.push('the trial week is not told when the free period began, so it cannot tell a week from a guest pass month');
  if (plan(new Date(2026, 11, 9)).length || trialWeekPlan({ expirationDate: null }).length || trialWeekPlan({ expirationDate: 'nonsense' }).length) fail.push('lib/trialWeek.js: notices are planned with no trial, a bad date, or after the trial ended');
  for (const n of [...day1, ...plan(start, { letters: null })]) {
    if (/\$|price|subscri|renew|charge|stay|offer|discount|don.t (lose|miss)|last chance/i.test(n.title + ' ' + n.body)) fail.push(`lib/trialWeek.js: "${n.title}: ${n.body}" sells or pleads. These notices point at the practice and nothing else`);
    if (/—/.test(n.title + n.body)) fail.push(`lib/trialWeek.js: "${n.body}" has an em dash`);
    if (!TRIAL_WEEK_IDS.includes(n.id)) fail.push(`lib/trialWeek.js: notice id ${n.id} is not in TRIAL_WEEK_IDS, so it could never be cancelled`);
  }

  const notif = read('notifications.js').replace(/\/\/.*$/gm, '');
  const week = (notif.split('export async function scheduleTrialWeek')[1] || '').split('\nexport ')[0];
  if (!/TRIAL_WEEK_IDS\.map\(id => Notifications\.cancelScheduledNotificationAsync\(id\)/.test(week)) fail.push('notifications.js: the trial week is not cleared before it is re-planned, so a notice could fire on a day the person already returned, or after the trial');
  if (week.indexOf('cancelScheduledNotificationAsync') > week.indexOf('if (!trial')) fail.push('notifications.js: with no trial the week\'s notices are left scheduled');
  const ending = (notif.split('export async function scheduleTrialEndingNotice')[1] || '').split('\nexport ')[0];
  if (!/if \(willRenew === false\)[\s\S]{0,160}cancelScheduledNotificationAsync\(TRIAL_NOTICE_ID\)/.test(ending)) fail.push('notifications.js: the trial-ending notice still goes to people who already cancelled, telling them to do nothing to keep it');
  const ent = read('lib/useEntitlement.js').replace(/\/\/.*$/gm, '');
  if (!/scheduleTrialEndingNotice\(days, status\.willRenew\)/.test(ent) || !/scheduleTrialWeek\(\{ expirationDate: status\.expirationDate, startDate: status\.startDate, willRenew: status\.willRenew \}\)/.test(ent) || !/scheduleTrialWeek\(null\)/.test(ent)) fail.push('lib/useEntitlement.js: the trial week is not planned during a trial and cleared outside one');
  const pay = read('app/paywall.jsx').replace(/\/\/.*$/gm, '');
  if (!/: canRemind\s*\? 'No charge until day 7\. We will remind you two days before\. Cancel anytime\.'/.test(pay)) fail.push('app/paywall.jsx: the reminder is promised without checking that notifications are allowed (or is no longer promised at all)');
  if (!/setCanRemind\(!!ok\)/.test(pay) || !/notificationsGranted\(\)\.then\(setCanRemind\)/.test(pay)) fail.push('app/paywall.jsx: canRemind no longer reflects whether iOS will deliver the notice');
  return fail;
}

// Articles may link to Bookshop.org as an affiliate. Every such link has to be
// marked sponsored, carry the real affiliate id, point at a 13-digit ISBN, and
// the page has to say it earns from them BEFORE the first such link (FTC).
function articleAffiliateLinks() {
  const failures = [];
  const fs = require('fs'), path = require('path');
  const lib = fs.readFileSync(path.join(__dirname, '..', 'constants', 'library.js'), 'utf8');
  const aid = (lib.match(/BOOKSHOP_AFFILIATE_ID\s*=\s*'(\d+)'/) || [])[1];
  if (!aid) return ['constants/library.js has no Bookshop affiliate id'];
  const dir = path.join(__dirname, '..', 'content', 'articles');
  let pagesWithLinks = 0;
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.md'))) {
    const slug = (fs.readFileSync(path.join(dir, f), 'utf8').match(/^slug:\s*(\S+)/m) || [])[1];
    const file = path.join(__dirname, '..', 'public', slug + '.html');
    if (!slug || !fs.existsSync(file)) continue;
    const html = fs.readFileSync(file, 'utf8');
    if (/href="bookshop:/.test(html)) failures.push(`${slug}: a bookshop: link was not resolved`);
    const links = html.match(/<a [^>]*bookshop\.org[^>]*>/g) || [];
    if (!links.length) continue;
    pagesWithLinks++;
    for (const a of links) {
      if (!/rel="[^"]*sponsored[^"]*"/.test(a)) failures.push(`${slug}: a Bookshop link is not rel="sponsored"`);
      if (!new RegExp('keywords=\\d{13}&amp;aid=' + aid + '"').test(a)) failures.push(`${slug}: a Bookshop link lacks a 13-digit ISBN or the affiliate id: ${a.slice(0, 90)}`);
    }
    const said = html.search(/affiliate links\. Marcus earns a commission/);
    if (said < 0) failures.push(`${slug}: links to Bookshop but never says it earns from them`);
    else {
      // Position of the second link (the first may sit in the sentence the
      // disclosure follows). Identical tags repeat, so walk the matches.
      const re = /<a [^>]*bookshop\.org[^>]*>/g; re.exec(html);
      const second = re.exec(html);
      if (second && said > second.index) failures.push(`${slug}: the affiliate disclosure comes after the second Bookshop link`);
    }
  }
  if (!pagesWithLinks) failures.push('no article carries a Bookshop link; the translation guide should');
  return failures;
}

const CHECKS = [
  ['copy counts agree with the data', copyCounts],
  ['the misattribution count matches the list', misattributionCount],
  ['the paused newsletter leaves no trace on the site', newsletterPaused],
  ['the newsletter can fail without going quiet', newsletterFallback],
  ['the newsletter reserve bank is clean and rationed', reserveBank],
  ['no duplicate quotes across surfaces', quoteDuplicates],
  ['stoic bookIds resolve to real books', stoicBooks],
  ['no duplicate passages in the daily pool', poolDuplicates],
  ['no duplicate passages in the reading corpus', corpusDuplicates],
  ['the themed quote pages are sourced and distinct', themePages],
  ['the quote checker returns the right verdict', quoteChecker],
  ['reading-corpus citations name one work, once', corpusCitations],
  ['the widget and the app share one App Group and one quote', widgetSetup],
  ['app screens and the homepage quote translators, not paraphrases', noKnownParaphrases],
  ['every misattribution article is linked from the list', articleEntries],
  ['the ChatGPT/Claude app agrees with the site and speaks MCP', mcpServer],
  ['every page can be reached from the footer', siteFooter],
  ['the header nav is shared and complete', siteNav],
  ['focus rings and social cards exist', polish],
  ['article artwork exists and is credited', artwork],
  ['the logo is never squashed', logoAspect],
  ['the misquote detector knows a correction from a claim', misquoteDetector],
  ['a page describes itself the same way everywhere', selfDescription],
  ['every short quotes its source word for word', shortsScripts],
  ['the long-form video quotes its sources word for word', longformScripts],
  ['the outreach pipeline drafts but never sends', outreachPipeline],
  ['every require() points at a real file', assetRefs],
  ['the Stoics are in chronological order', chronology],
  ['FAQ page and schema agree', faqSchema],
  ['saved-line identity and resurfacing', savedLogic],
  ['the daily reading never repeats a passage', readingUniqueness],
  ['entries record the questions they were asked', promptSnapshot],
  ['the weekly review can read its own week', weekReadBack],
  ['sitemap dates and the IndexNow key', sitemapHealth],
  ['the Compass asks one question and seeds one answer', compassCopy],
  ['a locked text field never strands the user above the tab bar', lockedInputs],
  ['the native project ships the version app.json names', nativeVersion],
  ['the quote study says what its dataset says', quoteStudy],
  ['the cancel question is asked once, of the right people, and sells nothing', cancelSurvey],
  ['the first session asks for nothing, and usage counts stay counts', firstSession],
  ['the journal offers back only your own words, and never answers for you', carryForward],
  ['plain renderings stay tied to a checked passage and are ours alone', plainRenderings],
  ['a trial\'s week of notices is quiet, true, and sells nothing', trialWeek],
  ['article links to Bookshop are marked, real, and disclosed', articleAffiliateLinks],
  ['the guest pass is honest about what follows, and only members give it', guestPass],
  ['a new user meets the practice a part at a time', introduction],
  ['ad measurement sends nothing written, never asks to track, and is disclosed', adMeasurement],
];

let total = 0;
for (const [name, run] of CHECKS) {
  let failures;
  try {
    failures = run();
  } catch (e) {
    failures = [`check threw: ${e.message}`];
  }
  total += failures.length;
  console.log(`${failures.length ? '✗' : '✓'} ${name}`);
  for (const f of failures) console.log(`    ${f}`);
}

console.log('');
if (total) {
  console.error(`${total} problem${total === 1 ? '' : 's'} found.`);
  process.exit(1);
}
console.log('All checks passed.');
