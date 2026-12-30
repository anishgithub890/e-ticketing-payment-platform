import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import type { Page } from "../api/client";
import { PageHeading } from "../common/PageHeading";
import styles from "./PagedReport.module.css";
import { Report } from "./Report";

interface PagedReportProps<T> {
  readonly title: string;
  readonly name: string;
  readonly load: (page: number) => Promise<Page<T>>;
  readonly children: (items: readonly T[]) => ReactNode;
}

/** A list read page by page. The page number is in the address, so refresh and Back work. */
export function PagedReport<T>({ title, name, load, children }: PagedReportProps<T>) {
  const [search] = useSearchParams();
  const page = Math.max(1, Math.trunc(Number(search.get("page"))) || 1);
  const report = useQuery({
    queryKey: ["backoffice", name, page],
    queryFn: () => load(page),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHeading>{title}</PageHeading>
      <div className={`panel stack ${styles.report ?? ""}`}>
        <Report query={report} label={`Loading ${name}`}>
          {({ items, total, limit }) => (
            <>
              {children(items)}
              <Pagination page={page} pages={Math.max(1, Math.ceil(total / limit))} total={total} />
            </>
          )}
        </Report>
      </div>
    </>
  );
}

interface PaginationProps {
  readonly page: number;
  readonly pages: number;
  readonly total: number;
}

function Pagination({ page, pages, total }: PaginationProps) {
  return (
    <nav className={styles.pagination} aria-label="Pages">
      <span>
        Page {page} of {pages}, {total} in total
      </span>
      {page > 1 && <Link to={`?page=${String(Math.min(page - 1, pages))}`}>Newer</Link>}
      {page < pages && <Link to={`?page=${String(page + 1)}`}>Older</Link>}
    </nav>
  );
}
