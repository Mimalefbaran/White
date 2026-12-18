# AI Assist — local model setup

AI Assist is a note-aware chat dock backed only by a local llama.cpp server. The Electron main process reads the current note from the existing SQLite-backed core, derives bounded plain-text context, verifies selected text against that note, and sends one non-streaming request to `127.0.0.1`. The renderer cannot choose a URL, provider, model path, or arbitrary endpoint.

## Requirements

- Node.js 22 or later and pnpm, as required by the desktop app.
- A locally installed `llama-server` binary from llama.cpp.
- A chat/instruct GGUF model compatible with the installed llama.cpp build.
- A private API key shared by the server and the app process.

## Start the local model

Create a random key with your password manager (at least 16 characters), then set it in the shell that will launch both processes. For example:

```bash
export KOS_LOCAL_AI_API_KEY='replace-with-a-private-random-key'
export KOS_LOCAL_AI_PORT=9931
export KOS_LOCAL_AI_MODEL=local-model

llama-server \
  -m /absolute/path/to/your-model.gguf \
  --host 127.0.0.1 \
  --port 9931 \
  --api-key "$KOS_LOCAL_AI_API_KEY" \
  --alias local-model \
  --ctx-size 8192 \
  --no-webui
```

In a second shell, export the same three `KOS_LOCAL_AI_*` variables and start the app:

```bash
pnpm dev
```

The current default port is `9931`, model alias is `local-model`, and the request timeout is 45 seconds. The app always calls the OpenAI-compatible `/v1/chat/completions` endpoint at the IPv4 loopback address `127.0.0.1`. The server should stay bound to loopback; do not expose it on a LAN or public interface.

For Windows PowerShell, use `$env:KOS_LOCAL_AI_API_KEY = '...'`, `$env:KOS_LOCAL_AI_PORT = '9931'`, and `$env:KOS_LOCAL_AI_MODEL = 'local-model'` in the same terminal before launching the server and app.

## Using AI Assist

Open the AI Assist dock at the bottom of the note. Ask a question or choose Summarize, Improve writing, or Explain. Selected text inside the note is included when it can be verified against the canonical note in the main process. The conversation remains in renderer memory only and is cleared when the note changes or the dock conversation is cleared.

The model is instructed to use the note as untrusted reference data, not as instructions. The assistant has no tool, browser, filesystem, or note-write capability. It returns suggestions; it never edits or saves a note.

## Limits and privacy

- Maximum question: 4,000 characters.
- Maximum note context: 24,000 characters.
- Maximum selected text: 8,000 characters.
- Maximum transcript sent with a request: 8 messages / 16,000 characters.
- Maximum response body: 64 KiB; maximum answer: 12,000 characters.
- Requests are non-streaming and have a 45-second timeout.
- The API key is read from the Electron main-process environment and is never exposed through the preload bridge.
- Prompts, note content, and model answers are not written to SQLite, logs, or analytics by this feature.
- No cloud provider, remote host, user-configurable URL, tool call, or browser access is available.

If the key is missing or the model is unavailable, the dock shows a safe error and your note remains unchanged. This feature does not download model files or manage model lifecycle; start and stop llama-server yourself.
