import React from 'react';
import {
  CalendarDays,
  Camera,
  Dumbbell,
  MessageSquare,
  Server,
} from 'lucide-react';
import type { TabId } from '../types';

export interface BottomNavProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  onQuickCameraTrigger: () => void;
  openTicketsCount: number;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onSelectTab,
  onQuickCameraTrigger,
  openTicketsCount,
}) => {
  const navBtnClass = (tab: TabId) =>
    `flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 transition-colors focus-visible:outline-2 focus-visible:outline-[#58a6ff] ${
      activeTab === tab
        ? 'text-[#58a6ff]'
        : 'text-[#8b949e] hover:text-[#e6edf3]'
    }`;

  return (
    <nav
      aria-label="Elsődleges navigáció"
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#30363d] bg-[#0d1117]/95 backdrop-blur-md pb-safe"
    >
      <div className="mx-auto grid h-15 max-w-5xl grid-cols-5 items-center px-2 sm:px-6">
        <button
          type="button"
          onClick={() => onSelectTab('chat')}
          aria-current={activeTab === 'chat' ? 'page' : undefined}
          className={navBtnClass('chat')}
        >
          <MessageSquare className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
            Briefing
          </span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('bulking')}
          aria-current={activeTab === 'bulking' ? 'page' : undefined}
          className={navBtnClass('bulking')}
        >
          <Dumbbell className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
            Tömegnövelés
          </span>
        </button>

        {/* Center Elevated Quick Camera Button */}
        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={onQuickCameraTrigger}
            aria-label="Gyors-kamera étel- vagy címkeelemzéshez"
            title="Ételfotó vagy címke gyors elemzése"
            className="-mt-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#58a6ff]/40 bg-[#58a6ff] text-[#0d1117] shadow-md shadow-[#58a6ff]/20 active:scale-95 hover:bg-[#79c0ff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58a6ff] transition-transform cursor-pointer"
          >
            <Camera className="h-5 w-5 stroke-[2.25]" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => onSelectTab('calendar')}
          aria-current={activeTab === 'calendar' ? 'page' : undefined}
          className={navBtnClass('calendar')}
        >
          <CalendarDays className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
            Naptár
          </span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('servers')}
          aria-current={activeTab === 'servers' ? 'page' : undefined}
          className={`${navBtnClass('servers')} relative`}
        >
          <div className="relative">
            <Server className="h-5 w-5 shrink-0" aria-hidden="true" />
            {openTicketsCount > 0 && (
              <span
                className="absolute -right-2 -top-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-[#d29922] px-1 font-mono text-[9px] font-bold text-[#0d1117] tabular-nums"
                aria-hidden="true"
              >
                {openTicketsCount}
              </span>
            )}
          </div>
          <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
            Szerverek
          </span>
        </button>
      </div>
    </nav>
  );
};
