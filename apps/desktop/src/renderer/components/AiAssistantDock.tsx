import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowUp, FileText, Sparkles, X } from "lucide-react";
import type { AssistantHistoryMessage } from "../../shared/ipc";

interface AiAssistantDockProps {
  noteId: string;
  noteTitle: string;
}

export function AiAssistantDock({ noteId, noteTitle }: AiAssistantDockProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [selectedText, setSelectedText] = useState("");
  const [messages, setMessages] = useState<AssistantHistoryMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dockRef = useRef<HTMLDivElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const requestSequence = useRef(0);

  useEffect(() => {
    const updateSelection = () => {
      const selection = window.getSelection();
      const anchor = selection?.anchorNode;
      if (anchor && dockRef.current?.contains(anchor)) return;
      const note = document.querySelector<HTMLElement>(".note");
      if (!selection || selection.isCollapsed || !anchor || !note?.contains(anchor)) {
        setSelectedText("");
        return;
      }
      setSelectedText(selection.toString().trim().slice(0, 8_000));
    };
    document.addEventListener("selectionchange", updateSelection);
    updateSelection();
    return () => document.removeEventListener("selectionchange", updateSelection);
  }, []);

  useEffect(() => {
    requestSequence.current += 1;
    setMessages([]);
    setError("");
    setDraft("");
    setSelectedText("");
    setBusy(false);
  }, [noteId]);

  useEffect(() => {
    if (transcriptRef.current) {
      transcriptRef.current.scrollTop = transcriptRef.current.scrollHeight;
    }
  }, [messages, busy]);

  useEffect(() => {
    if (!isOpen) return;
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [isOpen]);

  const choosePrompt = (prompt: string) => {
    setDraft(prompt);
    setError("");
    window.requestAnimationFrame(() => promptRef.current?.focus());
  };

  const submitPrompt = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const question = draft.trim();
    if (!question || busy) return;

    const history = messages.slice(-8).map((message): AssistantHistoryMessage => ({
      role: message.role,
      content: message.content,
    }));
    const requestId = ++requestSequence.current;
    setMessages((current) => [...current, { role: "user", content: question }].slice(-12));
    setDraft("");
    setError("");
    setBusy(true);

    try {
      const response = await window.kos.askAssistant({
        noteId,
        question,
        history,
        ...(selectedText ? { selectedText } : {}),
      });
      if (requestSequence.current !== requestId) return;
      if (!response.ok) {
        setError(response.message);
        return;
      }
      setMessages((current) => [
        ...current,
        { role: "assistant", content: response.answer },
      ].slice(-12));
    } catch {
      if (requestSequence.current === requestId) {
        setError("AI Assist could not process this request. Check the local model and try again.");
      }
    } finally {
      if (requestSequence.current === requestId) setBusy(false);
    }
  };

  const handlePromptKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  };

  return (
    <div
      ref={dockRef}
      className={isOpen ? "ai-assist ai-assist--open" : "ai-assist"}
      onMouseEnter={() => setIsOpen(true)}
      onMouseLeave={() => setIsOpen(false)}
      onFocus={() => setIsOpen(true)}
      onBlur={(event) => {
        const nextTarget = event.relatedTarget;
        if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) {
          setIsOpen(false);
        }
      }}
    >
      {isOpen && (
        <section className="ai-assist__panel" aria-label="AI Assist">
          <header className="ai-assist__header">
            <div className="ai-assist__identity">
              <Sparkles size={16} aria-hidden="true" />
              <strong>AI Assist</strong>
              <span>Local model</span>
            </div>
            <div className="ai-assist__header-actions">
              <button
                type="button"
                className="ai-assist__icon-button"
                aria-label="Clear conversation"
                title="Clear conversation"
                onClick={() => {
                  setMessages([]);
                  setError("");
                }}
                disabled={messages.length === 0 || busy}
              >
                <FileText size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="ai-assist__icon-button"
                aria-label="Close AI Assist"
                onClick={() => setIsOpen(false)}
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
          </header>

          <div className="ai-assist__context">
            <span>Using “{noteTitle.trim() || "Untitled"}”</span>
            <span>{selectedText ? "Selection verified before sending" : "Note context (up to 24k chars)"}</span>
            <span>Sent to this device only</span>
          </div>

          <div ref={transcriptRef} className="ai-assist__transcript" aria-live="polite">
            {messages.length === 0 ? (
              <p className="ai-assist__empty">
                Ask a question, summarize this note, or select text to improve it.
              </p>
            ) : messages.map((message, index) => (
              <article
                key={String(index) + message.role}
                className={message.role === "user" ? "ai-assist__message ai-assist__message--user" : "ai-assist__message"}
              >
                <span>{message.role === "user" ? "You" : "AI Assist"}</span>
                <p dir="auto">{message.content}</p>
              </article>
            ))}
            {busy && <p className="ai-assist__thinking" role="status">Thinking locally…</p>}
          </div>

          {error && <p className="ai-assist__error" role="alert">{error}</p>}

          <div className="ai-assist__quick-actions" aria-label="Suggested prompts">
            <button type="button" onClick={() => choosePrompt("Summarize this note and list its key points.")}>
              Summarize
            </button>
            <button
              type="button"
              onClick={() => choosePrompt(
                selectedText
                  ? "Improve the selected text while preserving its meaning."
                  : "Suggest improvements to the writing in this note.",
              )}
            >
              Improve writing
            </button>
            <button type="button" onClick={() => choosePrompt("Explain the main ideas in this note.")}>
              Explain
            </button>
          </div>

          <form className="ai-assist__composer" onSubmit={(event) => void submitPrompt(event)}>
            <textarea
              ref={promptRef}
              rows={1}
              value={draft}
              onChange={(event) => setDraft(event.currentTarget.value)}
              onKeyDown={handlePromptKeyDown}
              placeholder="Ask anything about this note"
              aria-label="Ask AI Assist about this note"
              dir="auto"
              maxLength={4_000}
            />
            <button
              type="submit"
              className="ai-assist__send"
              aria-label="Send prompt"
              title="Send prompt"
              disabled={!draft.trim() || busy}
            >
              <ArrowUp size={17} aria-hidden="true" />
            </button>
          </form>
          <p className="ai-assist__privacy">Prompts and answers are not saved. AI Assist never edits your note.</p>
        </section>
      )}

      <button
        type="button"
        className="ai-assist__handle"
        aria-label={isOpen ? "Close AI Assist" : "Open AI Assist"}
        aria-expanded={isOpen}
        onClick={() => {
          setIsOpen((current) => !current);
          if (!isOpen) window.requestAnimationFrame(() => promptRef.current?.focus());
        }}
      >
        <span className="ai-assist__handle-indicator" />
        <Sparkles size={14} aria-hidden="true" />
        <span>AI Assist</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
    </div>
  );
}
