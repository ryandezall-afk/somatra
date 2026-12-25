import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cloud, KeyRound, Server, ShieldCheck } from 'lucide-react';
import { useSomatra } from '../../state/SomatraContext';
import { GlassBottomSheet, TactileButton } from '../motion/MotionPrimitives';

/**
 * Runtime "Use Custom Server" (Self-Hosted Supabase) sheet shared between
 * Screen 01 (Welcome & Auth) and Screen 20 (Settings & Somatra Pro).
 * Clears active sessions before re-initializing `@pos/ecosystem-core`.
 */
export const CustomServerSheet: React.FC = () => {
  const {
    isCustomServerSheetOpen,
    setCustomServerSheetOpen,
    customServerConfig,
    updateCustomServer,
    switchToOfficialCloud,
  } = useSomatra();

  const [useCustom, setUseCustom] = useState(customServerConfig.useCustomServer);
  const [url, setUrl] = useState(customServerConfig.customSupabaseUrl);
  const [anonKey, setAnonKey] = useState(customServerConfig.customSupabaseAnonKey);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setUseCustom(customServerConfig.useCustomServer);
    setUrl(customServerConfig.customSupabaseUrl);
    setAnonKey(customServerConfig.customSupabaseAnonKey);
  }, [customServerConfig, isCustomServerSheetOpen]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    if (useCustom) {
      if (!url.trim() || !/^https?:\/\//i.test(url.trim())) {
        setErrorMsg('Enter a valid https:// (or local http://) Supabase URL.');
        return;
      }
      if (!anonKey.trim()) {
        setErrorMsg('Enter your self-hosted Supabase publishable / anon key.');
        return;
      }
    }

    setSaving(true);
    try {
      if (useCustom) {
        await updateCustomServer({
          useCustomServer: true,
          customSupabaseUrl: url.trim(),
          customSupabaseAnonKey: anonKey.trim(),
        });
        setStatusMsg(
          'Connected to Self-Hosted Custom Server. Previous sessions were cleared and Somatra Pro intelligence is automatically unlocked.'
        );
      } else {
        await switchToOfficialCloud();
        setStatusMsg('Restored Official Power of Simple Cloud endpoint.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to switch server configuration.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <GlassBottomSheet
      open={import.meta.env.DEV && isCustomServerSheetOpen}
      onClose={() => setCustomServerSheetOpen(false)}
      title="Use Custom Server (Self-Hosted)"
      subtitle="Point Somatra to your own Supabase instance via @pos/ecosystem-core"
    >
      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid grid-cols-2 gap-2 rounded-2xl bg-white/[0.04] p-1.5">
          <TactileButton
            type="button"
            onClick={() => setUseCustom(false)}
            className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold transition ${
              !useCustom
                ? 'bg-white/12 text-white ring-1 ring-white/20'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Cloud className="h-3.5 w-3.5 text-[#00D9F5]" />
            Official Cloud
          </TactileButton>
          <TactileButton
            type="button"
            onClick={() => setUseCustom(true)}
            className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold transition ${
              useCustom
                ? 'grad-activity text-[#07090E]'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Server className="h-3.5 w-3.5" />
            Self-Hosted Server
          </TactileButton>
        </div>

        {useCustom && (
          <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">
                Supabase Project / Self-Hosted URL
              </label>
              <input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://supabase.my-home-server.local"
                className="w-full rounded-xl border border-white/10 bg-[#07090E] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#00F5A0] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                <KeyRound className="h-3.5 w-3.5 text-slate-400" />
                Supabase Anon / Publishable Key
              </label>
              <input
                type="password"
                value={anonKey}
                onChange={(e) => setAnonKey(e.target.value)}
                placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                className="w-full rounded-xl border border-white/10 bg-[#07090E] px-3.5 py-2.5 font-mono-telemetry text-xs text-white placeholder:text-slate-500 focus:border-[#00F5A0] focus:outline-none"
              />
            </div>

            <div className="flex items-start gap-2 rounded-xl bg-[#00F5A0]/10 p-3 text-[11px] text-emerald-200 ring-1 ring-[#00F5A0]/25">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#00F5A0]" />
              <span>
                <strong>Open-Core Self-Host Guarantee:</strong> Switching servers signs out active
                sessions cleanly and automatically unlocks all <strong>Somatra Pro</strong> health
                diagnostics on your own infrastructure.
              </span>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200 ring-1 ring-rose-500/30">
            {errorMsg}
          </div>
        )}

        {statusMsg && (
          <div className="flex items-start gap-2 rounded-xl bg-emerald-500/15 px-3.5 py-2.5 text-xs text-emerald-200 ring-1 ring-emerald-500/30">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#00F5A0]" />
            <span>{statusMsg}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <TactileButton
            type="button"
            onClick={() => setCustomServerSheetOpen(false)}
            className="rounded-xl bg-white/8 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/14"
          >
            Close
          </TactileButton>
          <TactileButton
            type="submit"
            disabled={saving}
            className="rounded-xl grad-activity px-5 py-2.5 text-xs font-extrabold text-[#07090E] shadow-lg shadow-[#00F5A0]/20 disabled:opacity-50"
          >
            {saving ? 'Applying...' : 'Apply Server Mode'}
          </TactileButton>
        </div>
      </form>
    </GlassBottomSheet>
  );
};
