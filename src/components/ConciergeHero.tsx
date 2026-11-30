import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  Camera,
  Heart,
  Loader2,
  Mic,
  MicOff,
  Moon,
  Sun,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import { apiFetch, formatINR, type EnrichedProduct } from '../lib/api.ts';
import {
  computeVoiceBarLevels,
  getVoiceLocaleTag,
  mapVoiceErrorToMessage,
  normalizeVoiceTranscript,
  pickSupportedAudioMimeType,
  stripMimeCodecs,
} from '../lib/voiceConcierge.ts';
import { LOCALE_NAMES, type Translations } from '../i18n/translations.ts';
import type { ConciergeResponse, Locale } from '../types/commerce.ts';
import { SafeImage } from './SafeImage.tsx';
import { useToast } from './ToastProvider.tsx';
import {
  VoiceConciergePanel,
  type VoiceCaptureMode,
  type VoiceConciergeStatus,
} from './VoiceConciergePanel.tsx';

interface ConciergeHeroProps {
  products: EnrichedProduct[];
  locale: Locale;
  onChangeLocale: (loc: Locale) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  wishlistCount: number;
  onToggleWishlistFilter: () => void;
  wishlistFilterActive: boolean;
  onOpenVisualSearch: () => void;
  onSelectProduct: (product: EnrichedProduct) => void;
  onAddToCart: (product: EnrichedProduct, variantId: string) => void;
  t: Translations;
}

interface BrowserSpeechRecognitionAlternative {
  transcript?: string;
}

interface BrowserSpeechRecognitionResult {
  isFinal?: boolean;
  length: number;
  [index: number]: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionEvent {
  resultIndex?: number;
  results?: ArrayLike<BrowserSpeechRecognitionResult>;
}

interface BrowserSpeechRecognitionErrorEvent {
  error?: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecCtor = new () => BrowserSpeechRecognition;

const SAMPLE_QUERIES: Record<Locale, string[]> = {
  en: [
    'A birthday gift for my dad, he likes cricket, under 2000 rupees',
    'Calm solid wood study desk and warm lamp for late-night reading',
    'Breathable summer overshirt made sustainably',
  ],
  hi: [
    'पापा के जन्मदिन के लिए क्रिकेट का उपहार, 2000 रुपये के अंदर',
    'देर रात पढ़ने के लिए आरामदायक स्टडी डेस्क और लैंप',
    'गर्मियों के लिए आरामदायक खादी लिनन शर्ट',
  ],
  bn: [
    'বাবার জন্মদিনের জন্য ক্রিকেট উপহার, ২০০০ টাকার মধ্যে',
    'পড়াশোনার জন্য কাঠের ডেস্ক এবং চোখের আরামদায়ক ল্যাম্প',
    'গরমের জন্য আরামদায়ক খাদি লিনেন শার্ট',
  ],
};

const IDLE_BAR_LEVELS = Array.from({ length: 12 }, () => 0.16);
const MAX_VOICE_CAPTURE_MS = 15_000;

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = dataUrl.indexOf(',');
      resolve(commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl);
    };
    reader.onerror = () => reject(new Error('Could not read recorded microphone audio.'));
    reader.readAsDataURL(blob);
  });
}

export function ConciergeHero({
  products,
  locale,
  onChangeLocale,
  darkMode,
  onToggleDarkMode,
  wishlistCount,
  onToggleWishlistFilter,
  wishlistFilterActive,
  onOpenVisualSearch,
  onSelectProduct,
  onAddToCart,
  t,
}: ConciergeHeroProps) {
  const prefersReduced = useReducedMotion();
  const { notify } = useToast();

  const [query, setQuery] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ConciergeResponse | null>(null);
  const [feedbackSent, setFeedbackSent] = useState<'up' | 'down' | null>(null);
  const [lastQuerySource, setLastQuerySource] = useState<'text' | 'voice'>('text');

  // Voice Concierge state
  const [voiceStatus, setVoiceStatus] = useState<VoiceConciergeStatus>('idle');
  const [captureMode, setCaptureMode] = useState<VoiceCaptureMode>('speech');
  const [voiceLevels, setVoiceLevels] = useState<number[]>(IDLE_BAR_LEVELS);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [voiceElapsed, setVoiceElapsed] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  // Refs for clean hardware & timer lifecycle teardown
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const speechRecRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const elapsedIntervalRef = useRef<number | null>(null);
  const autoStopTimeoutRef = useRef<number | null>(null);
  const latestTranscriptRef = useRef('');
  const cancelledRef = useRef(false);
  const submittedRef = useRef(false);

  const cleanupVoiceHardware = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (elapsedIntervalRef.current !== null) {
      window.clearInterval(elapsedIntervalRef.current);
      elapsedIntervalRef.current = null;
    }
    if (autoStopTimeoutRef.current !== null) {
      window.clearTimeout(autoStopTimeoutRef.current);
      autoStopTimeoutRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {
        // Ignore already-closed AudioContext
      });
      audioContextRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    setVoiceLevels(IDLE_BAR_LEVELS);
  }, []);

  const runConcierge = useCallback(
    async (
      promptText: string,
      clarification?: string,
      source: 'text' | 'voice' = 'text'
    ) => {
      const trimmed = promptText.trim();
      if (trimmed.length < 2) {
        setError('Describe what you need in a few words first.');
        return;
      }
      setLoading(true);
      setError(null);
      setFeedbackSent(null);
      setLastQuerySource(source);
      try {
        const data = await apiFetch<ConciergeResponse>('/api/ai/concierge', {
          method: 'POST',
          body: JSON.stringify({
            query: trimmed,
            followUpAnswer: clarification?.trim() || undefined,
            locale,
          }),
        });
        setResult(data);
        if (clarification) setFollowUp('');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to reach Kora Concierge right now.');
      } finally {
        setLoading(false);
      }
    },
    [locale]
  );

  const submitVoiceTranscript = useCallback(
    (rawTranscript: string) => {
      if (submittedRef.current || cancelledRef.current) return;
      const cleaned = normalizeVoiceTranscript(rawTranscript);
      if (cleaned.length < 2) {
        cleanupVoiceHardware();
        setVoiceStatus('error');
        setVoiceError(mapVoiceErrorToMessage('no-speech'));
        return;
      }
      submittedRef.current = true;
      if (speechRecRef.current) {
        try {
          speechRecRef.current.onresult = null;
          speechRecRef.current.onerror = null;
          speechRecRef.current.onend = null;
          speechRecRef.current.stop();
        } catch {
          // Ignore stop errors if already ended
        }
        speechRecRef.current = null;
      }
      cleanupVoiceHardware();
      setVoiceStatus('idle');
      setVoiceError(null);
      setLiveTranscript('');
      setQuery(cleaned);

      notify({
        id: 'voice-concierge-captured',
        variant: 'info',
        title: 'Voice Concierge heard your question',
        description: `Curating verified picks for “${cleaned}”`,
      });

      void runConcierge(cleaned, undefined, 'voice');
    },
    [cleanupVoiceHardware, notify, runConcierge]
  );

  const startLiveAudioMeter = useCallback((stream: MediaStream) => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const audioCtx = new AudioCtx();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);
      audioContextRef.current = audioCtx;

      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!audioContextRef.current) return;
        analyser.getByteFrequencyData(dataArray);
        setVoiceLevels(computeVoiceBarLevels(dataArray, 12));
        rafIdRef.current = window.requestAnimationFrame(tick);
      };
      rafIdRef.current = window.requestAnimationFrame(tick);
    } catch {
      // Visualizer is progressive enhancement; capture still works without AudioContext
    }
  }, []);

  const startMediaRecorderCapture = useCallback(
    (stream: MediaStream) => {
      if (typeof MediaRecorder === 'undefined') {
        cleanupVoiceHardware();
        setVoiceStatus('error');
        setVoiceError(mapVoiceErrorToMessage('unsupported'));
        return;
      }

      setCaptureMode('recorder');
      recordedChunksRef.current = [];
      const chosenMime = pickSupportedAudioMimeType((mime) => MediaRecorder.isTypeSupported(mime));

      try {
        const recorder = chosenMime
          ? new MediaRecorder(stream, { mimeType: chosenMime })
          : new MediaRecorder(stream);

        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            recordedChunksRef.current.push(ev.data);
          }
        };

        recorder.onerror = () => {
          mediaRecorderRef.current = null;
          cleanupVoiceHardware();
          if (!cancelledRef.current) {
            setVoiceStatus('error');
            setVoiceError(mapVoiceErrorToMessage('audio-capture'));
          }
        };

        recorder.onstop = async () => {
          const chunks = recordedChunksRef.current;
          recordedChunksRef.current = [];
          mediaRecorderRef.current = null;
          cleanupVoiceHardware();

          if (cancelledRef.current || submittedRef.current) return;

          const effectiveMime = stripMimeCodecs(recorder.mimeType || chosenMime || 'audio/webm') || 'audio/webm';
          const audioBlob = new Blob(chunks, { type: effectiveMime });
          if (audioBlob.size < 64) {
            setVoiceStatus('error');
            setVoiceError(mapVoiceErrorToMessage('no-speech'));
            return;
          }

          setVoiceStatus('transcribing');
          try {
            const audioBase64 = await blobToBase64(audioBlob);
            const data = await apiFetch<{ transcript: string; provider: string }>('/api/ai/voice-transcribe', {
              method: 'POST',
              body: JSON.stringify({
                audioBase64,
                mimeType: effectiveMime,
                locale,
              }),
            });
            submitVoiceTranscript(data.transcript);
          } catch (err) {
            if (!cancelledRef.current) {
              setVoiceStatus('error');
              setVoiceError(
                err instanceof Error
                  ? err.message
                  : 'Could not transcribe your voice clip right now. Please try again.'
              );
            }
          }
        };

        recorder.start(250);
        setVoiceStatus('listening');
      } catch {
        cleanupVoiceHardware();
        setVoiceStatus('error');
        setVoiceError(mapVoiceErrorToMessage('audio-capture'));
      }
    },
    [cleanupVoiceHardware, locale, submitVoiceTranscript]
  );

  const stopAndSearchVoice = useCallback(() => {
    if (voiceStatus !== 'listening') return;

    // Recorder path: stopping triggers onstop -> /api/ai/voice-transcribe -> runConcierge
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        cleanupVoiceHardware();
        setVoiceStatus('idle');
      }
      return;
    }

    // SpeechRecognition path: submit immediately if interim transcript already captured
    if (latestTranscriptRef.current.trim().length >= 2) {
      submitVoiceTranscript(latestTranscriptRef.current);
      return;
    }

    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        cleanupVoiceHardware();
        setVoiceStatus('idle');
      }
    } else {
      cleanupVoiceHardware();
      setVoiceStatus('idle');
    }
  }, [cleanupVoiceHardware, submitVoiceTranscript, voiceStatus]);

  const cancelVoiceConcierge = useCallback(() => {
    cancelledRef.current = true;
    if (speechRecRef.current) {
      try {
        speechRecRef.current.onresult = null;
        speechRecRef.current.onerror = null;
        speechRecRef.current.onend = null;
        speechRecRef.current.abort();
      } catch {
        // Ignore abort errors
      }
      speechRecRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore recorder stop errors
      }
    }
    mediaRecorderRef.current = null;
    recordedChunksRef.current = [];
    cleanupVoiceHardware();
    setVoiceStatus('idle');
    setVoiceError(null);
    setLiveTranscript('');
    setVoiceElapsed(0);
  }, [cleanupVoiceHardware]);

  const startVoiceConcierge = useCallback(async () => {
    // Clicking again while listening acts as Stop & Search
    if (voiceStatus === 'listening') {
      stopAndSearchVoice();
      return;
    }
    if (voiceStatus === 'requesting' || voiceStatus === 'transcribing') {
      cancelVoiceConcierge();
      return;
    }

    setVoiceError(null);
    setError(null);
    setLiveTranscript('');
    setVoiceElapsed(0);
    latestTranscriptRef.current = '';
    cancelledRef.current = false;
    submittedRef.current = false;

    const win = window as unknown as {
      SpeechRecognition?: SpeechRecCtor;
      webkitSpeechRecognition?: SpeechRecCtor;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    const hasGetUserMedia = Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');

    if (!hasGetUserMedia && !SpeechRec) {
      setVoiceStatus('error');
      setVoiceError(mapVoiceErrorToMessage('unsupported'));
      return;
    }

    setVoiceStatus('requesting');

    let stream: MediaStream | null = null;
    if (hasGetUserMedia) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (cancelledRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        mediaStreamRef.current = stream;
        startLiveAudioMeter(stream);
      } catch (err) {
        if (cancelledRef.current) return;
        const errName = err instanceof Error ? err.name : 'NotAllowedError';
        setVoiceStatus('error');
        setVoiceError(mapVoiceErrorToMessage(errName));
        return;
      }
    }

    // Start elapsed counter & 15s auto-stop safety ceiling
    elapsedIntervalRef.current = window.setInterval(() => {
      setVoiceElapsed((prev) => prev + 1);
    }, 1000);

    autoStopTimeoutRef.current = window.setTimeout(() => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      } else if (latestTranscriptRef.current.trim().length >= 2) {
        submitVoiceTranscript(latestTranscriptRef.current);
      } else if (speechRecRef.current) {
        try {
          speechRecRef.current.stop();
        } catch {
          // Ignore
        }
      }
    }, MAX_VOICE_CAPTURE_MS);

    // Path A: Native browser SpeechRecognition + real microphone stream visualizer
    if (SpeechRec) {
      try {
        setCaptureMode('speech');
        const rec = new SpeechRec();
        rec.lang = getVoiceLocaleTag(locale);
        rec.interimResults = true;
        rec.continuous = false;
        rec.maxAlternatives = 1;
        speechRecRef.current = rec;

        rec.onresult = (event) => {
          if (cancelledRef.current || !event.results) return;
          let interimText = '';
          let finalText = '';
          for (let i = 0; i < event.results.length; i += 1) {
            const res = event.results[i];
            const text = res?.[0]?.transcript ?? '';
            if (res?.isFinal) {
              finalText += `${text} `;
            } else {
              interimText += `${text} `;
            }
          }
          const combined = normalizeVoiceTranscript(`${finalText} ${interimText}`);
          if (combined) {
            latestTranscriptRef.current = combined;
            setLiveTranscript(combined);
          }
          if (finalText.trim().length >= 2) {
            submitVoiceTranscript(finalText);
          }
        };

        rec.onerror = (event) => {
          if (cancelledRef.current || submittedRef.current) return;
          const code = event?.error ?? '';
          speechRecRef.current = null;

          // If SpeechRecognition cloud backend is blocked but we have an active mic stream,
          // seamlessly fall back to MediaRecorder + Gemini server-side transcription
          if (
            (code === 'service-not-allowed' || code === 'network') &&
            mediaStreamRef.current &&
            typeof MediaRecorder !== 'undefined'
          ) {
            startMediaRecorderCapture(mediaStreamRef.current);
            return;
          }

          cleanupVoiceHardware();
          setVoiceStatus('error');
          setVoiceError(mapVoiceErrorToMessage(code));
        };

        rec.onend = () => {
          speechRecRef.current = null;
          if (cancelledRef.current || submittedRef.current) return;
          if (latestTranscriptRef.current.trim().length >= 2) {
            submitVoiceTranscript(latestTranscriptRef.current);
          } else if (!mediaRecorderRef.current) {
            cleanupVoiceHardware();
            setVoiceStatus('error');
            setVoiceError(mapVoiceErrorToMessage('no-speech'));
          }
        };

        setVoiceStatus('listening');
        rec.start();
        return;
      } catch {
        speechRecRef.current = null;
        if (stream && typeof MediaRecorder !== 'undefined') {
          startMediaRecorderCapture(stream);
          return;
        }
        cleanupVoiceHardware();
        setVoiceStatus('error');
        setVoiceError(mapVoiceErrorToMessage('audio-capture'));
        return;
      }
    }

    // Path B: MediaRecorder + server-side Gemini (`gemini-3.5-transcribe`)
    if (stream) {
      startMediaRecorderCapture(stream);
    } else {
      cleanupVoiceHardware();
      setVoiceStatus('error');
      setVoiceError(mapVoiceErrorToMessage('unsupported'));
    }
  }, [
    cancelVoiceConcierge,
    cleanupVoiceHardware,
    locale,
    startLiveAudioMeter,
    startMediaRecorderCapture,
    stopAndSearchVoice,
    submitVoiceTranscript,
    voiceStatus,
  ]);

  // Ensure microphone tracks, AudioContext, and timers are released on unmount
  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      if (speechRecRef.current) {
        try {
          speechRecRef.current.abort();
        } catch {
          // Ignore
        }
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore
        }
      }
      cleanupVoiceHardware();
    };
  }, [cleanupVoiceHardware]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runConcierge(query, undefined, 'text');
  };

  const handleFeedback = async (direction: 'up' | 'down') => {
    if (!result) return;
    setFeedbackSent(direction);
    try {
      await apiFetch('/api/ai/feedback', {
        method: 'POST',
        body: JSON.stringify({ logId: result.logId, feedback: direction }),
      });
    } catch {
      // Non-blocking feedback
    }
  };

  const isListening = voiceStatus === 'listening';
  const isVoiceBusy = voiceStatus === 'requesting' || voiceStatus === 'transcribing';

  return (
    <section id="top" className="relative pt-6 pb-14 md:pt-8 md:pb-20 border-b border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Quiet editorial utility strip (Language, Theme, Wishlist) */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-8 text-xs text-[#6B675F] dark:text-[#A7A094]">
          <p className="font-medium tracking-wide">
            {t.heroEyebrow} <span aria-hidden="true">·</span> {t.heroTrustMeta}
          </p>
          <div className="flex items-center gap-4">
            <div role="group" aria-label="Language switcher" className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#EFE9DD] dark:bg-[#24201A]">
              {(['en', 'hi', 'bn'] as Locale[]).map((loc) => (
                <button
                  key={loc}
                  type="button"
                  onClick={() => onChangeLocale(loc)}
                  aria-pressed={locale === loc}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    locale === loc
                      ? 'bg-[#FFFFFF] dark:bg-[#14120F] text-[#1C1B18] dark:text-[#F5F2EB] shadow-xs'
                      : 'text-[#6B675F] dark:text-[#A7A094] hover:text-[#1C1B18] dark:hover:text-[#F5F2EB]'
                  }`}
                >
                  {LOCALE_NAMES[loc]}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onToggleWishlistFilter}
              aria-pressed={wishlistFilterActive}
              className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                wishlistFilterActive
                  ? 'text-[#E8715A]'
                  : 'hover:text-[#1C1B18] dark:hover:text-[#F5F2EB]'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${wishlistFilterActive ? 'fill-current' : ''}`} aria-hidden="true" />
              <span className="tabular-nums">{t.savedLabel} ({wishlistCount})</span>
            </button>

            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label={darkMode ? 'Switch to warm ivory light mode' : 'Switch to deep charcoal dark mode'}
              className="inline-flex items-center gap-1.5 text-xs font-medium hover:text-[#1C1B18] dark:hover:text-[#F5F2EB] whitespace-nowrap cursor-pointer"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" aria-hidden="true" /> : <Moon className="w-3.5 h-3.5" aria-hidden="true" />}
              <span>{darkMode ? t.lightMode : t.darkMode}</span>
            </button>
          </div>
        </div>

        {/* Centered Conversational Hero */}
        <div className="max-w-4xl mx-auto text-center">
          <h1 className="max-w-3xl mx-auto font-editorial text-4xl sm:text-5xl lg:text-[3.35rem] leading-[1.12] tracking-tight text-[#1C1B18] dark:text-[#F5F2EB]">
            {t.heroTitle}
          </h1>
          <p className="mt-5 text-base sm:text-lg leading-relaxed text-[#6B675F] dark:text-[#A7A094] max-w-2xl mx-auto">
            {t.heroSubtitle}
          </p>

          {/* Conversational Concierge Input */}
          <form
            onSubmit={handleSubmit}
            className="mt-8 bg-[#FFFFFF]/90 dark:bg-[#1E1B16]/90 backdrop-blur-md rounded-[20px] p-2.5 shadow-[0_12px_40px_-18px_rgba(28,27,24,0.16)] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/12"
          >
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <label htmlFor="concierge-input" className="sr-only">
                Ask Kora Shopping Concierge
              </label>
              <input
                id="concierge-input"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.conciergePlaceholder}
                className="flex-1 bg-transparent px-4 py-3 text-base text-[#1C1B18] dark:text-[#F5F2EB] placeholder:text-[#6B675F]/80 dark:placeholder:text-[#A7A094]/80 focus:outline-none"
              />
              <div className="flex flex-wrap items-center justify-end gap-1.5 px-1 sm:px-0">
                <button
                  type="button"
                  data-testid="voice-concierge-btn"
                  onClick={() => void startVoiceConcierge()}
                  aria-pressed={voiceStatus !== 'idle'}
                  aria-label={
                    isListening
                      ? 'Stop Voice Concierge and search'
                      : isVoiceBusy
                        ? 'Cancel Voice Concierge'
                        : 'Start Voice Concierge using microphone'
                  }
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    isListening
                      ? 'bg-[#E8715A] border-[#E8715A] text-white'
                      : isVoiceBusy
                        ? 'bg-[#F2A93B]/18 border-[#F2A93B]/45 text-[#8A5300] dark:text-[#F2A93B]'
                        : 'bg-[#F2F7F4] dark:bg-[#1A2620] border-[#1F4D3A]/20 dark:border-[#7AC4A4]/25 text-[#1F4D3A] dark:text-[#9FD8BE] hover:bg-[#E5F0EA] dark:hover:bg-[#22322A]'
                  }`}
                >
                  {isListening ? (
                    <MicOff className="w-4 h-4" aria-hidden="true" />
                  ) : isVoiceBusy ? (
                    <Loader2
                      className={`w-4 h-4 ${prefersReduced ? '' : 'animate-spin'}`}
                      aria-hidden="true"
                    />
                  ) : (
                    <Mic className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>
                    {isListening
                      ? 'Listening…'
                      : voiceStatus === 'transcribing'
                        ? 'Transcribing…'
                        : t.voiceSearch}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onOpenVisualSearch}
                  aria-label="Open visual photo search"
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-medium bg-[#FAF7F2] dark:bg-[#29241E] text-[#1C1B18] dark:text-[#F5F2EB] hover:bg-[#EFE9DD] dark:hover:bg-[#332D26] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Camera className="w-4 h-4" aria-hidden="true" />
                  <span>{t.visualSearch}</span>
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium bg-[#1F4D3A] hover:bg-[#173C2D] disabled:opacity-60 text-[#FAF7F2] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>{loading ? 'Thinking…' : t.askConcierge}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </form>

          {/* Collapsible Voice Concierge Live Microphone Panel */}
          <VoiceConciergePanel
            status={voiceStatus}
            captureMode={captureMode}
            locale={locale}
            levels={voiceLevels}
            liveTranscript={liveTranscript}
            elapsedSeconds={voiceElapsed}
            errorMessage={voiceError}
            onStopAndSearch={stopAndSearchVoice}
            onCancel={cancelVoiceConcierge}
            onRetry={() => {
              setVoiceStatus('idle');
              setVoiceError(null);
              void startVoiceConcierge();
            }}
          />

          {/* Quick natural-language prompts */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs">
            <span className="text-[#6B675F] dark:text-[#A7A094]">{t.tryAsking}</span>
            {SAMPLE_QUERIES[locale].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => {
                  setQuery(sample);
                  void runConcierge(sample, undefined, 'text');
                }}
                className="text-left px-3 py-1.5 rounded-xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10 text-[#1C1B18] dark:text-[#F5F2EB] hover:border-[#1F4D3A] dark:hover:border-[#F2A93B] transition-colors cursor-pointer"
              >
                “{sample}”
              </button>
            ))}
          </div>
        </div>

        {/* Loading Skeleton */}
        {loading && (
          <div aria-live="polite" className="mt-10 max-w-5xl mx-auto bg-[#FFFFFF] dark:bg-[#1E1B16] rounded-[20px] p-6 border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
            <div className="h-4 w-48 bg-[#EFE9DD] dark:bg-[#29241E] rounded animate-pulse" />
            <div className="mt-3 h-5 w-3/4 bg-[#EFE9DD] dark:bg-[#29241E] rounded animate-pulse" />
            <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-6">
              {[0, 1, 2].map((idx) => (
                <div key={idx} className="space-y-3">
                  <div className="aspect-[4/3] rounded-2xl bg-[#EFE9DD] dark:bg-[#29241E] animate-pulse" />
                  <div className="h-4 w-2/3 bg-[#EFE9DD] dark:bg-[#29241E] rounded animate-pulse" />
                  <div className="h-12 w-full bg-[#EFE9DD] dark:bg-[#29241E] rounded animate-pulse" />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Error State */}
        {error && !loading && (
          <div
            role="alert"
            className="mt-8 max-w-3xl mx-auto rounded-2xl bg-[#E8715A]/10 border border-[#E8715A]/30 px-5 py-4 text-sm text-[#1C1B18] dark:text-[#F5F2EB]"
          >
            <p className="font-medium text-[#B83B24] dark:text-[#F59D8C]">{error}</p>
            <p className="mt-1 text-xs text-[#6B675F] dark:text-[#A7A094]">
              You can still browse the complete verified catalog directly below.
            </p>
          </div>
        )}

        {/* Concierge Grounded Curated Results */}
        {result && !loading && (
          <motion.div
            initial={prefersReduced ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
            data-testid="concierge-results"
            className="scroll-mt-24 mt-10 max-w-6xl mx-auto bg-[#FFFFFF] dark:bg-[#1E1B16] rounded-[20px] p-6 sm:p-8 shadow-[0_14px_40px_-20px_rgba(28,27,24,0.16)] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10"
          >
            <div className="flex flex-wrap items-start justify-between gap-4 pb-6 border-b border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
              <div className="max-w-2xl">
                <p className="text-xs font-medium text-[#8A5300] dark:text-[#F2A93B] flex flex-wrap items-center gap-1.5">
                  <span>{t.aiGeneratedLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>{result.cached ? 'Cached instant response' : 'Live semantic retrieval'}</span>
                  {lastQuerySource === 'voice' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span
                        data-testid="concierge-voice-attribution"
                        className="inline-flex items-center gap-1 text-[#1F4D3A] dark:text-[#7AC4A4]"
                      >
                        <Mic className="w-3 h-3" aria-hidden="true" />
                        <span>Asked via Voice Concierge</span>
                      </span>
                    </>
                  )}
                </p>
                <p className="mt-2 font-editorial text-xl sm:text-2xl text-[#1C1B18] dark:text-[#F5F2EB] leading-snug">
                  {result.message}
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs text-[#6B675F] dark:text-[#A7A094]">
                <span>Helpful?</span>
                <button
                  type="button"
                  onClick={() => handleFeedback('up')}
                  aria-label="Mark AI recommendation helpful"
                  className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                    feedbackSent === 'up'
                      ? 'border-[#1F4D3A] bg-[#1F4D3A] text-white'
                      : 'border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 hover:border-[#1F4D3A]'
                  }`}
                >
                  <ThumbsUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleFeedback('down')}
                  aria-label="Mark AI recommendation unhelpful"
                  className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                    feedbackSent === 'down'
                      ? 'border-[#E8715A] bg-[#E8715A] text-white'
                      : 'border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 hover:border-[#E8715A]'
                  }`}
                >
                  <ThumbsDown className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Optional single clarifying question */}
            {result.clarifyingQuestion && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (followUp.trim()) void runConcierge(query, followUp, lastQuerySource);
                }}
                className="mt-5 p-4 rounded-2xl bg-[#FAF7F2] dark:bg-[#27231D] flex flex-col sm:flex-row sm:items-center gap-3"
              >
                <p className="text-sm text-[#1C1B18] dark:text-[#F5F2EB] flex-1">
                  <span className="font-semibold text-[#1F4D3A] dark:text-[#7AC4A4]">Quick follow-up: </span>
                  {result.clarifyingQuestion}
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={followUp}
                    onChange={(e) => setFollowUp(e.target.value)}
                    placeholder="Refine picks..."
                    aria-label="Answer clarifying question"
                    className="px-3 py-2 text-sm rounded-xl bg-[#FFFFFF] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#1C1B18] dark:text-[#F5F2EB] focus:outline-none focus:border-[#1F4D3A]"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-2 rounded-xl text-xs font-medium bg-[#1F4D3A] text-white hover:bg-[#173C2D] cursor-pointer whitespace-nowrap"
                  >
                    Refine
                  </button>
                </div>
              </form>
            )}

            {/* 3 Curated Grounded Picks */}
            <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-6">
              {result.picks.map((pick, idx) => {
                const product = products.find((p) => p.id === pick.productId);
                if (!product) return null;
                return (
                  <article
                    key={product.id}
                    className="flex flex-col justify-between bg-[#FAF7F2] dark:bg-[#24201A] rounded-2xl overflow-hidden border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10"
                  >
                    <div>
                      <button
                        type="button"
                        onClick={() => onSelectProduct(product)}
                        className="block w-full text-left group cursor-pointer"
                      >
                        <div className="aspect-[4/3] overflow-hidden bg-[#EFE9DD] dark:bg-[#1E1B16]">
                          <SafeImage
                            src={product.image}
                            alt={product.title}
                            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                          />
                        </div>
                      </button>
                      <div className="p-5">
                        <p className="text-xs text-[#6B675F] dark:text-[#A7A094] tabular-nums">
                          Pick 0{idx + 1} <span aria-hidden="true">·</span> Truth {product.reviewTruth.truthScore}/100{' '}
                          <span aria-hidden="true">·</span> {product.priceSignal.verdict}
                        </p>
                        <button
                          type="button"
                          onClick={() => onSelectProduct(product)}
                          className="mt-1.5 text-left font-editorial text-lg font-medium text-[#1C1B18] dark:text-[#F5F2EB] hover:text-[#1F4D3A] dark:hover:text-[#F2A93B] transition-colors cursor-pointer"
                        >
                          {product.title}
                        </button>
                        <p className="mt-1 text-base font-semibold tabular-nums text-[#1C1B18] dark:text-[#F5F2EB]">
                          {formatINR(product.price)}
                        </p>

                        <div className="mt-4 space-y-2.5 text-sm leading-relaxed">
                          <p className="text-[#1C1B18] dark:text-[#F5F2EB]">
                            <span className="font-semibold text-[#1F4D3A] dark:text-[#7AC4A4]">{t.whyThisFits}: </span>
                            {pick.whyItFits}
                          </p>
                          <p className="text-xs text-[#6B675F] dark:text-[#A7A094]">
                            <span className="font-semibold text-[#8A5300] dark:text-[#F2A93B]">{t.honestCaveat}: </span>
                            {pick.honestCaveat}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="px-5 pb-5 pt-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectProduct(product)}
                        className="flex-1 py-2.5 px-3 rounded-xl text-xs font-medium border border-[#1C1B18]/15 dark:border-[#F5F2EB]/20 text-[#1C1B18] dark:text-[#F5F2EB] hover:bg-[#1C1B18]/5 dark:hover:bg-[#F5F2EB]/10 transition-colors cursor-pointer"
                      >
                        Inspect trust & price
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddToCart(product, product.variants[0]?.id ?? 'default')}
                        className="py-2.5 px-4 rounded-xl text-xs font-medium bg-[#1F4D3A] hover:bg-[#173C2D] text-white transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {t.addToCart}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </motion.div>
        )}
      </div>
    </section>
  );
}
