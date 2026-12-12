// Voice messages on the web: when the mic asks the service again, and which message "Transcribe again" means.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { askSpeechAgain, cancelableVoice, retryableVoice, voiceBubble } from './voice.ts';

test('the mic asks again soon while speech to text is missing, rarely once it works', () => {
  assert.equal(askSpeechAgain(0, 10_000, false), false);
  assert.equal(askSpeechAgain(0, 15_000, false), true);
  assert.equal(askSpeechAgain(0, 60_000, true), false);
  assert.equal(askSpeechAgain(0, 5 * 60_000, true), true);
});

test('"Transcribe again" means the newest failed or empty voice message', () => {
  const ev = (id: string, kind: string, state?: string, vid = id) => ({ id, kind, ...(state ? { voice: { id: vid, state } } : {}) });
  assert.equal(retryableVoice([ev('a', 'user')]), undefined);
  assert.equal(retryableVoice([ev('a', 'user', 'failed'), ev('b', 'user', 'done'), ev('c', 'agent')])?.id, 'a');
  assert.equal(retryableVoice([ev('a', 'user', 'failed'), ev('b', 'user', 'empty')])?.id, 'b');
  // Still uploading (no id yet) or still transcribing: nothing to do.
  assert.equal(retryableVoice([ev('a', 'user', 'failed', 'local'), ev('b', 'user', 'pending')]), undefined);
});

test('Cancel (⌃⌥X) means the newest voice message still transcribing (#1238)', () => {
  const ev = (id: string, kind: string, state?: string, vid = id) => ({ id, kind, ...(state ? { voice: { id: vid, state } } : {}) });
  assert.equal(cancelableVoice([ev('a', 'user', 'done'), ev('b', 'user', 'failed')]), undefined);
  assert.equal(cancelableVoice([ev('a', 'user', 'pending'), ev('b', 'user', 'pending'), ev('c', 'agent')])?.id, 'b');
  // Still uploading (no id yet): nothing runs on the service to stop.
  assert.equal(cancelableVoice([ev('a', 'user', 'pending'), ev('b', 'user', 'pending', 'local')])?.id, 'a');
});

test('a microphone that does not start: a plain sentence, never the browser text (#1180)', async () => {
  const { micErrorText, micProblem } = await import('./voice.ts');
  const err = (name: string, message = 'Requested device not found') => Object.assign(new Error(message), { name });
  const t = (s: string) => s;
  assert.equal(micProblem(err('NotFoundError')), 'none');
  assert.equal(micProblem(err('OverconstrainedError')), 'none');
  assert.equal(micProblem(err('NotAllowedError')), 'blocked');
  assert.equal(micProblem(err('NotReadableError')), 'busy');
  assert.equal(micProblem(err('TypeError')), 'other');
  assert.equal(micProblem(null), 'other');
  assert.equal(micErrorText(err('NotFoundError'), t, 'windows', true), 'No microphone found. Connect one and try again.');
  assert.match(micErrorText(err('NotAllowedError'), t, 'windows', true), /Windows Settings › Privacy & security › Microphone/);
  assert.match(micErrorText(err('NotAllowedError'), t, 'mac', true), /System Settings › Privacy & Security › Microphone/);
  assert.match(micErrorText(err('NotAllowedError'), t, 'linux', true), /system's privacy/);
  assert.match(micErrorText(err('NotAllowedError'), t, 'windows', false), /browser's site settings/);
  for (const name of ['NotFoundError', 'NotAllowedError', 'NotReadableError', 'Weird']) {
    for (const os of ['mac', 'windows', 'linux', 'other']) assert.doesNotMatch(micErrorText(err(name), t, os, true), /Requested device/);
  }
});

test('the voice bubble: its line and Cancel or Transcribe again, the cases the phone apps run too (#1254)', () => {
  const cases = JSON.parse(fs.readFileSync(new URL('./voicebubble.cases.json', import.meta.url), 'utf8')).bubble as { name: string; voice: { id: string; state: string; error?: string }; note: string; action: string | null }[];
  assert.ok(cases.length >= 8);
  for (const c of cases) assert.deepEqual(voiceBubble(c.voice), { note: c.note, action: c.action }, c.name);
});

// #1343/#1344: the new-task box showed "No microphone found …" only in the mic's tooltip. Every box with a mic shows
// the same visible line (`VoiceError`, the one the reply box shows), right next to its recording bar.
test('every box with a mic shows the mic problem as a visible line, not only in the tooltip (#1343)', () => {
  const dir = new URL('./', import.meta.url);
  const read = (f: string) => fs.readFileSync(new URL(f, dir), 'utf8');
  const err = read('Voice.tsx').match(/export function VoiceError[\s\S]*?\n}\n/)?.[0] ?? '';
  assert.match(err, /className="voice-error"[^>]*>\{voice\.error\}</, 'VoiceError shows voice.error in the .voice-error line');
  assert.match(err, /!voice\.error \|\| voice\.recording\) return null/, 'hidden while recording or without a problem');
  const boxes = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.tsx') && f !== 'Voice.tsx' && read(f).includes('<VoiceMic'));
  for (const box of ['Chat.tsx', 'NewSession.tsx']) assert.ok(boxes.includes(box), `${box} has a mic`);
  for (const box of boxes) {
    const src = read(box);
    assert.match(src, /<VoiceError voice=\{voice\} \/>/, `${box}: the mic problem as a visible line`);
    assert.doesNotMatch(src, /className="voice-error"/, `${box}: uses VoiceError, no copy of its own`);
  }
});
