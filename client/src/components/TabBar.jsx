import { BookOpen, Building2, Route, ShieldCheck } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { useI18n } from '@/i18n';

// Phones only: the main screens one thumb away. Visitors get both checks on the home page; staff and agency
// roles work from the header menu, so they have no bar.
const TABS = {
  visitor: [['/', ShieldCheck, 'tab.check'], ['/directory', Building2, 'tab.agencies'], ['/guide', BookOpen, 'tab.guide'], ['/journey', Route, 'tab.journey']],
  worker: [['/scam-check', ShieldCheck, 'tab.check'], ['/directory', Building2, 'tab.agencies'], ['/guide', BookOpen, 'tab.guide'], ['/journey', Route, 'tab.journey']],
  nominee: [['/scam-check', ShieldCheck, 'tab.check'], ['/directory', Building2, 'tab.agencies'], ['/guide', BookOpen, 'tab.guide'], ['/sharing', Route, 'tab.shared']],
};

export const hasTabBar = user => !user || user.role in TABS;

export default function TabBar({ user }) {
  const { t } = useI18n();
  return (
    <nav aria-label={t('tab.label')} className="fixed inset-x-0 bottom-0 z-40 flex h-16 border-t border-gold/30 bg-ink sm:hidden print:hidden">
      {TABS[user?.role ?? 'visitor'].map(([to, Icon, key]) => (
        <NavLink
          key={to} to={to} end
          className={({ isActive }) => cn(
            'flex flex-1 flex-col items-center justify-center gap-1 border-t-2 border-transparent text-xs text-[#C9D6CC] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-gold',
            isActive && 'border-gold font-semibold text-[#F4D58D]',
          )}
        >
          <Icon className="size-5" aria-hidden="true" />{t(key)}
        </NavLink>
      ))}
    </nav>
  );
}
