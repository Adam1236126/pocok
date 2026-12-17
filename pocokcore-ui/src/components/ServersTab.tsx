import React from 'react';
import {
  BellOff,
  Box,
  Cpu,
  HardDrive,
  Server,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type { DashboardData, ServerTicket, TicketSeverity } from '../types';

export interface ServersTabProps {
  data: DashboardData;
  onAnalyzeTicket: (ticket: ServerTicket) => Promise<void>;
  onToggleQuietWindow: () => void;
}

export const ServersTab: React.FC<ServersTabProps> = ({
  data,
  onAnalyzeTicket,
  onToggleQuietWindow,
}) => {
  const severityColor = (sev: TicketSeverity) => {
    if (sev === 'Critical') return 'text-[#f85149]';
    if (sev === 'High') return 'text-[#d29922]';
    return 'text-[#58a6ff]';
  };

  return (
    <div className="flex flex-col gap-4 pb-4">
      {/* 1. Server Quiet Window Banner / Switch */}
      <section
        aria-label="Szerveres csendes ablak beállítás"
        className="rounded-2xl border border-[#30363d] bg-[#161b22] p-4"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#30363d] bg-[#0d1117] text-[#58a6ff]">
              <BellOff className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-semibold text-[#e6edf3]">
                Szerveres Csendes Ablak (Naptár szinkron)
              </h1>
              <p className="mt-0.5 text-xs text-[#8b949e]">
                {data.quietWindowEnabled
                  ? data.quietWindowReason
                  : 'Minden PocokPanel értesítés (Medium / High / Critical) azonnal aktív'}
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={data.quietWindowEnabled}
            aria-label="Szerveres Csendes Ablak kapcsoló"
            onClick={onToggleQuietWindow}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#58a6ff] ${
              data.quietWindowEnabled
                ? 'border-[#3fb950] bg-[#3fb950]'
                : 'border-[#30363d] bg-[#0d1117]'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-[#0d1117] transition-transform ${
                data.quietWindowEnabled
                  ? 'translate-x-6'
                  : 'translate-x-1 bg-[#8b949e]'
              }`}
            />
          </button>
        </div>
      </section>

      {/* 2. Two Server Cards: recskszerver & Azure VM */}
      <section
        aria-label="Szerver telemetria kártyák"
        className="grid grid-cols-1 md:grid-cols-2 gap-4"
      >
        {data.servers.map((srv) => {
          const ramPercent = Math.min(
            100,
            Math.round((srv.ramUsedGb / srv.ramTotalGb) * 100)
          );
          return (
            <article
              key={srv.id}
              className="rounded-2xl border border-[#30363d] bg-[#161b22] p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Server
                      className="h-4 w-4 text-[#58a6ff] shrink-0"
                      aria-hidden="true"
                    />
                    <h2 className="font-mono text-base font-bold text-[#e6edf3] truncate">
                      {srv.name}
                    </h2>
                  </div>
                  <p className="mt-0.5 font-mono text-xs text-[#8b949e] truncate">
                    {srv.host}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 font-mono text-xs font-semibold shrink-0">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      srv.online ? 'bg-[#3fb950]' : 'bg-[#f85149]'
                    }`}
                    aria-hidden="true"
                  />
                  <span className={srv.online ? 'text-[#3fb950]' : 'text-[#f85149]'}>
                    {srv.online ? 'Online' : 'Offline'}
                  </span>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between border-y border-[#30363d] py-2 text-xs text-[#8b949e]">
                <span>
                  Uptime:{' '}
                  <strong className="font-mono font-medium text-[#e6edf3] tabular-nums">
                    {srv.uptime}
                  </strong>
                </span>
                <span className="flex items-center gap-1 font-mono text-[#3fb950] tabular-nums">
                  <Box className="h-3.5 w-3.5" aria-hidden="true" />
                  {srv.containersRunning}/{srv.containersTotal} fut
                </span>
              </div>

              {/* CPU / RAM / Disk Bars */}
              <div className="mt-3.5 space-y-3 font-mono text-xs tabular-nums">
                {/* CPU */}
                <div>
                  <div className="flex items-center justify-between text-[#8b949e]">
                    <span className="flex items-center gap-1.5">
                      <Cpu className="h-3.5 w-3.5 text-[#58a6ff]" aria-hidden="true" />
                      CPU terhelés
                    </span>
                    <span className="font-semibold text-[#e6edf3]">
                      {srv.cpuPercent}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#0d1117]">
                    <div
                      className="h-full rounded-full bg-[#58a6ff]"
                      style={{ width: `${srv.cpuPercent}%` }}
                    />
                  </div>
                </div>

                {/* RAM */}
                <div>
                  <div className="flex items-center justify-between text-[#8b949e]">
                    <span>RAM használat</span>
                    <span className="font-semibold text-[#e6edf3]">
                      {srv.ramUsedGb.toFixed(1)} / {srv.ramTotalGb} GB ({ramPercent}%)
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#0d1117]">
                    <div
                      className={`h-full rounded-full ${
                        ramPercent > 75 ? 'bg-[#d29922]' : 'bg-[#3fb950]'
                      }`}
                      style={{ width: `${ramPercent}%` }}
                    />
                  </div>
                </div>

                {/* Disk */}
                <div>
                  <div className="flex items-center justify-between text-[#8b949e]">
                    <span className="flex items-center gap-1.5">
                      <HardDrive className="h-3.5 w-3.5 text-[#8b949e]" aria-hidden="true" />
                      Lemezterület
                    </span>
                    <span className="font-semibold text-[#e6edf3]">
                      {srv.diskPercent}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#0d1117]">
                    <div
                      className="h-full rounded-full bg-[#58a6ff]/80"
                      style={{ width: `${srv.diskPercent}%` }}
                    />
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </section>

      {/* 3. Open Tickets from PocokPanel */}
      <section
        aria-label="Nyitott PocokPanel hibajegyek"
        className="rounded-2xl border border-[#30363d] bg-[#161b22] p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert className="h-4 w-4 text-[#d29922] shrink-0" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[#e6edf3] truncate">
              Nyitott Hibajegyek (PocokPanel)
            </h2>
          </div>
          <span className="shrink-0 font-mono text-xs text-[#8b949e] tabular-nums whitespace-nowrap">
            {data.tickets.length} aktív jegy
          </span>
        </div>

        <div className="mt-3 space-y-3">
          {data.tickets.map((ticket) => (
            <article
              key={ticket.id}
              className="rounded-xl border border-[#30363d] bg-[#0d1117] p-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className={`font-mono font-bold ${severityColor(ticket.severity)}`}>
                    {ticket.severity}
                  </span>
                  <span className="text-[#484f58]" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono text-[#e6edf3]">{ticket.server}</span>
                  <span className="text-[#484f58]" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono text-[#8b949e]">{ticket.id}</span>
                </div>
                <span className="font-mono text-[11px] text-[#8b949e] tabular-nums">
                  {ticket.timestamp}
                </span>
              </div>

              <h3 className="mt-1.5 text-sm font-semibold text-[#e6edf3]">
                {ticket.title}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#8b949e]">
                {ticket.summary}
              </p>

              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  onClick={() => onAnalyzeTicket(ticket)}
                  className="flex h-10 items-center gap-1.5 rounded-xl border border-[#58a6ff]/40 bg-[#58a6ff]/12 px-3.5 text-xs font-semibold text-[#58a6ff] hover:bg-[#58a6ff] hover:text-[#0d1117] transition-colors cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>✦ AI elemzés</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
};
