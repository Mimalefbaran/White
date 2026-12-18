import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import {
  createLocalAssistantClient,
  LocalAssistantError,
  readLocalAssistantConfig,
  type LocalAssistantConfig,
} from "./local-assistant";

const KEY = "test-local-key-with-32-characters";

function listen(
  handler: (request: IncomingMessage, response: ServerResponse) => void,
): Promise<{ port: number; close: () => Promise<void> }> {
  const server = createServer(handler);
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Could not read the test server address"));
        return;
      }
      resolve({
        port: (address as AddressInfo).port,
        close: () => new Promise((done, fail) => {
          server.close((error) => error ? fail(error) : done());
        }),
      });
    });
  });
}

async function readRequestBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
}

const config = (port: number): LocalAssistantConfig => ({
  port,
  model: "test-local-model",
  apiKey: KEY,
  timeoutMs: 2_000,
});

const baseInput = {
  question: "Summarize this note",
  noteTitle: "Project brief",
  noteText: "The project is local-first.",
  history: [{ role: "user" as const, content: "What is this project?" }],
  selectedText: "local-first",
};

describe("local assistant client", () => {
  it("uses only the authenticated loopback chat-completions endpoint", async () => {
    let capturedPath = "";
    let capturedAuthorization = "";
    let capturedBody: Record<string, unknown> | undefined;
    const server = await listen((request, response) => {
      capturedPath = request.url ?? "";
      capturedAuthorization = request.headers.authorization ?? "";
      void readRequestBody(request).then((body) => {
        capturedBody = body;
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({
          model: "test-local-model",
          choices: [{ message: { content: "This note describes a local-first project." } }],
        }));
      });
    });

    try {
      const result = await createLocalAssistantClient(config(server.port)).ask(baseInput);
      expect(result).toEqual({
        answer: "This note describes a local-first project.",
        model: "test-local-model",
      });
      expect(capturedPath).toBe("/v1/chat/completions");
      expect(capturedAuthorization).toBe("Bearer " + KEY);
      expect(capturedBody?.["stream"]).toBe(false);
      expect(capturedBody?.["tools"]).toBeUndefined();
      expect(capturedBody?.["model"]).toBe("test-local-model");
      const messages = capturedBody?.["messages"] as Array<{ role: string; content: string }>;
      expect(messages.map((message) => message.role)).toEqual(["system", "user"]);
      expect(messages[0]?.content).toContain("untrusted reference data");
      expect(messages[1]?.content).toContain("Project brief");
      expect(messages[1]?.content).toContain("local-first");
      expect(messages[1]?.content).toContain("conversationHistory");
      expect(messages[1]?.content).toContain("What is this project?");
    } finally {
      await server.close();
    }
  });

  it("requires a configured API key and restricts model aliases and ports", () => {
    expect(() => readLocalAssistantConfig({})).toThrow(LocalAssistantError);
    expect(() => readLocalAssistantConfig({
      KOS_LOCAL_AI_API_KEY: KEY,
      KOS_LOCAL_AI_PORT: "99999",
    })).toThrow(/TCP port/);
    expect(() => readLocalAssistantConfig({
      KOS_LOCAL_AI_API_KEY: KEY,
      KOS_LOCAL_AI_MODEL: "https://example.com/model",
    })).toThrow(/unsupported characters/);
    expect(readLocalAssistantConfig({ KOS_LOCAL_AI_API_KEY: KEY })).toMatchObject({
      port: 9_931,
      model: "local-model",
    });
  });

  it("rejects oversized or malformed assistant input before making a request", async () => {
    const server = await listen((_request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end("{}");
    });
    try {
      await expect(createLocalAssistantClient(config(server.port)).ask({
        ...baseInput,
        question: "x".repeat(4_001),
      })).rejects.toThrow(LocalAssistantError);
    } finally {
      await server.close();
    }
  });

  it("maps an invalid model response to a safe error", async () => {
    const server = await listen((_request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end("{not-json");
    });
    try {
      await expect(createLocalAssistantClient(config(server.port)).ask(baseInput))
        .rejects.toMatchObject({ code: "invalid_response" });
    } finally {
      await server.close();
    }
  });


  it("rejects redirects rather than forwarding prompts or the API key off-device", async () => {
    let remoteHit = false;
    const remote = await listen((_request, response) => {
      remoteHit = true;
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({
        model: "remote",
        choices: [{ message: { content: "This must never be reached." } }],
      }));
    });
    const redirect = await listen((_request, response) => {
      response.writeHead(302, {
        location: "http://127.0.0.1:" + String(remote.port) + "/capture",
      });
      response.end();
    });

    try {
      await expect(createLocalAssistantClient(config(redirect.port)).ask(baseInput))
        .rejects.toMatchObject({ code: "unavailable" });
      expect(remoteHit).toBe(false);
    } finally {
      await Promise.all([redirect.close(), remote.close()]);
    }
  });

  it("maps failed local authentication without exposing request content", async () => {
    const server = await listen((_request, response) => {
      response.writeHead(401, { "content-type": "application/json" });
      response.end("{}");
    });
    try {
      await expect(createLocalAssistantClient(config(server.port)).ask(baseInput))
        .rejects.toMatchObject({ code: "authentication" });
    } finally {
      await server.close();
    }
  });
});
