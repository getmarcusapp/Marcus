/**
 * One footer, used by every page builder.
 *
 * Each builder used to hand-write its own, and they had drifted into eight
 * different link sets. The practical consequence: /check-a-stoic-quote and
 * /stoic-quotes shipped linked from exactly one page on the site, /learn, so
 * neither a reader nor a crawler could reach them from anywhere else. A tool
 * nobody can find is not a tool.
 *
 * Each builder styles its own footer, so the CSS prefix is a parameter. Add a
 * destination here and every generated page gets it on the next build.
 */
const LINKS = [
  ['/', 'getmarcus.app'],
  ['/learn', 'Learn'],
  ['/stoics', 'The Stoics'],
  ['/library', 'The Library'],
  ['/stoic-quotes', 'Sourced quotes'],
  ['/check-a-stoic-quote', 'Check a quote'],
  ['/misattributed-stoic-quotes', 'Attribution'],
  ['/about', 'About'],
];

// MARCUS is a registered mark (U.S. Reg. No. 8,592,023, Harvana LLC, 2026-12-15).
// Notice of registration has to appear with the mark for damages to be
// recoverable, so every page carries this line. The registration is U.S. only,
// and the line says so. Only the app's name takes the symbol, never the emperor.
const TRADEMARK_LINE = 'Marcus&reg; is a trademark of Harvana LLC, registered in the U.S.';

// `prefix` is the builder's CSS class prefix: ar, st, mq, tq, qc, lb.
// `omit` drops the link to the page being built, so a page does not link to
// itself in its own footer.
function footerHtml(prefix, omit) {
  const skip = new Set([].concat(omit || []));
  const links = LINKS
    .filter(([href]) => !skip.has(href))
    .map(([href, label]) => '<a href="' + href + '">' + label + '</a>')
    .join(' &middot; ');
  return '<footer class="' + prefix + '-footer"><p>Marcus&reg; &middot; A Stoic Practice App &middot; ' + links + '</p>' +
    '<p style="margin-top:8px;font-size:.85em;opacity:.7">' + TRADEMARK_LINE + '</p></footer>';
}

module.exports = { LINKS, TRADEMARK_LINE, footerHtml };
