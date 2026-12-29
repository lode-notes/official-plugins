# Lode AI

Ask a local or cloud AI provider about your notes in Lode Desktop. Requires Plugin API 15 and a Lode Desktop build that supports the package’s chat and model settings.

**Platforms:** Windows, Linux, and macOS. Not available on Android or iPhone.

## Use it

Install or update Lode AI from **Settings → Official plugins → Browse official**. Under **Installed → Project access**, enable it for your project and approve AI and trusted app access.

Right-click a Markdown note in Files and choose **Ask AI…**, or open **Ask AI…** from the workspace toolbar or command palette to use the selection or current note. Run **Ask AI about selected notes** to open the note picker directly. The dialog also offers **Selected notes** and **Project search excerpts**. Review what will be sent before you ask your question. You can copy the response, insert it into an unchanged editor, or save it as a new note.

To ask about a folder, right-click it in Files and choose **Ask AI about this folder…**. Use **Find notes** to narrow the results, then choose **Review notes** to see excerpts from up to five notes in the folder and its subfolders. If you save the response as a note, Lode saves it in that folder.

Project search uses local keyword search and shares up to five excerpts only after you send. On compatible desktop builds, select **Also search PDFs and transcripts** to include matching PDF text and WebVTT or SRT cues in the preview. Folder searches stay within that folder and its subfolders. Linked files are not added automatically.

Click a citation such as **[1]** to check the source reviewed for that reply. Lode opens the matching text in a note, the cited PDF page with its search passage, or the transcript cue and seeks matching local media when available. The conversation stays open while you check sources on compatible builds. If the model omits citations, project-search replies still list the sources you sent.

The command hooks only open the dialog. Lode supplies the dialog with scoped editor and note access and keeps saved credentials in its native store. Right-clicking a note in Files always starts with just that note, even when text is selected in another note.

### Run a project workflow

Create a folder named `AI Workflows` at the root of your project. Save each procedure as a Markdown note directly in that folder. The filename is its menu name. For example, `AI Workflows/Meeting follow-up.md` could contain:

```markdown
1. Summarize decisions from the meeting notes.
2. List action items with their owners and deadlines. Mark missing details as TBD.
3. Draft a short follow-up email with the decisions and next steps.
```

Open **Ask AI…** from the meeting note or select the relevant text first. Type `/meeting` in the question box and choose **Meeting follow-up** under the project workflow matches. Review or edit the loaded instructions and the note context, then click **Send**. The provider receives the steps together in one request. Use the response as a draft: copy it, insert it, or save it as a new note.

Workflow notes are regular project files, so you can edit them in Lode and share them along with the project. Instructions must fit in 8 KiB. Saved prompts remain available in the same slash menu.

### Review a rewrite

Select text in Source or Live Preview and open **Ask AI…**. Use **Rewrite for clarity** or ask for your own rewrite, then choose **Review replacement** to compare the original and proposed Markdown side by side.

On compatible versions of Lode, set **Replacement review** to **Inline in editor** in Lode AI settings. Choose **Review in editor** on the response to see underlined insertions and struck-through deletions beside **Accept** and **Discard**. The note changes only on **Accept**, and you can undo the replacement in one step. Editing the note or moving the selection dismisses the proposal.

### Review edits across notes

In a compatible Lode Desktop build, grant Lode AI **Edit notes and manage project files** in **Project access**. In **Ask AI…**, choose **Selected notes**, pick up to five Markdown notes, and click **Preview context**. Enter what you want changed and click **Propose edits**. The request includes only those notes and the current instructions.

Compare the original and proposed Markdown, then check the individual edits you want to keep and click **Apply selected edits**. If an approved note changed since the preview, review a fresh proposal before applying. Use **Undo last project change** from the command palette to undo the applied edits together.

### Connect a model

Open **Settings → Official plugins → Installed → Lode AI → Settings**. You can configure a model before opening a project. Select a provider and save its API key or token if required. **Test connection** sends a short prompt without project notes. The same connection is available in **Ask AI…**.

Under **AI writing**, turn on **Start Ask AI without note context** to start general chats with **No notes** selected. You can still add context in chat, and commands such as **Ask AI about this note** keep their explicit scope.

- **OpenAI, Claude, or Gemini** each start with an editable model ID. Use a chat model your API account can access.
- **Hugging Face** accepts a model page URL such as `https://huggingface.co/OWNER/REPO` or an exact model ID. Use a token with Inference Providers access and choose a model that offers hosted chat inference.
- **Custom API** accepts an HTTPS base URL or full Chat Completions URL for an OpenAI-compatible service. Enter its model ID and add a bearer token if required. The token is saved for that endpoint.
- **Local server** connects to Ollama, LM Studio, or another OpenAI-compatible local runtime. Start the runtime and use its server URL and model ID. Lode starts with Ollama's `http://127.0.0.1:11434/v1`.

With Ollama running, **Import GGUF file…** imports a single-file model from your computer into Ollama. **Use a Hugging Face link** downloads a compatible GGUF repository through Ollama. Both options select the resulting model for you. For already-installed GGUF models, enter the exact model ID Ollama reports.

Windows stores saved keys in Credential Manager. Keys last for the app session on Linux and macOS. Cloud requests share the question and any previewed sources with the endpoint shown in Ask AI.

## Package and publish

Run these commands from this directory with Node 22.13 or newer.

```sh
npm ci
npm test
npm run build
```

For local browser testing, set `LODE_TEST_AI_PACKAGE` to the built `dist/*.lode-plugin` file and run `node scripts/check-plugin-ui-browser.mjs` in the Lode checkout. The fixture loads the package through the official plugin path.

Follow the [official release process](../README.md#release-a-plugin) using the `lode-ai-v0.4.0` tag. Update the catalog after a compatible desktop build and the verified plugin asset are available.
