import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type SyntheticEvent, useState } from "react";
import { useNavigate } from "react-router";
import { signIn } from "../api/backoffice";
import { FailureNotice } from "../common/Notice";
import { PageHeading } from "../common/PageHeading";
import styles from "./LoginPage.module.css";
import { SESSION_KEY } from "./Report";

export function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const login = useMutation({
    mutationFn: signIn,
    // The mutation remembers its input, so it is dropped as soon as the page closes.
    gcTime: 0,
    onSuccess: (session) => {
      // Reports from an ended session still hold its error, which would lead straight back here.
      queryClient.removeQueries({ queryKey: ["backoffice"] });
      queryClient.setQueryData(SESSION_KEY, session);
      void navigate("/backoffice", { replace: true });
    },
    onError: () => {
      setPassword("");
    },
  });
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    login.mutate({ username, password });
  };
  return (
    <>
      <PageHeading>Backoffice sign-in</PageHeading>
      <form className={`panel stack ${styles.form ?? ""}`} onSubmit={submit}>
        {login.isError && <FailureNotice error={login.error} />}
        <label>
          Username
          <input
            autoComplete="username"
            required
            value={username}
            onChange={(event) => {
              setUsername(event.target.value);
            }}
          />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
            }}
          />
        </label>
        <button type="submit" disabled={login.isPending}>
          {login.isPending ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </>
  );
}
