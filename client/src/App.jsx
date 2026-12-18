import { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, homeFor, landingFor, useAuth } from '@/auth';
import { I18nProvider, useI18n } from '@/i18n';
import { ThemeProvider } from '@/theme';
import AppNavbar from '@/components/AppNavbar';
import PageBoundary from '@/components/PageBoundary';
import ServerWakeNotice from '@/components/ServerWakeNotice';
import TabBar, { hasTabBar } from '@/components/TabBar';
import { Spinner } from '@/components/shared';
import { Toaster } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';
// The guide is in the main file, not loaded on demand, so public/sw.js keeps it for use without internet.
import GuidePage from '@/pages/GuidePage';
import HomePage from '@/pages/HomePage';
import ScamCheckPage from '@/pages/ScamCheckPage';

const RagChatbot = lazy(() => import('@/components/RagChatbot'));
const LoginPage = lazy(() => import('@/pages/LoginPage'));
const AdminPage = lazy(() => import('@/pages/AdminPage'));
const DebtPage = lazy(() => import('@/pages/DebtPage'));
const DirectoryPage = lazy(() => import('@/pages/DirectoryPage'));
const EvidencePage = lazy(() => import('@/pages/EvidencePage'));
const ForensicsPage = lazy(() => import('@/pages/ForensicsPage'));
const JourneyPage = lazy(() => import('@/pages/JourneyPage'));
const MethodPage = lazy(() => import('@/pages/MethodPage'));
const PathwaysPage = lazy(() => import('@/pages/PathwaysPage'));
const ProfilePage = lazy(() => import('@/pages/ProfilePage'));
const RiskPage = lazy(() => import('@/pages/RiskPage'));
const ComplaintsPage = lazy(() => import('@/pages/ComplaintsPage'));
const SharingPage = lazy(() => import('@/pages/SharingPage'));

// Pages that need an account. Without one they lead to the login page, which returns here afterwards.
const PROTECTED = ['/forensics', '/evidence', '/pathways', '/journey', '/risk', '/complaints', '/complaints/:tracking', '/sharing', '/profile', '/admin'];

// The browser tab and search results name the public pages; everything else carries the app's name alone.
const TITLES = { '/scam-check': 'scam.title', '/directory': 'dir.title', '/guide': 'guide.title', '/debt': 'debt.title', '/method': 'method.title', '/login': 'login.signIn' };

function usePageTitle() {
  const { pathname } = useLocation();
  const { t } = useI18n();
  useEffect(() => {
    const key = TITLES[pathname];
    document.title = `${key ? `${t(key)} · ` : ''}সত্যি কিনা · ShottiKina`;
  }, [pathname, t]);
}

function ToLogin() {
  const { pathname, search } = useLocation();
  return <Navigate to="/login" replace state={{ from: pathname + search }} />;
}

function Page({ children }) {
  const { user } = useAuth();
  const { t } = useI18n();
  const tabs = hasTabBar(user);
  return (
    // --tabbar is the height the phone tab bar covers; the footer and the chat button stay above it.
    <div className={cn('min-h-svh bg-background print:min-h-0', tabs && 'max-sm:[--tabbar:4rem]')}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2">
        {t('skip')}
      </a>
      <AppNavbar />
      {/* Keyed by user so a role switch remounts pages with correctly scoped data. */}
      <main id="main" className="mx-auto max-w-[1320px] px-4 pt-7 pb-10 sm:px-8 sm:pt-9 lg:px-12" key={user?.id}>
        <Suspense fallback={<div className="flex min-h-svh justify-center py-16"><Spinner className="size-6" /></div>}>
          <PageBoundary>{children}</PageBoundary>
        </Suspense>
      </main>
      <footer className="print:hidden mx-auto max-w-[1320px] px-4 pt-6 pb-[calc(7rem+var(--tabbar,0px))] text-center text-[11.5px] text-muted-foreground sm:px-8 lg:px-12">
        {t('footer.text')} · <Link className="inline-flex min-h-6 items-center underline underline-offset-4" to="/method">{t('method.title')}</Link>
      </footer>
      {/* The assistant answers from the person's own records, so it needs an account. */}
      {user && <div className="print:hidden"><PageBoundary fallback={null}><Suspense><RagChatbot key={`chat-${user.id}`} /></Suspense></PageBoundary></div>}
      {tabs && <TabBar user={user} />}
    </div>
  );
}

function PublicShell() {
  const { pathname } = useLocation();
  if (pathname === '/login') return <PageBoundary><Suspense fallback={<div className="flex min-h-svh items-center justify-center"><Spinner className="size-6" /></div>}><LoginPage /></Suspense></PageBoundary>;
  return (
    <Page>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/scam-check" element={<ScamCheckPage />} />
        <Route path="/directory" element={<DirectoryPage />} />
        <Route path="/guide" element={<GuidePage />} />
        <Route path="/debt" element={<DebtPage />} />
        <Route path="/method" element={<MethodPage />} />
        {PROTECTED.map(path => <Route key={path} path={path} element={<ToLogin />} />)}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Page>
  );
}

function Shell() {
  const { user } = useAuth();
  const location = useLocation();
  usePageTitle();
  if (!user) return <PublicShell />;

  const home = homeFor(user.role);
  const canUseJourney = ['worker', 'admin'].includes(user.role);
  const canViewRisk = ['worker', 'admin', 'agency'].includes(user.role);
  const canShare = ['worker', 'nominee'].includes(user.role);
  const canViewCases = ['worker', 'caseworker', 'admin'].includes(user.role);
  const fallback = <Navigate to={home} replace />;
  return (
    <Page>
      <Routes>
        <Route path="/forensics" element={user.role === 'worker' ? <ForensicsPage /> : fallback} />
        <Route path="/evidence" element={user.role === 'worker' ? <EvidencePage /> : fallback} />
        <Route path="/pathways" element={<PathwaysPage />} />
        <Route path="/journey" element={canUseJourney ? <JourneyPage /> : fallback} />
        <Route path="/risk" element={canViewRisk ? <RiskPage /> : fallback} />
        <Route path="/complaints" element={canViewCases ? <ComplaintsPage /> : fallback} />
        <Route path="/complaints/:tracking" element={canViewCases ? <ComplaintsPage /> : fallback} />
        <Route path="/sharing" element={canShare ? <SharingPage /> : fallback} />
        <Route path="/scam-check" element={<ScamCheckPage />} />
        <Route path="/directory" element={<DirectoryPage />} />
        <Route path="/guide" element={<GuidePage />} />
        <Route path="/debt" element={<DebtPage />} />
        <Route path="/method" element={<MethodPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/admin" element={user.role === 'admin' ? <AdminPage /> : fallback} />
        <Route path="/login" element={<Navigate to={landingFor(user.role, location)} replace />} />
        <Route path="*" element={fallback} />
      </Routes>
    </Page>
  );
}

export default function App() {
  return (
    <ThemeProvider>
    <I18nProvider>
      {/* The router wraps auth so login and logout can reset the URL. */}
      <BrowserRouter>
        <ServerWakeNotice />
        <AuthProvider>
          <Shell />
          <Toaster position="bottom-left" richColors closeButton visibleToasts={2} mobileOffset={{ bottom: 80 }} />
        </AuthProvider>
      </BrowserRouter>
    </I18nProvider>
    </ThemeProvider>
  );
}
