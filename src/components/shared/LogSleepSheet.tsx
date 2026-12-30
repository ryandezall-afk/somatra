import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Calendar, Check, Clock, Moon, Star, X } from 'lucide-react';
import type { ManualSleepLog, SleepTag } from '../../types/somatra';
import {
  computeEstimatedSleepScore,
  formatMinutesToHm,
  SLEEP_QUICK_TAGS,
} from '../../services/sleepAnalytics';
import { SOMATRA_SPRING, TactileButton } from '../motion/MotionPrimitives';
import { useAppScrollLock } from '../../lib/scrollLock';

interface LogSleepSheetProps {
  open: boolean;
  initialDate: string;
  existingLog: ManualSleepLog | null;
  onClose: () => void;
  onSave: (input: {
    sessionDate: string;
    bedtime: string;
    wakeTime: string;
    subjectiveRating: 1 | 2 | 3 | 4 | 5;
    tags: SleepTag[];
  }) => void;
}

function calcDurationMin(bedtime: string, wakeTime: string): number {
  const [bH, bM] = bedtime.split(':').map(Number);
  const [wH, wM] = wakeTime.split(':').map(Number);
  const bedMin = (Number.isFinite(bH) ? bH : 23) * 60 + (Number.isFinite(bM) ? bM : 0);
  const wakeMin = (Number.isFinite(wH) ? wH : 7) * 60 + (Number.isFinite(wM) ? wM : 0);
  const diff = wakeMin >= bedMin ? wakeMin - bedMin : 1440 - bedMin + wakeMin;
  return Math.max(30, Math.min(960, diff));
}

export const LogSleepSheet: React.FC<LogSleepSheetProps> = ({
  open,
  initialDate,
  existingLog,
  onClose,
  onSave,
}) => {
  const [sessionDate, setSessionDate] = useState(initialDate);
  const [bedtime, setBedtime] = useState(existingLog?.bedtime ?? '23:00');
  const [wakeTime, setWakeTime] = useState(existingLog?.wakeTime ?? '07:00');
  const [rating, setRating] = useState<1 | 2 | 3 | 4 | 5>(existingLog?.subjectiveRating ?? 4);
  const [tags, setTags] = useState<SleepTag[]>(existingLog?.tags ? [...existingLog.tags] : []);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const el = scrollContainerRef.current;
    if (el) {
      try {
        el.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
      } catch {
        el.scrollTop = 0;
      }
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      setBedtime('23:00');
      setWakeTime('07:00');
      setRating(4);
      setTags([]);
      return;
    }
    setSessionDate(initialDate);
    if (existingLog) {
      setBedtime(existingLog.bedtime);
      setWakeTime(existingLog.wakeTime);
      setRating(existingLog.subjectiveRating);
      setTags(existingLog.tags ? [...existingLog.tags] : []);
    } else {
      setBedtime('23:00');
      setWakeTime('07:00');
      setRating(4);
      setTags([]);
    }
  }, [open, initialDate, existingLog]);

  const handleDateChange = (nextDate: string) => {
    setSessionDate(nextDate);
    if (existingLog && existingLog.sessionDate === nextDate) {
      setBedtime(existingLog.bedtime);
      setWakeTime(existingLog.wakeTime);
      setRating(existingLog.subjectiveRating);
      setTags(existingLog.tags ? [...existingLog.tags] : []);
    } else {
      setBedtime('23:00');
      setWakeTime('07:00');
      setRating(4);
      setTags([]);
    }
  };

  useAppScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const durationMin = useMemo(() => calcDurationMin(bedtime, wakeTime), [bedtime, wakeTime]);
  const estimatedScore = useMemo(
    () => computeEstimatedSleepScore(durationMin, rating),
    [durationMin, rating]
  );

  const toggleTag = (tag: SleepTag) => {
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      sessionDate,
      bedtime,
      wakeTime,
      subjectiveRating: rating,
      tags,
    });
    onClose();
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[100] flex items-end justify-center pt-safe sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Log Sleep"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            onTouchMove={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            style={{ touchAction: 'none' }}
            className="fixed inset-0 touch-none bg-black/75 backdrop-blur-sm"
          />

          {/* Sheet Container */}
          <motion.div
            initial={{ y: 40, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 40, opacity: 0, scale: 0.98 }}
            transition={SOMATRA_SPRING}
            style={{ touchAction: 'auto' }}
            className="pointer-events-auto relative z-10 flex max-h-[calc(100dvh-24px)] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-white/12 bg-[#0D1017] shadow-2xl sm:rounded-3xl"
          >
            {/* Fixed Header */}
            <div className="shrink-0 px-5 pt-4 pb-3">
              {/* Mobile Drag Handle */}
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/15 sm:hidden" />

              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EF233C]/15 text-[#EF233C]">
                    <Moon className="h-4.5 w-4.5" />
                  </div>
                  <div>
                    <h2 className="text-base font-extrabold text-white">Log Sleep</h2>
                    <p className="text-[11px] text-slate-400">
                      Manual entry · computes an estimated score
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close sleep log sheet"
                  className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/8 text-slate-300 transition hover:bg-white/14 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div
              ref={scrollContainerRef}
              style={{ touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' }}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y px-5 pb-[max(24px,env(safe-area-inset-bottom,0px))]"
            >
            <form onSubmit={handleSubmit} className="mt-1 space-y-4">
              {/* Date */}
              <div>
                <label
                  htmlFor="sleep-log-date"
                  className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-300"
                >
                  <Calendar className="h-3.5 w-3.5 text-[#EF233C]" />
                  Night Date
                </label>
                <input
                  id="sleep-log-date"
                  type="date"
                  value={sessionDate}
                  onChange={(e) => handleDateChange(e.target.value)}
                  required
                  className="w-full rounded-xl border border-white/10 bg-[#0A0C10] px-3 py-2.5 font-mono-telemetry text-sm text-white focus:border-[#EF233C] focus:outline-none"
                />
              </div>

              {/* Bedtime & Wake Time */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="sleep-log-bedtime"
                    className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-300"
                  >
                    <Clock className="h-3.5 w-3.5 text-slate-400" />
                    Bedtime
                  </label>
                  <input
                    id="sleep-log-bedtime"
                    type="time"
                    value={bedtime}
                    onChange={(e) => setBedtime(e.target.value)}
                    required
                    className="w-full rounded-xl border border-white/10 bg-[#0A0C10] px-3 py-2.5 font-mono-telemetry text-sm text-white focus:border-[#EF233C] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="sleep-log-waketime"
                    className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-300"
                  >
                    <Clock className="h-3.5 w-3.5 text-slate-400" />
                    Wake Time
                  </label>
                  <input
                    id="sleep-log-waketime"
                    type="time"
                    value={wakeTime}
                    onChange={(e) => setWakeTime(e.target.value)}
                    required
                    className="w-full rounded-xl border border-white/10 bg-[#0A0C10] px-3 py-2.5 font-mono-telemetry text-sm text-white focus:border-[#EF233C] focus:outline-none"
                  />
                </div>
              </div>

              {/* Live Calculated Preview Strip */}
              <div className="flex items-center justify-between rounded-xl border border-white/8 bg-[#11141B] px-3.5 py-2.5 text-xs">
                <div>
                  <span className="text-slate-400">Duration: </span>
                  <strong className="font-mono-telemetry text-white">
                    {formatMinutesToHm(durationMin)}
                  </strong>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400">Sleep Score:</span>
                  <span className="rounded-md bg-white/10 px-2 py-0.5 font-mono-telemetry font-extrabold text-white">
                    {estimatedScore}
                    <span className="text-[10px] font-semibold text-slate-400">/100</span>
                  </span>
                </div>
              </div>

              {/* Sleep Quality 1-5 Stars */}
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-300">
                  Morning Freshness
                </label>
                <div className="grid grid-cols-5 gap-2">
                  {([1, 2, 3, 4, 5] as const).map((val) => {
                    const active = rating === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setRating(val)}
                        className={`flex min-h-[44px] items-center justify-center gap-1 rounded-xl border text-xs font-extrabold transition ${
                          active
                            ? 'border-[#EF233C] bg-[#EF233C] text-white shadow-lg shadow-[#EF233C]/25'
                            : 'border-white/8 bg-white/[0.04] text-slate-400 hover:border-white/15 hover:text-white'
                        }`}
                      >
                        <Star
                          className="h-3.5 w-3.5"
                          fill={rating >= val ? 'currentColor' : 'none'}
                        />
                        {val}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Optional Quick Tags */}
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-300">
                  Quick Tags <span className="font-normal text-slate-500">(optional)</span>
                </label>
                <div className="flex flex-wrap gap-2">
                  {SLEEP_QUICK_TAGS.map((tag) => {
                    const selected = tags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleTag(tag)}
                        className={`rounded-full border px-3 py-1.5 text-[11px] font-bold transition ${
                          selected
                            ? 'border-[#EF233C] bg-[#EF233C]/15 text-white'
                            : 'border-white/10 bg-[#11141B] text-slate-400 hover:border-white/20 hover:text-slate-200'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Submit */}
              <TactileButton
                type="submit"
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-white py-3 text-xs font-extrabold text-[#0A0C10] shadow-lg transition hover:bg-slate-100"
              >
                <Check className="h-4 w-4 stroke-[2.5]" />
                Save Sleep Log
              </TactileButton>
            </form>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
