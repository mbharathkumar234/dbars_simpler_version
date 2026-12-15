/** Keep each hyphenated identifier intact. Extended service labels can wrap at spaces. */
export function BusNumberBadge({ number }: { number: string }) {
  return <span className="bus-badge">
    {number.split(/(\s+)/).map((part, i) => i % 2 ? part : <span key={i}>{part}</span>)}
  </span>;
}
