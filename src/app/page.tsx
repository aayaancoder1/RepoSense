"use client";

import { useState, useRef, useEffect } from "react";

type Message = {
  role: "user" | "assistant";
  content: string;
  error?: boolean;
};

export default function Home() {
  const [repoUrl, setRepoUrl] = useState("");
  const [ingesting, setIngesting] = useState(false);
  const [ingestError, setIngestError] = useState<string | null>(null);
  const [repoName, setRepoName] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [asking, setAsking] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function handleIngest() {
    const url = repoUrl.trim();
    if (!url) {
      setIngestError("Please enter a GitHub repository URL.");
      return;
    }
    setIngestError(null);
    setIngesting(true);
    try {
      const res = await fetch("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoUrl: url }),
      });
      const data = await res.json();
      if (!res.ok) {
        setIngestError(data.error ?? "Failed to ingest repository.");
        return;
      }
      setRepoName(data.repoName ?? null);
      setMessages((m) =>
        m.length === 0
          ? [
              {
                role: "assistant",
                content: `Repository **${data.repoName}** ingested (${data.fileCount} files). Ask anything about this codebase.`,
              },
            ]
          : m
      );
    } catch {
      setIngestError("Network error. Please try again.");
    } finally {
      setIngesting(false);
    }
  }

  async function handleAsk() {
    const q = question.trim();
    if (!q) return;
    if (asking) return;
    setMessages((m) => [...m, { role: "user", content: q }]);
    setQuestion("");
    setAsking(true);
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessages((m) => [
          ...m,
          {
            role: "assistant",
            content: `Error: ${data.error ?? "Something went wrong."}`,
            error: true,
          },
        ]);
        return;
      }
      setMessages((m) => [...m, { role: "assistant", content: data.answer }]);
    } catch {
      setMessages((m) => [
        ...m,
        {
          role: "assistant",
          content: "Network error. Please try again.",
          error: true,
        },
      ]);
    } finally {
      setAsking(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col max-w-3xl mx-auto px-4 py-8">
      <header className="mb-8">
        <h1 className="text-2xl font-semibold text-[var(--text)] tracking-tight">
          RepoSense
        </h1>
        <p className="text-sm text-[var(--muted)] mt-1">
          Ingest a GitHub repo and ask questions about the codebase.
        </p>
      </header>

      {/* Ingest section */}
      <section className="space-y-3 mb-8">
        <label className="block text-sm font-medium text-[var(--muted)]">
          GitHub repository URL
        </label>
        <div className="flex gap-2">
          <input
            type="url"
            placeholder="https://github.com/owner/repo"
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleIngest()}
            className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-[var(--text)] placeholder-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            disabled={ingesting}
          />
          <button
            onClick={handleIngest}
            disabled={ingesting}
            className="rounded-lg bg-[var(--accent)] px-4 py-2.5 font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {ingesting ? "Ingesting…" : "Ingest Repository"}
          </button>
        </div>
        {ingestError && (
          <p className="text-sm text-[var(--error)]">{ingestError}</p>
        )}
        {repoName && !ingestError && (
          <p className="text-sm text-[var(--success)]">
            Ready: <span className="font-mono">{repoName}</span>
          </p>
        )}
      </section>

      {/* Chat */}
      <section className="flex-1 flex flex-col min-h-0">
        <label className="block text-sm font-medium text-[var(--muted)] mb-2">
          Ask a question about this repo
        </label>
        <div className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] flex flex-col min-h-[280px]">
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 && (
              <p className="text-[var(--muted)] text-sm">
                Ingest a repository first, then ask things like: “What does this
                project do?”, “Where is auth handled?”, “How would I add feature
                X?”
              </p>
            )}
            {messages.map((msg, i) => (
              <div
                key={i}
                className={
                  msg.role === "user"
                    ? "text-right"
                    : "text-left"
                }
              >
                <span className="text-xs font-medium text-[var(--muted)] block mb-1">
                  {msg.role === "user" ? "You" : "RepoSense"}
                </span>
                <div
                  className={
                    msg.role === "user"
                      ? "inline-block rounded-lg bg-[var(--border)] px-3 py-2 text-sm max-w-[85%]"
                      : `rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${
                          msg.error ? "text-[var(--error)]" : "bg-[var(--bg)]"
                        }`
                  }
                >
                  {msg.role === "assistant" && !msg.error ? (
                    <span className="inline [&>strong]:font-semibold [&>strong]:text-[var(--text)]">
                      {msg.content.split(/(\*\*[^*]+\*\*)/g).map((part, j) =>
                        part.startsWith("**") && part.endsWith("**") ? (
                          <strong key={j}>{part.slice(2, -2)}</strong>
                        ) : (
                          part
                        )
                      )}
                    </span>
                  ) : (
                    msg.content
                  )}
                </div>
              </div>
            ))}
            {asking && (
              <div className="text-left">
                <span className="text-xs font-medium text-[var(--muted)] block mb-1">
                  RepoSense
                </span>
                <div className="rounded-lg px-3 py-2 text-sm text-[var(--muted)]">
                  Thinking…
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>
          <div className="p-3 border-t border-[var(--border)]">
            <div className="flex gap-2">
              <textarea
                placeholder="Ask a question about this repo"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleAsk();
                  }
                }}
                rows={2}
                className="flex-1 resize-none rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--text)] placeholder-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                disabled={asking}
              />
              <button
                onClick={handleAsk}
                disabled={asking}
                className="self-end rounded-lg bg-[var(--accent)] px-4 py-2 font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                Ask
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
