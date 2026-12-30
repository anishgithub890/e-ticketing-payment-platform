import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { getTicketTypes, type TicketType } from "../api/tickets";
import { Loading } from "../common/Loading";
import { FailureNotice } from "../common/Notice";
import { PageHeading } from "../common/PageHeading";
import { OrderSummary } from "./OrderSummary";
import { TicketCard } from "./TicketCard";
import styles from "./TicketsPage.module.css";
import { useStartOrder } from "./use-start-order";

const STOCK_REFRESH_MS = 15_000;

export function TicketsPage() {
  const tickets = useQuery({
    queryKey: ["ticket-types"],
    queryFn: getTicketTypes,
    refetchInterval: STOCK_REFRESH_MS,
  });
  return (
    <>
      <PageHeading>Choose your tickets</PageHeading>
      <p className="lead">We hold them for 10 minutes while you pay.</p>
      <div className="columns">
        {tickets.data ? (
          <TicketChooser tickets={tickets.data} />
        ) : tickets.isError ? (
          <div className="panel">
            <FailureNotice error={tickets.error} onRetry={() => void tickets.refetch()} />
          </div>
        ) : (
          <Loading label="Loading tickets" blocks={[148, 148, 148]} />
        )}
      </div>
    </>
  );
}

function TicketChooser({ tickets }: { readonly tickets: readonly TicketType[] }) {
  const [quantities, setQuantities] = useState<Readonly<Record<string, number>>>({});
  const start = useStartOrder();
  const [first] = tickets;
  if (!first) {
    return <p className="panel">No tickets are on sale right now.</p>;
  }

  const lines = tickets
    .map(({ code, name, priceMinor }) => ({ code, name, unitPriceMinor: priceMinor, quantity: quantities[code] ?? 0 }))
    .filter((line) => line.quantity > 0);
  const total = lines.reduce((sum, line) => sum + line.quantity * line.unitPriceMinor, 0);
  return (
    <>
      <ul className={styles.tickets} aria-label="Ticket types">
        {tickets.map((ticket) => (
          <TicketCard
            key={ticket.code}
            ticket={ticket}
            quantity={quantities[ticket.code] ?? 0}
            isLocked={start.isPending}
            onChange={(quantity) => {
              setQuantities((current) => ({ ...current, [ticket.code]: quantity }));
              start.reset();
            }}
          />
        ))}
      </ul>
      <OrderSummary lines={lines} totalMinor={total} currency={first.currency}>
        {start.isError && <FailureNotice error={start.error} />}
        <button
          type="button"
          disabled={lines.length === 0 || start.isPending}
          onClick={() => {
            start.mutate(lines.map(({ code, quantity }) => ({ code, quantity })));
          }}
        >
          {start.isPending ? "Holding your tickets…" : "Go to checkout"}
        </button>
      </OrderSummary>
    </>
  );
}
