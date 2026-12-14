import { cn } from '@/lib/utils';

// Gold magnifier with an ink check: "is it true?", checked. The same drawing is public/favicon.svg.
export function BrandMark({ className, check = true, fill = '#B9841C', ink = '#0D2B22' }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className={className}>
      <path d="M21.5 21.5 L28.5 28.5" stroke={fill} strokeWidth="4.5" strokeLinecap="round" />
      <circle cx="13.5" cy="13.5" r="11" fill={fill} />
      {check && <path d="M8.5 13.8 L12 17.3 L18.5 10" stroke={ink} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

// `size="lg"` is the login-page lockup: 1.5x the nav size with a slight slant,
// capped by screen width so it always fits on small phones.
export default function Brand({ className, subtitle = true, tone = 'dark', size = 'md' }) {
  const large = size === 'lg';
  return (
    <span className={cn('flex items-center', large ? 'gap-3' : 'gap-2.5', className)}>
      <BrandMark className={cn('shrink-0', large ? 'h-auto w-[min(42px,12vw)]' : 'size-[28px] sm:size-[32px]')} />
      <span className="leading-none">
        <span
          className={cn(
            'block font-heading font-bold',
            large ? 'origin-bottom-left -skew-x-8 text-[min(calc(clamp(17px,1.6vw,20px)*1.5),8.4vw)] leading-[1.05] tracking-[-0.01em]' : 'text-[17px] sm:text-[19px]',
            tone === 'dark' ? 'text-[#EDEFE4]' : 'text-foreground',
          )}
        >
          {large ? 'SHOTTI KINA' : 'সত্যি কিনা'}
        </span>
        {subtitle && (
          <span className={cn('mt-0.5 block', large ? 'mt-1 text-[13.5px]' : 'text-[11px]', tone === 'dark' ? 'text-[#9FB3A7]' : 'text-muted-foreground')}>
            {large ? 'সত্যি কিনা' : 'ShottiKina'}
          </span>
        )}
      </span>
    </span>
  );
}
