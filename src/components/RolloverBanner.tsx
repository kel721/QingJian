import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, X } from "lucide-react";
import { formatDisplayDate } from "../lib/dates";

interface RolloverBannerProps {
  sourceDate: string | null;
  pendingCount: number;
  onCarryOver: () => void;
  onDismiss: () => void;
}

export function RolloverBanner({
  sourceDate,
  pendingCount,
  onCarryOver,
  onDismiss,
}: RolloverBannerProps) {
  const visible = Boolean(sourceDate && pendingCount > 0);
  const label = sourceDate
    ? (formatDisplayDate(sourceDate).relative ?? formatDisplayDate(sourceDate).monthDay)
    : "昨日";

  return (
    <AnimatePresence initial={false}>
      {visible && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="overflow-hidden shrink-0 pb-2"
        >
          <div
            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[12px]"
            style={{
              backgroundColor: "var(--accent-soft)",
              border: "1px solid var(--card-border)",
            }}
          >
            <span style={{ color: "var(--text-primary)" }}>
              {label}还有 <strong style={{ color: "var(--accent)" }}>{pendingCount}</strong>{" "}
              项未完成
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={onCarryOver}
                className="flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium cursor-pointer transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: "var(--accent-to)",
                  color: "#ffffff",
                }}
              >
                移至今日
                <ArrowRight className="w-3 h-3" />
              </motion.button>
              <button
                type="button"
                onClick={onDismiss}
                title="忽略提示"
                className="p-0.5 rounded cursor-pointer"
                style={{ color: "var(--text-secondary)" }}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
