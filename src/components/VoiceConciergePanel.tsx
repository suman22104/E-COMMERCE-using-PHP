import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AlertCircle, Loader2, Mic, RotateCcw, Square, X } from 'lucide-react';
import type { Locale } from '../types/commerce.ts';
import {
  formatVoiceDuration,
  getVoiceLanguageLabel,
} from '../lib/voiceConcierge.ts';

export type VoiceConciergeStatus = 'idle' | 'requesting' | 'listening' | 'transcribing' | 'error';
export type VoiceCaptureMode = 'speech' | 'recorder';

interface VoiceConciergePanelProps {
  status: VoiceConciergeStatus;
  captureMode: VoiceCaptureMode;
  locale: Locale;
  levels: number[];
  liveTranscript: string;
  elapsedSeconds: number;
  errorMessage: string | null;
  onStopAndSearch: () => void;
  onCancel: () => void;
  onRetry: () => void;
}

export function VoiceConciergePanel({
  status,
  captureMode,
  locale,
  levels,
  liveTranscript,
  elapsedSeconds,
  errorMessage,
  onStopAndSearch,
  onCancel,
  onRetry,
}: VoiceConciergePanelProps) {
  const prefersReduced = useReducedMotion();
  const isOpen = status !== 'idle';

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="voice-concierge-panel"
          data-testid="voice-concierge-panel"
          role={status === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          initial={prefersReduced ? false : { opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
          transition={{ duration: 0.2 }}
          className={`mt-3 text-left rounded-[20px] p-4 sm:p-5 border shadow-[0_14px_38px_-20px_rgba(28,27,24,0.18)] ${
            status === 'error'
              ? 'bg-[#FFFFFF] dark:bg-[#1E1B16] border-[#E8715A]/40'
              : 'bg-[#FFFFFF] dark:bg-[#1E1B16] border-[#1F4D3A]/20 dark:border-[#7AC4A4]/25'
          }`}
        >
          {/* Header Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {status === 'listening' ? (
                <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
                  {!prefersReduced && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#E8715A] opacity-75" />
                  )}
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#E8715A]" />
                </span>
              ) : status === 'requesting' || status === 'transcribing' ? (
                <Loader2
                  className={`w-4 h-4 text-[#1F4D3A] dark:text-[#7AC4A4] shrink-0 ${
                    prefersReduced ? '' : 'animate-spin'
                  }`}
                  aria-hidden="true"
                />
              ) : (
                <AlertCircle className="w-4 h-4 text-[#C84A32] dark:text-[#F59D8C] shrink-0" aria-hidden="true" />
              )}

              <div>
                <p className="text-xs font-semibold tracking-wide text-[#1C1B18] dark:text-[#F5F2EB]">
                  {status === 'requesting' && 'Requesting microphone access…'}
                  {status === 'listening' && `Voice Concierge · Listening in ${getVoiceLanguageLabel(locale)}`}
                  {status === 'transcribing' && 'Voice Concierge · Understanding your spoken question…'}
                  {status === 'error' && 'Voice Concierge · Microphone unavailable'}
                </p>
                {status === 'listening' && (
                  <p className="text-[11px] text-[#6B675F] dark:text-[#A7A094]">
                    {captureMode === 'speech'
                      ? 'Live speech recognition active — pause naturally or tap Stop & search'
                      : 'Recording via browser microphone — tap Stop & search to transcribe and curate picks'}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {status === 'listening' && (
                <span
                  data-testid="voice-elapsed"
                  className="text-xs font-mono tabular-nums text-[#6B675F] dark:text-[#A7A094]"
                >
                  {formatVoiceDuration(elapsedSeconds)}
                </span>
              )}
              <button
                type="button"
                onClick={onCancel}
                data-testid="voice-cancel-btn"
                aria-label="Close Voice Concierge"
                className="p-1.5 rounded-lg text-[#6B675F] dark:text-[#A7A094] hover:text-[#1C1B18] dark:hover:text-[#F5F2EB] hover:bg-[#FAF7F2] dark:hover:bg-[#29241E] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Live Waveform & Transcript Stage */}
          {status === 'listening' && (
            <div className="mt-4 flex flex-col sm:flex-row sm:items-center gap-4 pt-3.5 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
              {/* 12-Bar Web Audio AnalyserNode Level Meter */}
              <div
                data-testid="voice-waveform"
                aria-hidden="true"
                className="flex items-center gap-1 h-10 px-3 rounded-xl bg-[#FAF7F2] dark:bg-[#27231D] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 shrink-0"
              >
                {levels.map((level, idx) => {
                  const heightPx = prefersReduced
                    ? 10 + (idx % 3) * 6
                    : Math.round(6 + level * 26);
                  const isHot = level > 0.72;
                  return (
                    <span
                      key={idx}
                      style={{ height: `${heightPx}px` }}
                      className={`w-1 rounded-full transition-[height] duration-75 ${
                        isHot
                          ? 'bg-[#E8715A]'
                          : 'bg-[#1F4D3A] dark:bg-[#7AC4A4]'
                      }`}
                    />
                  );
                })}
              </div>

              {/* Live Interim Transcript */}
              <div className="flex-1 min-w-0">
                <p
                  data-testid="voice-live-transcript"
                  className={`text-sm sm:text-base leading-snug ${
                    liveTranscript
                      ? 'font-editorial text-[#1C1B18] dark:text-[#F5F2EB]'
                      : 'text-[#6B675F] dark:text-[#A7A094]'
                  }`}
                >
                  {liveTranscript
                    ? `“${liveTranscript}”`
                    : 'Ask naturally — e.g. “A thoughtful birthday gift for my dad who loves cricket under 2000 rupees”'}
                </p>
              </div>

              {/* Stop & Search CTA */}
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onStopAndSearch}
                  data-testid="voice-stop-btn"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium bg-[#1F4D3A] hover:bg-[#173C2D] text-[#FAF7F2] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                  <span>Stop &amp; search</span>
                </button>
              </div>
            </div>
          )}

          {/* Requesting / Transcribing Progress Strip */}
          {(status === 'requesting' || status === 'transcribing') && (
            <div className="mt-3 pt-3 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 flex items-center justify-between gap-3 text-xs text-[#6B675F] dark:text-[#A7A094]">
              <p className="flex items-center gap-2">
                <Mic className="w-3.5 h-3.5 text-[#1F4D3A] dark:text-[#7AC4A4]" aria-hidden="true" />
                <span>
                  {status === 'requesting'
                    ? 'Confirm microphone permission in your browser prompt to start speaking.'
                    : 'Converting your voice clip into a natural-language Kora catalog query…'}
                </span>
              </p>
              <button
                type="button"
                onClick={onCancel}
                className="text-xs font-medium text-[#1C1B18] dark:text-[#F5F2EB] underline underline-offset-2 cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Error Recovery State */}
          {status === 'error' && (
            <div className="mt-3 pt-3 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p
                data-testid="voice-error-message"
                className="text-xs leading-relaxed text-[#6B675F] dark:text-[#A7A094]"
              >
                {errorMessage}
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onRetry}
                  data-testid="voice-retry-btn"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-[#FAF7F2] dark:bg-[#29241E] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#1C1B18] dark:text-[#F5F2EB] hover:border-[#1F4D3A] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Try again</span>
                </button>
              </div>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
