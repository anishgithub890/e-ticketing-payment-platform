interface LoadingProps {
  readonly label: string;
  /** Block heights in pixels, close to the content that will replace them. */
  readonly blocks: readonly number[];
}

export function Loading({ label, blocks }: LoadingProps) {
  return (
    <div className="stack" role="status">
      <span className="visually-hidden">{label}</span>
      {blocks.map((height, index) => (
        <div key={index} className="skeleton" style={{ height }} />
      ))}
    </div>
  );
}
