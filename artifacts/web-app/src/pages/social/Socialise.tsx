import { useState, useRef, useEffect, useCallback } from "react";
import { useLocation } from "wouter";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { useAuthStore } from "@/lib/auth";
import { useToast } from "@/hooks/use-toast";
import { motion, AnimatePresence } from "framer-motion";
import {
  Heart, MessageCircle, MessageSquare, Share2, Image, Video, Loader2,
  Send, X, Feather, Film, Radio, MoreHorizontal, Trash2, UserPlus, UserCheck, Users,
  Search, Sparkles, AtSign, Flag,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { VerifiedBadge } from "@/components/VerifiedBadge";

type PostType = "tweet" | "post" | "reel" | "video";
type FeedMode = "foryou" | "following";

interface Post {
  id: number; userId: number; content: string | null; mediaUrl: string | null;
  mediaType: string | null; type: PostType; likeCount: number; commentCount: number;
  createdAt: string; authorName: string; authorUsername: string | null;
  authorRole: string; authorAvatarUrl?: string | null; authorIsVerified?: boolean;
  liked: boolean; isFollowing: boolean; authorFollowerCount: number;
}

interface Comment {
  id: number; content: string; createdAt: string; authorName: string; authorUsername: string | null;
}

interface SearchUser {
  id: number; name: string; username: string | null; role: string;
  avatarUrl: string | null; isFollowing: boolean; followerCount: number;
}

const POST_TYPES: { type: PostType; label: string; icon: React.ElementType; color: string }[] = [
  { type: "tweet", label: "Tweet", icon: Feather, color: "text-accent" },
  { type: "post", label: "Post", icon: Image, color: "text-primary" },
  { type: "reel", label: "Reel", icon: Film, color: "text-pink-400" },
  { type: "video", label: "Video", icon: Video, color: "text-green-400" },
];

const ROLE_COLORS: Record<string, string> = {
  student: "bg-accent/20 text-accent",
  tutor: "bg-primary/20 text-primary",
  investor: "bg-yellow-500/20 text-yellow-400",
  admin: "bg-red-500/20 text-red-400",
};

const ROLE_GRAD: Record<string, string> = {
  student: "from-accent to-primary",
  tutor: "from-primary to-purple-500",
  investor: "from-yellow-500 to-orange-400",
  admin: "from-red-500 to-pink-500",
};

function Avatar({ name, avatarUrl, role, size = "md" }: { name: string; avatarUrl?: string | null; role: string; size?: "sm" | "md" }) {
  const sz = size === "sm" ? "w-8 h-8 text-xs" : "w-10 h-10 text-sm";
  return (
    <div className={`${sz} rounded-full bg-gradient-to-tr ${ROLE_GRAD[role] ?? "from-primary to-accent"} flex items-center justify-center text-white font-bold shrink-0 overflow-hidden`}>
      {avatarUrl
        ? <img src={avatarUrl} alt={name} className="w-full h-full object-cover" />
        : <span>{name.charAt(0).toUpperCase()}</span>}
    </div>
  );
}

function PostCard({ post, currentUserId, onLike, onDelete, onReport, onComment, onFollow, onMessage }: {
  post: Post; currentUserId: number;
  onLike: (id: number) => void;
  onDelete: (id: number) => void;
  onReport: (id: number) => void;
  onComment: (id: number) => void;
  onFollow: (userId: number) => void;
  onMessage: (userId: number, name: string) => void;
}) {
  const [showMenu, setShowMenu] = useState(false);
  const isOwn = post.userId === currentUserId;

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
      className="glass-panel rounded-2xl p-4 sm:p-5 hover:border-white/20 transition-all">
      <div className="flex items-start gap-3 mb-3">
        <Avatar name={post.authorName} avatarUrl={post.authorAvatarUrl} role={post.authorRole} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-white font-bold text-sm">{post.authorName}</span>
            {post.authorIsVerified && <VerifiedBadge />}
            {post.authorUsername && (
              <span className="text-muted-foreground text-xs">@{post.authorUsername}</span>
            )}
            <span className={`text-xs px-1.5 py-0.5 rounded-full font-medium ${ROLE_COLORS[post.authorRole] ?? "bg-white/10 text-white/60"}`}>{post.authorRole}</span>
            {post.type !== "tweet" && (
              <span className="text-xs px-1.5 py-0.5 rounded-full bg-white/10 text-white/60 font-medium capitalize">{post.type}</span>
            )}
          </div>
          <div className="flex items-center gap-2 mt-0.5">
            <span className="text-muted-foreground text-xs">{formatDistanceToNow(new Date(post.createdAt), { addSuffix: true })}</span>
            <span className="text-muted-foreground text-xs">·</span>
            <span className="text-xs text-muted-foreground">{post.authorFollowerCount} {post.authorFollowerCount === 1 ? "follower" : "followers"}</span>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {!isOwn && (
            <button
              onClick={() => onFollow(post.userId)}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all border ${
                post.isFollowing
                  ? "border-white/20 bg-white/5 text-white/70 hover:border-red-400/50 hover:text-red-400 hover:bg-red-400/10"
                  : "border-accent/50 bg-accent/10 text-accent hover:bg-accent/20"
              }`}
            >
              {post.isFollowing
                ? <><UserCheck className="w-3 h-3" /> <span className="hidden sm:inline">Following</span></>
                : <><UserPlus className="w-3 h-3" /> <span className="hidden sm:inline">Follow</span></>}
            </button>
          )}
          {isOwn && (
            <div className="relative">
              <button onClick={() => setShowMenu(s => !s)} className="p-1 rounded-lg hover:bg-white/10 text-muted-foreground hover:text-white transition-all">
                <MoreHorizontal className="w-4 h-4" />
              </button>
              {showMenu && (
                <div className="absolute right-0 top-7 z-20 glass-panel rounded-xl p-1 min-w-[120px] shadow-xl border border-white/10">
                  <button onClick={() => { onDelete(post.id); setShowMenu(false); }}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg text-red-400 hover:bg-red-500/10 w-full text-sm font-medium transition-colors">
                    <Trash2 className="w-4 h-4" /> Delete
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {post.content && <p className="text-white/90 text-sm leading-relaxed mb-3 whitespace-pre-wrap">{post.content}</p>}

      {post.mediaUrl && (
        <div className="rounded-xl overflow-hidden mb-3 bg-black/40">
          {post.mediaType?.startsWith("video") || post.type === "reel" || post.type === "video"
            ? <video src={post.mediaUrl} controls className="w-full max-h-80 object-contain" />
            : <img src={post.mediaUrl} alt="Post media" className="w-full max-h-80 object-cover" />}
        </div>
      )}

      <div className="flex items-center gap-5 pt-2 border-t border-white/5">
        <button onClick={() => onLike(post.id)}
          className={`flex items-center gap-1.5 text-sm font-medium transition-all hover:scale-105 ${post.liked ? "text-red-400" : "text-muted-foreground hover:text-red-400"}`}>
          <Heart className={`w-4 h-4 ${post.liked ? "fill-current" : ""}`} />
          <span>{post.likeCount}</span>
        </button>
        <button onClick={() => onComment(post.id)} className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-accent transition-all">
          <MessageCircle className="w-4 h-4" />
          <span>{post.commentCount}</span>
        </button>
        {!isOwn && (
          <button onClick={() => onMessage(post.userId, post.authorName)} title="Message" className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-accent transition-all">
            <MessageSquare className="w-4 h-4" />
          </button>
        )}
        {!isOwn && (
          <button onClick={() => onReport(post.id)} title="Report post" className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-red-400 transition-all">
            <Flag className="w-4 h-4" />
          </button>
        )}
        <button className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-primary transition-all ml-auto">
          <Share2 className="w-4 h-4" />
        </button>
      </div>
    </motion.div>
  );
}

function CommentDrawer({ postId, onClose }: { postId: number; onClose: () => void }) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";
  const token = useAuthStore.getState().token;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  useEffect(() => {
    fetch(`${BASE}/api/social/posts/${postId}/comments`, { headers })
      .then(r => r.json()).then(d => setComments(d.comments ?? [])).finally(() => setLoading(false));
  }, [postId]);

  const submit = async () => {
    if (!text.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch(`${BASE}/api/social/posts/${postId}/comments`, { method: "POST", headers, body: JSON.stringify({ content: text }) });
      const c = await res.json();
      setComments(prev => [c, ...prev]);
      setText("");
    } finally { setSubmitting(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-2 sm:p-4 bg-background/80 backdrop-blur-sm" onClick={onClose}>
      <motion.div initial={{ y: 50, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 50, opacity: 0 }}
        className="glass-panel w-full max-w-lg rounded-t-3xl sm:rounded-3xl p-4 sm:p-5 max-h-[85dvh] flex flex-col pb-safe" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-white font-bold text-lg">Comments</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10 text-muted-foreground"><X className="w-4 h-4" /></button>
        </div>
        <div className="flex gap-2 mb-4">
          <input value={text} onChange={e => setText(e.target.value)}
            onKeyDown={e => e.key === "Enter" && !e.shiftKey && submit()}
            className="flex-1 bg-black/40 border border-white/10 rounded-xl py-2.5 px-4 text-white placeholder:text-white/30 focus:outline-none focus:border-accent text-sm"
            placeholder="Write a comment..." />
          <button onClick={submit} disabled={submitting || !text.trim()}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-primary to-accent text-white font-bold text-sm disabled:opacity-50 hover:opacity-90 transition-all">
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </div>
        <div className="overflow-y-auto space-y-3 flex-1">
          {loading ? <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-accent" /></div>
            : comments.length === 0
              ? <p className="text-muted-foreground text-center py-6 text-sm">No comments yet. Be the first!</p>
              : comments.map(c => (
                <div key={c.id} className="flex gap-3">
                  <div className="w-8 h-8 rounded-full bg-primary/20 text-primary flex items-center justify-center text-xs font-bold shrink-0">
                    {c.authorName.charAt(0)}
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-white font-semibold text-xs">{c.authorName}</span>
                      {c.authorUsername && <span className="text-muted-foreground text-xs">@{c.authorUsername}</span>}
                      <span className="text-muted-foreground text-xs">{formatDistanceToNow(new Date(c.createdAt), { addSuffix: true })}</span>
                    </div>
                    <p className="text-white/80 text-sm mt-0.5">{c.content}</p>
                  </div>
                </div>
              ))}
        </div>
      </motion.div>
    </div>
  );
}

function PeopleSearch({ BASE, token, onFollow }: {
  BASE: string; token: string | null;
  onFollow: (userId: number, isFollowing: boolean, followerCount: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchUser[]>([]);
  const [loading, setLoading] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const headers = { Authorization: `Bearer ${token}` };

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!query.trim() || query.trim().length < 2) { setResults([]); return; }
    debounceRef.current = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`${BASE}/api/social/search/users?q=${encodeURIComponent(query)}`, { headers });
        const data = await res.json();
        setResults(data.users ?? []);
      } finally { setLoading(false); }
    }, 350);
  }, [query]);

  const handleFollow = async (userId: number) => {
    const res = await fetch(`${BASE}/api/social/follow/${userId}`, { method: "POST", headers });
    const data = await res.json();
    setResults(prev => prev.map(u => u.id === userId ? { ...u, isFollowing: data.following, followerCount: data.followerCount } : u));
    onFollow(userId, data.following, data.followerCount);
  };

  return (
    <div className="glass-panel rounded-2xl p-4 border border-white/10">
      <div className="flex items-center gap-2 mb-3">
        <Search className="w-4 h-4 text-accent shrink-0" />
        <h3 className="text-white font-bold text-sm">Find People</h3>
      </div>
      <div className="relative">
        <AtSign className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search by name or @username…"
          className="w-full pl-9 pr-4 py-2.5 bg-black/40 border border-white/10 rounded-xl text-white placeholder:text-white/30 focus:outline-none focus:border-accent text-sm transition-all"
        />
        {loading && <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground animate-spin" />}
      </div>

      <AnimatePresence>
        {results.length > 0 && (
          <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="mt-3 space-y-2">
            {results.map(u => (
              <div key={u.id} className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-white/5 transition-all">
                <Avatar name={u.name} avatarUrl={u.avatarUrl} role={u.role} size="sm" />
                <div className="flex-1 min-w-0">
                  <p className="text-white font-semibold text-sm truncate">{u.name}</p>
                  <p className="text-muted-foreground text-xs truncate">
                    {u.username ? `@${u.username}` : <span className="italic">no username set</span>}
                    {" · "}
                    <span className={`capitalize ${ROLE_COLORS[u.role]?.split(" ")[1] ?? "text-muted-foreground"}`}>{u.role}</span>
                    {" · "}{u.followerCount} followers
                  </p>
                </div>
                <button
                  onClick={() => handleFollow(u.id)}
                  className={`shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all border ${
                    u.isFollowing
                      ? "border-white/20 bg-white/5 text-white/70 hover:border-red-400/50 hover:text-red-400"
                      : "border-accent/40 bg-accent/10 text-accent hover:bg-accent/20"
                  }`}
                >
                  {u.isFollowing ? <><UserCheck className="w-3 h-3" /> Following</> : <><UserPlus className="w-3 h-3" /> Follow</>}
                </button>
              </div>
            ))}
          </motion.div>
        )}
        {!loading && query.trim().length >= 2 && results.length === 0 && (
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-muted-foreground text-xs text-center mt-3 py-2">
            No users found for "{query}"
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function SocialisePage() {
  const { user } = useAuthStore();
  const { toast } = useToast();
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [content, setContent] = useState("");
  const [postType, setPostType] = useState<PostType>("tweet");
  const [feedMode, setFeedMode] = useState<FeedMode>("foryou");
  const [activeFilter, setActiveFilter] = useState<PostType | "all">("all");
  const [commentPostId, setCommentPostId] = useState<number | null>(null);
  const [showSearch, setShowSearch] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaPreview, setMediaPreview] = useState<string | null>(null);
  const [myStats, setMyStats] = useState({ followers: 0, following: 0 });

  const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";
  const token = useAuthStore.getState().token;
  const headers = { Authorization: `Bearer ${token}` };

  const fetchFeed = useCallback(async (mode: FeedMode, type?: string) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: "30" });
      if (mode === "following") params.set("mode", "following");
      if (type && type !== "all") params.set("type", type);
      const res = await fetch(`${BASE}/api/social/feed?${params}`, { headers });
      const data = await res.json();
      setPosts(data.posts ?? []);
    } finally { setLoading(false); }
  }, []);

  const fetchMyStats = useCallback(async () => {
    if (!user?.id) return;
    try {
      const res = await fetch(`${BASE}/api/social/users/${user.id}/stats`, { headers });
      const data = await res.json();
      setMyStats({ followers: data.followers ?? 0, following: data.following ?? 0 });
    } catch {}
  }, [user?.id]);

  useEffect(() => { fetchFeed(feedMode, activeFilter === "all" ? undefined : activeFilter); }, [feedMode, activeFilter]);
  useEffect(() => { fetchMyStats(); }, [fetchMyStats]);

  const handleMediaChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMediaFile(file);
    const reader = new FileReader();
    reader.onload = ev => setMediaPreview(ev.target?.result as string);
    reader.readAsDataURL(file);
    if (file.type.startsWith("video")) setPostType("video");
    else if (postType === "tweet") setPostType("post");
  };

  const handlePost = async () => {
    if (!content.trim() && !mediaFile) { toast({ variant: "destructive", title: "Write something first!" }); return; }
    if (mediaFile && mediaFile.size > 100 * 1024 * 1024) {
      toast({ variant: "destructive", title: "File too large", description: "Max size is 100MB." });
      return;
    }
    setCreating(true);
    try {
      let mediaUrl: string | null = null;
      let mediaType: string | null = null;

      if (mediaFile) {
        // Videos (and anything else) go straight to Cloudinary from the browser.
        // Vercel serverless functions hard-cap request bodies at 4.5MB, so routing
        // large files through our own API route silently fails once a video
        // crosses that line -- this bypasses our server entirely for the upload.
        const sigRes = await fetch(`${BASE}/api/social/upload-signature`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!sigRes.ok) throw new Error("Could not prepare upload");
        const sig = await sigRes.json();

        const fd = new FormData();
        fd.append("file", mediaFile);
        fd.append("api_key", sig.apiKey);
        fd.append("timestamp", String(sig.timestamp));
        fd.append("signature", sig.signature);
        fd.append("folder", sig.folder);

        const resourceType = mediaFile.type.startsWith("video") ? "video" : "image";
        const cloudRes = await fetch(
          `https://api.cloudinary.com/v1_1/${sig.cloudName}/${resourceType}/upload`,
          { method: "POST", body: fd }
        );
        const cloudData = await cloudRes.json();
        if (!cloudRes.ok || !cloudData.secure_url) {
          throw new Error(cloudData.error?.message || "Media upload failed");
        }
        mediaUrl = cloudData.secure_url;
        mediaType = mediaFile.type;
      }

      const res = await fetch(`${BASE}/api/social/posts`, {
        method: "POST", headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ content: content.trim() || null, mediaUrl, mediaType, type: postType }),
      });
      const newPost = await res.json();
      if (!res.ok) throw new Error(newPost.error);
      setPosts(prev => [newPost, ...prev]);
      setContent(""); setMediaFile(null); setMediaPreview(null);
      toast({ title: "Posted!" });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Failed to post", description: err.message });
    } finally { setCreating(false); }
  };

  const handleLike = async (postId: number) => {
    const res = await fetch(`${BASE}/api/social/posts/${postId}/like`, { method: "POST", headers });
    const data = await res.json();
    setPosts(prev => prev.map(p => p.id === postId ? { ...p, liked: data.liked, likeCount: data.liked ? p.likeCount + 1 : p.likeCount - 1 } : p));
  };

  const handleDelete = async (postId: number) => {
    await fetch(`${BASE}/api/social/posts/${postId}`, { method: "DELETE", headers });
    setPosts(prev => prev.filter(p => p.id !== postId));
    toast({ title: "Post deleted" });
  };

  const handleReport = async (postId: number) => {
    try {
      const res = await fetch(`${BASE}/api/social/posts/${postId}/report`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Inappropriate content" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not report post");
      toast({ title: "Post reported", description: "An admin has been notified for review." });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Could not report post", description: err.message });
    }
  };

  const handleFollow = async (userId: number) => {
    const res = await fetch(`${BASE}/api/social/follow/${userId}`, { method: "POST", headers });
    const data = await res.json();
    setPosts(prev => prev.map(p =>
      p.userId === userId
        ? { ...p, isFollowing: data.following, authorFollowerCount: data.followerCount }
        : p
    ));
    if (data.following) {
      setMyStats(s => ({ ...s, following: s.following + 1 }));
      toast({ title: `You're now following this person` });
    } else {
      setMyStats(s => ({ ...s, following: Math.max(0, s.following - 1) }));
    }
  };

  const [, setLocation] = useLocation();
  const handleMessage = (userId: number, name: string) => {
    setLocation(`/messages?with=${userId}&name=${encodeURIComponent(name)}`);
  };

  const handleFollowFromSearch = (_userId: number, isFollowing: boolean) => {
    if (isFollowing) setMyStats(s => ({ ...s, following: s.following + 1 }));
    else setMyStats(s => ({ ...s, following: Math.max(0, s.following - 1) }));
  };

  return (
    <DashboardLayout role={user?.role as any} title="">
      <div className="max-w-2xl mx-auto space-y-4">

        {/* Header */}
        <div className="text-center py-3">
          <h1 className="text-2xl sm:text-3xl font-bold text-white font-display">
            Connect<span className="text-accent">Feed</span>
          </h1>
          <p className="text-muted-foreground text-xs mt-1">Share, connect, and inspire the 2torConnect community</p>
          <div className="flex items-center justify-center gap-6 mt-3">
            <div className="text-center">
              <p className="text-white font-bold text-lg">{myStats.followers}</p>
              <p className="text-muted-foreground text-xs">Followers</p>
            </div>
            <div className="w-px h-8 bg-white/10" />
            <div className="text-center">
              <p className="text-white font-bold text-lg">{myStats.following}</p>
              <p className="text-muted-foreground text-xs">Following</p>
            </div>
            <div className="w-px h-8 bg-white/10" />
            <button
              onClick={() => setShowSearch(s => !s)}
              className={`flex items-center gap-1.5 text-sm font-semibold transition-all ${showSearch ? "text-accent" : "text-muted-foreground hover:text-white"}`}
            >
              <Search className="w-4 h-4" />
              Find People
            </button>
          </div>
        </div>

        {/* People Search */}
        <AnimatePresence>
          {showSearch && (
            <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
              <PeopleSearch BASE={BASE} token={token} onFollow={handleFollowFromSearch} />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Compose */}
        {user?.role !== "admin" && (
          <div className="glass-panel rounded-3xl p-4 sm:p-5">
            <div className="flex items-start gap-3 mb-3">
              <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-primary to-accent flex items-center justify-center text-white font-bold shrink-0 overflow-hidden">
                {user?.avatarUrl
                  ? <img src={user.avatarUrl} alt="me" className="w-full h-full object-cover" />
                  : <span>{user?.name?.charAt(0).toUpperCase()}</span>}
              </div>
              <textarea
                value={content} onChange={e => setContent(e.target.value)}
                className="flex-1 bg-transparent text-white placeholder:text-white/30 resize-none focus:outline-none text-sm leading-relaxed min-h-[72px]"
                placeholder={postType === "tweet" ? "What's on your mind?" : postType === "reel" ? "Add a caption for your reel..." : "Share something with the community..."}
              />
            </div>

            {mediaPreview && (
              <div className="relative rounded-xl overflow-hidden mb-3 bg-black/40">
                {mediaFile?.type.startsWith("video") ? <video src={mediaPreview} controls className="w-full max-h-64 object-contain" /> : <img src={mediaPreview} alt="preview" className="w-full max-h-64 object-cover" />}
                <button onClick={() => { setMediaFile(null); setMediaPreview(null); if (fileRef.current) fileRef.current.value = ""; }}
                  className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/60 flex items-center justify-center text-white hover:bg-black/80">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-white/10">
              <div className="flex items-center gap-1">
                {POST_TYPES.map(pt => (
                  <button key={pt.type} onClick={() => setPostType(pt.type)}
                    className={`flex items-center gap-1 px-2 sm:px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${postType === pt.type ? "bg-white/10 text-white" : "text-muted-foreground hover:text-white"}`}>
                    <pt.icon className={`w-3.5 h-3.5 ${pt.color}`} />
                    <span className="hidden sm:inline">{pt.label}</span>
                  </button>
                ))}
                <input ref={fileRef} type="file" accept="image/*,video/*" onChange={handleMediaChange} className="hidden" />
                <button onClick={() => fileRef.current?.click()} className="p-1.5 rounded-xl text-muted-foreground hover:text-white hover:bg-white/10 transition-all" title="Attach media">
                  <Image className="w-4 h-4" />
                </button>
              </div>
              <button onClick={handlePost} disabled={creating || (!content.trim() && !mediaFile)}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-primary to-accent text-white font-bold text-sm hover:opacity-90 disabled:opacity-50 transition-all">
                {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Send className="w-4 h-4" /> Post</>}
              </button>
            </div>
          </div>
        )}

        {/* Feed mode tabs + type filters */}
        <div className="space-y-2">
          {/* For You / Following */}
          <div className="flex rounded-2xl bg-white/5 border border-white/10 p-1 gap-1">
            <button
              onClick={() => setFeedMode("foryou")}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-sm font-bold transition-all ${feedMode === "foryou" ? "bg-gradient-to-r from-primary to-accent text-white shadow-md" : "text-muted-foreground hover:text-white"}`}
            >
              <Sparkles className="w-3.5 h-3.5" /> For You
            </button>
            <button
              onClick={() => setFeedMode("following")}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-sm font-bold transition-all ${feedMode === "following" ? "bg-gradient-to-r from-primary to-accent text-white shadow-md" : "text-muted-foreground hover:text-white"}`}
            >
              <Users className="w-3.5 h-3.5" /> Following
            </button>
          </div>

          {/* Type filter pills */}
          <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            {[{ id: "all", label: "All", icon: Radio }, ...POST_TYPES.map(p => ({ ...p, id: p.type }))].map(f => (
              <button key={f.id} onClick={() => setActiveFilter(f.id as any)}
                className={`flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all shrink-0 ${
                  activeFilter === f.id ? "bg-white/15 text-white border border-white/20" : "text-muted-foreground hover:text-white hover:bg-white/5"
                }`}>
                <f.icon className="w-3 h-3" />
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Feed */}
        {loading ? (
          <div className="flex justify-center py-12"><Loader2 className="w-7 h-7 animate-spin text-accent" /></div>
        ) : posts.length === 0 ? (
          <div className="text-center py-14 glass-panel rounded-3xl">
            <div className="w-14 h-14 mx-auto bg-white/5 rounded-full flex items-center justify-center mb-4">
              {feedMode === "following" ? <Users className="w-7 h-7 text-muted-foreground" /> : <Feather className="w-7 h-7 text-muted-foreground" />}
            </div>
            {feedMode === "following" ? (
              <>
                <p className="text-white font-bold text-base mb-1">Nothing from people you follow</p>
                <p className="text-muted-foreground text-sm">Follow people to see their posts here, or switch to <strong className="text-accent">For You</strong> to see everyone.</p>
                <button onClick={() => { setShowSearch(true); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                  className="mt-4 flex items-center gap-2 mx-auto px-4 py-2 rounded-xl bg-accent/10 border border-accent/30 text-accent text-sm font-bold hover:bg-accent/20 transition-all">
                  <Search className="w-4 h-4" /> Find People to Follow
                </button>
              </>
            ) : (
              <>
                <p className="text-white font-bold text-base mb-1">Nothing here yet</p>
                <p className="text-muted-foreground text-sm">Be the first to post something!</p>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <AnimatePresence>
              {posts.map(post => (
                <PostCard key={post.id} post={post} currentUserId={user?.id ?? 0}
                  onLike={handleLike} onDelete={handleDelete} onReport={handleReport}
                  onComment={id => setCommentPostId(id)}
                  onFollow={handleFollow} onMessage={handleMessage} />
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>

      {commentPostId && <CommentDrawer postId={commentPostId} onClose={() => setCommentPostId(null)} />}
    </DashboardLayout>
  );
}
