import { getJournals, type Journal } from "../api/backoffice";
import { formatMoney } from "../common/money";
import { formatTime } from "../common/time";
import { type Column, DataTable } from "./DataTable";
import { PagedReport } from "./PagedReport";

interface LedgerRow {
  readonly key: string;
  readonly journal: Journal;
  readonly line: Journal["lines"][number];
  readonly isFirst: boolean;
}

const amountOn = (direction: string) => ({ journal, line }: LedgerRow) =>
  line.direction === direction ? formatMoney(line.amountMinor, journal.currency) : "";

const COLUMNS: readonly Column<LedgerRow>[] = [
  { title: "Transaction ID", cell: ({ journal, isFirst }) => (isFirst ? journal.transactionNo : "") },
  { title: "Account", cell: ({ line }) => `${line.accountCode} ${line.accountName}` },
  { title: "Debit", isNumber: true, cell: amountOn("DEBIT") },
  { title: "Credit", isNumber: true, cell: amountOn("CREDIT") },
  { title: "Description", cell: ({ journal, isFirst }) => (isFirst ? journal.description : "") },
  { title: "Paid on", cell: ({ journal, isFirst }) => (isFirst ? formatTime(journal.occurredAt) : "") },
];

function toRows(journals: readonly Journal[]): LedgerRow[] {
  return journals.flatMap((journal) =>
    journal.lines.map((line, index) => ({
      key: `${journal.journalId}-${String(index)}`,
      journal,
      line,
      isFirst: index === 0,
    })),
  );
}

export function LedgerPage() {
  return (
    <PagedReport title="Ledger" name="journals" load={getJournals}>
      {(journals) => (
        <DataTable
          caption="Journal entries, newest first"
          columns={COLUMNS}
          rows={toRows(journals)}
          rowKey={(row) => row.key}
          empty="No journal entries yet."
        />
      )}
    </PagedReport>
  );
}
