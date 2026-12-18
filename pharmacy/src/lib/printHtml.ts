/**
 * Prints a standalone HTML document without leaving anything behind.
 *
 * The expiry picking sheet used to open a blob URL in a popup and call
 * `print()` there. Each Print left its popup open (and, behind it, a print
 * dialog bound to this tab), so three quick prints stacked three windows
 * and the app stopped responding until they were found and closed. Here
 * the document goes into one hidden iframe on this page: a new print removes
 * the previous frame first, and the frame is removed once printing is done.
 */

const FRAME_ID = 'pharmacy-print-frame';
/** Removed after this long even if the browser never says printing ended. */
const CLEANUP_FALLBACK_MS = 60_000;

let pendingCleanup: (() => void) | null = null;

export function printHtml(html: string): void {
  if (typeof document === 'undefined') return;
  // A print still waiting on its frame is finished first: one frame at a time.
  pendingCleanup?.();
  document.getElementById(FRAME_ID)?.remove();

  const frame = document.createElement('iframe');
  frame.id = FRAME_ID;
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.position = 'fixed';
  frame.style.right = '0';
  frame.style.bottom = '0';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = '0';
  frame.style.visibility = 'hidden';

  let timer: number | undefined;
  const cleanup = () => {
    if (timer !== undefined) window.clearTimeout(timer);
    frame.contentWindow?.removeEventListener('afterprint', cleanup);
    frame.remove();
    if (pendingCleanup === cleanup) pendingCleanup = null;
  };
  pendingCleanup = cleanup;

  frame.addEventListener(
    'load',
    () => {
      const view = frame.contentWindow;
      if (!view) {
        cleanup();
        return;
      }
      view.addEventListener('afterprint', cleanup);
      timer = window.setTimeout(cleanup, CLEANUP_FALLBACK_MS);
      view.focus();
      view.print();
    },
    { once: true },
  );
  frame.srcdoc = html;
  document.body.appendChild(frame);
}
