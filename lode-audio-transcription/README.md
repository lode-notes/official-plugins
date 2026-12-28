# Audio Transcription: private, offline speech to text

Transcribe meetings, interviews, and voice notes locally with Whisper on your desktop. The first transcription needs a one-time download of about 36 MiB for the Whisper engine and compact multilingual model. The plugin keeps the download in Lode’s device-local WebView cache.

After setup, transcription works with Lode’s Offline mode on. No transcription account or API key is required, and the plugin doesn’t upload your recordings or transcripts. The transcript is a file in your project, so it can be included if you choose to sync, back up, or share that project.

## Use Audio Transcription in Lode

Check **Settings → Official plugins** for a published release. If it isn’t listed, [build and install from a file](#build-and-verify). The plugin requires a compatible desktop build with Plugin API v15.

1. Install and enable **Audio Transcription** for a project. Approve trusted access and allow the plugin to read and write attachments.
2. Right-click a recording in the file tree and choose **Transcribe recording**, or run the command with the recording open.
3. In the **Audio transcript** tab, click **Download Whisper** if prompted, then **Transcribe recording**. Once the download is complete, you can transcribe with Lode’s Offline mode enabled.

The plugin saves `recording.webm.vtt` beside `recording.webm`. Lode’s project search can find the text and jump to its timestamp. In the transcript tab, the active cue is highlighted and clicking a cue seeks to it. If a matching `.vtt` or `.srt` already exists, the plugin opens it without overwriting it.

In the plugin's settings, select a spoken language for new transcriptions if auto-detection gets it wrong. You can also set the default playback speed for newly opened recordings.

Choose **Edit cue** beside a cue and **Save cue** to fix its text. Its start and end times stay the same, and project search uses the corrected text. The same `.vtt` keeps one copy of the original in a WebVTT comment. **Restore original** discards all corrections. If the file changed outside this tab, reopen it before saving again. Editing is available for the plain WebVTT format saved by the plugin; other subtitle formats remain playable in the tab.

Playback and decoding use your desktop WebView’s codecs. If it can’t read your recording, try a WAV copy. The first version supports recordings up to 100 MiB and 60 minutes. Keep the transcript tab open while a job runs; canceling or leaving it stops the run, and a retry starts from the beginning.

## Build and verify

Run `npm ci`, `npm test`, and `npm run build`. In a disposable desktop project, use **Settings → Community plugins → Install from file** and select the `.lode-plugin` from `dist/`. Transcribe a short recording and verify cue seeking and highlighting. Edit a cue, reopen the tab, check that search finds the correction at the same timestamp, then restore the original. Try saving after an external edit to the transcript and with attachment write access denied. See [third-party notices](THIRD-PARTY-NOTICES.txt) for the Whisper WebAssembly engine and bundled desktop API code.
