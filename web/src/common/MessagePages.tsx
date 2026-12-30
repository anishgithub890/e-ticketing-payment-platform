import { Link } from "react-router";
import { PageHeading } from "./PageHeading";

export function NotFoundPage() {
  return (
    <>
      <PageHeading>Page not found</PageHeading>
      <div className="columns">
        <div className="panel stack">
          <p>This address does not exist.</p>
          <p>
            <Link to="/" className="button">
              Choose tickets
            </Link>
          </p>
        </div>
      </div>
    </>
  );
}

/** Shown if the page itself breaks. A full reload starts it cleanly. */
export function CrashPage() {
  return (
    <main className="panel stack" role="alert">
      <h2>Something went wrong on this page</h2>
      <p>If you were paying, reload to see whether your payment went through. You will not be charged twice.</p>
      <p>
        <button
          type="button"
          onClick={() => {
            window.location.reload();
          }}
        >
          Reload the page
        </button>
      </p>
    </main>
  );
}
