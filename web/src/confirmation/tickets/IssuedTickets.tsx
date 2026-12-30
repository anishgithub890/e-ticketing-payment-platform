import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { hasCode } from "../../api/client";
import { getOrderTickets } from "../../api/tickets";
import { cx } from "../../common/cx";
import { Loading } from "../../common/Loading";
import { FailureNotice, Notice } from "../../common/Notice";
import { type AdmissionPass, toPasses } from "./admission-pass";
import styles from "./IssuedTickets.module.css";
import { TicketPass } from "./TicketPass";

const POLL_MS = 1000;

/** During an update, the previous version of the service can still answer. It does not know this address yet. */
const isBeingUpdated = (error: unknown) => hasCode(error, "NOT_FOUND");

interface IssuedTicketsProps {
  readonly orderId: string;
  readonly token: string;
  readonly isPaid: boolean;
  readonly transactionNo: string;
}

/** The payment can be complete a moment before the tickets exist. Until then this section shows a placeholder. */
export function IssuedTickets({ orderId, token, isPaid, transactionNo }: IssuedTicketsProps) {
  const tickets = useQuery({
    queryKey: ["order-tickets", orderId],
    queryFn: () => getOrderTickets(orderId, token),
    enabled: isPaid,
    refetchInterval: ({ state }) =>
      state.data?.tickets.length === 0 || isBeingUpdated(state.error) ? POLL_MS : false,
  });
  const passes = tickets.data ? toPasses(tickets.data, transactionNo) : [];
  const hasFailed = tickets.isError && !isBeingUpdated(tickets.error);
  return (
    <section className={styles.section} aria-labelledby="your-tickets">
      <h2 id="your-tickets">Your tickets</h2>
      {passes.length > 0 && <Passes orderId={orderId} passes={passes} />}
      {passes.length === 0 && hasFailed && (
        <FailureNotice error={tickets.error} onRetry={() => void tickets.refetch()} />
      )}
      {passes.length === 0 && !hasFailed && (
        <>
          <p>Preparing your tickets…</p>
          <Loading label="Preparing your tickets" blocks={[300]} />
        </>
      )}
    </section>
  );
}

function Passes({ orderId, passes }: { readonly orderId: string; readonly passes: readonly AdmissionPass[] }) {
  const { isWorking, hasFailed, download } = useDownload();
  return (
    <>
      <div className={cx(styles.actions, "no-print")}>
        <button type="button" disabled={isWorking} onClick={() => void download(passes, `tickets-${orderId}.pdf`)}>
          Download all tickets
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            window.print();
          }}
        >
          Print tickets
        </button>
        <p className="quiet">Save your tickets now. This page opens only in this browser tab, for 24 hours.</p>
      </div>
      {hasFailed && <Notice title="The PDF could not be created. Reload this page and try again." />}
      <ul className={styles.list}>
        {passes.map((pass) => (
          <TicketPass
            key={pass.ticketNo}
            pass={pass}
            isWorking={isWorking}
            onDownload={() => void download([pass], `${pass.ticketNo}.pdf`)}
          />
        ))}
      </ul>
    </>
  );
}

function useDownload() {
  const [state, setState] = useState<"idle" | "working" | "failed">("idle");
  const download = async (passes: readonly AdmissionPass[], fileName: string) => {
    setState("working");
    try {
      // Large, and needed only by those who download.
      const { downloadTickets } = await import("./ticket-pdf");
      downloadTickets(passes, fileName);
      setState("idle");
    } catch {
      // Usually the file with the PDF code did not load, which a reload solves.
      setState("failed");
    }
  };
  return { isWorking: state === "working", hasFailed: state === "failed", download };
}
