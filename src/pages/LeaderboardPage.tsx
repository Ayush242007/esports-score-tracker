import { useMemo, useState } from 'react';
import { FileSpreadsheet, Medal, Trophy } from 'lucide-react';
import type { SavedRecord } from '../types';
import { buildLeaderboard } from '../utils/scoring';
import { exportLeaderboardCsv } from '../services/export';
import { TeamAvatar } from '../components/TeamAvatar';

interface LeaderboardPageProps {
  records: SavedRecord[];
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', title: string, description?: string) => void;
}

export function LeaderboardPage({ records, onNotify }: LeaderboardPageProps) {
  const [sessionFilter, setSessionFilter] = useState<string>('all');

  const sessions = useMemo(() => {
    const s = new Set<string>();
    records.forEach((r) => {
      if (r.sessionName) s.add(r.sessionName);
    });
    return Array.from(s).sort();
  }, [records]);

  const filtered = useMemo(() => {
    if (sessionFilter === 'all') return records;
    return records.filter((r) => r.sessionName === sessionFilter);
  }, [records, sessionFilter]);

  const rows = useMemo(() => buildLeaderboard(filtered), [filtered]);

  return (
    <div className="space-y-4 animate-slide-in">
      <div className="glass-card rounded-2xl p-4 neon-top-edge flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-black uppercase tracking-wider text-white border-l-4 border-[#00ffcc] pl-3">
            Leaderboard
          </h2>
          <p className="text-xs text-neutral-400 pl-4 mt-0.5">
            Tie-breaker: Total Pts → Booyahs → Kills → Avg Rank
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={sessionFilter}
            onChange={(e) => setSessionFilter(e.target.value)}
            className="px-3 py-2 bg-[#1a1a1a] border border-white/15 rounded-xl text-xs font-semibold text-white"
            aria-label="Filter leaderboard by session"
          >
            <option value="all">All Sessions</option>
            {sessions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          {rows.length > 0 && (
            <button
              type="button"
              onClick={() => {
                exportLeaderboardCsv(rows, sessionFilter === 'all' ? 'All Sessions' : sessionFilter);
                onNotify('success', 'Leaderboard CSV exported');
              }}
              className="px-3 py-2 rounded-xl bg-[#1f1f1f] hover:bg-[#2a2a2a] border border-white/10 text-xs font-bold uppercase text-[#00ffcc] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              CSV
            </button>
          )}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="glass-card rounded-2xl p-10 text-center">
          <Trophy className="w-10 h-10 text-neutral-600 mx-auto mb-3" />
          <div className="text-sm font-bold text-white">No leaderboard standings yet</div>
          <p className="text-xs text-neutral-400 mt-1">
            Save records for one or more teams under the same session name to compare rankings.
          </p>
        </div>
      ) : (
        <div className="glass-card rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[540px]">
              <thead>
                <tr className="bg-[#0f1614] text-[10px] font-bold uppercase tracking-wider text-[#00ffcc] border-b border-white/10">
                  <th className="text-left py-3 px-4">Rank</th>
                  <th className="text-left py-3 px-3">Team</th>
                  <th className="text-center py-3 px-2">Matches</th>
                  <th className="text-center py-3 px-2">Booyahs</th>
                  <th className="text-center py-3 px-2">Place Pts</th>
                  <th className="text-center py-3 px-2">Kill Pts</th>
                  <th className="text-right py-3 px-4">Total</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const isTop = r.rank === 1;
                  const medalColor =
                    r.rank === 1
                      ? 'text-amber-300'
                      : r.rank === 2
                      ? 'text-neutral-300'
                      : r.rank === 3
                      ? 'text-orange-400'
                      : 'text-neutral-500';
                  return (
                    <tr
                      key={r.teamName}
                      className={`border-b border-white/5 last:border-0 transition hover:bg-white/[0.03] ${
                        isTop ? 'bg-[#00ffcc]/[0.04]' : ''
                      }`}
                    >
                      <td className="py-3 px-4 font-black">
                        <span className={`inline-flex items-center gap-1.5 ${medalColor}`}>
                          {r.rank <= 3 && <Medal className="w-4 h-4" />}#{r.rank}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2.5">
                          <TeamAvatar name={r.teamName} tag={r.teamTag} logoUrl={r.teamLogo} size="sm" />
                          <div>
                            <div className="font-bold text-white leading-tight">{r.teamName}</div>
                            <div className="text-[11px] text-neutral-500">
                              {r.sessions} {r.sessions === 1 ? 'session' : 'sessions'}
                              {r.avgPlacement ? ` • Avg #${r.avgPlacement}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="text-center py-3 px-2 text-neutral-300">{r.matchesPlayed}</td>
                      <td className="text-center py-3 px-2 text-amber-300 font-bold">{r.booyahs}</td>
                      <td className="text-center py-3 px-2 text-neutral-300">{r.placementPoints}</td>
                      <td className="text-center py-3 px-2 text-neutral-300">{r.killPoints}</td>
                      <td className="text-right py-3 px-4 font-black text-lg text-[#00ffcc]">
                        {r.totalPoints}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
