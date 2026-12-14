import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '@/api';
import { useI18n } from '@/i18n';
import { Spinner } from '@/components/shared';
import { Button } from '@/components/ui/button';

// The free API host sleeps when idle and can take up to a minute to wake. This checks /health on load and,
// only if the answer is slow, tells the visitor the server is starting instead of leaving them on errors.
const SHOW_AFTER_MS = 2500;
const RETRY_EVERY_MS = 5000;
const GIVE_UP_AFTER_MS = 90000;

export default function ServerWakeNotice() {
  const { t } = useI18n();
  const [state, setState] = useState('checking'); // checking | waking | ok | down
  const run = useRef(0);

  // Polls /health until it answers. State changes happen only in timers and async callbacks.
  const start = useCallback(() => {
    const id = ++run.current;
    const startedAt = Date.now();
    const slow = setTimeout(() => { if (run.current === id) setState('waking'); }, SHOW_AFTER_MS);

    const attempt = async () => {
      if (run.current !== id) return;
      try {
        await api.get('/health', { timeout: GIVE_UP_AFTER_MS });
        if (run.current === id) { clearTimeout(slow); setState('ok'); }
      } catch {
        if (run.current !== id) return;
        if (Date.now() - startedAt >= GIVE_UP_AFTER_MS) { clearTimeout(slow); setState('down'); return; }
        setTimeout(attempt, RETRY_EVERY_MS);
      }
    };
    attempt();
  }, []);

  useEffect(() => {
    start();
    return () => { run.current += 1; };
  }, [start]);

  const retry = () => { setState('checking'); start(); };

  if (state === 'checking' || state === 'ok') return null;
  return (
    // Over the page, above the phone tab bar: in the flow it would push everything down under a finger.
    <div role="status" className="print:hidden fixed inset-x-0 bottom-0 z-50 border-t bg-card max-sm:bottom-16 px-4 py-2.5 text-card-foreground shadow-sm">
      <div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-center text-sm">
        {!navigator.onLine ? (
          <span><b>{t('wake.offlineTitle')}</b> <Link className="underline underline-offset-4" to="/guide">{t('wake.offlineBody')}</Link></span>
        ) : state === 'waking' ? (
          <>
            <Spinner className="size-4 shrink-0" />
            <span><b>{t('wake.title')}</b> {t('wake.body')}</span>
          </>
        ) : (
          <>
            <span><b>{t('wake.downTitle')}</b> {t('wake.downBody')}</span>
            <Button size="sm" variant="outline" onClick={retry}>{t('wake.retry')}</Button>
          </>
        )}
      </div>
    </div>
  );
}
