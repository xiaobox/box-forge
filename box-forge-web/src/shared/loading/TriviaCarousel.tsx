import { useEffect, useRef, useState } from "react";
import { trivia } from "../../data/forgeTrivia";

interface Props {
  /** Whether to render — typically `enabled = elapsed > 30` from parent */
  enabled: boolean;
  intervalMs?: number;
  items?: Array<{ category: string; text: string }>;
}

const EXIT_MS = 240;

export function TriviaCarousel({ enabled, intervalMs = 5000, items = trivia }: Props) {
  const [idx, setIdx] = useState(() =>
    items.length > 0 ? Math.floor(Math.random() * items.length) : 0,
  );
  const [visible, setVisible] = useState(true);
  const swapTimerRef = useRef<number | null>(null);
  const enterFrameRef = useRef<number | null>(null);

  function clearPendingTransition() {
    if (swapTimerRef.current != null) {
      window.clearTimeout(swapTimerRef.current);
      swapTimerRef.current = null;
    }
    if (enterFrameRef.current != null) {
      window.cancelAnimationFrame(enterFrameRef.current);
      enterFrameRef.current = null;
    }
  }

  useEffect(() => {
    setIdx((i) => (items.length > 0 && Number.isFinite(i) ? i % items.length : 0));
  }, [items.length]);

  useEffect(() => {
    clearPendingTransition();
    setVisible(true);
    if (!enabled || items.length === 0) return;
    const t = window.setInterval(() => {
      clearPendingTransition();
      setVisible(false);
      swapTimerRef.current = window.setTimeout(() => {
        setIdx((i) => (i + 1) % items.length);
        swapTimerRef.current = null;
        enterFrameRef.current = window.requestAnimationFrame(() => {
          enterFrameRef.current = null;
          setVisible(true);
        });
      }, EXIT_MS);
    }, intervalMs);
    return () => {
      window.clearInterval(t);
      clearPendingTransition();
    };
  }, [enabled, intervalMs, items.length]);

  if (!enabled || items.length === 0) return null;

  const item = items[idx];
  return (
    <div
      className={
        "max-w-md mx-auto text-center mt-6 text-xs text-fg-subtle transition-opacity duration-short ease-move " +
        (visible ? "opacity-100" : "opacity-0")
      }
    >
      <span className="uppercase tracking-wider text-2xs mr-2 text-fg-subtle/60">
        {item.category}
      </span>
      {item.text}
    </div>
  );
}
