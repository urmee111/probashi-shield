import { Component } from 'react';
import { CloudOff } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useI18n } from '@/i18n';
import { Button } from '@/components/ui/button';

class Boundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidUpdate(previous) {
    if (this.state.failed && previous.path !== this.props.path) this.setState({ failed: false });
  }

  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

function PageFailed() {
  const { t } = useI18n();
  return (
    <div role="alert" className="mx-auto flex min-h-[60svh] max-w-md flex-col items-center justify-center gap-3 px-4 text-center">
      <CloudOff className="size-8 text-muted-foreground" aria-hidden="true" />
      <h1 className="text-lg font-bold">{t(navigator.onLine ? 'page.failedTitle' : 'page.offlineTitle')}</h1>
      <p className="text-sm text-muted-foreground">{t(navigator.onLine ? 'page.failedBody' : 'page.offlineBody')}</p>
      {/* A failed page file is remembered as failed, so only a fresh load can fetch it again. */}
      <Button onClick={() => window.location.reload()}>{t('wake.retry')}</Button>
      <Link className="text-sm underline underline-offset-4" to="/guide">{t('guide.title')}</Link>
    </div>
  );
}

// Most pages download when first opened. Without internet, or after a new release replaced the old files, that fails
// and React would otherwise leave an empty screen.
export default function PageBoundary({ children, fallback = <PageFailed /> }) {
  return <Boundary path={useLocation().pathname} fallback={fallback}>{children}</Boundary>;
}
