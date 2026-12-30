import { Link } from "react-router";

const REASONS = {
  expired: {
    title: "Your time to pay has run out",
    text: "The tickets are back on sale and you have not been charged. You can start again.",
  },
  session: {
    title: "This checkout is not available here",
    text: "It may have ended, or it was opened in another tab or browser. Go back to that tab, or start a new order.",
  },
} as const;

export function CheckoutEnded({ reason }: { readonly reason: keyof typeof REASONS }) {
  const { title, text } = REASONS[reason];
  return (
    <div className="panel stack" role="alert">
      <h2>{title}</h2>
      <p>{text}</p>
      <p>
        <Link to="/" className="button">
          Start a new order
        </Link>
      </p>
    </div>
  );
}
