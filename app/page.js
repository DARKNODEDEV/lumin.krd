"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "./supabase";
import Logo from "../components/Logo";
import ModelLogo from "../components/ModelLogo";
import { DEFAULT_MODEL_KEY, MODEL_REGISTRY } from "./modelRegistry";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

function formatTrialTime(milliseconds) {
  const totalMinutes = Math.max(0, Math.floor(milliseconds / 60000));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function getModelAvailability(model, account, now = Date.now()) {
  if (account?.isAdmin === true) {
    return { allowed: true, badge: "ADMIN / UNLIMITED", className: "admin" };
  }
  if (account?.plan === "pro") {
    return { allowed: true, badge: "PRO", className: "pro" };
  }
  if (model.access === "pro") {
    return {
      allowed: false,
      badge: "PRO",
      className: "locked",
      message: `${model.name} is Pro-only. Upgrade to Pro for access.`,
    };
  }
  if (model.access === "venice-trial") {
    const trial = account?.veniceTrial;
    if (trial?.status === "available") {
      return {
        allowed: true,
        badge: `FREE TRIAL (${trial.days}D)`,
        className: "trial",
      };
    }
    if (trial?.status === "active") {
      const remaining = Math.max(0, Date.parse(trial.endsAt) - now);
      if (remaining > 0) {
        return {
          allowed: true,
          badge: `TRIAL · ${formatTrialTime(remaining)}`,
          className: "trial",
        };
      }
    }
    return {
      allowed: false,
      badge: "TRIAL EXPIRED",
      className: "locked",
      message: `Your ${trial?.days || 2}-day Venice trial has expired. Upgrade to Pro for continued access.`,
    };
  }
  return { allowed: true, badge: "FREE", className: "free" };
}

function ThinkingStatus({ elapsed }) {
  return (
    <div className="thinking-status" role="status" aria-live="polite">
      <span className="thinking-logo"><Logo size={24} /></span>
      <span className="thinking-label">THINKING....</span>
      <span className="thinking-time">{(elapsed / 1000).toFixed(1)}s</span>
    </div>
  );
}

function ProfileAvatar({ src, name, className = "" }) {
  const initial = String(name || "U").trim().charAt(0).toUpperCase() || "U";
  return (
    <span className={`avatar ${className}`} aria-label={`${name || "User"} avatar`}>
      {src ? <img src={src} alt="" /> : initial}
    </span>
  );
}

function historyGroup(dateValue) {
  const date = new Date(dateValue);
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.floor((startToday - startDate) / 86400000);
  if (days === 0) return "Today";
  if (days < 7) return "Previous 7 Days";
  if (days < 30) return "Previous 30 Days";
  return "Older";
}

export default function Home() {
  const router = useRouter();
  const [session, setSession] = useState(null);
  const [ready, setReady] = useState(false);
  const [bootProgress, setBootProgress] = useState(8);
  const [account, setAccount] = useState(null);
  const [chats, setChats] = useState([]);
  const [cur, setCur] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [waitingForStream, setWaitingForStream] = useState(false);
  const [thinkingElapsed, setThinkingElapsed] = useState(0);
  const [menu, setMenu] = useState(true);
  const [err, setErr] = useState("");
  const [search, setSearch] = useState("");
  const [modelKey, setModelKey] = useState(DEFAULT_MODEL_KEY);
  const [modelMenu, setModelMenu] = useState(false);
  const [trialNow, setTrialNow] = useState(0);
  const [themeMode, setThemeMode] = useState("auto");
  const [themeLoaded, setThemeLoaded] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeMessage, setUpgradeMessage] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("FastPay");
  const [transferReference, setTransferReference] = useState("");
  const [paymentNote, setPaymentNote] = useState("");
  const [receiptInfo, setReceiptInfo] = useState("");
  const [paymentError, setPaymentError] = useState("");
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const [usernameDraft, setUsernameDraft] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarPreview, setAvatarPreview] = useState("");
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarError, setAvatarError] = useState("");
  const [useWeb, setUseWeb] = useState(false);
  const [useScraper, setUseScraper] = useState(false);
  const [useDarkWeb, setUseDarkWeb] = useState(false);
  const [useScanMode, setUseScanMode] = useState(false);
  const [imgBase64, setImgBase64] = useState("");
  const [terminalOut, setTerminalOut] = useState("");
  const [renameId, setRenameId] = useState(null);
  const [renameValue, setRenameValue] = useState("");
  const fileInputRef = useRef(null);
  const avatarInputRef = useRef(null);
  const endRef = useRef(null);
  const timerRef = useRef(null);

  useEffect(() => {
    if (!settingsOpen) setUsernameDraft(account?.username || "");
  }, [account?.username, settingsOpen]);

  useEffect(() => {
    return () => {
      if (avatarPreview.startsWith("blob:")) URL.revokeObjectURL(avatarPreview);
    };
  }, [avatarPreview]);

  useEffect(() => {
    const savedMode = window.localStorage.getItem("vx-theme-mode");
    if (["auto", "safe", "unfiltered"].includes(savedMode)) setThemeMode(savedMode);
    setThemeLoaded(true);
  }, []);

  useEffect(() => {
    if (themeLoaded) window.localStorage.setItem("vx-theme-mode", themeMode);
  }, [themeLoaded, themeMode]);

  const loadAccount = useCallback(async (activeSession) => {
    if (!activeSession?.access_token) return;
    const response = await fetch("/api/account", {
      headers: { Authorization: `Bearer ${activeSession.access_token}` },
      cache: "no-store",
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to load account.");
    setAccount(data);
    setModelKey((currentKey) => {
      const currentModel = MODEL_REGISTRY.find((model) => model.key === currentKey);
      return currentModel && getModelAvailability(currentModel, data).allowed
        ? currentKey
        : DEFAULT_MODEL_KEY;
    });
  }, []);

  const loadChats = useCallback(async () => {
    const { data, error } = await supabase
      .from("chats")
      .select("id,title,created_at")
      .order("created_at", { ascending: false });
    if (error) throw error;
    setChats(data || []);
  }, []);

  useEffect(() => {
    const progressTimer = setInterval(() => {
      setBootProgress((value) => Math.min(95, value + 4));
    }, 140);
    supabase.auth.getSession().then(({ data: { session: initialSession } }) => {
      if (!initialSession) {
        router.replace("/login");
        return;
      }
      setSession(initialSession);
      setReady(true);
    }).catch((error) => {
      setErr(error.message || "Unable to restore your session.");
      router.replace("/login");
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!nextSession) {
        setSession(null);
        setReady(false);
        router.replace("/login");
      } else {
        setSession(nextSession);
        setReady(true);
      }
    });
    return () => {
      clearInterval(progressTimer);
      subscription.unsubscribe();
    };
  }, [router]);

  useEffect(() => {
    if (!ready || !session) return;
    setBootProgress(100);
    loadAccount(session).catch((error) => setErr(error.message));
    loadChats().catch((error) => setErr(error.message || "Unable to load chat history."));
  }, [ready, session, loadAccount, loadChats]);

  useEffect(() => {
    if (!ready || !session) return;
    const refreshAccount = () => loadAccount(session).catch((error) => setErr(error.message));
    window.addEventListener("focus", refreshAccount);
    return () => window.removeEventListener("focus", refreshAccount);
  }, [ready, session, loadAccount]);

  useEffect(() => {
    if (account?.veniceTrial?.status !== "active") return;
    setTrialNow(Date.now());
    const timer = setInterval(() => setTrialNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, [account?.veniceTrial?.status]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs, waitingForStream]);

  useEffect(() => () => clearInterval(timerRef.current), []);

  const fresh = () => {
    setCur(null);
    setMsgs([]);
    setErr("");
    setMenu(true);
  };

  const openChat = async (id) => {
    setErr("");
    const { data, error } = await supabase
      .from("messages")
      .select("role,content")
      .eq("chat_id", id)
      .order("created_at", { ascending: true });
    if (error) {
      setErr("Unable to load this conversation.");
      return;
    }
    setCur(id);
    setMsgs(data || []);
    setTerminalOut("");
  };

  const renameChat = async (id) => {
    const title = renameValue.trim().slice(0, 100);
    if (!title) return;
    const { error } = await supabase.from("chats").update({ title }).eq("id", id);
    if (error) {
      setErr("Unable to rename this conversation.");
      return;
    }
    setChats((previous) => previous.map((chat) => chat.id === id ? { ...chat, title } : chat));
    setRenameId(null);
  };

  const deleteChat = async (id) => {
    if (!window.confirm("Delete this conversation? This cannot be undone.")) return;
    const { error } = await supabase.from("chats").delete().eq("id", id);
    if (error) {
      setErr("Unable to delete this conversation.");
      return;
    }
    setChats((previous) => previous.filter((chat) => chat.id !== id));
    if (cur === id) fresh();
  };

  const send = async () => {
    if ((!text.trim() && !imgBase64) || busy) return;
    const { data: { session: currentSession } } = await supabase.auth.getSession();
    const activeSession = currentSession || session;
    if (!activeSession?.access_token) {
      setErr("Your session has expired. Please sign in again.");
      router.replace("/login");
      return;
    }
    const selectedModel = MODEL_REGISTRY.find((model) => model.key === modelKey) || MODEL_REGISTRY[0];
    const selectedAccess = getModelAvailability(selectedModel, account, trialNow || Date.now());
    if (!selectedAccess.allowed) {
      setUpgradeMessage(selectedAccess.message);
      setUpgradeOpen(true);
      return;
    }

    setErr("");
    const cleanText = text.trim();
    const userContent = imgBase64
      ? `${cleanText || "Analyze this image."}\n\n[Image attached]`
      : cleanText;
    const nextMessages = [...msgs, { role: "user", content: userContent }].slice(-20);
    setMsgs([...msgs, { role: "user", content: userContent }, { role: "assistant", content: "" }]);
    setText("");
    setImgBase64("");
    setBusy(true);
    setWaitingForStream(true);
    const startedAt = Date.now();
    setThinkingElapsed(0);
    timerRef.current = setInterval(() => setThinkingElapsed(Date.now() - startedAt), 100);

    let activeChatId = cur;
    try {
      if (!activeChatId) {
        const { data: createdChat, error: createError } = await supabase
          .from("chats")
          .insert({ user_id: activeSession.user.id, title: cleanText.slice(0, 64) || "Image conversation" })
          .select("id,title,created_at")
          .single();
        if (createError) throw createError;
        activeChatId = createdChat.id;
        setCur(activeChatId);
        setChats((previous) => [createdChat, ...previous]);
      }

      const { error: saveUserError } = await supabase.from("messages").insert({
        chat_id: activeChatId,
        user_id: activeSession.user.id,
        role: "user",
        content: userContent,
      });
      if (saveUserError) throw saveUserError;

      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${activeSession.access_token}`,
        },
        body: JSON.stringify({
          messages: nextMessages,
          modelKey,
          webSearch: useWeb,
          scanMode: useScanMode,
        }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        if (response.status === 401) router.replace("/login");
        if (response.status === 403 && data.code) {
          setUpgradeMessage(data.error || "Upgrade to Pro to use this model.");
          setUpgradeOpen(true);
          if (data.veniceTrial) {
            setAccount((previous) => previous ? { ...previous, veniceTrial: data.veniceTrial } : previous);
          }
          setModelKey(DEFAULT_MODEL_KEY);
        }
        throw new Error(data.error || `Request failed (${response.status}).`);
      }

      if (
        selectedModel.access === "venice-trial" &&
        account?.isAdmin !== true &&
        account?.plan !== "pro"
      ) {
        loadAccount(activeSession).catch((refreshError) => {
          console.error("Unable to refresh Venice trial status:", refreshError);
        });
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error("Response stream is unavailable.");
      const decoder = new TextDecoder();
      let buffer = "";
      let fullReply = "";
      let hasStarted = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const parsed = JSON.parse(line);
            if (parsed.type === "text" && typeof parsed.text === "string") {
              fullReply += parsed.text;
              if (!hasStarted) {
                hasStarted = true;
                setWaitingForStream(false);
                clearInterval(timerRef.current);
              }
            }
          } catch {
            fullReply += line;
          }
          setMsgs((previous) => {
            const updated = [...previous];
            if (updated.length) updated[updated.length - 1] = { role: "assistant", content: fullReply };
            return updated;
          });
        }
      }

      if (buffer.trim()) {
        try {
          const parsed = JSON.parse(buffer);
          if (parsed.type === "text" && typeof parsed.text === "string") fullReply += parsed.text;
        } catch {
          fullReply += buffer;
        }
      }
      setWaitingForStream(false);
      clearInterval(timerRef.current);
      setMsgs((previous) => {
        const updated = [...previous];
        if (updated.length) updated[updated.length - 1] = { role: "assistant", content: fullReply };
        return updated;
      });
      if (fullReply) {
        const { error: saveReplyError } = await supabase.from("messages").insert({
          chat_id: activeChatId,
          user_id: activeSession.user.id,
          role: "assistant",
          content: fullReply,
        });
        if (saveReplyError) throw saveReplyError;
      }
      loadChats().catch((error) => setErr(error.message));
    } catch (error) {
      setErr(error.message || "An error occurred while sending your message.");
      setMsgs((previous) => {
        const updated = [...previous];
        if (updated.at(-1)?.role === "assistant" && !updated.at(-1)?.content) updated.pop();
        return updated;
      });
    } finally {
      clearInterval(timerRef.current);
      setWaitingForStream(false);
      setBusy(false);
    }
  };

  const runPython = async (codeString) => {
    setTerminalOut("Running Python sandbox...");
    try {
      const { loadPyodide } = await import("pyodide");
      const pyodide = await loadPyodide();
      const result = await pyodide.runPythonAsync(codeString);
      setTerminalOut(String(result));
    } catch (error) {
      setTerminalOut(error.message);
    }
  };

  const chooseModel = (model) => {
    if (busy) return;
    const availability = getModelAvailability(model, account, trialNow || Date.now());
    if (!availability.allowed) {
      setUpgradeMessage(availability.message);
      setUpgradeOpen(true);
      setModelMenu(false);
      return;
    }
    setUpgradeMessage("");
    if (model.key !== modelKey) {
      setCur(null);
      setMsgs([]);
      setErr("");
      setTerminalOut("");
    }
    setModelKey(model.key);
    setModelMenu(false);
  };

  const submitPaymentRequest = async (event) => {
    event.preventDefault();
    setPaymentError("");
    setPaymentSubmitting(true);
    try {
      const { data: { session: activeSession } } = await supabase.auth.getSession();
      if (!activeSession?.access_token) throw new Error("Your session has expired. Please sign in again.");
      const response = await fetch("/api/payments", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${activeSession.access_token}`,
        },
        body: JSON.stringify({
          paymentMethod,
          transferReference,
          note: paymentNote,
          receiptInfo,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to submit payment request.");
      setAccount((previous) => previous ? { ...previous, paymentRequest: result.paymentRequest } : previous);
      setTransferReference("");
      setPaymentNote("");
      setReceiptInfo("");
    } catch (requestError) {
      setPaymentError(requestError.message || "Unable to submit payment request.");
    } finally {
      setPaymentSubmitting(false);
    }
  };

  const saveProfile = async (event) => {
    event.preventDefault();
    setProfileError("");
    setProfileSaving(true);
    try {
      const { data: { session: activeSession } } = await supabase.auth.getSession();
      if (!activeSession?.access_token) throw new Error("Your session has expired. Please sign in again.");
      const response = await fetch("/api/account", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${activeSession.access_token}`,
        },
        body: JSON.stringify({ username: usernameDraft }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to save profile.");
      setAccount((previous) => previous ? { ...previous, username: result.username } : previous);
      setUsernameDraft(result.username);
    } catch (requestError) {
      setProfileError(requestError.message || "Unable to save profile.");
    } finally {
      setProfileSaving(false);
    }
  };

  const chooseAvatar = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setAvatarError("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setAvatarError("Choose a JPEG, PNG, or WebP image.");
      setAvatarFile(null);
      setAvatarPreview("");
      event.target.value = "";
      return;
    }
    if (file.size < 1 || file.size > 2 * 1024 * 1024) {
      setAvatarError("Avatar image must be 2 MB or smaller.");
      setAvatarFile(null);
      setAvatarPreview("");
      event.target.value = "";
      return;
    }
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  };

  const uploadAvatar = async (event) => {
    event.preventDefault();
    if (!avatarFile) {
      setAvatarError("Choose an image before uploading.");
      return;
    }
    setAvatarError("");
    setAvatarUploading(true);
    try {
      const { data: { session: activeSession } } = await supabase.auth.getSession();
      if (!activeSession?.access_token) throw new Error("Your session has expired. Please sign in again.");
      const formData = new FormData();
      formData.append("avatar", avatarFile);
      const response = await fetch("/api/account/avatar", {
        method: "POST",
        headers: { Authorization: `Bearer ${activeSession.access_token}` },
        body: formData,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to upload avatar.");
      setAccount((previous) => previous ? { ...previous, avatar_url: result.avatar_url } : previous);
      setAvatarFile(null);
      setAvatarPreview("");
      if (avatarInputRef.current) avatarInputRef.current.value = "";
    } catch (requestError) {
      setAvatarError(requestError.message || "Unable to upload avatar.");
    } finally {
      setAvatarUploading(false);
    }
  };

  if (!ready) {
    return (
      <div className="boot">
        <div className="boot-content">
          <Logo size={82} progress={bootProgress} />
          <div className="boot-progress" role="progressbar" aria-valuenow={bootProgress} aria-valuemin={0} aria-valuemax={100}>
            <div className="boot-progress-fill" style={{ width: `${bootProgress}%` }} />
          </div>
          <span className="boot-percent">{bootProgress}%</span>
        </div>
      </div>
    );
  }

  const filteredChats = chats.filter((chat) => chat.title.toLowerCase().includes(search.toLowerCase()));
  const groupedChats = filteredChats.reduce((groups, chat) => {
    const group = historyGroup(chat.created_at);
    groups[group] = [...(groups[group] || []), chat];
    return groups;
  }, {});
  const visibleModel = MODEL_REGISTRY.find((model) => model.key === modelKey) || MODEL_REGISTRY[0];
  const visibleModelAccess = getModelAvailability(visibleModel, account, trialNow || Date.now());
  const accountEmail = account?.email || session?.user?.email || "";
  const displayName = account?.username?.trim() || accountEmail.split("@")[0] || "User";
  const activeTheme = themeMode === "auto"
    ? visibleModel.mode
    : themeMode;
  const canUpgrade = account && !account.isAdmin && account.plan !== "pro";

  return (
    <div className="app" data-theme={activeTheme}>
      {menu && <button className="side-scrim" aria-label="Close sidebar" onClick={() => setMenu(false)} />}
      <aside className={`side${menu ? "" : " off"}`}>
        <div className="side-brand">
          <Logo size={30} />
          <span>VX <b>STUDIO</b></span>
          <button className="ico side-close" onClick={() => setMenu(false)} aria-label="Close sidebar">×</button>
        </div>
        <button className="new" onClick={fresh}><span>＋</span> New Chat</button>
        <label className="chat-search">
          <span aria-hidden="true">⌕</span>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search chats" />
          <kbd>⌘ K</kbd>
        </label>
        <div className="list">
          {Object.entries(groupedChats).map(([group, items]) => (
            <section className="history-group" key={group}>
              <h2>{group}</h2>
              {items.map((chat) => (
                <div key={chat.id} className={`chat${chat.id === cur ? " on" : ""}`}>
                  {renameId === chat.id ? (
                    <input
                      autoFocus
                      className="rename-input"
                      value={renameValue}
                      maxLength={100}
                      onChange={(event) => setRenameValue(event.target.value)}
                      onBlur={() => renameChat(chat.id)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") renameChat(chat.id);
                        if (event.key === "Escape") setRenameId(null);
                      }}
                    />
                  ) : (
                    <button className="ct" onClick={() => openChat(chat.id)}>{chat.title || "New chat"}</button>
                  )}
                  <div className="chat-actions">
                    <button
                      className="x"
                      title="Rename chat"
                      aria-label={`Rename ${chat.title}`}
                      onClick={() => { setRenameId(chat.id); setRenameValue(chat.title); }}
                    >✎</button>
                    <button className="x" title="Delete chat" aria-label={`Delete ${chat.title}`} onClick={() => deleteChat(chat.id)}>×</button>
                  </div>
                </div>
              ))}
            </section>
          ))}
          {filteredChats.length === 0 && <p className="history-empty">{search ? "No matching chats" : "Your conversations will appear here."}</p>}
        </div>

        <div className="side-footer">
          {account?.isAdmin === true && (
            <button
              className="footer-link"
              onClick={() => router.push("/admin")}
              aria-label="Open Admin Panel"
            >
              ▦ <span>Admin Panel</span>
            </button>
          )}
          <a className="support-card" href="https://t.me/@CyberScorp" target="_blank" rel="noopener noreferrer">
            <span className="telegram-mark">➤</span>
            <span><b>Contact Admins / Support</b><small>Message us on Telegram</small></span>
            <span className="external-arrow">↗</span>
          </a>
          <div className="profile-row">
            <ProfileAvatar src={account?.avatar_url} name={displayName} />
            <span className="profile-details"><b>{displayName}</b><small className={`plan-badge ${(account?.plan || "free") === "pro" ? "pro" : ""}`}>{account?.plan === "pro" ? "PRO PLAN" : "FREE PLAN"}</small></span>
            <button className="profile-menu-button" title="Settings" onClick={() => setSettingsOpen(true)}>•••</button>
          </div>
          {canUpgrade && <button className="upgrade-button" onClick={() => { setPaymentError(""); setUpgradeOpen(true); }}>✦ Upgrade Plan</button>}
          <div className="footer-actions">
            <button onClick={() => setSettingsOpen(true)}>⚙ Settings</button>
            <button onClick={() => supabase.auth.signOut()}>↪ Log out</button>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="top">
          <button className="ico menu-toggle" onClick={() => setMenu(!menu)} aria-label="Toggle sidebar">☰</button>
          <div className="model-picker">
            <button className="model-current" onClick={() => setModelMenu(!modelMenu)} aria-expanded={modelMenu} disabled={busy}>
              <ModelLogo modelKey={visibleModel.key} size={22} />
              <span>{visibleModel.name}</span>
              <span className={`model-status ${visibleModelAccess.className}`}>{visibleModelAccess.badge}</span>
              <span className="model-provider">{visibleModel.provider}</span>
              <span className="model-caret">⌄</span>
            </button>
            {modelMenu && (
              <>
                <button className="popover-dismiss" onClick={() => setModelMenu(false)} aria-label="Close model menu" />
                <div className="model-menu">
                  <p>SELECT MODEL</p>
                  {MODEL_REGISTRY.map((model) => {
                    const availability = getModelAvailability(model, account, trialNow || Date.now());
                    return (
                      <button key={model.key} className={`model-option${modelKey === model.key ? " selected" : ""}`} onClick={() => chooseModel(model)} disabled={busy}>
                        <ModelLogo modelKey={model.key} size={24} />
                        <span><b>{model.name}</b><small>{model.provider} · {model.mode === "safe" ? "Safe" : "Unfiltered"}</small></span>
                        <span className={`model-status ${availability.className}`}>{!availability.allowed && "🔒 "}{availability.badge}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
          <span className="grow" />
          <div className="top-profile">
            <ProfileAvatar src={account?.avatar_url} name={displayName} className="top-avatar" />
            <span>{displayName}</span>
          </div>
          <button
            className="theme-toggle"
            onClick={() => setThemeMode(activeTheme === "safe" ? "unfiltered" : "safe")}
            title={`Switch to ${activeTheme === "safe" ? "Unfiltered" : "Safe"} theme`}
            aria-label={`Switch to ${activeTheme === "safe" ? "Unfiltered" : "Safe"} theme`}
          >
            {activeTheme === "safe" ? "Safe" : "Unfiltered"}
          </button>
          <span className="top-plan">{account?.isAdmin === true ? "ADMIN / UNLIMITED" : account?.plan === "pro" ? "PRO" : "FREE"}</span>
          <button className="gh top-logout" onClick={() => supabase.auth.signOut()}>Log out</button>
        </header>

        <div className="msgs">
          <div className="wrap">
            {msgs.length === 0 && (
              <div className="empty">
                <div className="empty-logo"><Logo size={64} /></div>
                <span className="eyebrow">YOUR PRIVATE AI WORKSPACE</span>
                <h1>What can I help with?</h1>
                <p>Ask a question, explore an idea, or start building something.</p>
              </div>
            )}
            {msgs.map((message, index) => (
              <div key={`${cur || "draft"}-${index}`} className={`m ${message.role}`}>
                {message.role === "assistant" && (
                  <div className="av"><ModelLogo modelKey={modelKey} size={20} /></div>
                )}
                <div className="body">
                  {message.role === "user" && (
                    <div className="user-message-heading">
                      <ProfileAvatar src={account?.avatar_url} name={displayName} className="message-avatar" />
                      <b>{displayName}</b>
                    </div>
                  )}
                  {message.role === "assistant" && waitingForStream && index === msgs.length - 1 && !message.content ? (
                    <ThinkingStatus elapsed={thinkingElapsed} />
                  ) : (
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        code({ inline, className, children, ...props }) {
                          const match = /language-(\w+)/.exec(className || "");
                          const codeString = String(children).replace(/\n$/, "");
                          return !inline && match && match[1] === "python" ? (
                            <div>
                              <pre><code>{codeString}</code></pre>
                              <button className="run-button" onClick={() => runPython(codeString)}>▶ RUN IN SANDBOX</button>
                              {terminalOut && <div className="terminal-output">{terminalOut}</div>}
                            </div>
                          ) : <code className={className} {...props}>{children}</code>;
                        },
                      }}
                    >{message.content || " "}</ReactMarkdown>
                  )}
                </div>
              </div>
            ))}
            <div ref={endRef} />
          </div>
        </div>

        <div className="bar">
          {err && <div className="err" role="alert">{err}</div>}
          <div className="composer-wrap">
            <div className="composer-tools">
              <button className={`tool-button${useWeb ? " active" : ""}`} onClick={() => setUseWeb(!useWeb)} title="Web Search">◎ <span>Search</span></button>
              <button className={`tool-button${useScraper ? " active" : ""}`} onClick={() => setUseScraper(!useScraper)} title="Scrape Website">⛓ <span>Scrape</span></button>
              <button className={`tool-button${useDarkWeb ? " active" : ""}`} onClick={() => setUseDarkWeb(!useDarkWeb)} title="Search Dark Web">◉ <span>Dark web</span></button>
              <button className={`tool-button${useScanMode ? " active" : ""}`} onClick={() => setUseScanMode(!useScanMode)} title="Defensive Security Mode">⌾ <span>Security</span></button>
            </div>
            <div className="box">
              <input
                type="file"
                accept="image/*"
                hidden
                ref={fileInputRef}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  if (file.size > 5 * 1024 * 1024) {
                    setErr("Image must be smaller than 5 MB.");
                    return;
                  }
                  const reader = new FileReader();
                  reader.onloadend = () => setImgBase64(String(reader.result || "").split(",")[1] || "");
                  reader.readAsDataURL(file);
                }}
              />
              <button className="attach-button" onClick={() => fileInputRef.current?.click()} title="Attach image">＋</button>
              <textarea
                rows={1}
                maxLength={16000}
                placeholder={imgBase64 ? "Add a message about this image..." : "Message VX..."}
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    send();
                  }
                }}
              />
              <button className="send" onClick={send} disabled={busy || (!text.trim() && !imgBase64)} aria-label="Send message">
                {busy ? "…" : "↑"}
              </button>
            </div>
            <p className="composer-note">AI can make mistakes. Review important information.</p>
          </div>
        </div>
      </main>

      {upgradeOpen && account?.isAdmin !== true && account?.plan !== "pro" && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setUpgradeOpen(false)}>
          <section className="modal-card upgrade-card" role="dialog" aria-modal="true" aria-labelledby="upgrade-title">
            <button className="modal-close" onClick={() => setUpgradeOpen(false)} aria-label="Close">×</button>
            <span className="modal-icon">✦</span>
            <p className="eyebrow">VX PRO</p>
            <h2 id="upgrade-title">Unlock every model</h2>
            <p>Choose your local payment method and submit the transfer reference for admin review.</p>
            {upgradeMessage && <p className="upgrade-notice" role="status">{upgradeMessage}</p>}
            {account?.paymentRequest && (
              <div className={`payment-status ${account.paymentRequest.status}`}>
                <b>Latest request: {account.paymentRequest.status}</b>
                <span>{account.paymentRequest.payment_method} · Reference {account.paymentRequest.transfer_reference}</span>
                {account.paymentRequest.decision_note && <span>{account.paymentRequest.decision_note}</span>}
              </div>
            )}
            {account?.paymentRequest?.status !== "pending" && (
              <form className="payment-form" onSubmit={submitPaymentRequest}>
                <label className="payment-field">
                  <span>Payment method</span>
                  <select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}>
                    <option>FastPay</option>
                    <option>FIB</option>
                    <option>SuperQi</option>
                  </select>
                </label>
                <label className="payment-field">
                  <span>Transfer / reference details</span>
                  <input
                    value={transferReference}
                    onChange={(event) => setTransferReference(event.target.value)}
                    maxLength={120}
                    required
                    placeholder="Transaction ID or sender details"
                  />
                </label>
                <label className="payment-field">
                  <span>Note (optional)</span>
                  <textarea value={paymentNote} onChange={(event) => setPaymentNote(event.target.value)} maxLength={500} rows={2} />
                </label>
                <label className="payment-field">
                  <span>Receipt info (optional)</span>
                  <input
                    value={receiptInfo}
                    onChange={(event) => setReceiptInfo(event.target.value)}
                    maxLength={500}
                    placeholder="Receipt URL or identifying details"
                  />
                </label>
                {paymentError && <div className="admin-error" role="alert">{paymentError}</div>}
                <button className="modal-primary" type="submit" disabled={paymentSubmitting}>
                  {paymentSubmitting ? "Submitting…" : "Submit payment request"}
                </button>
              </form>
            )}
            <button className="modal-secondary" onClick={() => setUpgradeOpen(false)}>Maybe later</button>
          </section>
        </div>
      )}

      {settingsOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setSettingsOpen(false)}>
          <section className="modal-card settings-card profile-settings-card" role="dialog" aria-modal="true" aria-labelledby="settings-title">
            <button className="modal-close" onClick={() => setSettingsOpen(false)} aria-label="Close">×</button>
            <p className="eyebrow">ACCOUNT</p>
            <h2 id="settings-title">Settings</h2>
            <h3 className="settings-section-title">Profile</h3>
            <div className="avatar-editor">
              <ProfileAvatar
                src={avatarPreview || account?.avatar_url}
                name={displayName}
                className="settings-avatar"
              />
              <div>
                <b>{displayName}</b>
                <small>JPEG, PNG, or WebP · up to 2 MB</small>
              </div>
            </div>
            <form className="profile-form" onSubmit={saveProfile}>
              <label className="profile-field">
                <span>Username</span>
                <input
                  value={usernameDraft}
                  onChange={(event) => setUsernameDraft(event.target.value)}
                  minLength={2}
                  maxLength={30}
                  required
                  autoComplete="nickname"
                />
              </label>
              <label className="profile-field">
                <span>Email</span>
                <input value={accountEmail} readOnly aria-readonly="true" />
              </label>
              {profileError && <div className="admin-error" role="alert">{profileError}</div>}
              <button className="modal-primary" type="submit" disabled={profileSaving}>
                {profileSaving ? "Saving…" : "Save username"}
              </button>
            </form>
            <form className="avatar-upload-form" onSubmit={uploadAvatar}>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                hidden
                onChange={chooseAvatar}
              />
              <button className="avatar-choose-button" type="button" onClick={() => avatarInputRef.current?.click()}>
                Choose image
              </button>
              <button className="modal-primary avatar-upload-button" type="submit" disabled={!avatarFile || avatarUploading}>
                {avatarUploading ? "Uploading…" : "Upload avatar"}
              </button>
              {avatarError && <div className="admin-error" role="alert">{avatarError}</div>}
            </form>
            <div className="settings-line"><span>Current plan</span><b>{account?.plan === "pro" ? "Pro" : "Free"}</b></div>
            <label className="settings-theme">
              <span>Theme preference</span>
              <select value={themeMode} onChange={(event) => setThemeMode(event.target.value)}>
                <option value="auto">Match selected model</option>
                <option value="safe">Safe</option>
                <option value="unfiltered">Unfiltered</option>
              </select>
            </label>
            {account?.paymentRequest && (
              <div className={`payment-status ${account.paymentRequest.status}`}>
                <b>Payment request: {account.paymentRequest.status}</b>
                <span>{account.paymentRequest.payment_method} · {account.paymentRequest.transfer_reference}</span>
              </div>
            )}
            {canUpgrade && <button className="modal-primary" onClick={() => { setSettingsOpen(false); setPaymentError(""); setUpgradeOpen(true); }}>Upgrade plan</button>}
            <button className="modal-secondary" onClick={() => supabase.auth.signOut()}>Log out</button>
          </section>
        </div>
      )}
    </div>
  );
}
