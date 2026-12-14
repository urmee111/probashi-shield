import { useEffect, useState } from 'react';
import { CloudCheck, CloudOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useI18n } from '@/i18n';

const WAIT_SECONDS = 20;

async function isKept() {
  try { return Boolean(await navigator.serviceWorker.getRegistration() && await caches.match('/')); } catch { return false; }
}

// Says whether the guide is really on this phone. Browsers inside other apps, and private tabs, often cannot keep
// it, and a person abroad must not learn that only when the internet is gone.
export default function OfflineStatus() {
  const { t } = useI18n();
  const [kept, setKept] = useState(null);
  useEffect(() => {
    let live = true;
    let timer;
    const check = async (tries) => {
      const found = await isKept();
      if (!live) return;
      if (found) setKept(true);
      else if (tries >= WAIT_SECONDS || !('serviceWorker' in navigator)) setKept(false);
      else timer = setTimeout(check, 1000, tries + 1);
    };
    check(0);
    return () => { live = false; clearTimeout(timer); };
  }, []);

  const Icon = kept === false ? CloudOff : CloudCheck;
  return (
    <p role="status" className="mb-6 flex min-h-10 max-w-2xl items-start gap-2 text-sm">
      <Icon className={cn('mt-0.5 size-4 shrink-0 text-muted-foreground', kept && 'text-pass', kept === false && 'text-brick')} aria-hidden="true" />
      {t(kept === null ? 'guide.offline.saving' : kept ? 'guide.offline.saved' : 'guide.offline.no')}
    </p>
  );
}
