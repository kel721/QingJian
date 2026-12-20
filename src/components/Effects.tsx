import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";

const BURST_PARTICLES = Array.from({ length: 7 }, (_, i) => ({
  angle: (360 * i) / 7,
  dist: i % 2 ? 18 : 15,
  size: 3,
  color: ["var(--accent-from)", "var(--sky)", "var(--star)"][i % 3],
}));

interface AnimatedCheckboxProps {
  checked: boolean;
  onChange: () => void;
  ariaLabel?: string;
}

export function AnimatedCheckbox({ checked, onChange, ariaLabel }: AnimatedCheckboxProps) {
  const reduced = useReducedMotion();
  const [burstKey, setBurstKey] = useState(0);

  const handleClick = () => {
    if (!checked && !reduced) {
      setBurstKey((k) => k + 1);
    }
    onChange();
  };

  return (
    <div className="relative flex items-center justify-center w-5 h-5 shrink-0">
      {burstKey > 0 && checked && (
        <div
          key={burstKey}
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <motion.span
            initial={{ scale: 0.5, opacity: 0.55 }}
            animate={{ scale: 2.15, opacity: 0 }}
            onAnimationComplete={() => setBurstKey(0)}
            transition={{ duration: 0.38, ease: "easeOut" }}
            className="absolute w-4 h-4 rounded-full"
            style={{ border: "1.5px solid var(--accent)" }}
          />
          {BURST_PARTICLES.map((p, idx) => {
            const rad = (p.angle * Math.PI) / 180;
            const tx = Math.cos(rad) * p.dist;
            const ty = Math.sin(rad) * p.dist;
            return (
              <motion.span
                key={idx}
                initial={{ x: 0, y: 0, scale: 0.4, opacity: 1 }}
                animate={{ x: tx, y: ty, scale: 0.1, opacity: 0 }}
                transition={{
                  duration: 0.42,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="absolute rounded-full"
                style={{
                  width: p.size,
                  height: p.size,
                  backgroundColor: p.color,
                }}
              />
            );
          })}
        </div>
      )}

      <motion.button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={ariaLabel}
        onClick={(e) => {
          e.stopPropagation();
          handleClick();
        }}
        whileHover={{ scale: 1.1 }}
        whileTap={{ scale: 0.84 }}
        initial={false}
        animate={checked && !reduced ? { scale: [1, 1.12, 1] } : { scale: 1 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        className="relative flex items-center justify-center w-[18px] h-[18px] rounded-full cursor-pointer transition-colors duration-200"
        style={{
          background: checked
            ? "linear-gradient(135deg, var(--accent-from), var(--accent-to))"
            : "transparent",
          border: checked ? "1.5px solid transparent" : "1.5px solid var(--border-strong)",
        }}
      >
        <svg viewBox="0 0 14 14" className="w-[11px] h-[11px] overflow-visible" fill="none">
          <motion.path
            d="M2.5 7.3L5.6 10.3L11.5 3.8"
            stroke="#FFFFFF"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={false}
            animate={{
              pathLength: checked ? 1 : 0,
              opacity: checked ? 1 : 0,
            }}
            transition={{
              pathLength: { duration: reduced ? 0 : 0.22, ease: [0.22, 1, 0.36, 1] },
              opacity: { duration: 0.12 },
            }}
          />
        </svg>
      </motion.button>
    </div>
  );
}

interface CelebrationConfettiProps {
  trigger: number;
}

interface ConfettiPiece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  rot: number;
  vrot: number;
  color: string;
  alpha: number;
}

const CONFETTI_COLORS = ["--accent-from", "--star", "--sky", "--mountain", "--sun"];

export function CelebrationConfetti({ trigger }: CelebrationConfettiProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [finished, setFinished] = useState(0);
  const reduced = useReducedMotion();
  const playing = !reduced && trigger > finished;

  useEffect(() => {
    if (!playing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setFinished(trigger);
      return;
    }

    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;

    const style = getComputedStyle(canvas);
    const colors = CONFETTI_COLORS.map((key) => style.getPropertyValue(key).trim());
    const pieces: ConfettiPiece[] = Array.from({ length: 28 }, (_, i) => ({
      x: w * 0.14 + ((w * 0.72) / 27) * i + (Math.random() - 0.5) * 18,
      y: -8 - Math.random() * 28,
      vx: (Math.random() - 0.5) * 1.4,
      vy: 1.5 + Math.random() * 2.1,
      w: 5 + Math.random() * 4,
      h: 3 + Math.random() * 2.5,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.14,
      color: colors[i % colors.length]!,
      alpha: 0.92,
    }));

    let rafId = 0;
    const start = performance.now();

    let previous = start;
    const frame = (now: number) => {
      const dt = Math.min(3, (now - previous) * 0.06);
      previous = now;
      const elapsed = now - start;
      ctx.clearRect(0, 0, w, h);

      let alive = false;
      for (const p of pieces) {
        p.x += dt * (p.vx + Math.sin(elapsed * 0.004 + p.rot) * 0.35);
        p.y += p.vy * dt;
        p.vy *= 0.992 ** dt;
        p.vy += 0.032 * dt;
        p.rot += p.vrot * dt;
        if (elapsed > 900) {
          p.alpha = Math.max(0, p.alpha - 0.024 * dt);
        }

        if (p.alpha > 0.01 && p.y < h + 16) {
          alive = true;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = p.alpha;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.roundRect(-p.w / 2, -p.h / 2, p.w, p.h, 1.5);
          ctx.fill();
          ctx.restore();
        }
      }

      if (alive && elapsed < 2000) {
        rafId = requestAnimationFrame(frame);
      } else {
        setFinished(trigger);
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      // Drop the high-DPI backing store immediately, even on an interrupted burst.
      canvas.width = canvas.height = 0;
    };
  }, [trigger, playing]);

  return playing ? (
    <canvas
      ref={canvasRef}
      aria-hidden
      className="pointer-events-none absolute inset-0 w-full h-full z-40"
    />
  ) : null;
}
