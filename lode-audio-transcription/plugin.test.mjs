import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { correctCue, editableTranscript, recordingType, parseTranscript, toVtt, transcriptPath } from './src/transcript.ts';

test('timestamped WebVTT round-trips text without interpreting markup', () => {
  const cues = [{ start: 1110, end: 22001, text: '<b> A & B --> C' }];
  const vtt = toVtt(cues);
  assert.match(vtt, /00:00:01\.110 --> 00:00:22\.001\n&lt;b&gt; A &amp; B --&gt; C/);
  assert.deepEqual(parseTranscript(vtt), cues);
});

test('existing SRT and VTT cues keep milliseconds, ignore invalid cues, and sort by time', () => {
  assert.deepEqual(parseTranscript('\uFEFF2\r\n00:01:00,500 --> 00:01:01,001\r\n<i>Second</i>\r\n\r\n'
    + '1\r\n00:00:01,000 --> 00:00:02,000\r\nFirst\r\n\r\n3\r\n00:00:05,000 --> 00:00:04,000\r\nInvalid'), [
    { start: 1000, end: 2000, text: 'First' }, { start: 60500, end: 61001, text: 'Second' },
  ]);
  assert.deepEqual(parseTranscript('WEBVTT\n\nNOTE ignored\n00:00.100 --> 00:00.200\nNot a cue\n\n'
    + 'cue-id\n00:01.100 --> 00:01.200 align:start\nGood'), [{ start: 1100, end: 1200, text: 'Good' }]);
});

test('corrections keep both cue times and preserve one exact original across saves', () => {
  const cues = [{ start: 1100, end: 2005, text: 'Before --> A' }, { start: 1999, end: 3000, text: 'Before B' }];
  const original = toVtt(cues);
  const first = correctCue(editableTranscript(original), 0, '<corrected> & A');
  const second = correctCue(editableTranscript(first), 1, 'Corrected B');
  assert.deepEqual(parseTranscript(second), [
    { ...cues[0], text: '<corrected> & A' }, { ...cues[1], text: 'Corrected B' },
  ]);
  assert.equal(second.match(/^NOTE /gmu).length, 1);
  assert.doesNotMatch(second.slice(second.indexOf('\nNOTE ')), /-->/u);
  assert.equal(editableTranscript(second).original, original);
  assert.equal(correctCue(editableTranscript(second), 1, ' Corrected B '), undefined);
  assert.throws(() => correctCue(editableTranscript(second), 0, ' '), /Enter valid text/);
  assert.equal(correctCue(editableTranscript(first), 0, cues[0].text), original);
  assert.equal(editableTranscript(second.replace('00:00:02.005', '00:00:02.006')), undefined);
});

test('a cue containing the backup marker remains editable across saves', () => {
  const original = toVtt([{ start: 0, end: 1000, text: 'NOTE Lode transcript original v1' }]);
  const changed = correctCue(editableTranscript(original), 0, 'Changed');
  assert.equal(editableTranscript(changed).original, original);
  assert.equal(correctCue(editableTranscript(changed), 0, 'NOTE Lode transcript original v1'), original);
});

test('transcripts with formatting or unsupported metadata stay read-only', () => {
  const plain = toVtt([{ start: 1000, end: 2000, text: 'Words' }]);
  for (const source of [
    plain.replace('\nWords', ' align:start\nWords'),
    plain.replace('\nWords', '\n<v Speaker>Words'),
    plain.replace('WEBVTT\n', 'WEBVTT\n\nNOTE A comment\n'),
    plain + '\nNOTE Lode transcript original v1\nbroken\n',
    '1\n00:00:01,000 --> 00:00:02,000\nWords',
  ]) {
    assert.deepEqual(parseTranscript(source), [{ start: 1000, end: 2000, text: 'Words' }]);
    assert.equal(editableTranscript(source), undefined);
  }
});

test('sidecars can use a recording name or an unambiguous stem', () => {
  const path = 'Audio/Meeting.WEBM';
  assert.equal(transcriptPath(path, [path, `${path}.vtt`, 'Audio/Meeting.srt']), `${path}.vtt`);
  assert.equal(transcriptPath(path, [path, 'Audio/meeting.SRT']), 'Audio/meeting.SRT');
  assert.equal(transcriptPath(path, [path, 'Audio/Meeting.ogg', 'Audio/Meeting.vtt']), undefined);
  assert.equal(transcriptPath('root.m4a', ['root.m4a', 'root.m4a.vtt']), 'root.m4a.vtt');
});

test('Lode recording formats are accepted', () => {
  assert.equal(recordingType('folder/Recording-2026-12-26-08-20-01-36dc06e0-4aa1-4c79-94b8-f9a4dfaad032.webm'), 'audio/webm');
  assert.equal(recordingType('voice.m4a'), 'audio/mp4');
  assert.equal(recordingType('voice.ogg'), 'audio/ogg');
  assert.equal(recordingType('notes.md'), undefined);
});

test('the release package ships only the plugin code, with a matching catalog checksum', async () => {
  execFileSync(process.execPath, ['build.mjs'], { cwd: new URL('.', import.meta.url) });
  const entry = JSON.parse(await readFile(new URL('dist/catalog-entry.json', import.meta.url), 'utf8'));
  const bytes = await readFile(new URL(`dist/${entry.asset}`, import.meta.url));
  const plugin = JSON.parse(bytes);
  assert.equal(entry.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.deepEqual(plugin.manifest.platforms, ['desktop']);
  assert.equal(plugin.manifest.apiVersion, 15);
  assert.match(plugin.webview, /LodeWebviewPlugin/);
  assert.ok(bytes.length < 200_000);
});
