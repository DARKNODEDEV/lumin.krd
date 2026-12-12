import {
  authenticateRequest,
  enforceRateLimit,
  jsonError,
  readRequestBody,
} from "../_lib/security";

export const runtime = "nodejs";

async function authorize(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return { response: jsonError(auth.error, auth.status) };
  if (!auth.isAdmin) {
    return { response: jsonError("Forbidden.", 403) };
  }
  const limited = await enforceRateLimit(auth.supabase, req, "admin", auth.user.id, {
    ip: 30,
    user: 30,
  });
  if (limited) return { response: jsonError(limited.error, limited.status) };
  return { auth };
}

export async function GET(req) {
  const { auth, response } = await authorize(req);
  if (response) return response;

  const url = new URL(req.url);
  const search = (url.searchParams.get("search") || "").trim().slice(0, 100);
  const page = Math.max(0, Math.min(10000, Number.parseInt(url.searchParams.get("page") || "0", 10) || 0));
  let usersQuery = auth.supabase
    .from("profiles")
    .select("id,email,plan,is_banned,created_at")
    .order("created_at", { ascending: false })
    .range(page * 50, page * 50 + 49);
  if (search) usersQuery = usersQuery.ilike("email", `%${search.replace(/[%_]/g, "")}%`);

  const [users, totalUsers, freeUsers, proUsers, chats, messages, paymentRequests, adminEmails] = await Promise.all([
    usersQuery,
    auth.supabase.from("profiles").select("id", { count: "exact", head: true }),
    auth.supabase.from("profiles").select("id", { count: "exact", head: true }).eq("plan", "free"),
    auth.supabase.from("profiles").select("id", { count: "exact", head: true }).eq("plan", "pro"),
    auth.supabase.from("chats").select("id", { count: "exact", head: true }),
    auth.supabase.from("messages").select("id", { count: "exact", head: true }),
    auth.supabase
      .from("payment_requests")
      .select("id,user_id,payment_method,transfer_reference,note,receipt_info,status,created_at")
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(100),
    auth.supabase.from("admin_emails").select("email").order("email"),
  ]);
  const failed = [users, totalUsers, freeUsers, proUsers, chats, messages, paymentRequests, adminEmails]
    .find((item) => item.error);
  if (failed) return jsonError("Unable to load admin data.", 503);

  const requestUserIds = [...new Set((paymentRequests.data || []).map((request) => request.user_id))];
  let requestProfiles = [];
  if (requestUserIds.length) {
    const { data, error } = await auth.supabase
      .from("profiles")
      .select("id,email")
      .in("id", requestUserIds);
    if (error) return jsonError("Unable to load payment request accounts.", 503);
    requestProfiles = data || [];
  }
  const profileById = new Map(requestProfiles.map((profile) => [profile.id, profile]));

  return Response.json({
    stats: {
      users: totalUsers.count || 0,
      free: freeUsers.count || 0,
      pro: proUsers.count || 0,
      chats: chats.count || 0,
      messages: messages.count || 0,
    },
    users: users.data || [],
    paymentRequests: (paymentRequests.data || []).map((request) => ({
      ...request,
      email: profileById.get(request.user_id)?.email || "Unavailable account",
    })),
    adminEmails: (adminEmails.data || []).map(({ email }) => email),
    page,
    hasMore: (users.data || []).length === 50,
  });
}

export async function POST(req) {
  const { auth, response } = await authorize(req);
  if (response) return response;

  const { text: rawBody, tooLarge } = await readRequestBody(req, 4096);
  if (tooLarge) return jsonError("Request is too large.", 413);
  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    body = null;
  }

  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (
    body?.type !== "adminEmail" ||
    !["add", "remove"].includes(body.action) ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return jsonError("Invalid admin email request.", 400);
  }

  if (body.action === "add") {
    const { error } = await auth.supabase.from("admin_emails").insert({ email });
    if (error?.code === "23505") return jsonError("That email is already an admin.", 409);
    if (error) return jsonError("Unable to add this admin email.", 503);
    return Response.json({ email });
  }

  if (email === String(auth.user.email || "").toLowerCase()) {
    return jsonError("You cannot remove your own admin access.", 400);
  }
  const { data, error } = await auth.supabase
    .from("admin_emails")
    .delete()
    .eq("email", email)
    .select("email")
    .maybeSingle();
  if (error) return jsonError("Unable to remove this admin email.", 503);
  if (!data) return jsonError("Admin email was not found.", 404);
  return Response.json({ email: data.email });
}

export async function PATCH(req) {
  const { auth, response } = await authorize(req);
  if (response) return response;

  const { text: rawBody, tooLarge } = await readRequestBody(req, 4096);
  if (tooLarge) return jsonError("Request is too large.", 413);
  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    body = null;
  }
  if (body?.paymentRequestId !== undefined) {
    if (
      typeof body.paymentRequestId !== "string" ||
      !["approved", "rejected"].includes(body.status) ||
      (body.decisionNote !== undefined &&
        (typeof body.decisionNote !== "string" || body.decisionNote.length > 500))
    ) {
      return jsonError("Invalid payment request review.", 400);
    }

    const { data, error } = await auth.supabase.rpc("review_payment_request", {
      p_request_id: body.paymentRequestId,
      p_status: body.status,
      p_admin_id: auth.user.id,
      p_decision_note: body.decisionNote || null,
    });
    if (error) return jsonError("Unable to review this payment request.", 503);
    if (!data) return jsonError("This payment request is no longer pending.", 409);
    return Response.json({ paymentRequest: data });
  }

  if (
    !body ||
    typeof body.userId !== "string" ||
    body.userId.length > 64 ||
    (body.plan !== undefined && !["free", "pro"].includes(body.plan)) ||
    (body.is_banned !== undefined && typeof body.is_banned !== "boolean") ||
    (body.plan === undefined && body.is_banned === undefined)
  ) return jsonError("Invalid user update.", 400);

  const changes = {};
  if (body.plan !== undefined) changes.plan = body.plan;
  if (body.is_banned !== undefined) changes.is_banned = body.is_banned;
  const { data, error } = await auth.supabase
    .from("profiles")
    .update(changes)
    .eq("id", body.userId)
    .select("id,email,plan,is_banned")
    .single();
  if (error || !data) return jsonError("Unable to update this user.", 400);
  return Response.json({ user: data });
}
