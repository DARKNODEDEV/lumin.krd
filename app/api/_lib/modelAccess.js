const DAY_MS = 24 * 60 * 60 * 1000;

export function getVeniceTrialDays() {
  const configuredDays = process.env.VENICE_FREE_TRIAL_DAYS;
  if (configuredDays === undefined || configuredDays.trim() === "") return 2;
  const days = Number(configuredDays);
  return Number.isInteger(days) && days >= 0 && days <= 365 ? days : 2;
}

export function getVeniceTrialInfo(profile, isAdmin, nowMs = Date.now()) {
  const days = getVeniceTrialDays();
  const startedAt = profile.venice_trial_started_at || null;
  const isUnlimited = isAdmin || profile.plan === "pro";

  if (isUnlimited) {
    return { status: "unlimited", days, startedAt, endsAt: null, remainingMs: null };
  }
  if (days === 0) {
    return { status: "expired", days, startedAt, endsAt: startedAt, remainingMs: 0 };
  }
  if (!startedAt) {
    return { status: "available", days, startedAt: null, endsAt: null, remainingMs: days * DAY_MS };
  }

  const startedAtMs = Date.parse(startedAt);
  if (!Number.isFinite(startedAtMs)) {
    return { status: "expired", days, startedAt, endsAt: null, remainingMs: 0 };
  }

  const endsAtMs = startedAtMs + days * DAY_MS;
  const remainingMs = Math.max(0, endsAtMs - nowMs);
  return {
    status: remainingMs > 0 ? "active" : "expired",
    days,
    startedAt,
    endsAt: new Date(endsAtMs).toISOString(),
    remainingMs,
  };
}

export async function startVeniceTrial(supabase, userId) {
  const { data, error } = await supabase.rpc("start_venice_trial", {
    p_user_id: userId,
  });
  if (error || typeof data !== "string" || !Number.isFinite(Date.parse(data))) {
    return { error: "Venice trial status is unavailable." };
  }
  return { startedAt: data };
}
