import mark from "../assets/qingjian.svg";

export function BrandIcon({ size = 24, className = "" }: { size?: number; className?: string }) {
  return (
    <img
      src={mark}
      alt=""
      width={size}
      height={size}
      draggable={false}
      className={`qj-brand select-none pointer-events-none shrink-0 ${className}`}
    />
  );
}
