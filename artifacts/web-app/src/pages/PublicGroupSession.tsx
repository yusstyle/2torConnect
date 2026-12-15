import { useEffect, useState } from "react";
import { Calendar, Clock, Loader2, Users, Video } from "lucide-react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const API = `${BASE}/api`;

interface PublicGroupSession {
  id: number;
  subject: string;
  scheduledAt: string;
  durationMinutes: number;
  maxStudents: number;
  notes?: string | null;
  amount?: string | null;
  tutorName: string;
  joinedCount: number;
  guestName?: string;
  roomId?: string;
}

interface PublicGroupSessionProps {
  params: { id: string };
}

export default function PublicGroupSessionPage({ params }: PublicGroupSessionProps) {
  const [session, setSession] = useState<PublicGroupSession | null>(null);
  const [name, setName] = useState("");
  const [accessToken, setAccessToken] = useState(
    () => new URLSearchParams(window.location.search).get("access")
  );
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const url = accessToken
      ? `${API}/groups/${params.id}/guest-access/${encodeURIComponent(accessToken)}`
      : `${API}/groups/${params.id}/public`;

    fetch(url)
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not open this group session");
        return data as PublicGroupSession;
      })
      .then((data) => {
        if (!active) return;
        setSession(data);
        setName(data.guestName ?? "");
        setError("");
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : "Could not open this group session");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [accessToken, params.id]);

  const joinAsGuest = async (event: React.FormEvent) => {
    event.preventDefault();
    setJoining(true);
    setError("");

    try {
      const response = await fetch(`${API}/groups/${params.id}/guest-join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: name }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not join this group session");

      const token = String(data.accessToken);
      window.history.replaceState(null, "", `/group-session/${params.id}?access=${encodeURIComponent(token)}`);
      setLoading(true);
      setAccessToken(token);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not join this group session");
    } finally {
      setJoining(false);
    }
  };

  if (loading) {
    return (
      <main className="min-h-screen bg-background text-white flex items-center justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-accent" />
      </main>
    );
  }

  if (session?.roomId) {
    const roomUrl = `https://meet.jit.si/${session.roomId}#config.prejoinPageEnabled=false&userInfo.displayName=${encodeURIComponent(name)}`;
    return (
      <main className="min-h-screen bg-background text-white flex flex-col">
        <header className="flex items-center justify-between gap-4 px-4 py-3 border-b border-white/10">
          <div className="min-w-0">
            <h1 className="font-bold truncate">{session.subject}</h1>
            <p className="text-xs text-muted-foreground">You joined as {name}</p>
          </div>
          <Video className="w-5 h-5 text-accent shrink-0" />
        </header>
        <iframe
          title={`Group session: ${session.subject}`}
          src={roomUrl}
          allow="camera; microphone; fullscreen; speaker; display-capture; autoplay"
          className="flex-1 w-full min-h-[70vh] border-0"
        />
      </main>
    );
  }

  if (!session) {
    return (
      <main className="min-h-screen bg-background text-white flex items-center justify-center p-4">
        <div className="glass-panel w-full max-w-md rounded-2xl p-6 text-center">
          <h1 className="text-xl font-bold mb-2">Group session unavailable</h1>
          <p className="text-sm text-muted-foreground">{error || "This link may be invalid or the session may have ended."}</p>
          {error.includes("account") && (
            <a href="/login" className="inline-flex mt-5 px-5 py-2.5 rounded-xl bg-primary text-white font-semibold">
              Sign in
            </a>
          )}
        </div>
      </main>
    );
  }

  const spotsLeft = Math.max(0, session.maxStudents - session.joinedCount);

  return (
    <main className="min-h-screen bg-background text-white flex items-center justify-center p-4">
      <section className="glass-panel w-full max-w-lg rounded-2xl p-6 sm:p-8">
        <div className="w-12 h-12 rounded-xl bg-accent/10 flex items-center justify-center mb-5">
          <Video className="w-6 h-6 text-accent" />
        </div>
        <p className="text-xs uppercase tracking-wider text-accent font-bold mb-2">Free group session</p>
        <h1 className="text-2xl font-bold mb-2">{session.subject}</h1>
        <p className="text-sm text-muted-foreground mb-5">Hosted by {session.tutorName}</p>

        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground mb-5">
          <span className="flex items-center gap-2">
            <Calendar className="w-4 h-4" />
            {new Date(session.scheduledAt).toLocaleString()}
          </span>
          <span className="flex items-center gap-2">
            <Clock className="w-4 h-4" />
            {session.durationMinutes} minutes
          </span>
          <span className="flex items-center gap-2">
            <Users className="w-4 h-4" />
            {spotsLeft} {spotsLeft === 1 ? "seat" : "seats"} left
          </span>
        </div>

        {session.notes && <p className="text-sm text-white/70 border-t border-white/10 pt-4 mb-5">{session.notes}</p>}

        {error && <p role="alert" className="text-sm text-red-400 mb-4">{error}</p>}

        {spotsLeft > 0 ? (
          <form onSubmit={joinAsGuest} className="space-y-3">
            <label htmlFor="guest-name" className="block text-sm font-medium">Your name</label>
            <input
              id="guest-name"
              required
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Enter your name"
              className="w-full rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-white placeholder:text-muted-foreground focus:outline-none focus:border-accent"
            />
            <button
              type="submit"
              disabled={joining || !name.trim()}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-primary to-accent px-5 py-3 font-bold text-white disabled:opacity-50"
            >
              {joining && <Loader2 className="w-4 h-4 animate-spin" />}
              Join session
            </button>
          </form>
        ) : (
          <p className="rounded-xl bg-red-500/10 p-4 text-sm text-red-300">This group is full.</p>
        )}

        <p className="text-xs text-muted-foreground mt-5 text-center">
          No account is needed to join this free session.
        </p>
      </section>
    </main>
  );
}
