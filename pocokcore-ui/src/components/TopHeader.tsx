import React, { useState } from 'react';
import { ChevronDown, Download, Terminal, X } from 'lucide-react';
import { APP_VERSION } from '../config';
import type { ModelOption } from '../types';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

const MODEL_OPTIONS: ModelOption[] = [
  'Gemini 3.5 Flash-Lite',
  'Gemini 4 Hydrogen',
  'Gemini 4 Neon',
  'Gemini 4 Carbon',
  'Claude Fable 5.2',
];

export interface TopHeaderProps {
  selectedModel: ModelOption;
  onSelectModel: (model: ModelOption) => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  selectedModel,
  onSelectModel,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const isOnline = useOnlineStatus();
  const [showInstallHelp, setShowInstallHelp] = useState(false);

  const handleInstallClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowInstallHelp(true);
    }
  };

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-[#30363d] bg-[#0d1117]/92 backdrop-blur-md pt-safe">
        <div className="mx-auto flex h-13 max-w-5xl items-center justify-between gap-2 px-3 sm:px-5">
          {/* Left: Brand + Version Badge + Tailscale Live Status */}
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#30363d] bg-[#161b22] text-[#58a6ff]">
              <Terminal className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center sm:gap-2 min-w-0">
              <div className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="text-sm sm:text-[15px] font-bold leading-tight tracking-tight text-[#e6edf3]">
                  PocokCore
                </span>
                <span
                  aria-label={`Alkalmazás verzió ${APP_VERSION}`}
                  className="rounded border border-[#30363d] bg-[#161b22] px-1.5 py-0.5 font-mono text-[10px] font-medium leading-none text-[#8b949e]"
                >
                  {APP_VERSION}
                </span>
              </div>
              <span className="hidden sm:inline text-[#484f58]" aria-hidden="true">
                ·
              </span>
              <div
                className="flex items-center gap-1.5 whitespace-nowrap leading-tight"
                role="status"
                aria-live="polite"
              >
                <span
                  className={`h-1.5 w-1.5 sm:h-2 sm:w-2 shrink-0 rounded-full ${
                    isOnline
                      ? 'bg-[#3fb950] animate-pulse'
                      : 'bg-[#d29922]'
                  }`}
                  aria-hidden="true"
                />
                <span
                  className={`font-mono text-[10px] sm:text-[11px] font-medium ${
                    isOnline ? 'text-[#3fb950]' : 'text-[#d29922]'
                  }`}
                >
                  {isOnline ? 'Tailscale OK' : 'Offline Cache'}
                </span>
              </div>
            </div>
          </div>

          {/* Right: Compact Model Selector + PWA Install */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {!isInstalled && (
              <button
                type="button"
                onClick={handleInstallClick}
                aria-label="PocokCore PWA telepítése"
                title="Alkalmazás telepítése kezdőképernyőre"
                className="flex h-9 w-9 sm:w-auto sm:px-2.5 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#30363d] bg-[#161b22] text-xs font-medium text-[#8b949e] hover:border-[#58a6ff]/60 hover:text-[#e6edf3] focus-visible:outline-2 focus-visible:outline-[#58a6ff] transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-[#58a6ff]" aria-hidden="true" />
                <span className="hidden sm:inline whitespace-nowrap">PWA</span>
              </button>
            )}

            <div className="relative flex items-center shrink-0">
              <label htmlFor="pocok-model-select" className="sr-only">
                AI modell kiválasztása
              </label>
              <select
                id="pocok-model-select"
                value={selectedModel}
                onChange={(e) => onSelectModel(e.target.value as ModelOption)}
                className="h-9 w-[138px] sm:w-[192px] appearance-none rounded-lg border border-[#30363d] bg-[#161b22] pl-2.5 pr-6 font-mono text-[11px] sm:text-xs font-medium text-[#e6edf3] hover:border-[#58a6ff]/60 focus-visible:outline-2 focus-visible:outline-[#58a6ff] transition-colors truncate cursor-pointer"
              >
                {MODEL_OPTIONS.map((model) => (
                  <option key={model} value={model} className="bg-[#161b22] text-[#e6edf3]">
                    {model}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-[#8b949e]"
                aria-hidden="true"
              />
            </div>
          </div>
        </div>
      </header>

      {showInstallHelp && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-dialog-title"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#30363d] bg-[#161b22] p-5">
            <div className="flex items-center justify-between">
              <h2
                id="pwa-install-dialog-title"
                className="text-base font-semibold text-[#e6edf3]"
              >
                PocokCore telepítése PWA-ként
              </h2>
              <button
                type="button"
                onClick={() => setShowInstallHelp(false)}
                aria-label="Telepítési ablak bezárása"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#8b949e] hover:bg-[#21262d] hover:text-[#e6edf3]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2.5 text-sm leading-relaxed text-[#8b949e]">
              {isIOS
                ? 'Safari böngészőben koppints a Megosztás ikonra alul, majd válaszd a „Főképernyőhöz adás” lehetőséget a teljes képernyős PocokCore módhoz.'
                : 'Nyisd meg a böngésző jobb felső menüjét (⋮), majd válaszd az „Alkalmazás telepítése” vagy „Kezdőképernyőhöz adás” opciót.'}
            </p>
            <button
              type="button"
              onClick={() => setShowInstallHelp(false)}
              className="mt-4 h-11 w-full rounded-xl bg-[#58a6ff] text-sm font-semibold text-[#0d1117] hover:bg-[#79c0ff] transition-colors"
            >
              Rendben
            </button>
          </div>
        </div>
      )}
    </>
  );
};
