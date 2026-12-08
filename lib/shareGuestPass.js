import { Share } from 'react-native';
import { guestPassMessage } from './guestPass';
import { track } from './analytics';
import * as haptics from './haptics';

// Opens the share sheet with the guest pass link. One function, because the
// pass is shared from two places (Practice, and the Share Marcus screen) and
// both must send the same words and count the same way.
//
// Counted only when a share actually went somewhere. A count, nothing about
// where it went or to whom.
export async function shareGuestPass() {
  haptics.tap();
  try {
    const res = await Share.share({ message: guestPassMessage() });
    if (res?.action === Share.sharedAction) track('guest_pass_shared');
  } catch {}
}
