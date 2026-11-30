/**
 * Every wording the app can put in front of someone, for the tools that answer
 * "is this quote real?" (the site's quote checker and the MCP server).
 *
 * The app shows most translated passages in plain modern English written for
 * it (the `plain` field; see constants/quotes.js). People share what the app
 * shows them. If the checker did not know those words, a quote shared from
 * Marcus and pasted into Marcus's own checker would come back "not in our
 * library", from a brand whose whole point is catching fake quotes.
 *
 * So the checkers recognise two more things than the cited corpus:
 *   - the plain rendering of each corpus passage, and
 *   - the app's daily-quote pool (constants/quotes.js), in both its checked
 *     translation and its plain rendering, where the corpus does not already
 *     hold that passage.
 * A match on a plain rendering always says so, and shows the published
 * translation it was rendered from. It is never presented as a translator's
 * words. The passage counts quoted on the site stay the cited corpus alone.
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

// What a match on a plain rendering is credited to.
const APP_CREDIT = 'the Marcus app (plain-English rendering)';

function load(file, names) {
  const src = fs.readFileSync(path.join(ROOT, 'constants', file), 'utf8')
    .replace(/^\s*import[^;]+;$/gm, '')
    .replace(/export\s+const/g, 'const')
    .replace(/export\s+function/g, 'function');
  const mod = { exports: {} };
  new Function('module', 'exports', src + '\nmodule.exports={' + names.join(',') + '};')(mod, mod.exports);
  return mod.exports;
}

const squash = t => String(t || '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();

// Daily-pool passages the cited corpus does not hold, as
// { quote, plain, author, work, section, translator }.
function poolPassages() {
  const { STOIC_QUOTES } = load('stoicQuotes.js', ['STOIC_QUOTES']);
  const { morningQuotes, mementoMoriQuotes } = load('quotes.js', ['morningQuotes', 'mementoMoriQuotes']);
  const held = new Set(STOIC_QUOTES.flatMap(q => [q.quote, ...(q.alts || []).map(a => a.text)]).map(squash));
  const out = [];
  for (const q of [...morningQuotes, ...mementoMoriQuotes]) {
    const key = squash(q.text);
    if (held.has(key)) continue;
    held.add(key);
    const work = q.source && q.source !== 'attributed' ? q.source : '';
    // `ref` usually repeats the work ("Meditations V.20"); keep only the section.
    const section = q.ref && work && q.ref.startsWith(work) ? q.ref.slice(work.length).trim() : (q.ref && q.ref !== work ? q.ref : '');
    out.push({ quote: q.text, plain: q.plain || '', author: q.author, work, section, translator: q.translator || '' });
  }
  return out;
}

module.exports = { APP_CREDIT, poolPassages };
