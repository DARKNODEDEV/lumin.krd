import { createClient } from "@supabase/supabase-js";

export function getServerSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export function getPublicSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export function getBearerToken(req) {
  const header = req.headers.get("authorization") || "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

export async function readRequestBody(req, maxBytes) {
  const reader = req.body?.getReader();
  if (!reader) return { text: "", tooLarge: false };

  const chunks = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      return { text: "", tooLarge: true };
    }
    chunks.push(value);
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { text: new TextDecoder().decode(body), tooLarge: false };
}

export async function authenticateRequest(req) {
  const supabase = getServerSupabase();
  if (!supabase) return { error: "Server authentication is not configured.", status: 503 };

  const token = getBearerToken(req);
  if (!token) return { error: "Unauthorized.", status: 401 };

  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) return { error: "Unauthorized.", status: 401 };

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id,email,username,avatar_url,plan,is_banned,venice_trial_started_at")
    .eq("id", data.user.id)
    .maybeSingle();

  if (profileError || !profile) {
    return { error: "Account profile is unavailable.", status: 503 };
  }
  if (profile.is_banned) return { error: "This account is disabled.", status: 403 };

  const adminCheck = await isAdminEmail(data.user.email, supabase);
  if (adminCheck.error) return { error: adminCheck.error, status: 503 };

  return {
    supabase,
    user: data.user,
    isAdmin: adminCheck.isAdmin,
    profile: { ...profile, plan: adminCheck.isAdmin ? "pro" : profile.plan },
  };
}

function requestIp(req) {
  const realIp = req.headers.get("x-real-ip");
  if (realIp && realIp.length <= 64) return realIp;
  const forwarded = req.headers.get("x-forwarded-for");
  if (!forwarded) return "unknown";
  const ip = forwarded.split(",").pop()?.trim();
  return ip && ip.length <= 64 ? ip : "unknown";
}

export async function enforceRateLimit(supabase, req, scope, userId, limits = {}) {
  const ipLimit = limits.ip || 30;
  const userLimit = limits.user || 20;
  const windowSeconds = limits.windowSeconds || 60;
  const checks = [
    [`${scope}:ip:${requestIp(req)}`, ipLimit],
    ...(userId ? [[`${scope}:user:${userId}`, userLimit]] : []),
  ];

  for (const [key, limit] of checks) {
    const { data, error } = await supabase.rpc("consume_rate_limit", {
      p_key: key,
      p_window_seconds: windowSeconds,
      p_limit: limit,
    });
    if (error) return { error: "Rate limiting is unavailable.", status: 503 };
    if (data !== true) return { error: "Too many requests. Try again shortly.", status: 429 };
  }
  return null;
}

export async function isAdminEmail(email, supabase) {
  const { data, error } = await supabase.rpc("is_admin_email", {
    p_email: String(email || "").trim().toLowerCase(),
  });
  if (error) return { error: "Admin authorization is unavailable." };
  return { isAdmin: data === true };
}

export function jsonError(error, status) {
  return Response.json({ error }, { status });
}
