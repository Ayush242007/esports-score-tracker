import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, Crown, Crosshair, Flame, Target, Trophy } from 'lucide-react';
import type { SavedRecord } from '../types';
import {
  calculateMatchScore,
  calculateSessionTotals,
  computePlayerStats,
  formatOrdinal,
} from '../utils/scoring';

interface StatsPageProps {
  records: SavedRecord[];
  activeTeamName: string;
}

export function StatsPage({ records, activeTeamName }: StatsPageProps) {
  const [teamFilter, setTeamFilter] = useState<string>('all');

  const teamNames = useMemo(() => {
    const s = new Set<string>();
    records.forEach((r) => {
      if (r.teamName) s.add(r.teamName);
    });
    return Array.from(s).sort();
  }, [records]);

  const filtered = useMemo(() => {
    if (teamFilter === 'all') return records;
    return records.filter((r) => r.teamName === teamFilter);
  }, [records, teamFilter]);

  const overview = useMemo(() => {
    let totalPoints = 0;
    let totalKills = 0;
    let booyahs = 0;
    let placementSum = 0;
    let placementCount = 0;
    let bestMatch = { pts: 0, label: '-', kills: 0, placement: 0 };
    const dist = Array.from({ length: 12 }, (_, i) => ({ rank: `#${i + 1}`, count: 0 }));
    const trend: Array<{ label: string; points: number; kills: number }> = [];

    const chronological = [...filtered].sort((a, b) => (a.id || 0) - (b.id || 0));

    for (const r of chronological) {
      const t = calculateSessionTotals(r.matches || {}, r.pointsConfigSnapshot);
      totalPoints += t.grandTotal;
      totalKills += t.totalKills;
      booyahs += t.booyahs;

      const rawLabel = (r.sessionName || r.sessionDate.slice(5)).trim();
      trend.push({
        label: rawLabel.length > 14 ? `${rawLabel.slice(0, 13)}…` : rawLabel,
        points: t.grandTotal,
        kills: t.totalKills,
      });

      for (const m of Object.values(r.matches || {})) {
        const sc = calculateMatchScore(m, r.pointsConfigSnapshot);
        if (sc.placement >= 1 && sc.placement <= 12) {
          placementSum += sc.placement;
          placementCount += 1;
          dist[sc.placement - 1].count += 1;
        }
        if (sc.hasData && sc.totalPoints >= bestMatch.pts) {
          bestMatch = {
            pts: sc.totalPoints,
            label: `M${m.matchNumber} (${r.sessionName})`,
            kills: sc.kills,
            placement: sc.placement,
          };
        }
      }
    }

    return {
      totalPoints,
      totalKills,
      booyahs,
      avgPlacement: placementCount > 0 ? Number((placementSum / placementCount).toFixed(2)) : 0,
      bestMatch,
      distribution: dist,
      trend,
      matchesPlayed: placementCount,
    };
  }, [filtered]);

  const playerStats = useMemo(() => computePlayerStats(filtered), [filtered]);

  return (
    <div className="space-y-4 animate-slide-in">
      {/* Header + team filter */}
      <div className="glass-card rounded-2xl p-4 neon-top-edge flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-black uppercase tracking-wider text-white border-l-4 border-[#00ffcc] pl-3">
            Stats Dashboard
          </h2>
          <p className="text-xs text-neutral-400 pl-4 mt-0.5">
            Performance insights across {filtered.length}{' '}
            {filtered.length === 1 ? 'session' : 'sessions'}
          </p>
        </div>
        <select
          value={teamFilter}
          onChange={(e) => setTeamFilter(e.target.value)}
          className="px-3 py-2 bg-[#1a1a1a] border border-white/15 rounded-xl text-xs font-semibold text-white"
          aria-label="Filter stats by team"
        >
          <option value="all">All Teams</option>
          {teamNames.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      {records.length === 0 ? (
        <div className="glass-card rounded-2xl p-10 text-center">
          <BarChart3 className="w-10 h-10 text-neutral-600 mx-auto mb-3" />
          <div className="text-sm font-bold text-white">No stats yet for {activeTeamName}</div>
          <p className="text-xs text-neutral-400 mt-1">
            Save your first session from the Track tab to unlock charts and MVP tracking.
          </p>
        </div>
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {[
              { label: 'Total Pts', value: overview.totalPoints, icon: Flame, accent: true },
              {
                label: 'Avg Rank',
                value: overview.avgPlacement ? `#${overview.avgPlacement}` : '-',
                icon: Target,
              },
              { label: 'Booyahs', value: overview.booyahs, icon: Trophy },
              { label: 'Total Kills', value: overview.totalKills, icon: Crosshair },
              {
                label: 'Best Match',
                value: overview.bestMatch.pts,
                sub:
                  overview.bestMatch.placement > 0
                    ? `${formatOrdinal(overview.bestMatch.placement)} • ${overview.bestMatch.kills}k`
                    : '',
                icon: Crown,
                wideMobile: true,
              },
            ].map((k) => {
              const Icon = k.icon;
              return (
                <div
                  key={k.label}
                  className={`glass-card rounded-2xl p-3.5 text-center flex flex-col items-center justify-center ${
                    'wideMobile' in k && k.wideMobile ? 'col-span-2 sm:col-span-1' : ''
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 mb-1.5 ${
                      k.accent ? 'text-[#00ffcc]' : 'text-neutral-400'
                    }`}
                  />
                  <div className="text-[10px] uppercase tracking-wider text-neutral-400">
                    {k.label}
                  </div>
                  <div
                    className={`text-2xl font-black mt-0.5 ${
                      k.accent ? 'text-[#00ffcc] glow-text' : 'text-white'
                    }`}
                  >
                    {k.value}
                  </div>
                  {k.sub && <div className="text-[10px] text-neutral-500 mt-0.5">{k.sub}</div>}
                </div>
              );
            })}
          </div>

          {/* Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="glass-card rounded-2xl p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-[#00ffcc] mb-3">
                Points Trend Across Sessions
              </div>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={overview.trend}>
                    <defs>
                      <linearGradient id="mintGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#00ffcc" stopOpacity={0.45} />
                        <stop offset="95%" stopColor="#00ffcc" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#222" />
                    <XAxis dataKey="label" stroke="#777" fontSize={11} />
                    <YAxis stroke="#777" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#141414',
                        border: '1px solid rgba(0,255,204,0.35)',
                        borderRadius: '10px',
                        color: '#fff',
                        fontSize: '12px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="points"
                      name="Total Points"
                      stroke="#00ffcc"
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#mintGrad)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="glass-card rounded-2xl p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-[#00ffcc] mb-3">
                Placement Distribution
              </div>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={overview.distribution}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#222" />
                    <XAxis dataKey="rank" stroke="#777" fontSize={11} />
                    <YAxis allowDecimals={false} stroke="#777" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#141414',
                        border: '1px solid rgba(0,255,204,0.35)',
                        borderRadius: '10px',
                        color: '#fff',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="count" name="Matches" fill="#00ffcc" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Per-Player Stats & MVP */}
          <div className="glass-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#00ffcc]">
                Player Kill Stats &amp; MVP
              </h3>
              <span className="text-[11px] text-neutral-500">
                From matches with per-player kills
              </span>
            </div>

            {playerStats.length === 0 ? (
              <p className="text-xs text-neutral-400 py-4 text-center">
                Enter optional per-player kills (or scan a scoreboard screenshot) to see player
                rankings and session MVP here.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-wider text-neutral-500 border-b border-white/10">
                      <th className="text-left py-2 pr-2">Player</th>
                      <th className="text-center py-2 px-2">Matches</th>
                      <th className="text-center py-2 px-2">Total Kills</th>
                      <th className="text-center py-2 px-2">Avg Kills</th>
                      <th className="text-right py-2 pl-2">Best</th>
                    </tr>
                  </thead>
                  <tbody>
                    {playerStats.map((p) => (
                      <tr key={p.name} className="border-b border-white/5 last:border-0">
                        <td className="py-2.5 pr-2 font-bold text-white flex items-center gap-2">
                          {p.name}
                          {p.isMvp && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 text-[10px] font-black uppercase">
                              <Crown className="w-3 h-3" /> MVP
                            </span>
                          )}
                        </td>
                        <td className="text-center py-2.5 px-2 text-neutral-300">
                          {p.matchesPlayed}
                        </td>
                        <td className="text-center py-2.5 px-2 font-black text-[#00ffcc]">
                          {p.totalKills}
                        </td>
                        <td className="text-center py-2.5 px-2 text-neutral-300">{p.avgKills}</td>
                        <td className="text-right py-2.5 pl-2 text-neutral-300">
                          {p.bestMatchKills}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
