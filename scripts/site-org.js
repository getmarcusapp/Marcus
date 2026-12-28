// The one description of who publishes this site, shared by every page that
// carries structured data. The homepage (public/index.html) is hand-written and
// repeats it; scripts/check.js holds the two together.
//
// sameAs lists profiles that are this same organization elsewhere. Clean URLs
// only: no campaign parameters, since this is an identity, not a link to count.
const ORG_ID = 'https://getmarcus.app/#organization';

const ORG = {
  '@type': 'Organization',
  '@id': ORG_ID,
  name: 'Marcus',
  legalName: 'Harvana LLC',
  url: 'https://getmarcus.app/',
  logo: 'https://getmarcus.app/skull-gold.png',
  description: 'Marcus is a Stoic practice app for iPhone, published by Harvana LLC.',
  email: 'hello@getmarcus.app',
  sameAs: [
    'https://apps.apple.com/us/app/id6789749038',
    'https://github.com/getmarcusapp',
  ],
};

module.exports = { ORG, ORG_ID };
