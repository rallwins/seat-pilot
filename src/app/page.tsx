"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type Stats = { available: number; held: number; sold: number; total: number; demoMode: boolean };
type Hold = { seatId: number; expiresAt: number | null };

function makeUserId() {
  return `guest-${Math.random().toString(36).slice(2, 10)}`;
}

export default function Home() {
  const [userId, setUserId] = useState(makeUserId);
  const [hold, setHold] = useState<Hold | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [now, setNow] = useState(Date.now());
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const demoMode = stats?.demoMode ?? false;

  const refreshStats = useCallback(async () => {
    try {
      const response = await fetch("/api/stats", { cache: "no-store" });
      if (response.ok) setStats(await response.json());
    } catch {
      setMessage("Could not reach the seat service. Try again.");
    }
  }, []);

  useEffect(() => {
    void refreshStats();
    const statsTimer = window.setInterval(refreshStats, 2000);
    const clockTimer = window.setInterval(() => setNow(Date.now()), 250);
    return () => {
      window.clearInterval(statsTimer);
      window.clearInterval(clockTimer);
    };
  }, [refreshStats]);

  const countdown = useMemo(() => {
    if (!hold?.expiresAt) return null;
    return Math.max(0, Math.ceil((hold.expiresAt - now) / 1000));
  }, [hold, now]);

  async function post(path: string, payload: object) {
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.reason ?? "Request failed");
    return result;
  }

  async function takeHold() {
    setBusy(true);
    setMessage("");
    try {
      const result = await post("/api/hold", { userId });
      setHold({ seatId: result.seatId, expiresAt: result.expiresAt });
      setMessage(result.expiresAt ? `Seat ${result.seatId} is yours for five minutes.` : `Seat ${result.seatId} is already confirmed.`);
      await refreshStats();
    } catch (error) {
      setMessage(error instanceof Error && error.message === "SOLD_OUT" ? "Sorry, all seats are taken." : "Could not hold a seat. Check your user ID and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!hold) return;
    setBusy(true);
    setMessage("");
    try {
      await post("/api/confirm", { userId, seatId: hold.seatId });
      setHold({ ...hold, expiresAt: null });
      setMessage(`Seat ${hold.seatId} confirmed. See you there!`);
      await refreshStats();
    } catch {
      setMessage("That hold expired or does not belong to this user. You can try holding again.");
      setHold(null);
      await refreshStats();
    } finally {
      setBusy(false);
    }
  }

  const holdExpired = countdown === 0;

  return (
    <main className="page-shell">
      <section className="booking-card">
        {demoMode && <p className="demo-banner">Demo mode: seat state is per instance and may reset.</p>}
        <p className="eyebrow">ONE NIGHT · 500 SEATS</p>
        <h1>Make it yours.</h1>
        <p className="intro">Hold one seat for five minutes. Confirm it before time runs out.</p>

        <label htmlFor="user-id">Your user ID</label>
        <div className="user-row">
          <input id="user-id" value={userId} maxLength={64} onChange={(event) => setUserId(event.target.value)} />
          <button className="secondary-button" type="button" onClick={() => setUserId(makeUserId())}>New ID</button>
        </div>

        <div className="action-row">
          <button className="primary-button" type="button" disabled={busy || userId.trim().length === 0} onClick={takeHold}>
            {busy ? "One moment…" : "Hold a seat"}
          </button>
          {hold && hold.expiresAt && !holdExpired && (
            <button className="confirm-button" type="button" disabled={busy} onClick={confirm}>Confirm seat</button>
          )}
        </div>

        {hold && <div className="hold-status" role="status">
          <strong>Seat {hold.seatId}</strong>
          {hold.expiresAt === null ? <span>Confirmed</span> : holdExpired ? <span>Hold expired</span> : <span>Time left {Math.floor((countdown ?? 0) / 60)}:{String((countdown ?? 0) % 60).padStart(2, "0")}</span>}
        </div>}
        {message && <p className="message" role="status">{message}</p>}

        <div className="stats" aria-live="polite">
          <div><strong>{stats?.available ?? "—"}</strong><span>Available</span></div>
          <div><strong>{stats?.held ?? "—"}</strong><span>On hold</span></div>
          <div><strong>{stats?.sold ?? "—"}</strong><span>Confirmed</span></div>
        </div>
        <p className="stats-caption">Live availability · refreshes every 2 seconds</p>
      </section>
      <footer>One seat per person. A hold expires automatically after five minutes.</footer>
    </main>
  );
}
