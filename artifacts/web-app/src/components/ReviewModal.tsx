import { useState } from "react";
import { Star, X, Loader2 } from "lucide-react";
import { useAuthStore } from "@/lib/auth";
import { useToast } from "@/hooks/use-toast";
import { getApiUrl } from "@/lib/api";

interface ReviewModalProps {
  tutorId: number;
  sessionId?: number;
  sessionSubject?: string;
  onClose: () => void;
  onSubmitted?: () => void;
}

export default function ReviewModal({
  tutorId,
  sessionId,
  sessionSubject,
  onClose,
  onSubmitted,
}: ReviewModalProps) {
  const { token } = useAuthStore();
  const { toast } = useToast();
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (rating === 0) {
      toast({ variant: "destructive", title: "Please select a rating" });
      return;
    }

    setSaving(true);
    try {
      const response = await fetch(`${getApiUrl()}/reviews`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ tutorId, sessionId, rating, comment }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Failed to submit review");

      toast({
        title: "Review submitted",
        description: "Thank you for sharing your feedback.",
      });
      onSubmitted?.();
      onClose();
    } catch (error: unknown) {
      toast({
        variant: "destructive",
        title: "Failed to submit review",
        description: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3.5 sm:p-4 bg-background/80 backdrop-blur-sm"
      onClick={onClose}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="review-modal-title"
        className="glass-panel w-full max-w-md rounded-3xl p-5 sm:p-6 max-h-[90dvh] overflow-y-auto"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 id="review-modal-title" className="text-xl font-bold text-white">
              {sessionSubject ? "Review this session" : "Rate this Tutor"}
            </h2>
            {sessionSubject && <p className="text-sm text-muted-foreground mt-1">{sessionSubject}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close review">
            <X className="w-5 h-5 text-muted-foreground hover:text-white" />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-5">
          <div className="text-center">
            <p className="text-muted-foreground text-sm mb-4">How was your session?</p>
            <div className="flex justify-center gap-2">
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-label={`Rate ${value} out of 5 stars`}
                  aria-pressed={rating === value}
                  onClick={() => setRating(value)}
                  onMouseEnter={() => setHover(value)}
                  onMouseLeave={() => setHover(0)}
                  className="transition-transform hover:scale-110"
                >
                  <Star
                    className={`w-9 h-9 ${
                      value <= (hover || rating)
                        ? "fill-yellow-400 text-yellow-400"
                        : "fill-transparent text-white/20"
                    } transition-colors`}
                  />
                </button>
              ))}
            </div>
            {rating > 0 && (
              <p className="text-sm font-semibold text-yellow-400 mt-2">
                {["", "Poor", "Fair", "Good", "Great", "Excellent"][rating]}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="review-comment" className="block text-sm text-white/70 mb-1.5">
              Comment (optional)
            </label>
            <textarea
              id="review-comment"
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              rows={3}
              maxLength={2000}
              className="w-full bg-black/40 border border-white/10 rounded-xl py-2.5 px-4 text-white focus:border-accent focus:outline-none text-sm resize-none"
              placeholder="Share what went well or what could be improved."
            />
          </div>

          <div className="flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl border border-white/10 text-white text-sm hover:bg-white/5"
            >
              Not now
            </button>
            <button
              type="submit"
              disabled={saving || rating === 0}
              className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-primary to-accent text-white font-bold text-sm hover:opacity-90 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Star className="w-4 h-4" />}
              Submit review
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
