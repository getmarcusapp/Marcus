#!/usr/bin/env node
// /guest — where a guest pass lands.
//
// A member shares one link from the app (lib/guestPass.js). This is the page
// behind it: what the pass is, the terms in plain words, and one button that
// hands off to the App Store's own redemption sheet with the code filled in.
//
// THE CODE LIVES HERE, not in the app, so it can be replaced (it has a cap and
// an expiry in App Store Connect) by rebuilding one page. It is an Apple offer
// code on the yearly subscription: one month free, new subscribers, replacing
// the usual seven-day trial. If the offer's terms change in App Store Connect,
// TERMS below must change with them; scripts/check.js holds the page to what
// it has to say.
//
// Not indexed and not in the sitemap: it is a door for people who were handed
// a link, and a search result offering a free month to anyone would turn a
// gift between friends into a coupon.
//
// Re-run:  node scripts/build-guest.js

const fs = require('fs');
const path = require('path');
const { footerHtml } = require('./site-footer');
const { navHtml, navCss, fontLinks, skipLink } = require('./site-nav');

const ROOT = path.join(__dirname, '..');
const SITE = 'https://getmarcus.app';
const OUT = path.join(ROOT, 'public', 'guest.html');
const GA = '<script src="/analytics.js"></script>';

const APP_ID = '6789749038';
const GUEST_CODE = 'MARCUSGUEST';
const REDEEM_URL = 'https://apps.apple.com/redeem?ctx=offercodes&id=' + APP_ID + '&code=' + GUEST_CODE;

const TERMS = 'The pass gives one month of the full practice free. When the month ends, the yearly plan begins at ' +
  'its regular price unless you cancel at least a day before, which you can do at any time in your iPhone’s ' +
  'Settings. Apple shows the exact price for your country before you confirm. The pass is for people who have ' +
  'not subscribed to Marcus before, and Marcus is for iPhone.';

function build() {
  const title = 'Your Guest Pass | Marcus';
  const desc = 'Someone gave you a month of Marcus, a daily Stoic practice for iPhone. Redeem the guest pass here.';
  const canonical = SITE + '/guest';

  const html = '<!doctype html><html lang="en"><head>' +
    '<meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    GA +
    '<title>' + title + '</title>' +
    '<meta name="description" content="' + desc + '">' +
    '<meta name="robots" content="noindex, follow">' +
    '<link rel="canonical" href="' + canonical + '">' +
    '<meta property="og:type" content="website">' +
    '<meta property="og:site_name" content="Marcus">' +
    '<meta property="og:title" content="A guest pass for Marcus: one month free">' +
    '<meta property="og:description" content="' + desc + '">' +
    '<meta property="og:url" content="' + canonical + '">' +
    '<meta property="og:image" content="' + SITE + '/og/guest.png">' +
    '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">' +
    '<meta name="twitter:card" content="summary_large_image">' +
    '<meta name="twitter:title" content="A guest pass for Marcus: one month free">' +
    '<meta name="twitter:description" content="' + desc + '">' +
    '<meta name="twitter:image" content="' + SITE + '/og/guest.png">' +
    '<link rel="icon" href="/favicon.ico" sizes="48x48">' +
    '<link rel="icon" type="image/png" href="/favicon.png">' +
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png">' +
    fontLinks() +
    '<style>' + CSS + '</style>' +
    '</head><body>' +

    skipLink('gp') + navHtml('gp') +

    '<main class="gp-main" id="main">' +
    '<div class="gp-pass" role="img" aria-label="Marcus Guest Pass. One month free.">' +
    '<img class="gp-skull" src="/skull-gold.png" alt="" width="84" height="84">' +
    '<div><p class="gp-eyebrow">Marcus</p><p class="gp-pass-title">Guest Pass</p><p class="gp-pass-len">One month free</p></div>' +
    '</div>' +
    '<h1 class="gp-title">Someone gave you a month of Marcus</h1>' +
    '<p class="gp-p">Marcus is a daily Stoic practice for iPhone: a passage from the Stoics each morning in plain ' +
    'English, a short journal morning and evening, and guided meditations. A member thought you might want it.</p>' +
    '<a class="gp-cta" href="' + REDEEM_URL + '" data-ga="guest_redeem">Redeem your free month</a>' +
    '<p class="gp-note">Open this page on your iPhone. The button opens the App Store with the pass filled in.</p>' +

    '<h2 class="gp-h2">How it works</h2>' +
    '<ol class="gp-list">' +
    '<li><strong>Redeem.</strong> Tap the button above and confirm in the App Store.</li>' +
    '<li><strong>Download Marcus.</strong> The App Store offers it as soon as you redeem.</li>' +
    '<li><strong>Open it.</strong> Your month has already begun. Start with today’s practice.</li>' +
    '</ol>' +

    '<h2 class="gp-h2">The terms, plainly</h2>' +
    '<p class="gp-p gp-terms">' + TERMS + '</p>' +
    '<p class="gp-p gp-terms">If the button does not open the App Store, open the App Store, tap your picture, choose ' +
    '“Redeem Gift Card or Code”, and enter <strong>' + GUEST_CODE + '</strong>.</p>' +
    '</main>' +

    footerHtml('gp', '/guest') +
    '</body></html>';

  fs.writeFileSync(OUT, html, 'utf8');
  console.log('Built guest pass page → public/guest.html');
}

const CSS = `
*{box-sizing:border-box}
body{margin:0;background:#0d0d0f;color:#e8e4dc;font-family:Inter,system-ui,-apple-system,sans-serif;line-height:1.7;-webkit-font-smoothing:antialiased}
a{color:inherit}
img{max-width:100%;display:block}
a:focus-visible{outline:2px solid #c9a961;outline-offset:3px;border-radius:4px}
.gp-main{max-width:560px;margin:0 auto;padding:48px 24px 24px}
.gp-pass{position:relative;aspect-ratio:1.75;border-radius:14px;border:1px solid rgba(201,169,97,.45);background:linear-gradient(135deg,#7a5a2e 0%,#3a2a16 45%,#0d0d0f 100%);display:flex;align-items:flex-end;padding:22px;margin:0 0 36px;overflow:hidden}
.gp-skull{position:absolute;right:20px;top:20px;width:84px;height:84px;object-fit:contain}
.gp-eyebrow{font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:#e6c583;margin:0 0 4px}
.gp-pass-title{font-family:Cinzel,Georgia,serif;font-size:28px;line-height:1.15;margin:0;color:#f0f0f0}
.gp-pass-len{font-size:15px;margin:4px 0 0;color:rgba(232,228,220,.8)}
.gp-title{font-family:Cinzel,Georgia,serif;font-size:clamp(26px,5.4vw,36px);font-weight:600;margin:0 0 16px;line-height:1.2;text-wrap:balance}
.gp-p{font-size:17px;color:rgba(232,228,220,.86);margin:0 0 22px}
.gp-cta{display:block;text-align:center;text-decoration:none;font-size:17px;font-weight:600;color:#0d0d0f;background:#c9a961;padding:16px 20px;border-radius:12px;margin:28px 0 12px}
.gp-note{font-size:14px;color:rgba(232,228,220,.6);text-align:center;margin:0 0 8px}
.gp-h2{font-family:Cinzel,Georgia,serif;font-size:13px;letter-spacing:.2em;text-transform:uppercase;color:#c9a961;margin:48px 0 18px;padding-bottom:10px;border-bottom:1px solid rgba(232,228,220,.09)}
.gp-list{margin:0 0 8px;padding-left:22px}
.gp-list li{font-size:17px;color:rgba(232,228,220,.84);margin-bottom:12px}
.gp-list strong,.gp-terms strong{color:#e8e4dc}
.gp-terms{font-size:15px;color:rgba(232,228,220,.72)}
.gp-footer{text-align:center;padding:32px 24px 48px;font-size:13px;color:rgba(232,228,220,.45)}
.gp-footer a{color:rgba(232,228,220,.7)}
${navCss('gp')}`;

module.exports = { GUEST_CODE, REDEEM_URL, TERMS, APP_ID };
if (require.main === module) build();
