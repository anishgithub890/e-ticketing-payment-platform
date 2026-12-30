import { Link, Outlet } from "react-router";
import { cx } from "./cx";
import styles from "./Layout.module.css";

export function Layout() {
  return (
    <div className={styles.page}>
      <header className={cx(styles.header, "no-print")}>
        <Link to="/" className={styles.brand}>
          E-Ticketing
        </Link>
      </header>
      <main className={styles.main}>
        <Outlet />
      </main>
      <footer className={cx(styles.footer, "no-print")}>
        <p>Demo shop. Tickets and payments are simulated, and no money is taken.</p>
        <nav aria-label="More">
          <Link to="/backoffice">Backoffice</Link>
          <a href="/docs">API documentation</a>
        </nav>
      </footer>
    </div>
  );
}
