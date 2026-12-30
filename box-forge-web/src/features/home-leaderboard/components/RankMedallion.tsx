interface Props {
  rank: number;
}

const TONE: Record<number, string> = {
  1: "lb-medal--gold",
  2: "lb-medal--silver",
  3: "lb-medal--bronze",
};

export function RankMedallion({ rank }: Props) {
  const tone = TONE[rank] ?? "lb-medal--plain";
  return <span className={`lb-medal ${tone}`}>{rank}</span>;
}
