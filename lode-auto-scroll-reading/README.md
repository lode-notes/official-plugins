# Auto-scroll Reading

Auto-scroll rendered Markdown for hands-free reading and teleprompter use. The pace is measured in approximate words per minute and slows for dense code and tables.

1. Install **Auto-scroll Reading** from **Settings → Official plugins** when listed, or install the local `.lode-plugin` from **Community plugins → Install from file**. Enable it for your project and allow trusted WebView access.
2. Open a note in **Read** or **Split** view and run **Start auto-scroll** from the command palette.
3. Set **Words/min** in the reading pane. Select **Mirror** to flip the rendered Markdown horizontally for teleprompter glass. The controls stay readable. Lode remembers both preferences for the current project across restarts.

| With the reading pane focused | Action |
| --- | --- |
| `Space` | Pause or resume. |
| `+` / `-` | Increase or decrease the reading pace by 20 words per minute. |
| `Esc` | Stop and close the controls. |

The on-screen controls work with touch. Scrolling with the mouse wheel or by touch pauses playback by default. At the end of a note, select **Restart** to return to the top. Changing notes, focusing another note pane, or switching to an editing-only view ends the session.

In the plugin settings, you can start new sessions paused or keep playback running when you use the mouse wheel or scroll by touch.

## Development

```sh
npm ci
npm test
npm run build
```

The build writes the plugin package and catalog metadata to `dist/`. To verify the package in Lode's browser plugin host, run `node --test browser.test.mjs` after building. The test uses the sibling `Lode` checkout and its installed development dependencies. Use `LODE_APP_DIR` for another checkout or `LODE_TEST_BROWSER` for another Chromium executable.
