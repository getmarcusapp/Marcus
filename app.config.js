// app.json stays the source of truth. This file adds the one plugin that
// needs a value kept out of the public repository: Meta's client token.
//
// The token is read from .env.local (or the environment) when the native
// project is generated ON THIS MACHINE. The ios/ folder is what EAS builds
// from (bare workflow), so the token travels inside ios/Marcus/Info.plist and
// never through git. When this file is evaluated somewhere without the token
// (EAS, CI), the plugin is left out and nothing else changes; scripts/check.js
// refuses a local native project that lacks the token, because Meta's SDK
// throws at start-up without one.
const fs = require('fs');
const path = require('path');

const META_APP_ID = '1115948961500016';

function clientToken() {
  if (process.env.META_CLIENT_TOKEN) return process.env.META_CLIENT_TOKEN.trim();
  try {
    const env = fs.readFileSync(path.join(__dirname, '.env.local'), 'utf8');
    const m = env.match(/^\s*META_CLIENT_TOKEN\s*=\s*(.+?)\s*$/m);
    return m ? m[1].replace(/^['"]|['"]$/g, '') : null;
  } catch { return null; }
}

module.exports = ({ config }) => {
  const token = clientToken();
  if (!token) return config;
  return {
    ...config,
    plugins: [
      ...(config.plugins || []),
      ['react-native-fbsdk-next', {
        appID: META_APP_ID,
        clientToken: token,
        displayName: 'Marcus',
        scheme: 'fb' + META_APP_ID,
        // Started from lib/meta.js, after RevenueCat, so the two can be linked.
        isAutoInitEnabled: false,
        autoLogAppEventsEnabled: true,
        // No tracking prompt (Gio, 2027-01-01): the advertising identifier is
        // never read, and Meta receives aggregated results only.
        advertiserIDCollectionEnabled: false,
        iosUserTrackingPermission: false,
      }],
    ],
  };
};
module.exports.META_APP_ID = META_APP_ID;
