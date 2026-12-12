import { randomUUID } from "node:crypto";
import {
  authenticateRequest,
  enforceRateLimit,
  jsonError,
} from "../../_lib/security";

export const runtime = "nodejs";

const MAX_FILE_SIZE = 2 * 1024 * 1024;
const MAX_REQUEST_SIZE = MAX_FILE_SIZE + 64 * 1024;
const AVATAR_TYPES = {
  "image/jpeg": { extension: "jpg", signature: (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff },
  "image/png": {
    extension: "png",
    signature: (bytes) =>
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a,
  },
  "image/webp": {
    extension: "webp",
    signature: (bytes) =>
      String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP",
  },
};

export async function POST(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return jsonError(auth.error, auth.status);

  const limited = await enforceRateLimit(auth.supabase, req, "avatar", auth.user.id, {
    ip: 20,
    user: 10,
    windowSeconds: 3600,
  });
  if (limited) return jsonError(limited.error, limited.status);

  const contentLength = req.headers.get("content-length");
  if (contentLength && Number(contentLength) > MAX_REQUEST_SIZE) {
    return jsonError("Avatar image must be 2 MB or smaller.", 413);
  }
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data")) {
    return jsonError("Upload an image using multipart form data.", 400);
  }

  let form;
  try {
    form = await req.formData();
  } catch {
    return jsonError("Invalid avatar upload.", 400);
  }
  const file = form.get("avatar");
  if (!file || typeof file.arrayBuffer !== "function") {
    return jsonError("Choose an avatar image to upload.", 400);
  }
  if (file.size < 1 || file.size > MAX_FILE_SIZE) {
    return jsonError("Avatar image must be 2 MB or smaller.", 413);
  }

  const imageType = AVATAR_TYPES[file.type];
  if (!imageType) {
    return jsonError("Avatar must be a JPEG, PNG, or WebP image.", 415);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!imageType.signature(bytes)) {
    return jsonError("The uploaded file does not match its image type.", 415);
  }

  const objectPath = `${auth.user.id}/${randomUUID()}.${imageType.extension}`;
  const { error: uploadError } = await auth.supabase.storage
    .from("avatars")
    .upload(objectPath, bytes, {
      contentType: file.type,
      cacheControl: "3600",
      upsert: false,
    });
  if (uploadError) return jsonError("Unable to store this avatar image.", 503);

  const { data: publicUrlData } = auth.supabase.storage.from("avatars").getPublicUrl(objectPath);
  const avatarUrl = publicUrlData?.publicUrl;
  if (!avatarUrl) {
    const { error: cleanupError } = await auth.supabase.storage.from("avatars").remove([objectPath]);
    if (cleanupError) console.error("Unable to clean up an unreferenced avatar upload.");
    return jsonError("Unable to create a public avatar URL.", 503);
  }

  const { error: profileError } = await auth.supabase
    .from("profiles")
    .update({ avatar_url: avatarUrl })
    .eq("id", auth.user.id);
  if (profileError) {
    const { error: cleanupError } = await auth.supabase.storage.from("avatars").remove([objectPath]);
    if (cleanupError) console.error("Unable to clean up an unreferenced avatar upload.");
    return jsonError("Unable to save your avatar profile.", 503);
  }

  return Response.json({ avatar_url: avatarUrl });
}
