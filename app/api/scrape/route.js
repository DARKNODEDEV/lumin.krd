import { NextResponse } from "next/server";
import { isIP } from "node:net";
import {
  authenticateRequest,
  enforceRateLimit,
  jsonError,
  readRequestBody,
} from "../_lib/security";

export const runtime = "nodejs";
export const maxDuration = 60;

function isPrivateIpv4(hostname) {
  const parts = hostname.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }
  return (
    parts[0] === 10 ||
    parts[0] === 127 ||
    (parts[0] === 169 && parts[1] === 254) ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
    (parts[0] === 192 && parts[1] === 168) ||
    parts[0] === 0
  );
}

export async function POST(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return jsonError(auth.error, auth.status);
  const limited = await enforceRateLimit(auth.supabase, req, "scrape", auth.user.id);
  if (limited) return jsonError(limited.error, limited.status);

  try {
    const { text: rawBody, tooLarge } = await readRequestBody(req, 4096);
    if (tooLarge) {
      return NextResponse.json({ error: "Request is too large." }, { status: 413 });
    }
    const body = JSON.parse(rawBody);
    if (typeof body?.url !== "string" || body.url.length > 2048) {
      return NextResponse.json({ error: "A URL of at most 2048 characters is required." }, { status: 400 });
    }

    let target;
    try {
      target = new URL(body.url.trim().match(/^https?:\/\//i) ? body.url.trim() : `https://${body.url.trim()}`);
    } catch {
      return NextResponse.json({ error: "Enter a valid HTTP or HTTPS URL." }, { status: 400 });
    }
    if (
      !["http:", "https:"].includes(target.protocol) ||
      target.username ||
      target.password ||
      target.hostname === "localhost" ||
      target.hostname.endsWith(".localhost") ||
      target.hostname.endsWith(".local") ||
      target.hostname.endsWith(".internal") ||
      target.hostname.endsWith(".test") ||
      isIP(target.hostname.replace(/^\[|\]$/g, "")) === 6 ||
      isPrivateIpv4(target.hostname)
    ) {
      return NextResponse.json({ error: "That URL is not allowed." }, { status: 400 });
    }

    const res = await fetch(`https://r.jina.ai/${target.toString()}`, {
      headers: { "Accept": "text/plain", "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) throw new Error("Failed to scrape target.");
    const reader = res.body?.getReader();
    if (!reader) throw new Error("Scrape response is empty.");
    const decoder = new TextDecoder();
    let text = "";
    while (text.length < 15000) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
    if (text.length >= 15000) await reader.cancel();
    text = text.slice(0, 15000);
    return NextResponse.json({ content: text, length: text.length });
  } catch (error) {
    console.error("Scrape request failed:", error);
    return NextResponse.json({ error: "Scrape request failed." }, { status: 502 });
  }
}