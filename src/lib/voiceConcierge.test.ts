import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeVoiceBarLevels,
  formatVoiceDuration,
  getVoiceLanguageLabel,
  getVoiceLocaleTag,
  mapVoiceErrorToMessage,
  MAX_VOICE_TRANSCRIPT_LENGTH,
  normalizeVoiceTranscript,
  pickSupportedAudioMimeType,
  stripMimeCodecs,
  validateVoiceAudioPayload,
} from './voiceConcierge.ts';

test('getVoiceLocaleTag & getVoiceLanguageLabel map all supported locales', () => {
  assert.equal(getVoiceLocaleTag('en'), 'en-IN');
  assert.equal(getVoiceLocaleTag('hi'), 'hi-IN');
  assert.equal(getVoiceLocaleTag('bn'), 'bn-IN');
  assert.match(getVoiceLanguageLabel('en'), /English/);
  assert.match(getVoiceLanguageLabel('hi'), /हिन्दी/);
  assert.match(getVoiceLanguageLabel('bn'), /বাংলা/);
});

test('normalizeVoiceTranscript cleans whitespace, quotes, and caps length', () => {
  assert.equal(
    normalizeVoiceTranscript('  "Birthday gift\nfor   my dad under 2000 rupees"  '),
    'Birthday gift for my dad under 2000 rupees'
  );
  const longText = 'a'.repeat(MAX_VOICE_TRANSCRIPT_LENGTH + 40);
  assert.equal(normalizeVoiceTranscript(longText).length, MAX_VOICE_TRANSCRIPT_LENGTH);
});

test('computeVoiceBarLevels returns bounded heights for silence and vocal peaks', () => {
  const silent = computeVoiceBarLevels(new Uint8Array(32), 12);
  assert.equal(silent.length, 12);
  assert.ok(silent.every((v) => v === 0.16));

  const loud = new Uint8Array(64);
  loud.fill(220);
  const active = computeVoiceBarLevels(loud, 10);
  assert.equal(active.length, 10);
  assert.ok(active.every((v) => v > 0.85 && v <= 1));

  const empty = computeVoiceBarLevels([], 8);
  assert.equal(empty.length, 8);
  assert.ok(empty.every((v) => v === 0.16));
});

test('pickSupportedAudioMimeType & stripMimeCodecs negotiate browser MIME cleanly', () => {
  const webmChoice = pickSupportedAudioMimeType((m) => m === 'audio/webm;codecs=opus');
  assert.equal(webmChoice, 'audio/webm;codecs=opus');
  assert.equal(stripMimeCodecs(webmChoice), 'audio/webm');

  const mp4Fallback = pickSupportedAudioMimeType((m) => m === 'audio/mp4');
  assert.equal(mp4Fallback, 'audio/mp4');

  const none = pickSupportedAudioMimeType(() => false);
  assert.equal(none, '');
});

test('validateVoiceAudioPayload accepts valid audio and rejects bad MIME, tiny, or oversized clips', () => {
  const validPayload = Buffer.alloc(512, 7).toString('base64');
  const ok = validateVoiceAudioPayload('audio/webm;codecs=opus', validPayload);
  assert.equal(ok.valid, true);
  if (ok.valid) {
    assert.equal(ok.normalizedMime, 'audio/webm');
    assert.equal(ok.approxBytes, 512);
  }

  const badMime = validateVoiceAudioPayload('image/png', validPayload);
  assert.equal(badMime.valid, false);

  const tooShort = validateVoiceAudioPayload('audio/webm', 'abc=');
  assert.equal(tooShort.valid, false);

  const oversized = 'A'.repeat(7_000_000);
  const tooBig = validateVoiceAudioPayload('audio/wav', oversized);
  assert.equal(tooBig.valid, false);
});

test('mapVoiceErrorToMessage and formatVoiceDuration produce clean UX strings', () => {
  assert.match(mapVoiceErrorToMessage('NotAllowedError'), /permission/i);
  assert.match(mapVoiceErrorToMessage('NotFoundError'), /no microphone/i);
  assert.match(mapVoiceErrorToMessage('no-speech'), /did not catch/i);
  assert.match(mapVoiceErrorToMessage('unsupported'), /does not expose microphone/i);

  assert.equal(formatVoiceDuration(0), '0:00');
  assert.equal(formatVoiceDuration(7), '0:07');
  assert.equal(formatVoiceDuration(65), '1:05');
});
