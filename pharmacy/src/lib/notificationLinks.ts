/**
 * Where a notification's link takes the operator.
 *
 * Notifications are written by the backend for both apps, with EMR-shaped
 * paths: pharmacy ones as `/pharmacy/<route>` (the path this app is mounted
 * under in production), everything else as an EMR route such as
 * `/patients/all-patients/<id>`. So:
 *
 *  - `/pharmacy/...` is a route of this app, followed in place;
 *  - any other same-site path belongs to the EMR, opened as a full page there;
 *  - an absolute or protocol-relative URL is not followed at all. A
 *    notification is stored text, and a bell that could send staff to any
 *    address typed into it would be a phishing channel.
 */
export type NotificationTarget =
  | { kind: 'app'; href: string }
  | { kind: 'emr'; path: string }
  | null;

export function resolveNotificationTarget(actionUrl: string | null | undefined): NotificationTarget {
  const url = String(actionUrl ?? '').trim();
  if (!url.startsWith('/') || url.startsWith('//') || url.startsWith('/\\')) {
    return null;
  }
  const pharmacy = url.match(/^\/pharmacy(?=$|[/?#])(.*)$/i);
  if (pharmacy) {
    const rest = pharmacy[1];
    if (!rest || rest.startsWith('?') || rest.startsWith('#')) {
      return { kind: 'app', href: `/${rest}` };
    }
    return { kind: 'app', href: rest };
  }
  return { kind: 'emr', path: url };
}

/** "5 min ago" for the tray; the full date and time is in the row's title. */
export function timeAgo(value: string | Date, now: Date = new Date()): string {
  const then = value instanceof Date ? value : new Date(value);
  const seconds = Math.floor((now.getTime() - then.getTime()) / 1000);
  if (!Number.isFinite(seconds)) return '';
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} d ago`;
  return then.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}
