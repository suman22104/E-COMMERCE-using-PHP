/**
 * Pure domain helpers for Kora's Voice Concierge:
 * locale mapping, live audio waveform level normalization, MediaRecorder MIME
 * negotiation, audio payload validation, transcript cleanup, and error mapping.
 */

import type { Locale } from '../types/commerce.ts';

export const MAX_VOICE_AUDIO_BYTES = 5 * 1024 * 1024; // 5 MB decoded ceiling
export const MAX_VOICE_TRANSCRIPT_LENGTH = 280;

export const ALLOWED_VOICE_AUDIO_MIMES = [
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/ogg',
  'audio/flac',
  'audio/aac',
] as const;

export type AllowedVoiceAudioMime = (typeof ALLOWED_VOICE_AUDIO_MIMES)[number];

const PREFERRED_RECORDER_MIMES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
] as const;

export function getVoiceLocaleTag(locale: Locale): string {
  if (locale === 'hi') return 'hi-IN';
  if (locale === 'bn') return 'bn-IN';
  return 'en-IN';
}

export function getVoiceLanguageLabel(locale: Locale): string {
  if (locale === 'hi') return 'हिन्दी (hi-IN)';
  if (locale === 'bn') return 'বাংলা (bn-IN)';
  return 'English (en-IN)';
}

/**
 * Strips codec suffixes (e.g. "audio/webm;codecs=opus" -> "audio/webm")
 * and normalizes casing for server-side validation and Gemini inlineData.
 */
export function stripMimeCodecs(mimeType: string): string {
  return mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
}

/**
 * Selects the best supported MediaRecorder audio MIME type for the current browser.
 */
export function pickSupportedAudioMimeType(
  isTypeSupported?: (mime: string) => boolean
): string {
  if (typeof isTypeSupported !== 'function') return '';
  for (const candidate of PREFERRED_RECORDER_MIMES) {
    try {
      if (isTypeSupported(candidate)) return candidate;
    } catch {
      // Ignore browser-specific exceptions on unsupported MIME strings
    }
  }
  return '';
}

/**
 * Cleans up raw speech recognition or transcription output before querying Kora Concierge.
 */
export function normalizeVoiceTranscript(raw: string): string {
  const collapsed = raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim();

  if (collapsed.length <= MAX_VOICE_TRANSCRIPT_LENGTH) return collapsed;
  return collapsed.slice(0, MAX_VOICE_TRANSCRIPT_LENGTH).trim();
}

/**
 * Converts Web Audio AnalyserNode frequency bytes (0-255) into normalized bar heights (0.16-1.0)
 * for the live Voice Concierge audio level meter.
 */
export function computeVoiceBarLevels(
  frequencyData: ArrayLike<number>,
  barCount = 12
): number[] {
  const safeCount = Math.max(4, Math.min(24, Math.floor(barCount)));
  if (!frequencyData || frequencyData.length === 0) {
    return Array.from({ length: safeCount }, () => 0.16);
  }

  // Focus on vocal frequencies (lower 65% of spectrum) for lively voice movement
  const usableBins = Math.max(safeCount, Math.floor(frequencyData.length * 0.65));
  const step = usableBins / safeCount;
  const levels: number[] = [];

  for (let i = 0; i < safeCount; i += 1) {
    const start = Math.floor(i * step);
    const end = Math.max(start + 1, Math.floor((i + 1) * step));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end && j < frequencyData.length; j += 1) {
      const val = Number(frequencyData[j]);
      if (Number.isFinite(val)) {
        sum += Math.max(0, Math.min(255, val));
        count += 1;
      }
    }
    const avg = count > 0 ? sum / count : 0;
    // Slight non-linear boost so conversational speech reads clearly without clipping
    const normalized = Math.pow(avg / 255, 0.78);
    const clamped = Math.max(0.16, Math.min(1, Number((0.16 + normalized * 0.84).toFixed(3))));
    levels.push(clamped);
  }

  return levels;
}

/**
 * Validates audio MIME type and decoded byte length for server-side voice transcription.
 */
export function validateVoiceAudioPayload(
  mimeType: string,
  base64Data: string
): { valid: true; normalizedMime: AllowedVoiceAudioMime; approxBytes: number } | { valid: false; error: string } {
  const normalizedMime = stripMimeCodecs(mimeType);
  if (!ALLOWED_VOICE_AUDIO_MIMES.includes(normalizedMime as AllowedVoiceAudioMime)) {
    return {
      valid: false,
      error: 'Unsupported audio format. Please record using your browser microphone (WebM, MP4, WAV, or OGG).',
    };
  }

  const cleanedBase64 = base64Data.replace(/\s+/g, '');
  if (cleanedBase64.length < 32) {
    return {
      valid: false,
      error: 'Audio clip was too short. Please speak your question clearly and try again.',
    };
  }

  const padding = cleanedBase64.endsWith('==') ? 2 : cleanedBase64.endsWith('=') ? 1 : 0;
  const approxBytes = Math.max(0, Math.floor((cleanedBase64.length * 3) / 4) - padding);
  if (approxBytes > MAX_VOICE_AUDIO_BYTES) {
    return {
      valid: false,
      error: 'Voice recording exceeds the 5 MB limit. Please keep your question under 15 seconds.',
    };
  }

  return {
    valid: true,
    normalizedMime: normalizedMime as AllowedVoiceAudioMime,
    approxBytes,
  };
}

/**
 * Maps browser MediaDevices / SpeechRecognition error codes into calm, actionable user copy.
 */
export function mapVoiceErrorToMessage(errorCode?: string | null): string {
  const code = (errorCode ?? '').trim().toLowerCase();
  switch (code) {
    case 'notallowederror':
    case 'permissiondeniederror':
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission was blocked. Allow microphone access in your browser bar to ask by voice, or type your question above.';
    case 'notfounderror':
    case 'devicesnotfounderror':
    case 'audio-capture':
      return 'No microphone was detected on this device. Connect a microphone or type your question above.';
    case 'notreadableerror':
    case 'trackstarterror':
      return 'Your microphone is currently in use by another app. Close the other app and try again.';
    case 'no-speech':
      return 'We did not catch any speech. Tap Voice Concierge again and speak closer to your microphone.';
    case 'network':
      return 'Browser speech service could not connect right now. Try again or type your question above.';
    case 'unsupported':
      return 'Your browser does not expose microphone capture here. You can type your question directly above.';
    case 'aborted':
      return 'Voice capture was cancelled.';
    default:
      return 'Voice capture could not complete right now. Please try again or type your request above.';
  }
}

/**
 * Formats elapsed recording seconds as MM:SS for the Voice Concierge panel.
 */
export function formatVoiceDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
