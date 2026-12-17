import React from 'react';
import { FastForward, RotateCcw } from 'lucide-react';
import type { CoffeeBanStatus } from '../utils/coreLogic';

export interface CoffeeBanBannerProps {
  status: CoffeeBanStatus;
  onSimulateExpired: () => void;
  onResetBan: () => void;
  compact?: boolean;
}

export const CoffeeBanBanner: React.FC<CoffeeBanBannerProps> = ({
  status,
  onSimulateExpired,
  onResetBan,
  compact = false,
}) => {
  if (status.state === 'inactive') {
    return null;
  }

  const isActive = status.state === 'active';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-xl border p-3 transition-colors ${
        isActive
          ? 'border-[#d29922]/55 bg-[#d29922]/12 text-[#e6edf3]'
          : 'border-[#3fb950]/55 bg-[#3fb950]/12 text-[#e6edf3]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          {isActive ? (
            <>
              <p className="text-xs sm:text-[13px] font-semibold text-[#f0b72f]">
                ☕ Kávé tilalom aktív (Béres csepp miatt):{' '}
                <span className="font-mono font-bold tabular-nums text-[#e6edf3]">
                  még {status.countdownText}
                </span>
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-[#d29922] tabular-nums">
                {status.freeAtHHMM}-től szabad újra kávézni (vasfelszívódás védelme)
              </p>
            </>
          ) : (
            <>
              <p className="text-xs sm:text-[13px] font-semibold text-[#3fb950]">
                ☕ Kávé már iható
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-[#8b949e] tabular-nums">
                Letelt a 2 órás Béres Csepp felszívódási ablak ({status.freeAtHHMM} óta szabad)
              </p>
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isActive && (
            <button
              type="button"
              onClick={onSimulateExpired}
              title="2 óra leteltének szimulálása (teszt)"
              className="flex h-8 items-center gap-1 rounded-lg border border-[#d29922]/45 bg-[#0d1117]/80 px-2 text-[11px] font-medium text-[#f0b72f] hover:border-[#f0b72f] transition-colors whitespace-nowrap cursor-pointer"
            >
              <FastForward className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Teszt: lejárt</span>
            </button>
          )}
          <button
            type="button"
            onClick={onResetBan}
            title={compact ? 'Kávé-tilalom visszaállítása' : 'Időzítő törlése / visszaállítása'}
            className="flex h-8 items-center gap-1 rounded-lg border border-[#30363d] bg-[#0d1117]/80 px-2 text-[11px] font-medium text-[#8b949e] hover:border-[#58a6ff] hover:text-[#e6edf3] transition-colors whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>Visszaállítás</span>
          </button>
        </div>
      </div>
    </div>
  );
};
