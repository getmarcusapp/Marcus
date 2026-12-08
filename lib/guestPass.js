// THE GUEST PASS. A member can give anyone a free month of Marcus.
//
// How it works, and why it needs no accounts and no server: the pass is an
// Apple offer code on the yearly subscription (one month free, then the plan
// renews unless cancelled). The app shares one link, GUEST_PASS_URL, to a page
// on the site that explains the pass and hands off to the App Store's own
// redemption sheet. Apple checks who is eligible, shows the price and takes
// the sign-up; RevenueCat sees the subscription like any other. The code
// itself lives on the site (scripts/build-guest.js), not here, so it can be
// replaced without shipping a build.
//
// What the copy must do, which scripts/check.js holds: say plainly that the
// month is followed by a paid plan unless the friend cancels, never name a
// price (it differs by country, and Apple shows the right one), and never put
// words in the sharer's mouth beyond what the pass is.
//
// Pure, no imports, so the check can read it.

export const GUEST_PASS_URL = 'https://getmarcus.app/guest';

export const GUEST_PASS = {
  eyebrow: 'Marcus',
  title: 'Guest Pass',
  length: 'One month free',
  heading: 'Share Marcus',
  sub: 'As a member, you can give a free month to anyone.',
  button: 'Share guest pass',
  // Shown under the button. The friend should not be surprised later, and
  // neither should the member who vouched for it.
  terms: 'Your guest gets the full practice free for a month. After that the yearly plan begins unless they cancel first. For people who have not subscribed to Marcus before.',
  // Shown in place of the button to someone who is not yet a member (they
  // can reach the screen from a Dispatch). States the rule; sells nothing.
  notYet: 'Guest passes come with membership. Once Marcus is yours, you can give one.',
  // Under the button on Practice, where the pass is shared in one tap and
  // the full terms are a screen away. The member vouching for it should still
  // know what follows the month.
  termsShort: 'One month free, then the yearly plan unless they cancel.',
  rowLabel: 'Share Marcus',
  rowSub: 'Give a friend a free month',
};

// What goes into the share sheet. The link carries the explanation; this only
// says what it is.
export function guestPassMessage() {
  return `A guest pass for Marcus, a daily Stoic practice: one month free. ${GUEST_PASS_URL}`;
}

// Only someone with a plan of their own gives passes: a subscriber, or a
// lifetime member. Not a person on a trial or on the free first day, who has
// not yet decided the practice is worth passing on.
export function canShareGuestPass({ hasAccess, isFreeDay, subscriptionPeriod, isLifetime }) {
  if (!hasAccess || isFreeDay) return false;
  return !!isLifetime || subscriptionPeriod === 'NORMAL';
}
