import { useEffect, useRef } from "react";
import { useLocation } from "react-router";

interface PageHeadingProps {
  readonly children: string;
}

/** Names the page. After a move inside the app it takes focus, so screen readers announce the new page. */
export function PageHeading({ children }: PageHeadingProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const isFirstPage = useLocation().key === "default";
  useEffect(() => {
    document.title = `${children} | E-Ticketing`;
    if (!isFirstPage) {
      window.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
    }
  }, [children, isFirstPage]);
  return (
    <h1 ref={heading} tabIndex={-1}>
      {children}
    </h1>
  );
}
