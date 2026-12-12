"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../supabase";

export default function AdminPage() {
  const router = useRouter();
  const [data, setData] = useState(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [pendingId, setPendingId] = useState("");
  const [adminEmail, setAdminEmail] = useState("");

  const load = useCallback(async (term = "", pageIndex = 0) => {
    setError("");
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      router.replace("/login");
      return;
    }
    const response = await fetch(`/api/admin?search=${encodeURIComponent(term)}&page=${pageIndex}`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: "no-store",
    });
    const result = await response.json();
    if (!response.ok) {
      if (response.status === 401) router.replace("/login");
      setError(result.error || "Admin access is unavailable.");
      setData(null);
      return;
    }
    setData(result);
  }, [router]);

  useEffect(() => {
    setLoading(true);
    const timer = setTimeout(() => {
      load(search, page)
        .catch((requestError) => setError(requestError.message))
        .finally(() => setLoading(false));
    }, 250);
    return () => clearTimeout(timer);
  }, [search, page, load]);

  const updateUser = async (user, changes) => {
    setPendingId(user.id);
    setError("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch("/api/admin", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session?.access_token || ""}`,
        },
        body: JSON.stringify({ userId: user.id, ...changes }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "User update failed.");
      await load(search, page);
    } catch (requestError) {
      setError(requestError.message || "User update failed.");
    } finally {
      setPendingId("");
    }
  };

  const updateAdminEmail = async (action, email) => {
    setPendingId(`admin:${email}`);
    setError("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch("/api/admin", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session?.access_token || ""}`,
        },
        body: JSON.stringify({ type: "adminEmail", action, email }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Admin email update failed.");
      setAdminEmail("");
      await load(search, page);
    } catch (requestError) {
      setError(requestError.message || "Admin email update failed.");
    } finally {
      setPendingId("");
    }
  };

  const reviewPayment = async (paymentRequest, status) => {
    setPendingId(`payment:${paymentRequest.id}`);
    setError("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch("/api/admin", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session?.access_token || ""}`,
        },
        body: JSON.stringify({ paymentRequestId: paymentRequest.id, status }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Payment request review failed.");
      await load(search, page);
    } catch (requestError) {
      setError(requestError.message || "Payment request review failed.");
    } finally {
      setPendingId("");
    }
  };

  return (
    <main className="admin-page">
      <div className="admin-shell">
        <header className="admin-header">
          <button className="admin-back" onClick={() => router.push("/")}>← Workspace</button>
          <div>
            <h1>Admin Panel</h1>
            <p>Manage accounts, plans, and access.</p>
          </div>
        </header>

        {error && <div className="admin-error" role="alert">{error}</div>}
        {loading && !data ? (
          <div className="admin-loading">Loading admin data…</div>
        ) : data ? (
          <>
            <section className="stats-grid" aria-label="Overview statistics">
              {[
                ["Total users", data.stats.users],
                ["Free users", data.stats.free],
                ["Pro users", data.stats.pro],
                ["Total chats", data.stats.chats],
                ["Total messages", data.stats.messages],
              ].map(([label, value]) => (
                <article className="stat-card" key={label}><span>{label}</span><b>{value}</b></article>
              ))}
            </section>

            <section className="users-panel admin-section">
              <div className="users-head"><h2>Pending Payment Requests</h2></div>
              <div className="table-wrap">
                <table className="users-table">
                  <thead><tr><th>User</th><th>Method</th><th>Reference</th><th>Note / Receipt</th><th>Submitted</th><th>Actions</th></tr></thead>
                  <tbody>
                    {data.paymentRequests.map((request) => (
                      <tr key={request.id}>
                        <td>{request.email}</td>
                        <td>{request.payment_method}</td>
                        <td>{request.transfer_reference}</td>
                        <td>{[request.note, request.receipt_info].filter(Boolean).join(" · ") || "—"}</td>
                        <td>{new Date(request.created_at).toLocaleDateString()}</td>
                        <td>
                          <div className="table-actions">
                            <button disabled={pendingId === `payment:${request.id}`} onClick={() => reviewPayment(request, "approved")}>Approve</button>
                            <button disabled={pendingId === `payment:${request.id}`} onClick={() => reviewPayment(request, "rejected")}>Reject</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {data.paymentRequests.length === 0 && <tr><td colSpan="6">No pending payment requests.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="users-panel admin-section">
              <div className="users-head">
                <h2>Admin Emails</h2>
                <form
                  className="admin-email-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (adminEmail.trim()) updateAdminEmail("add", adminEmail.trim());
                  }}
                >
                  <input
                    className="users-search"
                    type="email"
                    maxLength={254}
                    required
                    placeholder="Add admin email"
                    value={adminEmail}
                    onChange={(event) => setAdminEmail(event.target.value)}
                    aria-label="Add admin email"
                  />
                  <button disabled={pendingId.startsWith("admin:")}>Add admin</button>
                </form>
              </div>
              <div className="admin-email-list">
                {data.adminEmails.map((email) => (
                  <div className="admin-email-row" key={email}>
                    <span>{email}</span>
                    <button
                      disabled={pendingId === `admin:${email}`}
                      onClick={() => updateAdminEmail("remove", email)}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </section>

            <section className="users-panel">
              <div className="users-head">
                <h2>User Management</h2>
                <input
                  className="users-search"
                  type="search"
                  maxLength={100}
                  placeholder="Search users by email"
                  value={search}
                  onChange={(event) => { setSearch(event.target.value); setPage(0); }}
                  aria-label="Search users by email"
                />
              </div>
              <div className="table-wrap">
                <table className="users-table">
                  <thead><tr><th>Email</th><th>Plan</th><th>Status</th><th>Joined</th><th>Actions</th></tr></thead>
                  <tbody>
                    {data.users.map((user) => (
                      <tr key={user.id}>
                        <td>{user.email}</td>
                        <td>{data.adminEmails.includes(user.email.trim().toLowerCase()) ? "Admin · Unlimited" : user.plan === "pro" ? "Pro" : "Free"}</td>
                        <td><span className={`user-status${user.is_banned ? " banned" : ""}`}>{user.is_banned ? "Banned" : "Active"}</span></td>
                        <td>{new Date(user.created_at).toLocaleDateString()}</td>
                        <td>
                          <div className="table-actions">
                            {!data.adminEmails.includes(user.email.trim().toLowerCase()) && (
                              <button disabled={pendingId === user.id} onClick={() => updateUser(user, { plan: user.plan === "pro" ? "free" : "pro" })}>
                                {user.plan === "pro" ? "Set Free" : "Upgrade Pro"}
                              </button>
                            )}
                            <button disabled={pendingId === user.id} onClick={() => updateUser(user, { is_banned: !user.is_banned })}>
                              {user.is_banned ? "Unban" : "Ban"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {data.users.length === 0 && <tr><td colSpan="5">No users found.</td></tr>}
                  </tbody>
                </table>
              </div>
              <div className="admin-pagination">
                <button disabled={page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}>← Previous</button>
                <span>Page {page + 1}</span>
                <button disabled={!data.hasMore} onClick={() => setPage((value) => value + 1)}>Next →</button>
              </div>
            </section>
          </>
        ) : (
          <div className="admin-loading">You are not authorized to access this panel.</div>
        )}
      </div>
    </main>
  );
}
