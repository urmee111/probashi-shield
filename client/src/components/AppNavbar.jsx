import { ChevronsUpDown, LogOut, UserRound } from 'lucide-react';
import { NavLink, useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { notify } from '@/lib/notify';
import { DEMO_ACCOUNTS, apiError } from '@/api';
import { homeFor, useAuth } from '@/auth';
import { useI18n } from '@/i18n';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import Brand from './Brand';
import LanguageToggle from './LanguageToggle';
import ThemeToggle from './ThemeToggle';
import { RoleBadge, Spinner } from './shared';

const links = [
  { to: '/forensics', key: 'nav.forensics', roles: ['worker'] },
  { to: '/pathways', key: 'nav.pathways' },
  { to: '/journey', key: 'nav.journey', roles: ['worker', 'admin'] },
  { to: '/scam-check', key: 'nav.scam', roles: ['worker', 'nominee'], public: true },
  { to: '/directory', key: 'nav.directory', public: true },
  { to: '/guide', key: 'nav.guide', roles: ['worker', 'nominee', 'caseworker'], public: true },
  { to: '/risk', key: 's.risk', roles: ['worker', 'admin', 'agency'] },
  { to: '/complaints', key: 's.cases', roles: ['worker', 'admin', 'caseworker'] },
  { to: '/sharing', key: 's.sharing', roles: ['worker', 'nominee'] },
  { to: '/admin', key: 'nav.admin', roles: ['admin'] },
];

export const initials = name => name.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase();

function NavItems({ role }) {
  const { t } = useI18n();
  return links.filter(link => (role ? !link.roles || link.roles.includes(role) : link.public)).map(link => (
    <NavLink
      key={link.to}
      to={link.to}
      className={({ isActive }) => cn(
        'inline-flex h-11 shrink-0 items-center border-b-2 border-transparent pt-0.5 text-sm text-[#C9D6CC] transition-colors hover:border-gold/40 hover:text-[#EDEFE4] focus-visible:outline-2 focus-visible:outline-gold md:h-auto md:pb-1',
        isActive && 'border-gold font-semibold text-[#F4D58D] hover:text-[#F4D58D]',
      )}
    >
      {t(link.key)}
    </NavLink>
  ));
}

export default function AppNavbar() {
  const { user, logout, switchTo, switching } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();

  async function handleSwitch(account) {
    try {
      const next = await switchTo(account.email);
      notify({ variant: 'success', title: t('header.switched', { name: next.name }), body: t(`demo.${account.key}`) });
      navigate(homeFor(next.role));
    } catch (error) {
      notify({ variant: 'danger', title: t('header.switchFailed'), body: apiError(error).message });
    }
  }

  return (
    <header className="print:hidden sticky top-0 z-40 border-b border-gold/30 bg-ink text-[#EDEFE4]">
      <div className="mx-auto flex max-w-[1320px] items-center gap-4 px-4 py-3 md:gap-9 sm:px-8 md:py-[18px] lg:px-12">
        <NavLink to={user ? homeFor(user.role) : '/'} aria-label="সত্যি কিনা · ShottiKina" className="rounded-md focus-visible:outline-2 focus-visible:outline-gold"><Brand /></NavLink>
        <nav className="hidden items-center gap-4 min-[1400px]:flex" aria-label={t('nav.main')}><NavItems role={user?.role} /></nav>

        <div className="ml-auto flex items-center gap-1 sm:gap-5">
          <div className="flex items-center gap-1">
            <LanguageToggle tone="dark" />
            <ThemeToggle tone="dark" />
          </div>
          {!user ? (
            <NavLink to="/login" className="inline-flex h-10 items-center rounded-lg bg-gold px-4 text-sm font-semibold whitespace-nowrap text-[#10241C] transition hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold">{t('login.signIn')}</NavLink>
          ) : <DropdownMenu>
            <DropdownMenuTrigger className="flex h-11 items-center gap-2.5 rounded-lg px-1.5 text-left transition-colors hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-gold" aria-label={t('header.menu')}>
              <span className="grid size-[34px] shrink-0 place-items-center rounded-full bg-[#1F6B4C] font-heading text-[13px] font-bold">{initials(user.name)}</span>
              <span className="hidden leading-tight sm:block">
                <span className="block text-[13px] font-semibold">{user.name}</span>
                <span className="block text-[11px] text-[#9FB3A7]">{t(`role.${user.role}`, {}, t('s.caseworker'))}</span>
              </span>
              {switching ? <Spinner /> : <ChevronsUpDown className="hidden size-4 text-[#9FB3A7] sm:block" />}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              {!!DEMO_ACCOUNTS.length && <><DropdownMenuGroup>
                <DropdownMenuLabel>{t('header.switch')}</DropdownMenuLabel>
                {DEMO_ACCOUNTS.map(account => (
                  <DropdownMenuItem key={account.email} disabled={account.email === user.email} onClick={() => handleSwitch(account)}>
                    <Avatar size="sm"><AvatarFallback>{initials(account.name)}</AvatarFallback></Avatar>
                    <span className="flex-1 truncate">{account.name}</span>
                    <RoleBadge role={account.role} />
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
              <DropdownMenuSeparator /></>}
              <DropdownMenuItem onClick={() => navigate('/profile')}><UserRound />{t('nav.profile')}</DropdownMenuItem>
              <DropdownMenuItem onClick={logout}><LogOut />{t('header.logout')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>}
        </div>
      </div>
      {/* On phones a visitor has these same links in the tab bar. */}
      <nav className={cn('flex gap-5 overflow-x-auto border-t border-white/10 px-4 sm:px-8 min-[1400px]:hidden [&_a]:h-11', !user && 'max-sm:hidden')} aria-label={t('nav.main')}><NavItems role={user?.role} /></nav>
    </header>
  );
}
