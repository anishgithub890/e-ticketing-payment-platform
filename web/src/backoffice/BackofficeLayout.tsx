import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NavLink, Outlet, useNavigate } from "react-router";
import { getSession, signOut } from "../api/backoffice";
import { FailureNotice } from "../common/Notice";
import styles from "./BackofficeLayout.module.css";
import { Report, SESSION_KEY } from "./Report";

const PAGES = [
  { to: "/backoffice", label: "Overview" },
  { to: "/backoffice/transactions", label: "Transactions" },
  { to: "/backoffice/ledger", label: "Ledger" },
] as const;

export function BackofficeLayout() {
  const session = useQuery({ queryKey: SESSION_KEY, queryFn: getSession });
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const leave = useMutation({
    mutationFn: signOut,
    onSuccess: async () => {
      await navigate("/backoffice/login", { replace: true });
      queryClient.removeQueries({ queryKey: ["backoffice"] });
    },
  });
  return (
    <Report query={session} label="Checking your session">
      {({ username }) => (
        <>
          <div className={styles.bar}>
            <nav aria-label="Backoffice">
              {PAGES.map(({ to, label }) => (
                <NavLink key={to} to={to} end>
                  {label}
                </NavLink>
              ))}
            </nav>
            <p>
              {username}
              <button
                type="button"
                className="secondary"
                disabled={leave.isPending}
                onClick={() => {
                  leave.mutate();
                }}
              >
                Sign out
              </button>
            </p>
          </div>
          {leave.isError && <FailureNotice error={leave.error} />}
          <Outlet />
        </>
      )}
    </Report>
  );
}
