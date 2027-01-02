import { Router, type IRouter } from "express";
import { requireAuth } from "../lib/auth-middleware";
import { db } from "@workspace/db";
import {
  socialPostsTable, socialLikesTable, socialCommentsTable, socialPostReportsTable,
  socialFollowsTable, usersTable, tutorsTable, investorsTable, notificationsTable
} from "@workspace/db";
import { eq, desc, and, sql, count, or, ilike, inArray } from "drizzle-orm";
import multer from "multer";
import path from "path";
import fs from "fs";
import { persistUpload } from "../lib/cloudinary";
import crypto from "crypto";
import { requireAdminPermission } from "../lib/auth-middleware";
import { requireAdminActionReason } from "../lib/security";

// --- Storage strategy ---
//
// Vercel's serverless functions have a read-only filesystem apart from /tmp,
// and /tmp is wiped between invocations, so writing to disk with multer.diskStorage
// silently "succeeds" but the file is gone by the time it's requested. We buffer
// the upload in memory and push it to Vercel Blob storage instead.
//
// IMPORTANT: we do NOT gate on process.env.BLOB_READ_WRITE_TOKEN anymore. Vercel's
// Blob stores default to OIDC authentication now, which means the @vercel/blob SDK
// can authenticate successfully even when BLOB_READ_WRITE_TOKEN is not set -- that
// env var is only present as a fallback for some setups, not a reliable signal of
// whether Blob storage is usable. Instead, we just attempt the Blob upload and only
// fall back to local disk if that attempt actually fails (e.g. local dev with no
// Vercel context at all).
//
// The local-disk fallback directory is resolved lazily (inside the request handler,
// not at module load) and uses /tmp when running on Vercel -- process.cwd() is
// read-only there and mkdirSync-ing into it at import time is what was crashing the
// entire bundled function before any route could respond.

const isOnVercel = !!process.env.VERCEL;

function getLocalUploadDir() {
  return isOnVercel
    ? path.join("/tmp", "uploads", "social")
    : path.join(process.cwd(), "uploads", "social");
}

function ensureLocalUploadDir() {
  const dir = getLocalUploadDir();
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const uploadSocialMedia = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
}).single("file");

const router: IRouter = Router();

const authMiddleware = requireAuth;

async function enrichPost(post: any, currentUserId?: number) {
  const [user] = await db.select({
    name: usersTable.name,
    role: usersTable.role,
    avatarUrl: usersTable.avatarUrl,
    username: usersTable.username,
  }).from(usersTable).where(eq(usersTable.id, post.userId)).limit(1);

  let liked = false;
  let isFollowing = false;

  const [{ value: followerCount }] = await db
    .select({ value: count() })
    .from(socialFollowsTable)
    .where(eq(socialFollowsTable.followingId, post.userId));

  if (currentUserId) {
    const [like] = await db.select().from(socialLikesTable)
      .where(and(eq(socialLikesTable.postId, post.id), eq(socialLikesTable.userId, currentUserId))).limit(1);
    liked = !!like;

    if (currentUserId !== post.userId) {
      const [follow] = await db.select().from(socialFollowsTable)
        .where(and(eq(socialFollowsTable.followerId, currentUserId), eq(socialFollowsTable.followingId, post.userId))).limit(1);
      isFollowing = !!follow;
    }
  }

  let authorIsVerified = false;
  if (user?.role === "tutor") {
    const [t] = await db.select({ v: tutorsTable.isVerified }).from(tutorsTable).where(eq(tutorsTable.userId, post.userId)).limit(1);
    authorIsVerified = !!t?.v;
  } else if (user?.role === "investor") {
    const [i] = await db.select({ v: investorsTable.isVerified }).from(investorsTable).where(eq(investorsTable.userId, post.userId)).limit(1);
    authorIsVerified = !!i?.v;
  }

  return {
    ...post,
    authorName: user?.name ?? "Unknown",
    authorUsername: user?.username ?? null,
    authorRole: user?.role ?? "student",
    authorAvatarUrl: user?.avatarUrl ?? null,
    authorIsVerified,
    liked,
    isFollowing,
    authorFollowerCount: Number(followerCount),
  };
}

// GET /feed?mode=following|all&type=tweet|post|reel|video
router.get("/feed", authMiddleware, async (req: any, res) => {
  try {
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;
    const offset = (page - 1) * limit;
    const type = req.query.type as string | undefined;
    const mode = req.query.mode as string | undefined; // "following" or "all"
    const currentUserId = req.authUser.id;

    let postIds: number[] | null = null;

    if (mode === "following") {
      const follows = await db.select({ followingId: socialFollowsTable.followingId })
        .from(socialFollowsTable)
        .where(eq(socialFollowsTable.followerId, currentUserId));
      const followedIds = follows.map(f => f.followingId);
      // Include own posts too in following feed
      followedIds.push(currentUserId);
      postIds = followedIds;
    }

    let posts: any[];
    if (postIds !== null && postIds.length === 0) {
      posts = [];
    } else {
      const conditions: any[] = [];
      if (type) conditions.push(eq(socialPostsTable.type, type as any));
      if (postIds !== null) conditions.push(inArray(socialPostsTable.userId, postIds));

      posts = await db.select().from(socialPostsTable)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(socialPostsTable.createdAt))
        .limit(limit)
        .offset(offset);
    }

    const enriched = await Promise.all(posts.map(p => enrichPost(p, currentUserId)));
    res.json({ posts: enriched, page, limit });
  } catch (err) {
    req.log.error({ err }, "feed error");
    res.status(500).json({ error: "Failed to load feed" });
  }
});

// GET /search/users?q=query — search users by name or username
router.get("/search/users", authMiddleware, async (req: any, res) => {
  try {
    const q = (req.query.q as string)?.trim();
    if (!q || q.length < 2) { res.json({ users: [] }); return; }

    const currentUserId = req.authUser.id;
    const searchTerm = q.startsWith("@") ? q.slice(1) : q;

    const users = await db.select({
      id: usersTable.id,
      name: usersTable.name,
      username: usersTable.username,
      role: usersTable.role,
      avatarUrl: usersTable.avatarUrl,
      status: usersTable.status,
    }).from(usersTable).where(
      or(
        ilike(usersTable.name, `%${searchTerm}%`),
        ilike(usersTable.username, `%${searchTerm}%`),
      )
    ).limit(20);

    // Enrich with follow status
    const enriched = await Promise.all(users.map(async u => {
      let isFollowing = false;
      if (u.id !== currentUserId) {
        const [follow] = await db.select().from(socialFollowsTable)
          .where(and(
            eq(socialFollowsTable.followerId, currentUserId),
            eq(socialFollowsTable.followingId, u.id)
          )).limit(1);
        isFollowing = !!follow;
      }
      const [{ value: followerCount }] = await db.select({ value: count() })
        .from(socialFollowsTable).where(eq(socialFollowsTable.followingId, u.id));
      return { ...u, isFollowing, followerCount: Number(followerCount) };
    }));

    res.json({ users: enriched });
  } catch (err) {
    req.log.error({ err }, "user search error");
    res.status(500).json({ error: "Search failed" });
  }
});

// POST /upload — buffers the file in memory, attempts Vercel Blob (OIDC or
// static token, whichever is configured), and only falls back to local disk
// (/tmp on Vercel, ./uploads/social in dev) if that attempt fails.
// POST /upload-signature -- returns a signed payload so the browser can upload
// large files (video) DIRECTLY to Cloudinary, skipping this server entirely.
// This is required for anything over ~4.5MB: Vercel serverless functions hard-cap
// request bodies at 4.5MB regardless of multer's own limit, so routing big files
// through /upload silently fails once a video crosses that line.
router.post("/upload-signature", authMiddleware, (req: any, res) => {
  try {
    const timestamp = Math.round(Date.now() / 1000);
    const folder = "2torconnect/social";
    const paramsToSign = `folder=${folder}&timestamp=${timestamp}`;
    const signature = crypto
      .createHash("sha1")
      .update(paramsToSign + process.env.CLOUDINARY_API_SECRET)
      .digest("hex");

    res.json({
      timestamp,
      signature,
      apiKey: process.env.CLOUDINARY_API_KEY,
      cloudName: process.env.CLOUDINARY_CLOUD_NAME,
      folder,
    });
  } catch (err) {
    req.log.error({ err }, "upload signature error");
    res.status(500).json({ error: "Failed to generate upload signature" });
  }
});

router.post("/upload", authMiddleware, (req: any, res) => {
  uploadSocialMedia(req, res, async (err: any) => {
    if (err) { res.status(400).json({ error: "Upload failed", message: err.message }); return; }
    if (!req.file) { res.status(400).json({ error: "No file provided" }); return; }

    const filename = `social-${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(req.file.originalname)}`;

    try {
      const { url } = await persistUpload(req.file.buffer, "social", filename);
      res.json({ url });
      return;
    } catch (blobErr: any) {
      req.log.warn({ err: blobErr }, "Blob upload failed, falling back to local disk");
    }

    try {
      const dir = ensureLocalUploadDir();
      const destPath = path.join(dir, filename);
      fs.writeFileSync(destPath, req.file.buffer);
      res.json({ url: `/uploads/social/${filename}` });
    } catch (fallbackErr: any) {
      req.log.error({ err: fallbackErr }, "social upload error (both Blob and local fallback failed)");
      res.status(500).json({ error: "Upload failed", message: fallbackErr?.message });
    }
  });
});

router.post("/posts", authMiddleware, async (req: any, res) => {
  try {
    const { content, mediaUrl, mediaType, type } = req.body;
    if (!content?.trim() && !mediaUrl) {
      res.status(400).json({ error: "Post must have content or media" }); return;
    }
    const [post] = await db.insert(socialPostsTable).values({
      userId: req.authUser.id,
      content: content?.trim() ?? null,
      mediaUrl: mediaUrl ?? null,
      mediaType: mediaType ?? null,
      type: type ?? "tweet",
    }).returning();
    const enriched = await enrichPost(post, req.authUser.id);
    res.status(201).json(enriched);
  } catch (err) {
    req.log.error({ err }, "create post error");
    res.status(400).json({ error: "Failed to create post" });
  }
});

router.delete("/posts/:id", authMiddleware, async (req: any, res) => {
  try {
    const id = Number(req.params.id);
    const [post] = await db.select().from(socialPostsTable).where(eq(socialPostsTable.id, id)).limit(1);
    if (!post) { res.status(404).json({ error: "Post not found" }); return; }
    if (post.userId !== req.authUser.id) { res.status(403).json({ error: "Forbidden" }); return; }
    await db.delete(socialPostsTable).where(eq(socialPostsTable.id, id));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: "Failed to delete post" });
  }
});

router.post("/posts/:id/report", authMiddleware, async (req: any, res) => {
  try {
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId) || postId < 1) {
      res.status(400).json({ error: "Invalid post ID" });
      return;
    }
    const [post] = await db.select({
      id: socialPostsTable.id,
      userId: socialPostsTable.userId,
    }).from(socialPostsTable).where(eq(socialPostsTable.id, postId)).limit(1);
    if (!post) { res.status(404).json({ error: "Post not found" }); return; }
    if (post.userId === req.authUser.id) {
      res.status(400).json({ error: "You cannot report your own post" });
      return;
    }

    const [existingReport] = await db.select({ id: socialPostReportsTable.id })
      .from(socialPostReportsTable)
      .where(and(
        eq(socialPostReportsTable.postId, postId),
        eq(socialPostReportsTable.reporterId, req.authUser.id),
      ))
      .limit(1);
    if (existingReport) {
      res.status(409).json({ error: "You have already reported this post" });
      return;
    }

    const reason = typeof req.body.reason === "string" && req.body.reason.trim()
      ? req.body.reason.trim().slice(0, 500)
      : "Inappropriate content";
    await db.transaction(async (tx) => {
      await tx.insert(socialPostReportsTable).values({
        postId,
        reporterId: req.authUser.id,
        reason,
      });

      const admins = await tx.select({ id: usersTable.id })
        .from(usersTable)
        .where(and(eq(usersTable.role, "admin"), eq(usersTable.status, "active")));
      if (admins.length > 0) {
        await tx.insert(notificationsTable).values(admins.map(admin => ({
          userId: admin.id,
          type: "feed_post_report",
          title: "ConnectFeed post reported",
          message: "A ConnectFeed post was reported and is waiting for review.",
          link: "/admin/users#feed-reports",
        })));
      }
    });

    res.status(201).json({ success: true });
  } catch (err) {
    req.log.error({ err }, "report post error");
    res.status(500).json({ error: "Failed to report post" });
  }
});

router.get("/admin/reports", requireAdminPermission("connectfeed_moderation"), async (req: any, res) => {
  try {
    const reports = await db.select().from(socialPostReportsTable)
      .where(eq(socialPostReportsTable.status, "pending"))
      .orderBy(desc(socialPostReportsTable.createdAt))
      .limit(100);
    const results = await Promise.all(reports.map(async report => {
      const [post] = await db.select().from(socialPostsTable)
        .where(eq(socialPostsTable.id, report.postId)).limit(1);
      if (!post) return null;
      const [author] = await db.select({ name: usersTable.name, email: usersTable.email })
        .from(usersTable).where(eq(usersTable.id, post.userId)).limit(1);
      const [reporter] = await db.select({ name: usersTable.name, email: usersTable.email })
        .from(usersTable).where(eq(usersTable.id, report.reporterId)).limit(1);
      return {
        id: report.id,
        postId: report.postId,
        content: post.content,
        mediaUrl: post.mediaUrl,
        mediaType: post.mediaType,
        postType: post.type,
        createdAt: report.createdAt,
        reason: report.reason,
        authorName: author?.name ?? "Unknown",
        authorEmail: author?.email ?? "",
        reporterName: reporter?.name ?? "Unknown",
      };
    }));
    res.json({ reports: results.filter(Boolean) });
  } catch (err) {
    req.log.error({ err }, "load post reports error");
    res.status(500).json({ error: "Failed to load reported posts" });
  }
});

router.patch("/admin/reports/:id/dismiss", requireAdminPermission("connectfeed_moderation"), async (req: any, res) => {
  try {
    if (!requireAdminActionReason(req, res)) return;
    const reportId = Number(req.params.id);
    if (!Number.isInteger(reportId) || reportId < 1) {
      res.status(400).json({ error: "Invalid report ID" });
      return;
    }
    const [report] = await db.update(socialPostReportsTable)
      .set({ status: "dismissed" })
      .where(and(
        eq(socialPostReportsTable.id, reportId),
        eq(socialPostReportsTable.status, "pending"),
      ))
      .returning({ id: socialPostReportsTable.id });
    if (!report) { res.status(404).json({ error: "Pending report not found" }); return; }
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "dismiss post report error");
    res.status(500).json({ error: "Failed to dismiss report" });
  }
});

router.delete("/admin/posts/:id", requireAdminPermission("connectfeed_moderation"), async (req: any, res) => {
  try {
    if (!requireAdminActionReason(req, res)) return;
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId) || postId < 1) {
      res.status(400).json({ error: "Invalid post ID" });
      return;
    }
    const [post] = await db.delete(socialPostsTable)
      .where(eq(socialPostsTable.id, postId))
      .returning({ id: socialPostsTable.id });
    if (!post) { res.status(404).json({ error: "Post not found" }); return; }
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "admin delete post error");
    res.status(500).json({ error: "Failed to delete post" });
  }
});

router.post("/posts/:id/like", authMiddleware, async (req: any, res) => {
  try {
    const postId = Number(req.params.id);
    const userId = req.authUser.id;
    const [existing] = await db.select().from(socialLikesTable)
      .where(and(eq(socialLikesTable.postId, postId), eq(socialLikesTable.userId, userId))).limit(1);
    if (existing) {
      await db.delete(socialLikesTable).where(eq(socialLikesTable.id, existing.id));
      await db.update(socialPostsTable).set({ likeCount: sql`like_count - 1` }).where(eq(socialPostsTable.id, postId));
      res.json({ liked: false });
    } else {
      await db.insert(socialLikesTable).values({ postId, userId });
      await db.update(socialPostsTable).set({ likeCount: sql`like_count + 1` }).where(eq(socialPostsTable.id, postId));
      res.json({ liked: true });
    }
  } catch (err) {
    res.status(500).json({ error: "Failed to toggle like" });
  }
});

router.get("/posts/:id/comments", authMiddleware, async (req: any, res) => {
  try {
    const postId = Number(req.params.id);
    const comments = await db.select().from(socialCommentsTable)
      .where(eq(socialCommentsTable.postId, postId)).orderBy(desc(socialCommentsTable.createdAt));
    const enriched = await Promise.all(comments.map(async c => {
      const [user] = await db.select({ name: usersTable.name, username: usersTable.username }).from(usersTable).where(eq(usersTable.id, c.userId)).limit(1);
      return { ...c, authorName: user?.name ?? "Unknown", authorUsername: user?.username ?? null };
    }));
    res.json({ comments: enriched });
  } catch (err) {
    res.status(500).json({ error: "Failed to load comments" });
  }
});

router.post("/posts/:id/comments", authMiddleware, async (req: any, res) => {
  try {
    const postId = Number(req.params.id);
    const { content } = req.body;
    if (!content?.trim()) { res.status(400).json({ error: "Comment cannot be empty" }); return; }
    const [comment] = await db.insert(socialCommentsTable).values({
      postId, userId: req.authUser.id, content: content.trim()
    }).returning();
    await db.update(socialPostsTable).set({ commentCount: sql`comment_count + 1` }).where(eq(socialPostsTable.id, postId));
    const [user] = await db.select({ name: usersTable.name, username: usersTable.username }).from(usersTable).where(eq(usersTable.id, req.authUser.id)).limit(1);
    res.status(201).json({ ...comment, authorName: user?.name ?? "Unknown", authorUsername: user?.username ?? null });
  } catch (err) {
    res.status(400).json({ error: "Failed to add comment" });
  }
});

router.post("/follow/:userId", authMiddleware, async (req: any, res) => {
  try {
    const followingId = Number(req.params.userId);
    const followerId = req.authUser.id;
    if (followerId === followingId) { res.status(400).json({ error: "Cannot follow yourself" }); return; }
    const [existing] = await db.select().from(socialFollowsTable)
      .where(and(eq(socialFollowsTable.followerId, followerId), eq(socialFollowsTable.followingId, followingId))).limit(1);
    if (existing) {
      await db.delete(socialFollowsTable).where(eq(socialFollowsTable.id, existing.id));
    } else {
      await db.insert(socialFollowsTable).values({ followerId, followingId });
    }
    const [{ value: followerCount }] = await db
      .select({ value: count() })
      .from(socialFollowsTable)
      .where(eq(socialFollowsTable.followingId, followingId));
    res.json({ following: !existing, followerCount: Number(followerCount) });
  } catch (err) {
    res.status(500).json({ error: "Failed to toggle follow" });
  }
});

router.get("/users/:userId/stats", authMiddleware, async (req: any, res) => {
  try {
    const userId = Number(req.params.userId);
    const [{ value: followers }] = await db.select({ value: count() }).from(socialFollowsTable).where(eq(socialFollowsTable.followingId, userId));
    const [{ value: following }] = await db.select({ value: count() }).from(socialFollowsTable).where(eq(socialFollowsTable.followerId, userId));
    res.json({ followers: Number(followers), following: Number(following) });
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch stats" });
  }
});

export default router;
