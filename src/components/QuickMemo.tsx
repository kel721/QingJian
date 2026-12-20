import { useRef, useState } from "react";
import { ChevronDown, NotebookPen } from "lucide-react";
import { isComposingKey } from "../lib/shortcuts";

interface QuickMemoProps {
  memo: string;
  onChange: (value: string) => void;
  onBlur: () => void;
}

export function QuickMemo({ memo, onChange, onBlur }: QuickMemoProps) {
  const [expanded, setExpanded] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const preview = memo.trim().split(/\r?\n/)[0];

  return (
    <div className="qj-memo" data-open={expanded}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls="memo"
        onClick={() => {
          setExpanded(!expanded);
          if (!expanded) requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
        }}
      >
        <NotebookPen size={15} className="shrink-0 text-[var(--accent)]" />
        <span className="shrink-0 font-medium">随记</span>
        <span className="truncate text-[12px] text-[var(--text-muted)]">
          {!expanded && preview}
        </span>
        <ChevronDown size={15} className="ml-auto shrink-0" />
      </button>
      <div className="qj-memo-body" inert={!expanded}>
        <div className="overflow-hidden">
          <textarea
            id="memo"
            value={memo}
            ref={input}
            rows={2}
            placeholder="随手记点什么…"
            aria-label="随记内容"
            onBlur={onBlur}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !isComposingKey(e.nativeEvent)) {
                e.stopPropagation();
                e.currentTarget.blur();
                setExpanded(false);
              }
            }}
            className="qj-scroll select-text"
          />
        </div>
      </div>
    </div>
  );
}
