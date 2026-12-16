# Lode AI

Ask a local or cloud AI provider about your notes in Lode Desktop. Lode AI 0.3.0 requires Plugin API 15 and the `ai:ask` host capability.

**Platforms:** Windows, Linux, and macOS. Not available on Android or iPhone.

## Use it

Install Lode AI from **Settings → Official plugins → Browse official** and turn it on for your project. If you previously installed a local copy, uninstall it under **Community plugins → Installed** before installing the official copy.

Open **Ask AI…** from the workspace toolbar or command palette to start with the Markdown selection or current note. To start with a specific note, right-click it in Files and choose **Ask AI…**. Run **Ask AI about selected notes** from the command palette to choose up to five notes. You can also search the project for excerpts. Review the context before sending. You can copy the response, insert it into an unchanged editor, or save it as a new note.

Project search uses local keyword search and shares up to five excerpts only after you send. Linked notes and attachments are not added automatically. The plugin itself can't read notes, keys, or the response. Right-clicking a note in Files always starts with just that note, even when text is selected in another note.

### Chat and writing tools

These tools appear in Lode builds with the updated AI dialog. Older API 15 builds open the single-question dialog.

- Choose **No notes** to chat without attaching a selection or project notes. Follow-up requests include up to six recent question and reply pairs within a 32 KiB history budget, plus the context currently shown in the preview. Replies and earlier questions can contain excerpts from the notes you previously shared in the chat.
- Choose **New chat** to clear the conversation and switch providers or models. Closing the dialog clears its history. Enter a title and choose **Save conversation as note** to keep a Markdown copy in the project.
- Type `/` at the start of the question to find a built-in or saved prompt. Choosing a prompt fills the question field so you can edit it before sending. Use **Prompts → Save question as prompt** to keep a prompt on this device.
- Type `@` on a new line in the question and pick a note. This switches the context to **Selected notes**. Add more notes, then choose **Preview context** to review what the request will include.
- Choose **Ask a side question** to explore a follow-up using the current context and recent messages. Choose **Return to conversation** to discard the temporary exchange and resume your main conversation and draft.
- Select Markdown in the editor and ask for a rewrite. Choose **Review replacement** to compare the original selection and proposed Markdown before applying it. Lode checks that the editor document is still the same. Undo restores the original text in one step.

### Connect a model

Enter the **Model ID** exactly as your provider or local server lists it. No model IDs or keys are bundled, so you can switch models and replace keys directly in the dialog.

- **OpenAI:** an API key and a model that supports Chat Completions.
- **Gemini:** a Gemini API key and a model that supports `generateContent`.
- **Claude:** an Anthropic API key and a model that supports Messages.
- **Hugging Face:** a token with Inference Providers access and a model ID offered by a chat inference provider. A Hub page alone does not guarantee hosted inference.
- **Local:** start the OpenAI-compatible server in your runtime, then enter its loopback URL and model ID. The default server URL is Ollama's `http://127.0.0.1:11434/v1`; LM Studio commonly uses `http://127.0.0.1:1234/v1` and `llama-server` commonly uses `http://127.0.0.1:8080/v1`. A local authentication token is optional. Choose a model that is actually hosted on your machine for offline use; some runtimes can also proxy cloud models.

To use a Hugging Face model **locally**, choose a compatible GGUF repository. For Ollama, pull it with `ollama pull hf.co/OWNER/REPO`, then paste `https://huggingface.co/OWNER/REPO` into **Model ID**. If you selected a specific quantization, use the exact Ollama ID including its tag instead. Alternatively, import or download the GGUF in LM Studio or `llama.cpp`, then use the name advertised by its server. Lode does not download or select models for you.

Saved keys are replaceable and removable in **Manage API key**. Windows stores them in Credential Manager for the app profile; on Linux and macOS they last for the session. Cloud requests share the displayed question and sources with the provider shown on the send button.

## Package and publish

Run these commands from this directory with Node 22.13 or newer. There are no npm dependencies.

```sh
npm test
npm run build
```

For local testing, sideload `dist/*.lode-plugin` through **Community plugins → Install from file**. Follow the [official release process](../README.md#release-a-plugin) to publish it with the `lode-ai-v0.3.0` tag.
