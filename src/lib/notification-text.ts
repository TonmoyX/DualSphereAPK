import type { Notification } from './types';

/** One line for a notification, shared by the Notifications tab and the phone notification (activity-notify). */
export function notificationText(n: Pick<Notification, 'type' | 'actor' | 'actorAnon' | 'message'>) {
  const who = n.actorAnon ? 'Anonymous' : n.actor?.displayName ?? 'Someone';
  switch (n.type) {
    case 'like': return `${who} liked your post`;
    case 'comment': return `${who} commented on your post`;
    case 'reply': return `${who} replied to your comment`;
    case 'share': return `${who} shared your post`;
    case 'tag': return `${who} tagged you in a post`;
    case 'friend_request': return `${who} sent you a friend request`;
    case 'friend_accept': return `${who} accepted your friend request`;
    default: return n.message ?? 'Notification';
  }
}
