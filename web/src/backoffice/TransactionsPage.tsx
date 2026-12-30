import { getTransactions, type Transaction } from "../api/backoffice";
import { formatMoney } from "../common/money";
import { formatTime } from "../common/time";
import { type Column, DataTable } from "./DataTable";
import { PagedReport } from "./PagedReport";

const COLUMNS: readonly Column<Transaction>[] = [
  { title: "Transaction ID", cell: (row) => row.transactionNo },
  { title: "Payment reference", cell: (row) => row.paymentReference },
  { title: "Method", cell: (row) => row.method },
  { title: "Amount", isNumber: true, cell: (row) => formatMoney(row.amountMinor, row.currency) },
  { title: "Paid on", cell: (row) => formatTime(row.completedAt) },
  { title: "Order ID", cell: (row) => row.orderId },
];

export function TransactionsPage() {
  return (
    <PagedReport title="Transactions" name="transactions" load={getTransactions}>
      {(transactions) => (
        <DataTable
          caption="Transactions, newest first"
          columns={COLUMNS}
          rows={transactions}
          rowKey={(row) => row.transactionId}
          empty="No payments yet."
        />
      )}
    </PagedReport>
  );
}
