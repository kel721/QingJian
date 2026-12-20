import { useId } from "react";

// The scene uses the theme palette. Keep its aspect ratio even on a wide panel.
export function Landscape({ plane = true }: { plane?: boolean }) {
  const id = useId();
  const paint = (name: string) => `url(#${id}-${name})`;
  return (
    <svg className="qj-landscape" viewBox="0 0 238 96" aria-hidden="true">
      <defs>
        <linearGradient id={id + "-sky"} x2="0.2" y2="1">
          <stop stopColor="var(--sky)" />
          <stop offset=".7" stopColor="var(--haze)" />
        </linearGradient>
        <linearGradient id={id + "-glow"} x2="0" y2="1">
          <stop stopColor="var(--sun)" />
          <stop offset="1" stopColor="#ffe8bf" />
        </linearGradient>
        <linearGradient id={id + "-rock"} x2=".1" y2="1">
          <stop stopColor="var(--mountain)" />
          <stop offset="1" stopColor="var(--haze)" />
        </linearGradient>
        <linearGradient id={id + "-wing"} x1="0" y1="0" x2=".45" y2="1">
          <stop stopColor="#ffffff" />
          <stop offset="1" stopColor="#dce8ff" />
        </linearGradient>
        <path
          id={id + "-fir"}
          d="M0 0-1.5 6-.7 5.7-2.8 10-1.4 9.5-3.8 14l2-.6-3 4.6h4v3H.8v-3h4l-3-4.6 2 .6-2.5-4.5 1.5.5L.8 5.7l.8.3Z"
        />
      </defs>
      <path fill={paint("sky")} d="M0 0h238v96H0z" />
      <circle cx="191" cy="38" r="25" fill="#fff0ca" opacity=".16" />
      <circle cx="191" cy="38" r="17" fill="#fff0ca" opacity=".23" />
      <circle cx="191" cy="38" r="12.5" fill={paint("glow")} />
      <g fill="var(--snow)" opacity=".74">
        <path d="M164 45q2-2.5 9-2c2-3 5-3 8.5-2 4-6 14-5 17 1q8-1 12 3Z" />
        <path d="M200 18q1-2 7-2c5-5 8-1 12-2q9-15 21-5v9Z" opacity=".6" />
        <path d="M47 32q4-3 12-3 8-14 19-4 6-2 10 4 11 0 11 3Z" />
      </g>
      <g fill="var(--snow)">
        <path d="m123 8 1.3 4 3.7 1-3.7 1.1L123 18l-1.2-3.9L118 13l3.8-1zM168 8l.8 2.3 2.2.7-2.2.8L168 14l-.7-2.2-2.3-.8 2.3-.7z" />
        <circle cx="92" cy="19" r="1.2" />
        <circle cx="180" cy="16" r="1.1" />
        <circle cx="203" cy="9" r="1.2" />
        <circle cx="114" cy="24" r=".9" />
      </g>
      <path
        fill="var(--mountain)"
        opacity=".22"
        d="m24 71 38-13 8 2 16-6 16 5 8-4 19 3 20-10 6 2 11-4 17 12 24-11 31 8v41H0Z"
      />
      <path
        fill={paint("rock")}
        opacity=".79"
        d="m30 86 39-16 16-1 29-12 13 7 8-2 16 5 21-7 8-8 6 1 17-14 6 2 11-9 18 13v51H30Z"
      />
      <path
        fill="var(--snow)"
        opacity=".83"
        d="m157 68 15-8 8-8 6 1 17-14 6 2 11-9 18 13-16-8-3 7-1-5-5 7-5-1-5 6-1-8-9 12-4 1-5 6 2-7-5 1-2-2-2 6Z"
      />
      <path fill="var(--mountain)" opacity=".45" d="M41 82q37-23 58-12l10-1 31 9 32 9H41Z" />
      <path fill="var(--haze)" d="M60 75q36 0 65 2t113-3v22H60Z" />
      <path fill="var(--sky)" d="m89 82 65-4-10 4 55-2-15 11H98Z" opacity=".65" />
      <path fill="var(--snow)" d="m128 85 34-2-4 2h-30zm-9 4 45-2-9 2Z" />
      <path fill="var(--mountain)" opacity=".59" d="m130 78 30-6 16-1 13-7 16 1 20-9 13-2v29Z" />
      <g fill="var(--mountain)">
        <path d="M125 96q19-9 41-10c13-3 15-10 33-10 13 0 22-11 39-12v32Z" />
        <path d="M0 70c39-4 101 8 118 15s29 9 49 11H0Z" opacity=".6" />
        {[
          [166, 78, 0.48],
          [174, 71, 0.7],
          [181, 73, 0.58],
          [194, 65, 0.75],
          [201, 67, 0.5],
          [207, 59, 0.97],
          [213, 63, 0.63],
          [221, 49, 1.16],
          [230, 53, 0.95],
          [237, 40, 1.44],
          [116, 77, 0.52],
          [110, 71, 0.75],
          [103, 74, 0.48],
        ].map(([x, y, s]) => (
          <use key={x} href={"#" + id + "-fir"} transform={`translate(${x} ${y}) scale(${s})`} />
        ))}
      </g>
      <g fill="var(--accent-to)" opacity=".74">
        <path d="M168 96q19-6 38-8c16-3 19-10 32-11v19Z" />
        <use href={"#" + id + "-fir"} transform="translate(232 58) scale(1.6)" />
        <use href={"#" + id + "-fir"} transform="translate(216 71) scale(.96)" />
        <use href={"#" + id + "-fir"} transform="translate(203 79) scale(.6)" />
      </g>
      {plane && (
        <>
          <path
            className="qj-trail"
            d="M64 56c17-12 34 4 46-3s3-15-3-9 10 17 31-6"
            stroke="var(--accent)"
            strokeDasharray="2 3"
            strokeLinecap="round"
            fill="none"
            opacity=".75"
          />
          <g className="qj-plane">
            <path d="m123 29 44-13-29 26 1-8Z" fill={paint("wing")} />
            <path d="m139 34-1 8 6-5 23-21Z" fill="#7591e6" />
            <path d="m138 42 5-6 5 3Z" fill="#435bb7" />
            <path d="m143 36 24-20-10 29Z" fill={paint("wing")} />
            <path d="m139 34-16-5 44-13Z" fill="white" />
          </g>
        </>
      )}
    </svg>
  );
}
