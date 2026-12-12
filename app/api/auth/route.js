import {
  enforceRateLimit,
  getPublicSupabase,
  getServerSupabase,
  jsonError,
  readRequestBody,
} from "../_lib/security";

export const runtime = "nodejs";

export async function POST(req) {
  const serverSupabase = getServerSupabase();
  const publicSupabase = getPublicSupabase();
  if (!serverSupabase || !publicSupabase) {
    return jsonError("Server authentication is not configured.", 503);
  }

  const limited = await enforceRateLimit(serverSupabase, req, "auth", null, {
    ip: 12,
    windowSeconds: 60,
  });
  if (limited) return jsonError(limited.error, limited.status);

  const { text: rawBody, tooLarge } = await readRequestBody(req, 8192);
  if (tooLarge) return jsonError("Request is too large.", 413);
  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    body = null;
  }
  if (!body || !["login", "signup", "google"].includes(body.action)) {
    return jsonError("Invalid authentication request.", 400);
  }

  if (body.action === "google") {
    const appUrl = process.env.APP_URL || new URL(req.url).origin;
    let redirectTo;
    try {
      redirectTo = new URL("/", appUrl);
      if (process.env.NODE_ENV === "production" && redirectTo.protocol !== "https:") {
        return jsonError("OAuth requires an HTTPS APP_URL in production.", 503);
      }
    } catch {
      return jsonError("OAuth redirect is not configured correctly.", 503);
    }
    const { data, error } = await publicSupabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: redirectTo.toString(),
        skipBrowserRedirect: true,
      },
    });
    if (error || !data?.url) return jsonError(error?.message || "OAuth is unavailable.", 400);
    return Response.json({ url: data.url });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    password.length < 8 ||
    password.length > 128
  ) {
    return jsonError("Enter a valid email and a password between 8 and 128 characters.", 400);
  }

  const result =
    body.action === "login"
      ? await publicSupabase.auth.signInWithPassword({ email, password })
      : await publicSupabase.auth.signUp({ email, password });

  if (result.error) return jsonError(result.error.message, 400);
  if (!result.data.session) {
    return Response.json({ message: "Check your email for the confirmation link." });
  }
  return Response.json({ session: result.data.session });
}
