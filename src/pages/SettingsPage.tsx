import { useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Cloud,
  CloudUpload,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Sliders,
  Trash2,
  Upload,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AppSettings, PointsConfig, TeamProfile } from '../types';
import { POINTS_PRESETS } from '../utils/scoring';
import { compressLogoImage } from '../services/ocr/preprocess';
import { isVisionApiConfigured } from '../services/ocr/visionProvider';
import { TeamAvatar } from '../components/TeamAvatar';

interface SettingsPageProps {
  user: User | null;
  teams: TeamProfile[];
  activeTeam: TeamProfile;
  settings: AppSettings;
  pendingSyncCount: number;
  localGuestCount: number;
  onUpdateTeam: (team: TeamProfile) => void;
  onCreateTeam: (name: string) => void;
  onSwitchTeam: (teamId: string) => void;
  onDeleteTeam: (teamId: string) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onUpdatePointsConfig: (cfg: PointsConfig) => void;
  onOpenAuth: () => void;
  onSignOut: () => void;
  onMergeLocalToCloud: () => void;
  onFlushSyncQueue: () => void;
  onClearLocalCache: () => void;
  onRequestConfirm: (opts: {
    title: string;
    message: string;
    confirmLabel?: string;
    danger?: boolean;
    onConfirm: () => void;
  }) => void;
  onTapSound: (tone?: 'tap' | 'success' | 'warn') => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', title: string, description?: string) => void;
}

export function SettingsPage({
  user,
  teams,
  activeTeam,
  settings,
  pendingSyncCount,
  localGuestCount,
  onUpdateTeam,
  onCreateTeam,
  onSwitchTeam,
  onDeleteTeam,
  onUpdateSettings,
  onUpdatePointsConfig,
  onOpenAuth,
  onSignOut,
  onMergeLocalToCloud,
  onFlushSyncQueue,
  onClearLocalCache,
  onRequestConfirm,
  onTapSound,
  onNotify,
}: SettingsPageProps) {
  const [newTeamName, setNewTeamName] = useState('');
  const logoInputRef = useRef<HTMLInputElement>(null);
  const visionAvailable = isVisionApiConfigured();

  async function handleLogoUpload(file: File) {
    try {
      const dataUrl = await compressLogoImage(file);
      onUpdateTeam({ ...activeTeam, logoUrl: dataUrl, updatedAt: Date.now() });
      onTapSound('success');
      onNotify('success', 'Team logo updated');
    } catch {
      onNotify('error', 'Could not read logo image');
    }
  }

  function handlePlayerNameChange(idx: number, val: string) {
    const players: [string, string, string, string] = [...activeTeam.players] as [
      string,
      string,
      string,
      string,
    ];
    players[idx] = val;
    onUpdateTeam({ ...activeTeam, players, updatedAt: Date.now() });
  }

  function handlePlacementPointChange(rank: number, val: number) {
    onUpdatePointsConfig({
      ...settings.pointsConfig,
      id: 'custom',
      name: 'Custom Rules',
      placementPoints: {
        ...settings.pointsConfig.placementPoints,
        [rank]: Math.max(0, Math.floor(val || 0)),
      },
    });
  }

  return (
    <div className="space-y-4 animate-slide-in">
      {/* 1. Team / Squad Profiles (Team Name clearly editable right at top!) */}
      <section className="glass-card rounded-2xl p-5 neon-top-edge space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-black uppercase tracking-wider text-white border-l-4 border-[#00ffcc] pl-3 inline-flex items-center gap-2">
            <Users className="w-4 h-4 text-[#00ffcc]" />
            Team Profile &amp; Squads
          </h2>
        </div>

        {/* Team switcher chips */}
        <div className="flex flex-wrap gap-2">
          {teams.map((t) => {
            const active = t.id === activeTeam.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  onTapSound();
                  onSwitchTeam(t.id);
                }}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition ${
                  active
                    ? 'bg-[#00ffcc]/15 border-[#00ffcc] text-[#00ffcc]'
                    : 'bg-[#1a1a1a] border-white/10 text-neutral-300 hover:border-white/25'
                }`}
              >
                <TeamAvatar name={t.name} tag={t.tag} logoUrl={t.logoUrl} size="sm" className="w-5 h-5 text-[9px] rounded" />
                {t.name}
              </button>
            );
          })}
        </div>

        {/* Active Team Editor */}
        <div className="rounded-xl bg-[#111] border border-white/10 p-4 space-y-4">
          <div className="flex items-center gap-4">
            <div className="relative group">
              <TeamAvatar
                name={activeTeam.name}
                tag={activeTeam.tag}
                logoUrl={activeTeam.logoUrl}
                size="lg"
              />
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="mt-1.5 w-full text-[10px] font-bold uppercase tracking-wider text-[#00ffcc] hover:underline flex items-center justify-center gap-1 cursor-pointer"
              >
                <Upload className="w-3 h-3" /> Logo
              </button>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) handleLogoUpload(f);
                }}
              />
            </div>

            <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label
                  htmlFor="active-team-name"
                  className="block text-[11px] font-bold uppercase tracking-wider text-[#00ffcc] mb-1"
                >
                  Team Name
                </label>
                <input
                  id="active-team-name"
                  type="text"
                  maxLength={32}
                  value={activeTeam.name}
                  onChange={(e) =>
                    onUpdateTeam({ ...activeTeam, name: e.target.value, updatedAt: Date.now() })
                  }
                  placeholder="Enter your team name…"
                  className="w-full p-2.5 bg-[#1a1a1a] border border-[#00ffcc]/40 focus:border-[#00ffcc] rounded-xl text-sm font-bold text-white"
                />
              </div>
              <div>
                <label
                  htmlFor="active-team-tag"
                  className="block text-[11px] font-bold uppercase tracking-wider text-neutral-400 mb-1"
                >
                  Tag
                </label>
                <input
                  id="active-team-tag"
                  type="text"
                  maxLength={4}
                  value={activeTeam.tag}
                  onChange={(e) =>
                    onUpdateTeam({
                      ...activeTeam,
                      tag: e.target.value.toUpperCase(),
                      updatedAt: Date.now(),
                    })
                  }
                  placeholder="TAG"
                  className="w-full p-2.5 bg-[#1a1a1a] border border-white/15 rounded-xl text-sm font-bold uppercase text-white"
                />
              </div>
            </div>
          </div>

          {/* Roster (4 players + sub) */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {activeTeam.players.map((p, idx) => (
              <div key={idx}>
                <label className="block text-[10px] uppercase tracking-wider text-neutral-500 mb-1">
                  Player {idx + 1}
                </label>
                <input
                  type="text"
                  maxLength={20}
                  value={p}
                  onChange={(e) => handlePlayerNameChange(idx, e.target.value)}
                  className="w-full px-2.5 py-2 bg-[#1a1a1a] border border-white/10 rounded-lg text-xs text-white"
                />
              </div>
            ))}
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-neutral-500 mb-1">
                Substitute
              </label>
              <input
                type="text"
                maxLength={20}
                value={activeTeam.substitute}
                onChange={(e) =>
                  onUpdateTeam({ ...activeTeam, substitute: e.target.value, updatedAt: Date.now() })
                }
                className="w-full px-2.5 py-2 bg-[#1a1a1a] border border-white/10 rounded-lg text-xs text-white"
              />
            </div>
          </div>

          {teams.length > 1 && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() =>
                  onRequestConfirm({
                    title: 'Delete team profile?',
                    message: `Remove "${activeTeam.name}" from your saved teams? Past history records keep the team name used at save time.`,
                    confirmLabel: 'Delete Team',
                    danger: true,
                    onConfirm: () => onDeleteTeam(activeTeam.id),
                  })
                }
                className="text-xs font-semibold text-red-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete this team
              </button>
            </div>
          )}
        </div>

        {/* Create new team */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const clean = newTeamName.trim();
            if (!clean) return;
            onCreateTeam(clean);
            setNewTeamName('');
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            maxLength={32}
            value={newTeamName}
            onChange={(e) => setNewTeamName(e.target.value)}
            placeholder="Add another squad/team name…"
            className="flex-1 px-3 py-2.5 bg-[#1a1a1a] border border-white/10 rounded-xl text-sm text-white"
          />
          <button
            type="submit"
            className="px-4 py-2.5 rounded-xl bg-[#00ffcc]/15 hover:bg-[#00ffcc] border border-[#00ffcc]/40 text-[#00ffcc] hover:text-black text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer transition"
          >
            <Plus className="w-4 h-4" /> Add
          </button>
        </form>
      </section>

      {/* 2. Customizable Points Table */}
      <section className="glass-card rounded-2xl p-5 space-y-4">
        <h2 className="text-base font-black uppercase tracking-wider text-white border-l-4 border-[#00ffcc] pl-3 inline-flex items-center gap-2">
          <Sliders className="w-4 h-4 text-[#00ffcc]" />
          Points Table &amp; Matches
        </h2>

        {/* Presets */}
        <div className="flex flex-wrap gap-2">
          {POINTS_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                onTapSound();
                onUpdatePointsConfig({
                  ...preset,
                  matchCount: settings.pointsConfig.matchCount,
                  placementPoints: { ...preset.placementPoints },
                });
                onNotify('info', 'Preset applied', preset.name);
              }}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition ${
                settings.pointsConfig.id === preset.id
                  ? 'bg-[#00ffcc]/15 border-[#00ffcc] text-[#00ffcc]'
                  : 'bg-[#1a1a1a] border-white/10 text-neutral-300 hover:border-white/25'
              }`}
            >
              {preset.name}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] uppercase tracking-wider text-neutral-400 mb-1">
              Matches per Session (1–12)
            </label>
            <input
              type="number"
              min={1}
              max={12}
              value={settings.pointsConfig.matchCount}
              onChange={(e) => {
                const n = Math.max(1, Math.min(12, Math.floor(Number(e.target.value) || 6)));
                onUpdatePointsConfig({ ...settings.pointsConfig, matchCount: n });
              }}
              className="w-full p-2.5 bg-[#1a1a1a] border border-white/15 rounded-xl text-sm text-white font-bold"
            />
          </div>
          <div>
            <label className="block text-[11px] uppercase tracking-wider text-neutral-400 mb-1">
              Points per Kill
            </label>
            <input
              type="number"
              min={0}
              max={10}
              step={0.5}
              value={settings.pointsConfig.killPoints}
              onChange={(e) => {
                const kp = Math.max(0, Number(e.target.value) || 0);
                onUpdatePointsConfig({
                  ...settings.pointsConfig,
                  id: 'custom',
                  name: 'Custom Rules',
                  killPoints: kp,
                });
              }}
              className="w-full p-2.5 bg-[#1a1a1a] border border-white/15 rounded-xl text-sm text-white font-bold"
            />
          </div>
        </div>

        <div>
          <div className="text-[11px] uppercase tracking-wider text-neutral-400 mb-2">
            Placement Points (Rank 1–12)
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
            {Array.from({ length: 12 }, (_, i) => i + 1).map((rank) => (
              <div key={rank} className="bg-[#111] border border-white/10 rounded-lg p-2">
                <label className="block text-[10px] font-bold text-[#00ffcc] mb-1">
                  #{rank}
                </label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={settings.pointsConfig.placementPoints[rank] ?? 0}
                  onChange={(e) => handlePlacementPointChange(rank, Number(e.target.value))}
                  className="w-full bg-[#1a1a1a] border border-white/10 rounded px-2 py-1 text-xs font-bold text-white"
                />
              </div>
            ))}
          </div>
          <p className="text-[11px] text-neutral-500 mt-2">
            Past history records keep their original points snapshot and never change retroactively.
          </p>
        </div>
      </section>

      {/* 3. Account & Cloud Sync */}
      <section className="glass-card rounded-2xl p-5 space-y-3">
        <h2 className="text-base font-black uppercase tracking-wider text-white border-l-4 border-[#00ffcc] pl-3 inline-flex items-center gap-2">
          <Cloud className="w-4 h-4 text-[#00ffcc]" />
          Account &amp; Cloud Sync
        </h2>

        {user ? (
          <div className="rounded-xl bg-[#111] border border-[#00ffcc]/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-sm font-bold text-white">
                {user.displayName || user.email || 'Signed In'}
              </div>
              <div className="text-xs text-[#00ffcc]">{user.email}</div>
            </div>
            <div className="flex flex-wrap gap-2">
              {localGuestCount > 0 && (
                <button
                  type="button"
                  onClick={onMergeLocalToCloud}
                  className="px-3 py-2 rounded-xl bg-[#00ffcc]/15 hover:bg-[#00ffcc] border border-[#00ffcc]/40 text-[#00ffcc] hover:text-black text-xs font-bold uppercase inline-flex items-center gap-1.5 cursor-pointer transition"
                >
                  <CloudUpload className="w-3.5 h-3.5" />
                  Merge {localGuestCount} Local
                </button>
              )}
              {pendingSyncCount > 0 && (
                <button
                  type="button"
                  onClick={onFlushSyncQueue}
                  className="px-3 py-2 rounded-xl bg-amber-400/15 border border-amber-400/40 text-amber-300 text-xs font-bold uppercase inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Sync {pendingSyncCount} Pending
                </button>
              )}
              <button
                type="button"
                onClick={onSignOut}
                className="px-3 py-2 rounded-xl bg-[#222] hover:bg-red-500/80 border border-white/10 text-xs font-bold uppercase text-white inline-flex items-center gap-1.5 cursor-pointer transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-xl bg-[#111] border border-white/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-sm font-bold text-white">Guest Mode (Works Offline)</div>
              <div className="text-xs text-neutral-400">
                Scores autosave locally with zero setup. Sign in anytime to sync privately to the cloud.
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-4 py-2.5 rounded-xl bg-[#00ffcc] hover:bg-[#33ffd6] text-black text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition"
            >
              <LogIn className="w-4 h-4" />
              Sign In
            </button>
          </div>
        )}
      </section>

      {/* 4. Preferences */}
      <section className="glass-card rounded-2xl p-5 space-y-3">
        <h2 className="text-base font-black uppercase tracking-wider text-white border-l-4 border-[#00ffcc] pl-3">
          Preferences
        </h2>

        <div className="space-y-2.5">
          <label className="flex items-center justify-between p-3 rounded-xl bg-[#111] border border-white/10 cursor-pointer">
            <span className="inline-flex items-center gap-2 text-sm text-white font-medium">
              {settings.soundEnabled ? (
                <Volume2 className="w-4 h-4 text-[#00ffcc]" />
              ) : (
                <VolumeX className="w-4 h-4 text-neutral-500" />
              )}
              Tap &amp; Notification Sounds
            </span>
            <input
              type="checkbox"
              checked={settings.soundEnabled}
              onChange={(e) => onUpdateSettings({ soundEnabled: e.target.checked })}
              className="w-4 h-4 accent-[#00ffcc]"
            />
          </label>

          <label className="flex items-center justify-between p-3 rounded-xl bg-[#111] border border-white/10 cursor-pointer">
            <span className="text-sm text-white font-medium">
              Auto-advance to next match after OCR confirm
            </span>
            <input
              type="checkbox"
              checked={settings.autoAdvanceAfterOcr}
              onChange={(e) => onUpdateSettings({ autoAdvanceAfterOcr: e.target.checked })}
              className="w-4 h-4 accent-[#00ffcc]"
            />
          </label>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-[#111] border border-white/10">
            <div>
              <div className="text-sm text-white font-medium">Screenshot OCR Engine</div>
              <div className="text-[11px] text-neutral-400">
                {visionAvailable
                  ? 'AI Vision Proxy is configured.'
                  : 'Using free offline Tesseract.js (no API key required).'}
              </div>
            </div>
            <select
              value={settings.ocrEngine}
              onChange={(e) =>
                onUpdateSettings({ ocrEngine: e.target.value as 'tesseract' | 'vision' })
              }
              className="px-3 py-2 bg-[#1a1a1a] border border-white/15 rounded-lg text-xs text-white"
            >
              <option value="tesseract">Tesseract.js (Offline Free)</option>
              <option value="vision" disabled={!visionAvailable}>
                AI Vision Proxy {visionAvailable ? '' : '(Not Configured)'}
              </option>
            </select>
          </div>
        </div>

        <div className="pt-2">
          <button
            type="button"
            onClick={() =>
              onRequestConfirm({
                title: 'Clear local data?',
                message:
                  'This clears local draft, local guest history, and saved teams on this device. Cloud records stay safe.',
                confirmLabel: 'Clear Local',
                danger: true,
                onConfirm: onClearLocalCache,
              })
            }
            className="text-xs font-semibold text-red-400 hover:underline inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset local device data
          </button>
        </div>
      </section>
    </div>
  );
}
