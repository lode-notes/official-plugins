# Lode AI

Ask a local or cloud AI provider about your notes. Requires Plugin API 15 and a compatible Lode build with the official AI bridge.

**Platforms:** Windows, Linux, macOS, Android and iPhone. Mobile requires the updated host and plugin. Model imports and MCP are desktop only.

## Use it

On mobile, select text in an editable Markdown note, open **Ask AI about this selection** from the command palette, and ask for a rewrite. Tap **Review replacement** to compare both versions. Choose **Keep original** or **Replace selection**. If the selection changed, select it again and retry.

**Web research:** In Chat context, select **Search the web for this question only**, enter a public search query and your Tavily API key, then send. Tavily receives your search terms, not your chat or notes. Lode sends returned HTTPS excerpts and URLs to your model within the shared five-source, 48 KiB budget. Follow the numbered links to verify the result. The key stays in the dialog and the switch resets after one search. Later replies may reference earlier answers. Offline mode blocks network requests.

**Memory:** Open **Manage memory** to add, inspect, delete or clear preferences stored in this device’s local app storage across projects. Enable **Send saved memories** in each chat that should use them. Only manually saved items are included. Memory and research apply to chat questions, not workflows, batch edits or project actions. Clearing memory does not remove content already sent or quoted in chat.

Install or update Lode AI from **Settings → Official plugins → Browse official**. Under **Installed → Project access**, enable it for your project and approve AI and trusted app access.

Right-click a Markdown note in Files or its tab and choose **Lode AI**, or open **Ask AI…** from the workspace toolbar or command palette. In Source, Live Preview, and Reading view, select text and right-click to find actions such as **Paraphrase**, **Summarize**, and **Research**. Selecting code offers **Explain code**, **Review code**, and **Suggest tests**. **Research** suggests questions and sources to investigate; it does not perform a web search. These context actions require a compatible Lode build and open an editable draft with the selection or note attached.

Run **Ask AI about selected notes** to open the note picker directly. Use **Add notes** or **Review or change sources** to choose what to share, including **Selected notes** and **Project search excerpts**. Review the sources and destination before sending. You can copy the response, insert it into an unchanged editor, or save it as a new note.

To ask about a folder, right-click it in Files and choose **Lode AI → Ask AI about this folder…**. Use **Find notes** to narrow the results, then choose **Review notes** to see excerpts from up to five notes in the folder and its subfolders. If you save the response as a note, Lode saves it in that folder.

Project search uses local keyword search and shares up to five excerpts only after you send. On compatible desktop builds, select **Also search PDFs and transcripts** to include matching PDF text and WebVTT or SRT cues in the preview. Folder searches stay within that folder and its subfolders. Linked files are not added automatically.

On compatible desktop builds with Lode AI 0.6 or newer, choose **Answer with AI** directly in **Project Search**. The model receives your search and up to five excerpts from the filtered results. Click a citation in the short answer to open the matching passage.

In **Ask AI → Office attachments**, choose a `.docx`, `.xlsx`, or `.pptx` file. Lode AI extracts text locally and lets you review it before sending. It sends the filename and previewed text as chat context, without uploading the original file. Files can be up to 20 MiB; each preview keeps up to 16 KiB of text, within the shared limit of five sources and 48 KiB per request. Attachments are removed when you start a new chat or close the dialog. The Document Preview plugin is not required.

Click a citation such as **[1]** to check the source reviewed for that reply. Lode opens the matching text in a note, the cited PDF page with its search passage, or the transcript cue and seeks matching local media when available. The conversation stays open while you check sources on compatible builds. If the model omits citations, project-search replies still list the sources you sent.

The command hooks only open the dialog. Lode supplies the dialog with scoped editor and note access and keeps saved credentials in its native store. Right-clicking a note in Files always starts with just that note, even when text is selected in another note.

### Run a project workflow

Create a folder named `AI Workflows` at the root of your project. Save each procedure as a Markdown note directly in that folder. The filename is its menu name. For example, `AI Workflows/Meeting follow-up.md` could contain:

```markdown
1. Summarize decisions from the meeting notes.
2. List action items with their owners and deadlines. Mark missing details as TBD.
3. Draft a short follow-up email with the decisions and next steps.
```

Open **Ask AI…** from the meeting note or select the relevant text first. Choose **Meeting follow-up** under **Browse actions**, or type `/meeting` in the question box and choose the matching workflow. Review or edit the loaded instructions and note context, then click **Send**.

Use a top-level numbered list to run steps in order. Each step sends the reviewed sources and can use recent outputs as conversation history. **Workflow progress** shows which step is running and lets you expand completed outputs. If a step fails, it shows the error and leaves later steps waiting. **Stop** cancels the running request and preserves completed outputs. Sending again starts a new run from the first step. Choose **Use as one prompt** to send all the instructions in a single request.

After a successful run the last step's response is available to copy, insert, or save as a new note.

Workflow notes are regular project files, so you can edit them in Lode and share them along with the project. Instructions must fit in 8 KiB. Built-in actions and saved prompts are also available through **Browse actions** and the slash menu.

### Review a rewrite

Select text in Source or Live Preview and open **Ask AI…**. Use **Rewrite for clarity** or ask for your own rewrite, then choose **Review replacement** to compare the original and proposed Markdown side by side.

On compatible versions of Lode, set **Replacement review** to **Inline in editor** in Lode AI settings. Choose **Review in editor** on the response to see underlined insertions and struck-through deletions beside **Accept** and **Discard**. The note changes only on **Accept**, and you can undo the replacement in one step. Editing the note or moving the selection dismisses the proposal.

### Review edits across notes

In a compatible Lode Desktop build, grant Lode AI **Edit notes and manage project files** in **Project access**. In **Ask AI…**, choose **Selected notes**, pick up to five Markdown notes, and click **Review notes to send**. Enter what you want changed and click **Propose edits**. The request includes only those notes and the current instructions.

Compare the original and proposed Markdown, then check the individual edits you want to keep and click **Apply selected edits**. If an approved note changed since the preview, review a fresh proposal before applying. Use **Undo last project change** from the command palette to undo the applied edits together.

### Approve a project action

In **Ask AI → Propose project action**, choose **Rename a file**, **Move a note**, or **Change a task**, select the target, and describe the change. Generate a preview, then choose **Approve and apply** or **Discard proposal**. Lode AI shows the old and new paths for a rename or move, or the exact Markdown line before and after a task change. It handles one action at a time, preserves the file extension on rename, and moves notes into existing project folders. Lode updates affected links and lets you undo an applied action with **Undo last project change**.

This requires **Edit notes and manage project files**. Renaming attachments also needs attachment write access. Requests for renames and moves send the target path; task requests send the Markdown task lines from the chosen note. These requests don't include your chat history or attached Office files.

### Connect a model

In Ask AI, open **Connect AI**, choose an AI service, and save its API key or token if required. Use **Test connection** to send a short prompt without project notes. Your question stays in the draft while you set up the connection. To change a configured connection, open **Connection settings**. You can also configure a model before opening a project in **Settings → Official plugins → Installed → Lode AI → Settings**.

Under **AI writing**, turn on **Start Ask AI without note context** to start general chats with **No notes** selected. You can still add context in chat, and commands such as **Ask AI about this note** keep their explicit scope.

- **OpenAI, Claude, or Gemini** each start with an editable model ID. Use a chat model your API account can access.
- **Meta** connects directly to the [Meta Model API](https://dev.meta.ai/docs/quickstart) for Muse Spark. For Meta’s Llama models, choose **Groq** or **OpenRouter** and use an API key from that service.
- **DeepSeek**, **Moonshot AI (Kimi)**, **Z.ai (GLM)**, and **Mistral** connect to their hosted APIs. Each takes its own provider’s API key. The DeepSeek, Moonshot AI, Z.ai, and Mistral presets require Lode AI 0.4.1.
- **Alibaba Cloud (Qwen)** uses the Singapore Model Studio endpoint. Use a Singapore API key, or choose **Custom API** and enter your [regional or workspace URL](https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope) with the matching key.
- **Hugging Face** accepts a model page URL such as `https://huggingface.co/OWNER/REPO` or an exact model ID. Use a token with Inference Providers access and choose a model that offers hosted chat inference.
- **Custom API** accepts an HTTPS base URL or full Chat Completions URL for an OpenAI-compatible service. Enter its model ID and add a bearer token if required. The token is saved for that endpoint.
- **Local server** connects to Ollama, LM Studio, or another OpenAI-compatible local runtime. Start the runtime and use its server URL and model ID. Lode starts with Ollama's `http://127.0.0.1:11434/v1`.

Lode remembers the model ID for each provider. Use **Load models** where the service exposes a model list, or enter an exact chat model ID yourself. If you already saved a token for the same URL under **Custom API**, the preset uses that token.

In Ask AI, click **Choose a model** or the current model next to **Send** to search the models reported by the connected service. For Ollama or LM Studio, this lists the models exposed by the running local server. You can switch models for a follow-up without clearing your draft or conversation. The next request still goes to the same service and includes the recent chat history. Use **Connection settings** to change services or enter a model ID manually.

On compatible desktop builds, Ask AI shows **Thinking level** or **Response speed** next to the model picker where supported. Choices are saved separately for each model and connection. Lode checks Ollama for thinking controls and offers provider-specific settings for supported OpenAI, Claude, and Gemini models. **Fast** requests the provider's faster mode or priority tier, which may cost more and can depend on account access. Choose the default to let the provider decide.

With Ollama running, **Import GGUF file…** imports a single-file model from your computer into Ollama. **Use a Hugging Face link** downloads a compatible GGUF repository through Ollama. Both options select the resulting model for you. For already-installed GGUF models, enter the exact model ID Ollama reports.

Windows stores saved keys in Credential Manager. Keys last for the app session on Linux and macOS. Cloud requests share the question and any previewed sources with the endpoint shown in Ask AI.

### Connect external MCP tools

With a compatible Lode Desktop build, enable Lode AI and trusted app access for a local project. Open **Lode AI → Settings → Local MCP sharing**, choose a folder, and start sharing. **Test connection** checks that Lode's local HTTP endpoint answers. Select a format and click **Copy client configuration**. Merge the Lode entry into your client's private configuration, connect from the client, and approve the prompt in Lode. Check **Approved connections** to verify the client completed setup.

For reconnects, choose **Remember** next to an approved client, copy its remembered configuration, and replace the entry in that client's private settings. Start sharing the same folder with matching proposal permissions to reuse it after restarting Lode. **Use approved folder** fills in those settings. **Revoke access** disconnects the remembered client and invalidates its configuration. Temporary configurations rotate when you restart sharing.

- **JSON (mcpServers)** works with clients that use an `mcpServers` object and support Streamable HTTP with custom headers. For manual setup, copy the URL and `Authorization` value separately.
- **VS Code (mcp.json)** uses the editor's `servers` format. Open your user configuration with **MCP: Open User Configuration**. [VS Code MCP configuration reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration)
- **Codex (config.toml)** uses a `[mcp_servers.lode]` entry in your user configuration. [Codex configuration reference](https://developers.openai.com/codex/config-reference)

| Tool | Inputs and result |
| --- | --- |
| `list_notes` | Optional project-relative `folder`, `limit` of 1–100 (default 50), and `cursor`. Returns `notes` with project-relative Markdown paths and `nextCursor`. Keep the same folder and follow the cursor until it is `null`, including when a page is empty. Paths are browsed in case-sensitive order by path segment. |
| `search_notes` | `query`, optional `folder`, `limit` from 1 to 25, and optional `keyword_only`. Returns exact saved excerpts, revisions, source line ranges, and heading citations. Use `citation.openInLode` while the share is active or `citation.url` as a project-relative Markdown link. Notes without headings use the note link. |
| `read_note` | Project-relative `path`. Returns saved Markdown. Set `include_revision` to `true` to get JSON with `markdown` and `revision`. |
| `get_note_outline` | Project-relative `path`. Returns up to 250 headings with title, level, and one-based source line, plus the note `revision`. |
| `read_note_section` | Same `path` and a heading's `line` from the outline. Pass its `revision` to detect changes since the outline was read. Returns the heading and its Markdown, ending before the next heading of the same or higher level. |
| `get_note_context` | Project-relative `path`. Returns in-scope outgoing links, backlinks, tags, inline properties, and source YAML frontmatter. |
| `query_properties` | Page through typed YAML and inline properties with optional `folder`, `owner`, `project`, `status`, `property`, and `value`. `date_from` and `date_to` are inclusive and use `date_field` (default `date`). Returns properties, revisions, and Markdown citations. |
| `query_tasks` | Page through saved Markdown checkboxes by `folder`, `status` (`open`, `done`, or `all`), `contains`, `owner`, `project`, `due_by`, or an inclusive `date_from` and `date_to` range. Set `date_field` to `due`, `scheduled`, or `start`. Owner and project come from `[owner:: Ada]` and `[project:: Alpha]` on the task or inherit the note's properties. Returns dates, revisions, and citations. |
| `what_changed` | Pass an RFC 3339 `since` timestamp or a UTC date, with optional `folder` and `kind` (`note`, `decision`, or `commitment`). Returns current notes saved after `since`, with citations to decision and commitment sections and checkbox tasks. Uses the saved file's modification time and includes the matching sections and tasks of each updated note. |
| `search_attachments` | Pass `query` with optional `folder`, `kind` (`all`, `pdf`, or `highlight`), and `limit` up to 25. Finds PDF text and imported KOReader highlights or Markdown PDF quotes. PDFs have page links. Highlights have Markdown citations and preserve page labels when available. |
| `propose_task_update` | Pass the `path`, `line`, and `revision` from a task query, plus the desired `done` value. Lode queues the checkbox change for review. |
| `propose_daily_note` | `date` in YYYY-MM-DD format. On approval Lode uses your Daily Notes location and template, asks for template fields when needed, and opens an existing daily note if present. The destination must be inside the share. |
| `propose_note` | Project-relative new `.md` `path` in an existing shared folder, plus `markdown` up to 8 KiB. Returns a draft ID for review. |
| `propose_note_edit` | Existing note `path`, read or outline `revision`, exact `old_text` that appears once, and `new_text` (empty to delete). The two text fields have an 8 KiB combined limit. Returns a draft ID for review. |
| `propose_note_batch` | One to eight `edits` with the same fields as a note edit, one replacement per note. Lode applies your selection as one undoable project change. |
| `get_workflow` | Takes a workflow `name` and input `value`. Use it in clients that lack an MCP prompts menu. |

Lode builds a local index for the active share and reuses unchanged notes, links, and embeddings. Keyword search works without a model provider. To add semantic results, choose **Include local semantic search** and supply an installed Ollama embedding model. Lode indexes passages with loopback Ollama on port 11434 in the background. Search reports partial semantic coverage while the index is building and falls back to keywords when Ollama is unavailable.

`query_properties`, `query_tasks`, and `what_changed` accept `limit` (1–100, default 50). Pass `nextCursor` back as `cursor` with the same filters until it is `null`. If the notes change during pagination, start at the first page again. For `what_changed`, save the returned `checkpoint` after the last page of a complete review and use it as `since` on the next run. `incomplete` signals that some content was unavailable to the index.

Enable **Include PDF attachments** to share text from PDFs in the chosen folder. Attachment search indexes the text layer of up to 512 pages per PDF for files up to 32 MiB. Scanned pages need text added before they can be searched. `incompletePdfs` reports files with partial or unavailable text. A remembered client can reconnect with the PDF permission it originally received. Highlights already saved in Markdown are covered by the note share.

Lode offers **Summarize this folder** (`summarize_folder`), **Turn meeting notes into tasks** (`meeting_notes_to_tasks`), **Prepare my weekly review** (`weekly_review`), **Build a project brief** (`project_brief`), and **Review open commitments** (`review_open_commitments`). Run them from the client's MCP prompts menu or ask it to use `get_workflow`.

Sharing starts with read-only access. Enable **Allow draft proposals** for new notes and daily notes, and **Allow edits to existing notes** for existing notes, tasks, and batches. Open a batch proposal, select individual diffs, and choose **Apply selected edits**. Lode checks saved revisions and dismisses unselected edits after applying the batch. Use **Undo latest MCP batch** while it is the latest project change. You can also use the project's normal undo history. Pending proposals expire when their client disconnects or sharing ends. Disabling Lode AI, revoking its trusted app grant, or switching projects stops sharing.

### Use the command line

The read-only CLI runs with Node.js 22.13 or later. It uses your running Lode Desktop share and does not require a model, an internet connection, or any extra Node packages.

1. Start a folder share in **Lode AI → Settings → Local MCP sharing** and click **Download command-line script**.
2. Under **Configuration format**, choose **Command line (text output)** or **Command line (JSON output)**. Click **Copy client configuration** and save it privately as `~/.lode-cli.json` (in your user home folder). The file contains the share's access token. For multiple shares, use a different file and pass `--config <file>` or set `LODE_CLI_CONFIG`.
3. Run `node lode-cli.mjs connect` from the download folder and approve **Lode CLI** in Lode. Select **Remember** next to the approved client, then **Copy remembered configuration** and replace the original file. Start the same share with the same permissions to use that configuration in future sessions. Without a remembered credential, each invocation needs approval. Run commands sequentially with one credential; for concurrent jobs, approve and remember a separate client for each.

```sh
node lode-cli.mjs search "quarterly review" --folder "Work" --limit 10 --json
node lode-cli.mjs query tasks --filters filters.json --json
node lode-cli.mjs read "Work/Review.md" --text
node lode-cli.mjs export query properties --output notes.json --json
node lode-cli.mjs export read "Work/Review.md" --output review.html --text
```

- `search` uses the share's search settings; `--keyword-only` skips semantic ranking.
- `query` accepts `tasks`, `properties`, or `changes` and a JSON object of filters either as the next argument or in a file via `--filters`. For example, use `{"status":"open","owner":"Ada"}` for tasks, or `{"since":"2026-12-01"}` for changes. The filters and pagination are the same as `query_tasks`, `query_properties`, and `what_changed` above. JSON includes `nextCursor`, incomplete-result indicators, and checkpoints where applicable.
- `read` prints a static HTML fragment by default, or saved Markdown with `--raw`. It supports ordinary Markdown, including tables and task checkboxes. Lode-specific live views and embeds are not evaluated, images appear as alt text, and raw HTML is shown as text. `--json` wraps the content with its project-relative path, saved revision, and format.
- `export` runs the same commands and writes their output to a new file; it refuses to overwrite an existing file. Use `--output -` for stdout. `--text` and `--json` override the configuration. Errors go to stderr and fail with a nonzero exit status.

## Package and publish

Run these commands from this directory with Node 22.13 or newer.

```sh
npm ci
npm test
npm run build
```

For local browser testing, set `LODE_TEST_AI_PACKAGE` to the built `dist/*.lode-plugin` file and run `node scripts/check-plugin-ui-browser.mjs` in the Lode checkout. The fixture loads the package through the official plugin path.

Follow the [official release process](../README.md#release-a-plugin) using the `lode-ai-v0.5.0` tag. Update the catalog after a compatible desktop build and the verified plugin asset are available.
