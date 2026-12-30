import type { CountAndTotal, Reconciliation } from "../api/backoffice";
import { formatMoney } from "../common/money";
import { formatTime } from "../common/time";
import { type Column, DataTable } from "./DataTable";

const CURRENCY = "AED";

const MESSAGES: Readonly<Record<string, string>> = {
  MATCHED: "Yes. Orders, transactions and ledger match.",
  IN_PROGRESS: "Not yet. Some payments are still being delivered to the other services.",
  MISMATCH: "No. The totals differ and nothing is on its way, so this needs investigation.",
  UNAVAILABLE: "Unknown. A service did not answer.",
};

interface Row {
  readonly name: string;
  readonly value: CountAndTotal | null;
}

const COLUMNS: readonly Column<Row>[] = [
  { title: "Record", cell: (row) => row.name },
  { title: "Count", isNumber: true, cell: (row) => row.value?.count ?? "Not available" },
  {
    title: "Total",
    isNumber: true,
    cell: (row) => (row.value ? formatMoney(row.value.totalMinor, CURRENCY) : "Not available"),
  },
];

export function ReconciliationPanel({ data }: { readonly data: Reconciliation }) {
  const rows: readonly Row[] = [
    { name: "Paid orders", value: data.orders },
    { name: "Transactions", value: data.transactions },
    { name: "Ledger revenue", value: data.ledger },
  ];
  return (
    <>
      <p>
        <strong>{MESSAGES[data.status] ?? data.status}</strong>
      </p>
      <DataTable caption="Totals by record" columns={COLUMNS} rows={rows} rowKey={(row) => row.name} empty="" />
      <p className="quiet">
        Counts payments up to {formatTime(data.cutoff)}. Payments from the last 30 seconds are left out.
        {data.undeliveredEvents ? ` ${String(data.undeliveredEvents)} deliveries are waiting.` : ""}
      </p>
    </>
  );
}
