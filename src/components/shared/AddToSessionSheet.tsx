import React, { useState } from 'react';
import { Check, ListPlus, Plus } from 'lucide-react';
import { useSomatra } from '../../state/SomatraContext';
import { formatDurationLabel } from '../../services/youtubeCatalog';
import { GlassBottomSheet, TactileButton } from '../motion/MotionPrimitives';

export const AddToSessionSheet: React.FC = () => {
  const {
    addToSessionVideo,
    closeAddToSessionSheet,
    playlists,
    addVideoToPlaylist,
    createPlaylist,
  } = useSomatra();

  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [justAddedId, setJustAddedId] = useState<string | null>(null);

  if (!addToSessionVideo) return null;

  const handleAddExisting = (playlistId: string) => {
    addVideoToPlaylist(playlistId, addToSessionVideo);
    setJustAddedId(playlistId);
    globalThis.setTimeout(() => {
      setJustAddedId(null);
      closeAddToSessionSheet();
    }, 450);
  };

  const handleCreateAndAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    createPlaylist(newName, newDesc, [addToSessionVideo.youtubeVideoId]);
    setNewName('');
    setNewDesc('');
    closeAddToSessionSheet();
  };

  return (
    <GlassBottomSheet
      open={Boolean(addToSessionVideo)}
      onClose={closeAddToSessionSheet}
      title="Add to Custom Session"
      subtitle="Save this YouTube workout into an existing multi-video session or start a new stack"
    >
      <div className="space-y-4">
        {/* Video Preview Strip */}
        <div className="flex items-center gap-3 rounded-2xl bg-white/[0.04] p-2.5">
          <img
            src={addToSessionVideo.thumbnailUrl}
            alt={addToSessionVideo.title}
            className="h-12 w-20 shrink-0 rounded-xl object-cover"
          />
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-white">{addToSessionVideo.title}</p>
            <p className="text-[11px] text-slate-400">
              {addToSessionVideo.channelTitle} · {formatDurationLabel(addToSessionVideo.durationSec)}
            </p>
          </div>
        </div>

        {/* Existing Sessions */}
        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Your Sessions &amp; Playlists
          </p>
          <div
            style={{ touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' }}
            className="max-h-52 space-y-2 overflow-y-auto overscroll-contain touch-pan-y pr-1"
          >
            {playlists.map((pl) => {
              const alreadyIn = pl.youtubeVideoIds.includes(addToSessionVideo.youtubeVideoId);
              const addedNow = justAddedId === pl.id;
              return (
                <TactileButton
                  key={pl.id}
                  type="button"
                  onClick={() => handleAddExisting(pl.id)}
                  className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition ${
                    alreadyIn || addedNow
                      ? 'border-[#00F5A0]/40 bg-[#00F5A0]/10 text-white'
                      : 'border-white/10 bg-white/[0.03] text-slate-200 hover:border-white/25'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold">{pl.name}</p>
                    <p className="text-[10px] text-slate-400">
                      {pl.youtubeVideoIds.length}{' '}
                      {pl.youtubeVideoIds.length === 1 ? 'video' : 'videos'}
                    </p>
                  </div>
                  {alreadyIn || addedNow ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#00F5A0]/20 px-2.5 py-1 text-[10px] font-extrabold text-[#00F5A0]">
                      <Check className="h-3 w-3" />
                      Added
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/8 px-2.5 py-1 text-[10px] font-bold text-slate-200">
                      <Plus className="h-3 w-3" />
                      Add
                    </span>
                  )}
                </TactileButton>
              );
            })}
          </div>
        </div>

        {/* Create New Session Inline */}
        <form
          onSubmit={handleCreateAndAdd}
          className="space-y-2.5 rounded-2xl border border-white/10 bg-[#07090E]/80 p-3.5"
        >
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#00D9F5]">
            <ListPlus className="h-4 w-4" />
            <span>Or Create New Multi-Video Session</span>
          </div>
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="e.g., Morning Warm-Up + HIIT + Stretch"
            className="w-full rounded-xl border border-white/10 bg-[#111622] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#00F5A0] focus:outline-none"
          />
          <input
            type="text"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Optional description..."
            className="w-full rounded-xl border border-white/10 bg-[#111622] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#00F5A0] focus:outline-none"
          />
          <TactileButton
            type="submit"
            disabled={!newName.trim()}
            className="w-full rounded-xl grad-activity py-2.5 text-xs font-extrabold text-[#07090E] disabled:opacity-40"
          >
            Create Session &amp; Add Video
          </TactileButton>
        </form>
      </div>
    </GlassBottomSheet>
  );
};
