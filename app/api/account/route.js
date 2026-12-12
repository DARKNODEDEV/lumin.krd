import {
  authenticateRequest,
  enforceRateLimit,
  jsonError,
  readRequestBody,
} from "../_lib/security";
import { getVeniceTrialInfo } from "../_lib/modelAccess";

export const runtime = "nodejs";

export async function GET(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return jsonError(auth.error, auth.status);

  const limited = await enforceRateLimit(auth.supabase, req, "account", auth.user.id, {
    ip: 60,
    user: 60,
  });
  if (limited) return jsonError(limited.error, limited.status);

  const { data: paymentRequest, error: paymentError } = await auth.supabase
    .from("payment_requests")
    .select("id,payment_method,transfer_reference,note,receipt_info,status,created_at,reviewed_at,decision_note")
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (paymentError) return jsonError("Unable to load payment request status.", 503);

  return Response.json({
    email: auth.profile.email || auth.user.email,
    username: auth.profile.username || null,
    avatar_url: auth.profile.avatar_url || null,
    plan: auth.profile.plan,
    isAdmin: auth.isAdmin,
    veniceTrial: getVeniceTrialInfo(auth.profile, auth.isAdmin),
    paymentRequest: paymentRequest || null,
  });
}

export async function PATCH(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return jsonError(auth.error, auth.status);

  const limited = await enforceRateLimit(auth.supabase, req, "account", auth.user.id, {
    ip: 30,
    user: 20,
  });
  if (limited) return jsonError(limited.error, limited.status);

  const { text: rawBody, tooLarge } = await readRequestBody(req, 4096);
  if (tooLarge) return jsonError("Request is too large.", 413);
  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    body = null;
  }

  const username = typeof body?.username === "string" ? body.username.trim() : "";
  if (
    !body ||
    Object.keys(body).some((key) => key !== "username") ||
    username.length < 2 ||
    username.length > 30 ||
    !/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,28}[\p{L}\p{N}]$/u.test(username)
  ) {
    return jsonError("Username must be 2–30 characters and use only letters, numbers, spaces, dots, underscores, or hyphens.", 400);
  }

  const { data, error } = await auth.supabase
    .from("profiles")
    .update({ username })
    .eq("id", auth.user.id)
    .select("username")
    .single();
  if (error?.code === "23505") return jsonError("That username is already in use.", 409);
  if (error || !data) return jsonError("Unable to update your username.", 503);
  return Response.json({ username: data.username });
}
