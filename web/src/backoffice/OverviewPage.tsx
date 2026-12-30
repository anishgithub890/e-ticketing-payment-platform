import { useQuery } from "@tanstack/react-query";
import { getInventory, getReconciliation, type Inventory } from "../api/backoffice";
import { PageHeading } from "../common/PageHeading";
import { type Column, DataTable } from "./DataTable";
import styles from "./PagedReport.module.css";
import { ReconciliationPanel } from "./ReconciliationPanel";
import { Report } from "./Report";

const REFRESH_MS = 15_000;

const COLUMNS: readonly Column<Inventory>[] = [
  { title: "Ticket", cell: (row) => row.name },
  { title: "Quota", isNumber: true, cell: (row) => row.quota },
  { title: "Held", isNumber: true, cell: (row) => row.reserved },
  { title: "Sold", isNumber: true, cell: (row) => row.sold },
  { title: "Available", isNumber: true, cell: (row) => row.available },
];

export function OverviewPage() {
  const inventory = useQuery({
    queryKey: ["backoffice", "inventory"],
    queryFn: getInventory,
    refetchInterval: REFRESH_MS,
  });
  const reconciliation = useQuery({
    queryKey: ["backoffice", "reconciliation"],
    queryFn: getReconciliation,
    refetchInterval: REFRESH_MS,
  });
  return (
    <>
      <PageHeading>Overview</PageHeading>
      <div className={`stack ${styles.report ?? ""}`}>
        <section className="panel stack" aria-labelledby="availability">
          <h2 id="availability">Ticket availability</h2>
          <Report query={inventory} label="Loading availability">
            {(rows) => (
              <DataTable
                caption="Tickets by type"
                columns={COLUMNS}
                rows={rows}
                rowKey={(row) => row.code}
                empty="No tickets."
              />
            )}
          </Report>
        </section>
        <section className="panel stack" aria-labelledby="reconciliation">
          <h2 id="reconciliation">Do the books agree?</h2>
          <Report query={reconciliation} label="Loading reconciliation">
            {(data) => <ReconciliationPanel data={data} />}
          </Report>
        </section>
      </div>
    </>
  );
}
