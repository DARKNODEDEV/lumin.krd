import {
  authenticateRequest,
  enforceRateLimit,
  jsonError,
  readRequestBody,
} from "../_lib/security";
import { getVeniceTrialDays, getVeniceTrialInfo, startVeniceTrial } from "../_lib/modelAccess";
import { MODEL_REGISTRY, DEFAULT_MODEL_KEY } from "../../modelRegistry";

export const runtime = "nodejs";
export const maxDuration = 60;

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const OPENROUTER_MODELS = {
  "venice-uncensored": {
    env: "OPENROUTER_VENICE_MODEL",
    fallback: "cognitivecomputations/dolphin-mistral-24b-venice-edition",
  },
  "deepseek-flash": {
    env: "OPENROUTER_DEEPSEEK_MODEL",
    fallback: "deepseek/deepseek-v4.1-flash",
  },
  gemini: {
    env: "OPENROUTER_GEMINI_MODEL",
    fallback: "google/gemini-3.8-flash",
  },
  chatgpt: {
    env: "OPENROUTER_OPENAI_MODEL",
    fallback: "openai/gpt-6-luna",
  },
};
const MODELS = Object.fromEntries(
  MODEL_REGISTRY.map((model) => {
    const config = OPENROUTER_MODELS[model.key];
    return [
      model.key,
      {
        ...model,
        model_id: process.env[config.env]?.trim() || config.fallback,
      },
    ];
  })
);

const DEFAULT_PROMPT =
  "You are a helpful AI assistant. Do not reveal private chain-of-thought; provide concise explanations and safe, useful answers.";
const SCANNER_PROMPT =
  "You are a defensive security assistant. Help assess systems only when the user is authorized to test them. Prefer non-destructive checks, explain mitigations, and do not provide instructions intended to compromise systems or evade defenses.";

async function searchWeb(query) {
  if (!process.env.TAVILY_API_KEY) return "Search not configured.";
  try {
    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: process.env.TAVILY_API_KEY,
        query,
        search_depth: "basic",
        include_answer: true,
      }),
    });
    if (!res.ok) {
      console.error("Web search provider returned", res.status);
      return "Search failed.";
    }
    const data = await res.json();
    return data.answer || data.results?.map((r) => r.content).join("\n\n") || "No results found.";
  } catch (e) {
    console.error("Web search request failed:", e);
    return "Search failed.";
  }
}

export async function POST(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return jsonError(auth.error, auth.status);

  const limited = await enforceRateLimit(auth.supabase, req, "chat", auth.user.id);
  if (limited) return jsonError(limited.error, limited.status);

  const { text: rawBody, tooLarge } = await readRequestBody(req, 500000);
  if (tooLarge) return jsonError("Request is too large.", 413);
  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    body = null;
  }
  if (!body) {
    return jsonError("Invalid JSON body.", 400);
  }

  if (
    !Array.isArray(body.messages) ||
    body.messages.length < 1 ||
    body.messages.length > 20 ||
    body.messages.some(
      (message) =>
        !message ||
        !["user", "assistant"].includes(message.role) ||
        typeof message.content !== "string" ||
        message.content.length > 24000
    )
  ) {
    return jsonError("Invalid message history.", 400);
  }

  const messages = body.messages.map(({ role, content }) => ({ role, content }));

  const lastMsg = messages[messages.length - 1];
  if (lastMsg.role !== "user") return jsonError("The latest message must be from the user.", 400);

  const modelKey = typeof body.modelKey === "string" ? body.modelKey : DEFAULT_MODEL_KEY;
  const modelConfig = MODELS[modelKey];
  if (!modelConfig) return jsonError("Unknown model.", 400);

  const hasProAccess = auth.isAdmin || auth.profile.plan === "pro";
  if (modelConfig.access === "pro" && !hasProAccess) {
    return Response.json({
      error: "DeepSeek Flash requires Pro. Upgrade to continue.",
      code: "PRO_MODEL_REQUIRED",
    }, { status: 403 });
  }

  let veniceTrial = getVeniceTrialInfo(auth.profile, auth.isAdmin);
  const isFreeVenice = modelConfig.access === "venice-trial" && !hasProAccess;
  if (isFreeVenice && !["available", "active"].includes(veniceTrial.status)) {
    return Response.json({
      error: "Your Venice free trial has expired. Upgrade to Pro for continued access.",
      code: "VENICE_TRIAL_EXPIRED",
      veniceTrial,
    }, { status: 403 });
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    console.error("Missing server environment variable OPENROUTER_API_KEY");
    return jsonError("OpenRouter is not configured.", 503);
  }

  if (isFreeVenice && veniceTrial.status === "available") {
    const trialStart = await startVeniceTrial(auth.supabase, auth.user.id);
    if (trialStart.error) return jsonError(trialStart.error, 503);
    veniceTrial = getVeniceTrialInfo({
      ...auth.profile,
      venice_trial_started_at: trialStart.startedAt,
    }, false);
  }

  const activeSystem = body.scanMode === true ? SCANNER_PROMPT : DEFAULT_PROMPT;
  const openAiMessages = [{ role: "system", content: activeSystem }, ...messages];

  if (body.webSearch === true) {
    const searchContext = await searchWeb(lastMsg.content);
    lastMsg.content = `[WEB SEARCH]: ${searchContext}\n\n[USER]: ${lastMsg.content}`;
  }

  const headers = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
    "HTTP-Referer": process.env.APP_URL || new URL(req.url).origin,
    "X-Title": "VX Studio",
  };

  const payload = {
    model: modelConfig.model_id,
    messages: openAiMessages,
    temperature: 0.7,
    max_tokens: 4096,
    stream: true,
  };

  try {
    const apiRes = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });

    if (!apiRes.ok) {
      console.error(`OpenRouter returned ${apiRes.status} for ${modelConfig.model_id}.`);
      return jsonError("OpenRouter rejected this request.", 502);
    }

    const enc = new TextEncoder();
    return new Response(
      new ReadableStream({
        async start(controller) {
          if (!apiRes.body) {
            controller.error(new Error("Provider stream was empty."));
            return;
          }
          const reader = apiRes.body.getReader();
          const dec = new TextDecoder();
          let buffer = "";
          try {
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              buffer += dec.decode(value, { stream: true });
              const lines = buffer.split("\n");
              buffer = lines.pop() || "";
              for (const line of lines) {
                if (line.startsWith("data: ") && line !== "data: [DONE]") {
                  try {
                    const data = JSON.parse(line.slice(6));
                    const text = data.choices?.[0]?.delta?.content || "";
                    if (text) {
                      controller.enqueue(
                        enc.encode(JSON.stringify({ type: "text", text }) + "\n")
                      );
                    }
                  } catch {
                    // دێڕێک کە JSONـی تەواو نەبێت دەپەڕێنرێت
                  }
                }
              }
            }
          } catch (error) {
            console.error("OpenRouter stream failed:", error);
            controller.error(error);
          }
          controller.close();
        },
      }),
      { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("OpenRouter connection failed:", error);
    return jsonError("Failed to connect to OpenRouter.", 502);
  }
}
