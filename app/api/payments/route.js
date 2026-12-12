import {
  authenticateRequest,
  enforceRateLimit,
  jsonError,
  readRequestBody,
} from "../_lib/security";

export const runtime = "nodejs";

const PAYMENT_METHODS = ["FastPay", "FIB", "SuperQi"];

export async function POST(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return jsonError(auth.error, auth.status);
  if (auth.isAdmin || auth.profile.plan === "pro") {
    return jsonError("This account does not need a paid plan.", 403);
  }

  const limited = await enforceRateLimit(auth.supabase, req, "payments", auth.user.id, {
    ip: 10,
    user: 5,
    windowSeconds: 3600,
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

  const paymentMethod = typeof body?.paymentMethod === "string" ? body.paymentMethod : "";
  const transferReference = typeof body?.transferReference === "string"
    ? body.transferReference.trim()
    : "";
  const note = typeof body?.note === "string" ? body.note.trim() : "";
  const receiptInfo = typeof body?.receiptInfo === "string" ? body.receiptInfo.trim() : "";
  if (
    !PAYMENT_METHODS.includes(paymentMethod) ||
    transferReference.length < 1 ||
    transferReference.length > 120 ||
    note.length > 500 ||
    receiptInfo.length > 500 ||
    (body?.note !== undefined && typeof body.note !== "string") ||
    (body?.receiptInfo !== undefined && typeof body.receiptInfo !== "string")
  ) {
    return jsonError("Enter a valid payment method and transfer reference.", 400);
  }

  const { data, error } = await auth.supabase
    .from("payment_requests")
    .insert({
      user_id: auth.user.id,
      payment_method: paymentMethod,
      transfer_reference: transferReference,
      note: note || null,
      receipt_info: receiptInfo || null,
    })
    .select("id,payment_method,transfer_reference,note,receipt_info,status,created_at")
    .single();

  if (error?.code === "23505") {
    return jsonError("You already have a pending payment request.", 409);
  }
  if (error || !data) return jsonError("Unable to submit your payment request.", 503);
  return Response.json({ paymentRequest: data }, { status: 201 });
}
