'use client';

import { useEffect, useSyncExternalStore } from 'react';

/** Only a path on this site ("/symptoms/"), never "//other.site" or a full URL. */
function safePath(raw: string | null): string | null {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/offline/')) return null;
  return raw;
}

const noopSubscribe = () => () => {};
const readFrom = () => safePath(new URLSearchParams(window.location.search).get('from'));
const noFromOnServer = () => null;

/**
 * The service worker sends readers here with ?from=<the page they asked for>. A dropped
 * request is often only a moment's blip, so this checks quietly and reopens that page as
 * soon as the site answers again, and offers a "Try again" button meanwhile.
 */
export function OfflineRetry() {
  // The page is static HTML, so ?from= is read in the browser only (null on the server).
  const from = useSyncExternalStore(noopSubscribe, readFrom, noFromOnServer);

  useEffect(() => {
    const target = from;
    if (!target) return;

    let stopped = false;
    const check = async () => {
      if (stopped || !navigator.onLine) return;
      try {
        const res = await fetch(target, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin' });
        if (res.ok && !stopped) {
          stopped = true;
          window.location.replace(target);
        }
      } catch {
        // Still offline; the next check or the "online" event tries again.
      }
    };
    check();
    const timer = window.setInterval(check, 5000);
    window.addEventListener('online', check);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener('online', check);
    };
  }, [from]);

  if (!from) return null;
  return (
    <p>
      <a href={from} className="btn btn-primary">
        Try again
      </a>
      <span className="row-meta ml-3">We&apos;ll open it automatically when you&apos;re back online.</span>
    </p>
  );
}
