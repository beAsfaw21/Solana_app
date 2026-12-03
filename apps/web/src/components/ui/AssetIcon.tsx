import type { AssetSymbol } from '@pulse/shared';

interface AssetIconProps {
  asset: AssetSymbol;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_MAP = {
  sm: 'h-6 w-6',
  md: 'h-8 w-8',
  lg: 'h-10 w-10',
};

export function AssetIcon({ asset, size = 'md' }: AssetIconProps) {
  const cls = `${SIZE_MAP[size]} shrink-0 rounded-lg border border-white/[0.08] bg-[#080B14] flex items-center justify-center`;

  if (asset === 'SOL') {
    return (
      <div className={cls} aria-hidden="true">
        <svg viewBox="0 0 24 24" className="h-4 w-4">
          <defs>
            <linearGradient id="solGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#20C997" />
              <stop offset="100%" stopColor="#8B7CFF" />
            </linearGradient>
          </defs>
          <path d="M5 7h12l2-2H7L5 7zm14 4H7l-2 2h12l2-2zm-14 6h12l2-2H7l-2 2z" fill="url(#solGrad)" />
        </svg>
      </div>
    );
  }

  if (asset === 'BTC') {
    return (
      <div className={cls} aria-hidden="true">
        <svg viewBox="0 0 24 24" className="h-4 w-4">
          <circle cx="12" cy="12" r="9" fill="#F7931A" fillOpacity="0.18" />
          <path
            d="M10.5 7.5h2.6a2 2 0 0 1 0 4h-2.6v-4zm0 4h3a2.1 2.1 0 0 1 0 4.2h-3v-4.2zM9.2 6.5v11m2-12v1.5m2.2-1.5v1.5m-2.2 10v1.5m2.2-1.5v1.5"
            stroke="#F7931A"
            strokeWidth="1.5"
            strokeLinecap="round"
            fill="none"
          />
        </svg>
      </div>
    );
  }

  if (asset === 'ETH') {
    return (
      <div className={cls} aria-hidden="true">
        <svg viewBox="0 0 24 24" className="h-4 w-4">
          <polygon points="12,3 6.5,12.2 12,15.5 17.5,12.2" fill="#8B7CFF" fillOpacity="0.85" />
          <polygon points="12,21 6.5,13.6 12,16.9 17.5,13.6" fill="#F5F7FF" fillOpacity="0.7" />
        </svg>
      </div>
    );
  }

  if (asset === 'JUP') {
    return (
      <div className={cls} aria-hidden="true">
        <svg viewBox="0 0 24 24" className="h-4 w-4">
          <circle cx="12" cy="12" r="7.5" stroke="#20C997" strokeWidth="1.6" fill="none" />
          <path d="M5.5 14.5c4-3 9-3.5 13-1" stroke="#8B7CFF" strokeWidth="1.6" strokeLinecap="round" fill="none" />
          <circle cx="14.5" cy="9" r="1.4" fill="#20C997" />
        </svg>
      </div>
    );
  }

  return (
    <div className={cls} aria-hidden="true">
      <svg viewBox="0 0 24 24" className="h-4 w-4">
        <path
          d="M4 12h3.5l2-5 4 10 2.5-5H20"
          stroke="#8B7CFF"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </svg>
    </div>
  );
}
