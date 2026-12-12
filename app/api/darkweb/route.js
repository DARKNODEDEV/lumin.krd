import { NextResponse } from "next/server";
import {
  authenticateRequest,
  enforceRateLimit,
  jsonError,
  readRequestBody,
} from "../_lib/security";

export const runtime = "nodejs";

export async function POST(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return jsonError(auth.error, auth.status);
  const limited = await enforceRateLimit(auth.supabase, req, "darkweb", auth.user.id);
  if (limited) return jsonError(limited.error, limited.status);

  try {
    const { text: rawBody, tooLarge } = await readRequestBody(req, 4096);
    if (tooLarge) {
      return NextResponse.json({ error: "Request is too large." }, { status: 413 });
    }
    const body = JSON.parse(rawBody);
    const query = typeof body?.query === "string" ? body.query.trim() : "";
    if (!query || query.length > 500) {
      return NextResponse.json({ error: "A query of at most 500 characters is required." }, { status: 400 });
    }

    const res = await fetch(`https://ahmia.fi/search/?q=${encodeURIComponent(query)}`, {
      headers: { "User-Agent": "Mozilla/5.0", "Accept": "text/html" },
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) throw new Error("Failed to reach indexer.");
    if (Number(res.headers.get("content-length")) > 1000000) {
      return NextResponse.json({ error: "Search response is too large." }, { status: 502 });
    }
    const reader = res.body?.getReader();
    if (!reader) throw new Error("Search response is empty.");
    const decoder = new TextDecoder();
    let html = "";
    while (html.length < 1000000) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value, { stream: true });
    }
    if (html.length >= 1000000) await reader.cancel();
    const results = [];
    const regex = /<h4><a[^>]+href="([^"]+)"[^>]*>(.*?)<\/a><\/h4>[\s\S]*?<p>(.*?)<\/p>/g;
    let match;
    
    while ((match = regex.exec(html)) !== null && results.length < 10) {
      results.push({ url: match[1], title: match[2].replace(/<[^>]+>/g, ""), snippet: match[3].replace(/<[^>]+>/g, "").slice(0, 150) });
    }
    return NextResponse.json({ results });
  } catch (error) {
    console.error("Search request failed:", error);
    return NextResponse.json({ error: "Search request failed." }, { status: 502 });
  }
}