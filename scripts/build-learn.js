#!/usr/bin/env node
// /learn — the single door from the landing page into everything else.
//
// WHY THIS EXISTS. The homepage is a conversion surface: its traffic arrives
// from the App Store listing, direct, or paid, already close to installing, and
// every extra nav item is an exit. It had grown to eight items plus the CTA,
// three of them leaking into content. This hub replaces those three with one, so
// the article count can grow without the homepage nav growing with it.
//
// URLS ARE FLAT AND THIS HUB IS NAVIGATION ONLY. Articles live at
// /premeditatio-malorum, not /learn/premeditatio-malorum, deliberately: a hub
// may get renamed or restructured, and if it were a URL prefix every article
// would break with it. Nav is free to change, URLs are not.
//
// Re-run when a page is added or flipped to published:
//   node scripts/build-learn.js

const fs = require('fs');
const path = require('path');
const { footerHtml } = require('./site-footer');
const { navHtml, navCss, fontLinks, skipLink } = require('./site-nav');
const { ART, BY_SLUG } = require('./site-artwork');

// Each card shows the painting of the page it links to, so the hub reads as
// what it is: thirty-odd pieces, each about something. Article pages take
// theirs from site-artwork.js; the few non-article pages are assigned here.
const HUB_ART = {
  '/misattributed-stoic-quotes': 'evening-examination',
  '/check-a-stoic-quote': 'the-astronomer',
  '/stoic-quotes': 'philosopher-in-meditation',
  '/stoics': 'school-of-athens',
  '/library': 'saint-paul-writing',
};
const artKeyFor = href => HUB_ART[href] || BY_SLUG[href.replace(/^\//, '')];
const thumb = key => key && ART[key] ? '/img/art/thumb/' + ART[key].file : null;
const APP_STORE = require('./site-nav').appStoreUrl('web-content');

const ROOT = path.join(__dirname, '..');
const SITE = 'https://getmarcus.app';
const OUT = path.join(ROOT, 'public', 'learn.html');
const GA = '<script src="/analytics.js"></script>';

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// `published: false` entries are drafted but not built yet. They are listed here
// so the hub is the one place that knows the whole plan, and are skipped at
// render time so the page never links to a 404. Flip the flag when the page
// ships. The build prints what is still pending.
const PILLARS = [
  {
    key: 'start',
    title: 'Start here',
    intro: 'Three pieces that carry most of the weight. If you read nothing else, read these.',
    pages: [
      { href: '/how-to-keep-a-stoic-journal', title: 'How to keep a Stoic journal', blurb: 'The most famous book in Stoicism is a private notebook. What made it a Stoic one, and how to keep your own.', published: true },
      { href: '/dichotomy-of-control', title: 'The dichotomy of control', blurb: 'The most quoted idea in Stoicism, and the most consistently flattened in the retelling.', published: true },
      { href: '/four-stoic-virtues', title: 'The four Stoic virtues', blurb: 'Wisdom, courage, justice, temperance. Three of the four are about acting, and one is entirely about other people.', published: true },
    ],
  },
  {
    key: 'attribution',
    title: 'Sources and attribution',
    intro: 'A great deal of what circulates as Stoic wisdom is not. This is the part of the site that checks.',
    pages: [
      { href: '/misattributed-stoic-quotes', title: 'The Stoic quotes that are not Stoic', blurb: 'Quotations credited to Marcus Aurelius, Seneca, Epictetus and others that belong to a screenwriter, a songwriter, Voltaire, Kant and Eckhart Tolle. Found by auditing our own library.', published: true },
      { href: '/fake-stoic-quotes-study', title: 'One in four top "Stoic quotes" pages publishes a fake', blurb: 'We read the top results for ten ordinary searches. Of 144 pages, 38 present a documented misattribution as genuine. Method, numbers and the full dataset.', published: true },
      { href: '/check-a-stoic-quote', title: 'Check a Stoic quote', blurb: 'Paste a line attributed to Marcus Aurelius, Seneca or Epictetus and find out whether it is theirs. Free, runs in your browser, nothing is sent anywhere.', published: true },
      { href: '/stoic-quotes', title: 'Stoic quotes, with sources', blurb: 'Six themed collections \u2014 death, perception, anxiety, discipline, character, other people \u2014 every passage cited to a book and a chapter.', published: true },
      { href: '/did-marcus-aurelius-say-echoes-in-eternity', title: 'Did Marcus Aurelius say "what we do in life echoes in eternity"?', blurb: 'No. It is from Gladiator, and Marcus argued the opposite: that being remembered is worthless and oblivion comes fast.', published: true },
      { href: '/did-aristotle-say-we-are-what-we-repeatedly-do', title: 'Did Aristotle say "we are what we repeatedly do"?', blurb: 'No. The sentence is Will Durant\u2019s, from 1926. Unusually for a misquote it is a good summary of Aristotle, which is why it has been impossible to dislodge.', published: true },
      { href: '/did-epictetus-say-its-not-what-happens-to-you', title: 'Did Epictetus say "it\u2019s not what happens to you, but how you react"?', blurb: 'The idea is his, the sentence is not. A paraphrase of Enchiridion 5 that moved the work from judgment to reaction, and threw away the best part of the passage.', published: true },
      { href: '/who-said-everyone-you-meet-is-fighting-a-hard-battle', title: 'Who said "be kind, for everyone you meet is fighting a hard battle"?', blurb: 'A Scottish minister in 1897, and he wrote "be pitiful". A century of anonymous editing sanded off every marker of its date, which is how it ended up credited to Seneca.', published: true },
      { href: '/did-socrates-say-the-secret-of-change', title: 'Did Socrates say "the secret of change is to focus all your energy"?', blurb: 'A character called Socrates did, in a 1980 novel. The real one wrote nothing at all, which is worth remembering every time a tidy aphorism arrives with his name on it.', published: true },
      { href: '/who-said-luck-is-what-happens-when-preparation-meets-opportunity', title: 'Did Seneca say "luck is what happens when preparation meets opportunity"?', blurb: 'No. It is an American saying, printed unsigned in 1912 and in its modern wording in a 1928 loan-company ad. Seneca\u2019s name arrived around 1999.', published: true },
      { href: '/did-marcus-aurelius-say-the-obstacle-is-the-way', title: 'Did Marcus Aurelius say "the obstacle is the way"?', blurb: 'The idea is his, Meditations V.20. The five words are the title of Ryan Holiday\u2019s 2014 book, and the original is about difficult people.', published: true },
      { href: '/did-marcus-aurelius-say-everything-we-hear-is-an-opinion', title: 'Did Marcus Aurelius say "everything we hear is an opinion"?', blurb: 'No translation contains it. It rewrites two short lines into something close to the opposite of Stoicism.', published: true },
      { href: '/who-said-fortune-favours-the-bold', title: 'Did Seneca say "fortune favours the bold"?', blurb: 'Virgil wrote it, from an older Latin proverb. Seneca quotes it once, and his own view of fortune was the reverse: it tests the brave.', published: true },
      { href: '/who-said-know-thyself', title: 'Did Socrates say "know thyself"?', blurb: 'He quoted it, and said so. It was carved at the Temple of Apollo at Delphi, and the ancients could not agree who first said it.', published: true },
      { href: '/did-socrates-say-i-know-that-i-know-nothing', title: 'Did Socrates say "I know that I know nothing"?', blurb: 'Not in Plato. Socrates says something narrower and more useful; the slogan is Cicero\u2019s, three centuries later.', published: true },
      { href: '/who-said-everything-in-moderation-including-moderation', title: 'Who said "everything in moderation, including moderation"?', blurb: 'A 1920s joke about an ancient maxim. Not Marcus Aurelius, and not Wilde, Twain or Julia Child either.', published: true },
      { href: '/who-said-a-gem-cannot-be-polished-without-friction', title: 'Who said "a gem cannot be polished without friction"?', blurb: 'Neither Seneca nor Confucius. The earliest printing we found is a chapter title in a Victorian novel set in China.', published: true },
    ],
  },
  {
    key: 'exercises',
    title: 'The exercises',
    intro: 'What the Stoics actually did, daily, and how to run the same drills without abandoning them by February.',
    pages: [
      { href: '/stoic-journal-prompts', title: 'Stoic journal prompts', blurb: 'Seventeen questions for the morning, the evening and the week, each with the passage it comes from.', published: true },
      { href: '/stoic-morning-routine', title: 'The Stoic morning routine', blurb: 'What Marcus actually did at dawn, and why the morning has a different job than the evening.', published: true },
      { href: '/stoic-evening-examination', title: 'The Stoic evening examination', blurb: 'Seneca put himself on trial every night, as a judge who does not frighten the defendant. The oldest documented practice in the tradition.', published: true },
      { href: '/premeditatio-malorum', title: 'Premeditatio malorum', blurb: 'Rehearsing what could go wrong, and why it is the opposite of worrying about it.', published: true },
      { href: '/view-from-above', title: 'The view from above', blurb: 'Seeing your circumstances at their actual size. The exercise only works if you come back down.', published: true },
      { href: '/memento-mori', title: 'Memento mori: remember you will die', blurb: 'Not about death, about time. Seneca\u2019s claim is that life is long enough, and we waste most of it.', published: true },
      { href: '/amor-fati', title: 'Amor fati: loving what happens', blurb: 'The phrase is Nietzsche\u2019s, the idea is older. Willing what occurred, and how it differs from the toxic positivity it gets mistaken for.', published: true },
    ],
  },
  {
    key: 'misread',
    title: 'What people get wrong',
    intro: 'The two misreadings that do the most damage, both of them widespread.',
    pages: [
      { href: '/stoicism-is-not-suppressing-emotions', title: 'Stoicism is not about suppressing emotions', blurb: 'The most common misreading of the philosophy. Seneca wept for his friend, and apatheia never meant apathy.', published: true },
      { href: '/is-stoicism-a-religion', title: 'Is Stoicism a religion?', blurb: 'No, but the ancient version was religious in a way modern practice is not. Marcus said gods or atoms and got on with the day.', published: true },
    ],
  },
  {
    key: 'hard',
    title: 'When it is hard',
    intro: 'The Stoics wrote at length about anger and about grief, and were more honest about both than their reputation suggests.',
    pages: [
      { href: '/stoicism-and-anger', title: 'What the Stoics said about anger', blurb: 'Seneca wrote three books arguing anger is never useful, against Aristotle. The best remedy he gives is delay.', published: true },
      { href: '/stoicism-and-grief', title: 'What the Stoics said about grief', blurb: 'An honest account, including the passages that read badly. They never said do not grieve.', published: true },
    ],
  },
  {
    key: 'neighbours',
    title: 'Neighbouring traditions',
    intro: 'Where Stoicism genuinely overlaps with something else, and where the comparison is usually made badly.',
    pages: [
      { href: '/stoicism-and-cbt', title: 'Stoicism and cognitive behavioral therapy', blurb: 'The founders of CBT cited Epictetus by name. A real lineage, and the differences matter more than the enthusiasts admit.', published: true },
      { href: '/stoicism-vs-buddhism', title: 'Stoicism and Buddhism', blurb: 'Similar practices from incompatible starting points. Flattening them loses what each is actually for.', published: true },
    ],
  },
  {
    key: 'books',
    title: 'Which book, which translation',
    intro: 'Four of the five surviving sources are worth your time. Knowing which edition to buy matters more than people expect.',
    pages: [
      { href: '/how-to-read-meditations', title: 'How to actually read the Meditations', blurb: 'It is a notebook, not a book. Skip Book One first time, and read the repetition as the point.', published: true },
      { href: '/where-to-start-with-seneca', title: 'Where to start with Seneca', blurb: '124 letters and reading them in order is a mistake. Which eight to read first, and how to handle the fact he did not live what he wrote.', published: true },
      { href: '/best-translation-of-meditations', title: 'Which translation of Meditations should you read?', blurb: 'Hays, Hard, Hammond and Waterfield compared, and why the free edition sounds like the King James Bible.', published: true },
      { href: '/best-translation-of-seneca-letters', title: "Which translation of Seneca's letters should you read?", blurb: 'Most editions are selections. Campbell, Graver and Long, Fantham and the free Gummere compared, with what each leaves out.', published: true },
      { href: '/best-translation-of-epictetus', title: 'Which translation of Epictetus should you read?', blurb: 'Hard, Waterfield, Dobbin and the free versions compared, with the opening of the Enchiridion in three translations.', published: true },
      { href: '/epictetus-discourses-enchiridion-or-art-of-living', title: 'Epictetus: Discourses, Enchiridion, or The Art of Living?', blurb: 'Three different kinds of book under one name, and one of them is not a translation. Which to read, and which never to quote.', published: true },
    ],
  },
  {
    key: 'people',
    title: 'The Stoics and their books',
    intro: 'The voices behind the practice, and the translations worth actually owning.',
    pages: [
      { href: '/stoics', title: 'The Stoics', blurb: 'Twelve figures in the order they lived, from a shipwrecked merchant to an emperor. What each taught and where to start.', published: true },
      { href: '/best-stoic-apps', title: 'The best Stoic apps, compared', blurb: 'Five apps on what they do, what they cost, and what they do with your data. We make one of them, and say so.', published: true },
      { href: '/library', title: 'The Library', blurb: 'Twenty-four books: primary sources in the best translations, modern interpreters, and adjacent thinkers.', published: true },
    ],
  },
];

function build() {
  const title = 'Learn Stoicism — Practice, Sources and the Stoics | Marcus';
  const desc = 'How the Stoics actually practiced: the evening examination, premeditatio malorum, the dichotomy of control ' +
    'and the four virtues. Plus the twelve figures behind it and which translations to read.';
  const canonical = SITE + '/learn';

  const live = PILLARS.map(p => ({ ...p, pages: p.pages.filter(x => x.published) })).filter(p => p.pages.length);
  const pending = PILLARS.flatMap(p => p.pages.filter(x => !x.published));

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Learn Stoicism',
    description: desc,
    url: canonical,
    hasPart: live.flatMap(p => p.pages.map(x => ({
      '@type': 'WebPage', name: x.title, url: SITE + x.href, description: x.blurb,
    }))),
  };

  const appCard =
    '<aside class="ln-appcard">' +
    '<img src="/img/app-reading-phone.png" alt="The Marcus app showing a daily reading" width="180" height="367" loading="lazy" decoding="async">' +
    '<div><p class="ln-appcard-label">Marcus for iPhone</p>' +
    '<p class="ln-appcard-copy">Everything on this page, as a daily practice: one checked passage each morning, a morning intention, an evening review.</p>' +
    '<a class="ln-nav-cta" href="' + APP_STORE + '">Download on the App Store</a></div></aside>';

  const sections = live.map((p, si) =>
    '<section class="ln-section' + (p.key === 'start' ? ' ln-section-lead' : '') + '">' +
    '<h2 class="ln-section-title">' + esc(p.title) +
    '<span class="ln-count">' + p.pages.length + (p.pages.length === 1 ? ' piece' : ' pieces') + '</span></h2>' +
    '<p class="ln-section-intro">' + esc(p.intro) + '</p>' +
    '<div class="ln-list">' +
    p.pages.map(x => {
      const t = thumb(artKeyFor(x.href));
      return '<a class="ln-item" href="' + esc(x.href) + '">' +
        (t ? '<img class="ln-item-img" src="' + t + '" alt="" loading="lazy" decoding="async">' : '') +
        '<div class="ln-item-body"><h3 class="ln-item-title">' + esc(x.title) + '</h3>' +
        '<p class="ln-item-blurb">' + esc(x.blurb) + '</p></div></a>';
    }).join('') +
    '</div></section>' + (si === 0 ? appCard : '')).join('');

  const hero = ART['view-from-above'];
  const heroArt = '<figure class="ln-art"><img src="/img/art/' + hero.file + '" alt="' +
    esc([hero.artist, hero.work, hero.date].join(', ')) + '" fetchpriority="high" decoding="async">' +
    '<figcaption>' + esc([hero.artist, hero.work, hero.date].join(', ')) + '</figcaption></figure>';

  const html = '<!doctype html><html lang="en"><head>' +
    '<meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    GA +
    '<title>' + esc(title) + '</title>' +
    '<meta name="description" content="' + esc(desc) + '">' +
    '<meta name="robots" content="index, follow, max-image-preview:large">' +
    '<link rel="canonical" href="' + canonical + '">' +
    '<meta property="og:type" content="website">' +
    '<meta property="og:site_name" content="Marcus">' +
    '<meta property="og:title" content="Learn Stoicism">' +
    '<meta property="og:description" content="' + esc(desc) + '">' +
    '<meta property="og:url" content="' + canonical + '">' +
    '<meta property="og:image" content="' + SITE + '/og/learn.png">' +
    '<meta name="twitter:card" content="summary_large_image">' +
    '<meta name="twitter:title" content="Learn Stoicism">' +
    '<meta name="twitter:description" content="' + esc(desc) + '">' +
    '<meta name="twitter:image" content="' + SITE + '/og/learn.png">' +
    '<link rel="icon" href="/favicon.ico" sizes="48x48">' +
    '<link rel="icon" type="image/png" href="/favicon.png">' +
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png">' +
    fontLinks() +
    '<style>' + CSS + '</style>' +
    '<script type="application/ld+json">' + JSON.stringify(jsonLd) + '</script>' +
    '</head><body>' +
    skipLink('ln') + navHtml('ln') +
    '<header class="ln-hero"><div class="ln-hero-inner">' +
    '<p class="ln-eyebrow">Learn</p>' +
    '<h1 class="ln-title">Stoicism, as it was actually practiced</h1>' +
    '<p class="ln-hero-copy">Not a summary of the philosophy. The exercises the Stoics ran on themselves daily, ' +
    'the people who wrote them down, and an honest account of which famous quotations are not theirs at all.</p>' +
    '</div></header>' +
    '<main class="ln-main" id="main">' + heroArt + sections +
    '<section class="ln-app">' +
    '<img class="ln-app-skull" src="/skull-gold.png" alt="" width="64" height="64">' +
    '<p class="ln-app-copy">Marcus turns all of this into a daily practice for iOS: a morning preparation, ' +
    'a daily reading, and a structured evening examination.</p>' +
    '<a class="ln-nav-cta" href="/">Explore the app →</a></section>' +
    '</main>' +
    footerHtml('ln', '/learn') +
    '</body></html>';

  fs.writeFileSync(OUT, html, 'utf8');
  console.log('Built learn hub: ' + live.flatMap(p => p.pages).length + ' page(s) linked → public/learn.html');
  if (pending.length) {
    console.log('  pending (drafted, not built): ' + pending.map(p => p.href).join(', '));
  }
}

const CSS = `
*{box-sizing:border-box}
body{margin:0;background:#0d0d0f;color:#e8e4dc;font-family:Inter,system-ui,-apple-system,sans-serif;line-height:1.65;-webkit-font-smoothing:antialiased}
a{color:inherit}
img{max-width:100%;display:block}
.ln-nav{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:16px 24px;border-bottom:1px solid rgba(232,228,220,.09);flex-wrap:wrap}
.ln-brand{display:flex;align-items:center;gap:10px;text-decoration:none;font-family:Cinzel,Georgia,serif;font-size:19px;letter-spacing:.02em}
.ln-brand img{width:40px;height:40px;object-fit:contain;opacity:.9}
.ln-nav-right{display:flex;align-items:center;gap:20px;flex-wrap:wrap}
.ln-nav-link{text-decoration:none;font-size:14px;color:rgba(232,228,220,.72)}
.ln-nav-cta{text-decoration:none;font-size:14px;color:#0d0d0f;background:#c9a961;padding:9px 16px;border-radius:999px;white-space:nowrap}
.ln-hero{padding:72px 24px 44px;border-bottom:1px solid rgba(232,228,220,.09)}
.ln-hero-inner{max-width:720px;margin:0 auto}
.ln-eyebrow{font-family:Cinzel,Georgia,serif;font-size:12px;letter-spacing:.22em;text-transform:uppercase;color:#c9a961;margin:0 0 14px}
.ln-title{font-family:Cinzel,Georgia,serif;font-size:clamp(32px,5.4vw,48px);font-weight:600;margin:0 0 20px;letter-spacing:-.01em;line-height:1.15;text-wrap:balance}
.ln-hero-copy{font-size:18px;color:rgba(232,228,220,.78);margin:0;max-width:62ch}
.ln-main{max-width:760px;margin:0 auto;padding:48px 24px 8px}
.ln-section{margin-bottom:60px}
.ln-section-title{display:flex;align-items:center;justify-content:space-between;gap:14px;font-family:Cinzel,Georgia,serif;font-size:26px;font-weight:400;letter-spacing:.03em;color:#e8e4dc;margin:0 0 12px;padding-bottom:12px;border-bottom:1px solid rgba(201,169,97,.28)}
.ln-section-intro{font-size:16px;color:rgba(232,228,220,.66);margin:0 0 28px;max-width:64ch}
/* A grid, not one column. Thirty items in a single file is the wall; two
   abreast on a wide screen is a page you can scan. */
.ln-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:8px}
.ln-item{text-decoration:none;display:flex;flex-direction:column;border-radius:12px;overflow:hidden;border:1px solid rgba(201,169,97,.16);background:linear-gradient(180deg,rgba(201,169,97,.06),rgba(232,228,220,.02));transition:background .15s,border-color .15s,transform .15s}
.ln-item:hover{border-color:rgba(201,169,97,.45);transform:translateY(-2px)}
.ln-item-img{width:100%;height:150px;object-fit:cover;object-position:center 30%;display:block;background:#15120e}
.ln-item-body{padding:16px 18px 18px}
.ln-item:hover .ln-item-title{color:#c9a961}
.ln-item-title{font-family:Cinzel,Georgia,serif;font-size:19px;font-weight:600;margin:0 0 6px;transition:color .15s;line-height:1.25}
.ln-item-blurb{font-size:15px;color:rgba(232,228,220,.7);margin:0}
/* The opening section carries the weight: full width, gold-tinted, larger. */
.ln-section-lead .ln-list{grid-template-columns:1fr;gap:14px}
.ln-section-lead .ln-item{flex-direction:row;background:linear-gradient(100deg,rgba(201,169,97,.12),rgba(201,169,97,.03));border-color:rgba(201,169,97,.3)}
.ln-section-lead .ln-item-img{width:220px;height:auto;min-height:150px;flex:0 0 auto}
.ln-section-lead .ln-item-body{padding:22px 24px;align-self:center}
.ln-section-lead .ln-item-title{font-size:24px}
.ln-section-lead .ln-item-blurb{font-size:16px;max-width:70ch}
.ln-count{font-family:Inter,system-ui,sans-serif;font-size:12px;letter-spacing:.06em;color:#c9a961;font-weight:500;border:1px solid rgba(201,169,97,.35);border-radius:999px;padding:3px 10px;white-space:nowrap}
.ln-art{margin:0 0 48px;border-radius:14px;overflow:hidden;background:rgba(232,228,220,.03)}
.ln-art img{width:100%;height:auto;max-height:420px;object-fit:cover;display:block}
.ln-art figcaption{font-size:12.5px;color:rgba(232,228,220,.5);padding:10px 14px}
.ln-appcard{display:flex;gap:24px;align-items:center;margin:-20px 0 60px;padding:22px 24px;border-radius:16px;border:1px solid rgba(201,169,97,.28);background:radial-gradient(120% 140% at 0% 0%,rgba(120,88,46,.35),rgba(20,15,10,.6) 60%,rgba(13,13,15,.9))}
.ln-appcard img{width:120px;height:auto;flex:0 0 auto;filter:drop-shadow(0 12px 24px rgba(0,0,0,.6))}
.ln-appcard-label{font-family:Cinzel,Georgia,serif;font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:#c9a961;margin:0 0 8px}
.ln-appcard-copy{font-size:16px;line-height:1.5;color:#e8e4dc;margin:0 0 16px}
.ln-appcard .ln-nav-cta{display:inline-block}
@media (max-width:640px){.ln-list{grid-template-columns:1fr;gap:12px}.ln-section-lead .ln-item{flex-direction:column}.ln-section-lead .ln-item-img{width:100%;height:160px;min-height:0}.ln-appcard{gap:16px;padding:18px}.ln-appcard img{width:88px}.ln-section-title{font-size:21px}}
.ln-app{text-align:center;margin:40px 0 0;padding:44px 24px;border-top:1px solid rgba(232,228,220,.09)}
.ln-app-skull{width:56px;height:56px;object-fit:contain;margin:0 auto 16px;opacity:.9}
.ln-app-copy{font-size:16px;color:rgba(232,228,220,.78);max-width:54ch;margin:0 auto 20px}
.ln-footer{text-align:center;padding:32px 24px 48px;font-size:13px;color:rgba(232,228,220,.45)}
.ln-footer a{color:rgba(232,228,220,.7)}

/* Shared chrome last: these override the builder's own nav rules, and a
   mobile menu that cannot hide is worse than no mobile menu. */
${navCss('ln')}`;

build();
