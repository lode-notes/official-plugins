# Lode AI

Ask a local or cloud AI provider about your notes in Lode Desktop. Requires Plugin API 15.

**Platforms:** Windows, Linux, and macOS. Not available on Android or iPhone.

## Use it

Install Lode AI from **Settings → Official plugins → Browse official** and turn it on for your project. If you already have the official plugin, update it and review its grants under **Installed → Project access**.

Right-click a Markdown note in Files and choose **Ask AI…**, or run **Ask AI…** from the command palette to use the selection or current note. The dialog also offers **Selected notes** and **Project search excerpts**. Review what will be sent before you ask your question. You can copy the response, insert it into an unchanged editor, or save it as a new note.

Project search uses local keyword search and shares up to five excerpts only after you send. Linked notes and attachments are not added automatically. The plugin itself can't read notes, keys, or the response. Right-clicking a note in Files always starts with just that note, even when text is selected in another note.

### Connect a model

In Lode Desktop builds with model settings, open **Settings → Official plugins → Lode AI → Settings**. Select a provider and save its API key or token if required. **Test connection** sends a short prompt without project notes. The same connection is available in **Ask AI…**.

- **OpenAI, Claude, or Gemini** each start with an editable model ID. Use a chat model your API account can access.
- **Hugging Face** accepts a model page URL such as `https://huggingface.co/OWNER/REPO` or an exact model ID. Use a token with Inference Providers access and choose a model that offers hosted chat inference.
- **Custom API** accepts an HTTPS base URL or full Chat Completions URL for an OpenAI-compatible service. Enter its model ID and add a bearer token if required. The token is saved for that endpoint.
- **Local server** connects to Ollama, LM Studio, or another OpenAI-compatible local runtime. Start the runtime and use its server URL and model ID. Lode starts with Ollama's `http://127.0.0.1:11434/v1`.

With Ollama running, **Import GGUF file…** imports a single-file model from your computer into Ollama. **Use a Hugging Face link** downloads a compatible GGUF repository through Ollama. Both options select the resulting model for you. For already-installed GGUF models, enter the exact model ID Ollama reports.

Windows stores saved keys in Credential Manager. Keys last for the app session on Linux and macOS. Cloud requests share the question and any previewed sources with the endpoint shown in Ask AI.

## Package and publish

Run these commands from this directory with Node 22.13 or newer. There are no npm dependencies.

```sh
npm test
npm run build
```

For local testing, sideload `dist/*.lode-plugin` through **Community plugins → Install from file**. Follow the [official release process](../README.md#release-a-plugin) to publish it, using a tag such as `lode-ai-v0.1.0`.
