import { useEffect, useState } from 'react';
import {
  Headphones,
  LogIn,
  Mic,
  MicOff,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trophy,
  Tv,
  Users,
  VolumeX,
  X,
} from './Icons';
import { CHASSIS_SPECS } from '../game/loadouts';
import { formatLapTime } from '../game/physics';
import { getTrackDefinition, TRACKS } from '../game/tracks';
import type { AuthUser, LeaderboardEntry, RoomStatePayload, RoomSummary } from '../game/types';
import type { VoiceMode, VoiceStatusSnapshot } from '../net/voiceChat';
import { EpicShieldIcon, getAuthProviderShortLabel, SocialProviderIcon } from './AuthModal';

interface EsportsHubModalProps {
  initialTab?: 'rooms' | 'leaderboard' | 'voice';
  connected: boolean;
  rooms: RoomSummary[];
  activeRoom: RoomStatePayload | null;
  selectedTrackId: string;
  voiceStatus: VoiceStatusSnapshot;
  authUser: AuthUser | null;
  onOpenAuth: (view: 'login' | 'register' | 'account' | 'eos') => void;
  onCreateRoom: (name: string, trackId: string, aiFill: boolean) => void;
  onJoinRoom: (roomId: string, role: 'racer' | 'spectator') => void;
  onLeaveRoom: () => void;
  onStartRoomRace: () => void;
  onRefreshRooms: () => void;
  onToggleVoiceMute: () => void;
  onToggleVoiceDeafen: () => void;
  onSetVoiceMode: (mode: VoiceMode) => void;
  onLaunchBroadcast: () => void;
  onClose: () => void;
}

export default function EsportsHubModal({
  initialTab = 'rooms',
  connected,
  rooms,
  activeRoom,
  selectedTrackId,
  voiceStatus,
  authUser,
  onOpenAuth,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onStartRoomRace,
  onRefreshRooms,
  onToggleVoiceMute,
  onToggleVoiceDeafen,
  onSetVoiceMode,
  onLaunchBroadcast,
  onClose,
}: EsportsHubModalProps) {
  const [tab, setTab] = useState<'rooms' | 'leaderboard' | 'voice'>(initialTab);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomTrack, setNewRoomTrack] = useState(selectedTrackId);
  const [newRoomAiFill, setNewRoomAiFill] = useState(true);
  const [roomError, setRoomError] = useState<string | null>(null);

  const [lbTrackFilter, setLbTrackFilter] = useState<string>('all');
  const [lbEntries, setLbEntries] = useState<LeaderboardEntry[]>([]);
  const [lbLoading, setLbLoading] = useState(false);
  const [lbError, setLbError] = useState<string | null>(null);

  useEffect(() => {
    if (tab !== 'leaderboard') return;
    let cancelled = false;
    setLbLoading(true);
    setLbError(null);
    fetch(`/api/leaderboard?trackId=${encodeURIComponent(lbTrackFilter)}`)
      .then((res) => {
        if (!res.ok) throw new Error('Failed to load leaderboard');
        return res.json();
      })
      .then((data) => {
        if (!cancelled) {
          setLbEntries(Array.isArray(data.entries) ? data.entries : []);
          setLbLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLbError('Unable to fetch global leaderboard records right now.');
          setLbLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [tab, lbTrackFilter]);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newRoomName.trim();
    if (!trimmed) {
      setRoomError('Please enter a lobby name before creating a server.');
      return;
    }
    setRoomError(null);
    onCreateRoom(trimmed, newRoomTrack, newRoomAiFill);
    setNewRoomName('');
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-[#070506]/82 flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Multiplayer, Global Leaderboard, and Voice Comms"
    >
      <div className="w-full max-w-4xl max-h-[88vh] bg-[#100C0D] border border-orange-100/15 rounded-md flex flex-col overflow-hidden">
        {/* Top Modal Header */}
        <div className="px-6 py-4 border-b border-orange-100/10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-display font-bold text-lg text-white">
              Phoenix Racing Paddock
            </h2>
            <span className="text-xs text-stone-400">
              {connected ? 'Realtime Socket Connected' : 'Reconnecting to server...'}
            </span>
            {authUser ? (
              <button
                type="button"
                onClick={() => onOpenAuth('account')}
                className="px-2.5 py-1 rounded bg-[#1B1415] hover:bg-[#281E20] border border-orange-100/15 text-[11px] text-stone-200 flex items-center gap-1.5 cursor-pointer"
              >
                <span className="font-telemetry font-bold text-amber-400">
                  {authUser.driverCode}
                </span>
                <span className="max-w-[110px] truncate">{authUser.displayName}</span>
                {authUser.epicAccount && (
                  <span className="px-1 py-0.5 rounded bg-white/12 font-telemetry text-[9px] text-white flex items-center gap-0.5">
                    <EpicShieldIcon className="w-2.5 h-2.5" />
                    <span>EOS</span>
                  </span>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="px-2.5 py-1 rounded bg-[#1B1415] hover:bg-[#281E20] border border-orange-100/15 text-[11px] text-amber-300 flex items-center gap-1.5 cursor-pointer"
              >
                <LogIn className="w-3 h-3" />
                <span>Sign In / EOS</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-[#1B1415] rounded" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'rooms'}
                onClick={() => setTab('rooms')}
                className={`px-3 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  tab === 'rooms' ? 'bg-amber-500 text-stone-950 font-semibold' : 'text-stone-300 hover:text-white'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Lobbies</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'leaderboard'}
                onClick={() => setTab('leaderboard')}
                className={`px-3 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  tab === 'leaderboard' ? 'bg-amber-500 text-stone-950 font-semibold' : 'text-stone-300 hover:text-white'
                }`}
              >
                <Trophy className="w-3.5 h-3.5" />
                <span>Global Leaderboard</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'voice'}
                onClick={() => setTab('voice')}
                className={`px-3 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  tab === 'voice' ? 'bg-amber-500 text-stone-950 font-semibold' : 'text-stone-300 hover:text-white'
                }`}
              >
                <Mic className="w-3.5 h-3.5" />
                <span>Voice &amp; Broadcast</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close multiplayer paddock"
              className="p-2 rounded bg-[#1B1415] hover:bg-[#2A1F21] text-stone-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {tab === 'rooms' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left: Active Rooms & Live Broadcast Servers */}
              <div className="lg:col-span-7 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display font-bold text-sm text-stone-200">
                    Active Multiplayer &amp; Broadcast Servers
                  </h3>
                  <button
                    type="button"
                    onClick={onRefreshRooms}
                    className="text-xs text-stone-400 hover:text-stone-200 flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Refresh</span>
                  </button>
                </div>

                {activeRoom && (
                  <div className="p-4 rounded bg-[#1B1314] border border-orange-500/50 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-display font-bold text-sm text-white">
                          Connected: {activeRoom.room.name}
                        </div>
                        <div className="text-xs text-stone-400 mt-0.5">
                          Code {activeRoom.room.id} · {getTrackDefinition(activeRoom.room.trackId).name} ·{' '}
                          {activeRoom.participants.length} Connected
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={onLeaveRoom}
                        className="px-3 py-1.5 rounded bg-[#2A1F21] hover:bg-[#38292C] text-xs text-stone-200 cursor-pointer"
                      >
                        Leave
                      </button>
                    </div>

                    <div className="divide-y divide-orange-100/8 border-t border-orange-100/10 pt-2">
                      {activeRoom.participants.map((p) => (
                        <div key={p.id} className="py-1.5 flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-telemetry text-amber-400">{p.code}</span>
                            <span className="text-stone-200">{p.name}</span>
                            <span className="text-stone-500">({p.role})</span>
                          </div>
                          <span className="text-stone-400">
                            {p.speaking ? 'Speaking' : p.micActive ? 'Mic Ready' : 'Muted'}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={onStartRoomRace}
                        className="px-4 py-2 rounded bg-gradient-to-r from-[#C81E1E] via-[#DC2626] to-[#D9480F] hover:from-[#DC2626] hover:via-[#EA580C] hover:to-[#F97316] text-white font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>Start Online Grid</span>
                      </button>
                      <button
                        type="button"
                        onClick={onLaunchBroadcast}
                        className="px-4 py-2 rounded bg-[#261D1E] hover:bg-[#342729] text-stone-100 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                      >
                        <Tv className="w-3.5 h-3.5" />
                        <span>Spectate Room</span>
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-2.5">
                  {rooms.length === 0 ? (
                    <div className="p-6 rounded bg-[#181213] border border-orange-100/10 text-center text-sm text-stone-400">
                      No public rooms listed yet. Create a lobby on the right to start a session.
                    </div>
                  ) : (
                    rooms.map((room) => {
                      const track = getTrackDefinition(room.trackId);
                      return (
                        <div
                          key={room.id}
                          className="p-3.5 rounded bg-[#181213] border border-orange-100/10 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-display font-bold text-sm text-stone-100">
                                {room.name}
                              </span>
                              <span className="font-telemetry text-[11px] text-amber-400/90">
                                {room.id}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center gap-2 text-xs text-stone-400">
                              <span>{track.name}</span>
                              <span aria-hidden="true">·</span>
                              <span className="capitalize">{room.phase}</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {room.racerCount}/{room.maxRacers} Racers
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{room.spectatorCount} Watching</span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => onJoinRoom(room.id, 'racer')}
                              className="px-3.5 py-1.5 rounded bg-gradient-to-r from-[#C81E1E] to-[#D9480F] hover:from-[#DC2626] hover:to-[#F97316] text-white font-semibold text-xs cursor-pointer whitespace-nowrap"
                            >
                              Join Grid
                            </button>
                            <button
                              type="button"
                              onClick={() => onJoinRoom(room.id, 'spectator')}
                              className="px-3 py-1.5 rounded bg-[#241B1C] hover:bg-[#322527] border border-orange-100/12 text-stone-200 text-xs font-medium cursor-pointer whitespace-nowrap"
                            >
                              Spectate
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right: Create Custom Multiplayer Room */}
              <div className="lg:col-span-5">
                <form
                  onSubmit={handleCreateSubmit}
                  className="p-4 rounded bg-[#181213] border border-orange-100/10 space-y-4"
                >
                  <h3 className="font-display font-bold text-sm text-stone-100">
                    Host Competitive Lobby
                  </h3>

                  <div>
                    <label htmlFor="lobby-name-input" className="block text-xs text-stone-400 mb-1.5">
                      Lobby Name
                    </label>
                    <input
                      id="lobby-name-input"
                      type="text"
                      value={newRoomName}
                      maxLength={36}
                      onChange={(e) => {
                        setNewRoomName(e.target.value);
                        if (roomError) setRoomError(null);
                      }}
                      placeholder="e.g. Friday Night Phoenix GT3 Cup"
                      className="w-full px-3 py-2 rounded bg-[#0D0A0B] border border-orange-100/15 text-sm text-white placeholder:text-stone-500 focus:outline-none focus:border-orange-500"
                    />
                    {roomError && <p className="mt-1.5 text-xs text-red-400">{roomError}</p>}
                  </div>

                  <div>
                    <label htmlFor="lobby-track-select" className="block text-xs text-stone-400 mb-1.5">
                      Circuit Selection
                    </label>
                    <select
                      id="lobby-track-select"
                      value={newRoomTrack}
                      onChange={(e) => setNewRoomTrack(e.target.value)}
                      className="w-full px-3 py-2 rounded bg-[#0D0A0B] border border-orange-100/15 text-sm text-white focus:outline-none focus:border-orange-500"
                    >
                      {TRACKS.map((t) => (
                        <option key={t.id} value={t.id}>
                          {String(t.index).padStart(2, '0')}. {t.name} ({t.country})
                        </option>
                      ))}
                    </select>
                  </div>

                  <label className="flex items-center gap-2.5 text-xs text-stone-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newRoomAiFill}
                      onChange={(e) => setNewRoomAiFill(e.target.checked)}
                      className="rounded border-stone-600 accent-orange-500"
                    />
                    <span>Fill empty grid slots with Championship AI pace cars</span>
                  </label>

                  <button
                    type="submit"
                    className="w-full py-2.5 px-4 rounded bg-gradient-to-r from-[#C81E1E] via-[#DC2626] to-[#D9480F] hover:from-[#DC2626] hover:via-[#EA580C] hover:to-[#F97316] text-white font-display font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Create &amp; Enter Lobby</span>
                  </button>
                </form>
              </div>
            </div>
          )}

          {tab === 'leaderboard' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display font-bold text-base text-white">
                    Global Competitive Standings
                  </h3>
                  <p className="text-xs text-stone-400 mt-0.5">
                    Verified fastest laps persisted across all {TRACKS.length} circuits. Complete any race to post your record.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor="lb-track-filter" className="text-xs text-stone-400">
                    Circuit
                  </label>
                  <select
                    id="lb-track-filter"
                    value={lbTrackFilter}
                    onChange={(e) => setLbTrackFilter(e.target.value)}
                    className="px-3 py-1.5 rounded bg-[#181213] border border-orange-100/15 text-xs text-white focus:outline-none focus:border-orange-500"
                  >
                    <option value="all">All {TRACKS.length} Circuits</option>
                    {TRACKS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {String(t.index).padStart(2, '0')}. {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {lbLoading ? (
                <div className="py-12 text-center text-sm text-stone-400">
                  Loading global timings...
                </div>
              ) : lbError ? (
                <div className="py-10 text-center text-sm text-red-400">{lbError}</div>
              ) : lbEntries.length === 0 ? (
                <div className="py-10 text-center text-sm text-stone-400">
                  No lap records recorded for this circuit yet.
                </div>
              ) : (
                <div className="overflow-x-auto border border-orange-100/10 rounded">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#181213] border-b border-orange-100/10 text-[11px] font-semibold text-stone-400">
                        <th className="py-2.5 px-3">Rank</th>
                        <th className="py-2.5 px-3">Driver</th>
                        <th className="py-2.5 px-3">Circuit</th>
                        <th className="py-2.5 px-3">Chassis</th>
                        <th className="py-2.5 px-3 text-right">Best Lap</th>
                        <th className="py-2.5 px-3 text-right">Race Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-orange-100/8 text-xs">
                      {lbEntries.slice(0, 25).map((entry, idx) => {
                        const track = getTrackDefinition(entry.trackId);
                        return (
                          <tr key={entry.id} className="hover:bg-orange-500/6">
                            <td className="py-2.5 px-3 font-telemetry font-bold text-amber-400">
                              #{idx + 1}
                            </td>
                            <td className="py-2.5 px-3">
                              <span className="inline-flex items-center gap-1.5">
                                <span className="font-telemetry text-stone-400">{entry.code}</span>
                                <span className="font-medium text-stone-100">{entry.playerName}</span>
                                {entry.authProvider === 'epic' && (
                                  <span
                                    title="Verified Epic Online Services Driver"
                                    className="px-1.5 py-0.5 rounded bg-white/10 border border-white/20 font-telemetry text-[9px] text-white inline-flex items-center gap-0.5"
                                  >
                                    <EpicShieldIcon className="w-2.5 h-2.5" />
                                    <span>EOS</span>
                                  </span>
                                )}
                                {entry.authProvider &&
                                  entry.authProvider !== 'epic' &&
                                  entry.authProvider !== 'local' && (
                                    <span
                                      title={`Verified ${getAuthProviderShortLabel(entry.authProvider)} Driver`}
                                      className="px-1.5 py-0.5 rounded bg-white/10 border border-white/20 font-telemetry text-[9px] text-white inline-flex items-center gap-0.5"
                                    >
                                      <SocialProviderIcon
                                        provider={entry.authProvider}
                                        className="w-2.5 h-2.5"
                                      />
                                      <span>{getAuthProviderShortLabel(entry.authProvider)}</span>
                                    </span>
                                  )}
                                {entry.authProvider === 'local' && (
                                  <span
                                    title="Verified Phoenix Racing License"
                                    className="text-amber-400 inline-flex items-center"
                                  >
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                  </span>
                                )}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-stone-300">{track.name}</td>
                            <td className="py-2.5 px-3 text-stone-400">
                              {CHASSIS_SPECS[entry.chassis]?.name ?? entry.chassis}
                            </td>
                            <td className="py-2.5 px-3 text-right font-telemetry font-semibold text-emerald-300">
                              {formatLapTime(entry.bestLapMs)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-telemetry text-stone-300">
                              {formatLapTime(entry.totalTimeMs)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'voice' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* WebRTC Voice Chat Console */}
              <div className="p-5 rounded bg-[#181213] border border-orange-100/10 space-y-4">
                <div>
                  <h3 className="font-display font-bold text-sm text-white">
                    Team Radio &amp; WebRTC Voice Chat
                  </h3>
                  <p className="text-xs text-stone-400 mt-1">
                    Peer-to-peer low-latency voice channels signaled over the room WebSocket server.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onToggleVoiceMute}
                    className={`px-4 py-2 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                      !voiceStatus.muted
                        ? 'bg-emerald-500 text-stone-950'
                        : 'bg-gradient-to-r from-[#C81E1E] to-[#D9480F] hover:from-[#DC2626] hover:to-[#F97316] text-white'
                    }`}
                  >
                    {voiceStatus.muted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                    <span>
                      {voiceStatus.micReady
                        ? voiceStatus.muted
                          ? 'Unmute Mic'
                          : 'Mute Mic'
                        : 'Enable Microphone'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleVoiceDeafen}
                    className={`px-3.5 py-2 rounded text-xs font-medium border flex items-center gap-1.5 cursor-pointer ${
                      voiceStatus.deafened
                        ? 'bg-red-500/20 border-red-400/50 text-red-300'
                        : 'bg-[#241B1C] border-orange-100/12 text-stone-200'
                    }`}
                  >
                    {voiceStatus.deafened ? <VolumeX className="w-3.5 h-3.5" /> : <Headphones className="w-3.5 h-3.5" />}
                    <span>{voiceStatus.deafened ? 'Deafened' : 'Audio On'}</span>
                  </button>
                </div>

                {/* Transmission Mode Toggle */}
                <div>
                  <div className="text-xs text-stone-400 mb-1.5">Transmission Mode</div>
                  <div className="inline-flex p-1 bg-[#0D0A0B] rounded border border-orange-100/10">
                    <button
                      type="button"
                      onClick={() => onSetVoiceMode('ptt')}
                      className={`px-3 py-1.5 rounded text-xs font-medium cursor-pointer ${
                        voiceStatus.mode === 'ptt'
                          ? 'bg-amber-500 text-stone-950 font-semibold'
                          : 'text-stone-300'
                      }`}
                    >
                      Push-to-Talk [V]
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetVoiceMode('open')}
                      className={`px-3 py-1.5 rounded text-xs font-medium cursor-pointer ${
                        voiceStatus.mode === 'open'
                          ? 'bg-amber-500 text-stone-950 font-semibold'
                          : 'text-stone-300'
                      }`}
                    >
                      Open Mic
                    </button>
                  </div>
                </div>

                {/* Live Mic Level Meter */}
                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-stone-400">Input Signal Level</span>
                    <span className="font-telemetry text-stone-300">
                      {voiceStatus.speaking ? 'Active' : voiceStatus.micReady ? 'Standby' : 'Offline'}
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-[#0D0A0B] rounded overflow-hidden border border-orange-100/10">
                    <div
                      className="h-full bg-emerald-400 origin-left transition-transform duration-75"
                      style={{ transform: `scaleX(${voiceStatus.inputLevel})` }}
                    />
                  </div>
                </div>

                {voiceStatus.error && (
                  <p className="text-xs text-amber-300 bg-orange-500/10 border border-orange-400/25 rounded p-2.5">
                    {voiceStatus.error}
                  </p>
                )}

                <div className="text-xs text-stone-400 pt-1 border-t border-orange-100/10">
                  Active WebRTC Peers: <span className="font-telemetry text-stone-200">{voiceStatus.peerCount}</span>
                  {' · '}
                  {activeRoom ? `Channel ${activeRoom.room.id}` : 'Join any multiplayer lobby to talk with teammates'}
                </div>
              </div>

              {/* Esports Broadcast Director Launch Card */}
              <div className="p-5 rounded bg-[#181213] border border-orange-100/10 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <h3 className="font-display font-bold text-sm text-white">
                    Esports Broadcast &amp; Spectating Suite
                  </h3>
                  <p className="text-xs text-stone-300 leading-relaxed">
                    Direct live Phoenix World Series races with five synchronized 3D broadcast cameras (TV Crane, Chase, Onboard, Helicopter, and Free Orbit), an interactive live Timing Tower, Auto-Director battle tracking, and real-time driver throttle/brake/ERS telemetry.
                  </p>
                  <div className="text-xs text-stone-400 space-y-1.5 pt-2 border-t border-orange-100/10">
                    <div>Keys 1–6: Instant driver camera switch</div>
                    <div>Key H: Toggle clean broadcast world feed</div>
                    <div>Key V: Caster push-to-talk comms</div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onLaunchBroadcast}
                  className="w-full py-2.5 px-4 rounded bg-gradient-to-r from-[#C81E1E] via-[#DC2626] to-[#D9480F] hover:from-[#DC2626] hover:via-[#EA580C] hover:to-[#F97316] text-white font-display font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Tv className="w-4 h-4" />
                  <span>Launch Esports Broadcast View</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
