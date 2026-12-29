import { forwardRef } from 'react';
import { Trophy } from 'lucide-react';
import type { PointsConfig, SessionTotals, TeamProfile } from '../types';
import { formatOrdinal, formatTime12h, WATERMARK_TEXT } from '../utils/scoring';
import { TeamAvatar } from './TeamAvatar';

interface ShareCardProps {
  team: TeamProfile;
  sessionName: string;
  sessionDate: string;
  lobbyTime: string;
  totals: SessionTotals;
  config: PointsConfig;
}

/**
 * Off-screen / previewable neon-themed card captured by html-to-image for sharing.
 */
export const ShareCard = forwardRef<HTMLDivElement, ShareCardProps>(
  ({ team, sessionName, sessionDate, lobbyTime, totals, config }, ref) => {
    return (
      <div
        ref={ref}
        style={{
          width: 560,
          background: 'radial-gradient(circle at top right, #0c2620 0%, #0d0d0d 55%, #070707 100%)',
          color: '#ffffff',
          fontFamily: "'Segoe UI', system-ui, sans-serif",
        }}
        className="rounded-2xl border border-[#00ffcc]/35 overflow-hidden shadow-2xl"
      >
        <div className="h-1.5 bg-gradient-to-r from-transparent via-[#00ffcc] to-transparent" />
        <div className="p-6">
          <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <TeamAvatar name={team.name} tag={team.tag} logoUrl={team.logoUrl} size="lg" />
              <div className="min-w-0">
                <div className="text-2xl font-black uppercase tracking-wider text-[#00ffcc] truncate">
                  {team.name.trim() || 'Your Squad'}
                </div>
                <div className="text-xs uppercase tracking-widest text-neutral-400 mt-0.5 truncate">
                  {sessionName} • {sessionDate} • {formatTime12h(lobbyTime)}
                </div>
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-[10px] uppercase tracking-widest text-neutral-400">Grand Total</div>
              <div className="text-5xl font-black text-[#00ffcc] leading-none mt-1">
                {totals.grandTotal}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2.5 my-4">
            {[
              { label: 'Placement', val: totals.placementTotal },
              { label: 'Kill Pts', val: totals.killTotal },
              { label: 'Kills', val: totals.totalKills },
              { label: 'Booyahs', val: totals.booyahs },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-xl bg-white/[0.04] border border-white/10 py-2.5 px-3 text-center"
              >
                <div className="text-[10px] uppercase tracking-wider text-neutral-400">{stat.label}</div>
                <div className="text-xl font-extrabold text-white mt-0.5">{stat.val}</div>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-white/10 overflow-hidden bg-black/35">
            <div className="grid grid-cols-5 text-[10px] font-bold uppercase tracking-wider text-[#00ffcc] bg-[#14201d] px-3.5 py-2">
              <div>Match</div>
              <div className="text-center">Rank</div>
              <div className="text-center">Pos Pts</div>
              <div className="text-center">Kills</div>
              <div className="text-right">Total</div>
            </div>
            {totals.matches.map((m) => (
              <div
                key={m.matchNumber}
                className="grid grid-cols-5 items-center px-3.5 py-2 text-sm border-t border-white/5"
              >
                <div className="font-semibold text-neutral-200 flex items-center gap-1.5">
                  M{m.matchNumber}
                  {m.isBooyah && <Trophy className="w-3.5 h-3.5 text-amber-400" />}
                </div>
                <div className="text-center text-neutral-300">
                  {m.placement > 0 ? formatOrdinal(m.placement) : '-'}
                </div>
                <div className="text-center text-neutral-400">{m.placementPoints}</div>
                <div className="text-center text-neutral-300">{m.kills}</div>
                <div className="text-right font-bold text-[#00ffcc]">{m.totalPoints}</div>
              </div>
            ))}
          </div>

          <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between text-[11px] text-neutral-400">
            <span>{config.name} • Kill = {config.killPoints} pt</span>
            <span className="font-semibold text-[#00ffcc]/80 tracking-wide">{WATERMARK_TEXT}</span>
          </div>
        </div>
      </div>
    );
  }
);
ShareCard.displayName = 'ShareCard';
