import { useQuery } from "@tanstack/react-query";
import { getPayment } from "../api/payments";
import { Loading } from "../common/Loading";
import { FailureNotice } from "../common/Notice";
import { CheckoutEnded } from "./CheckoutEnded";
import { paymentQueryKey } from "./use-checkout";

interface TimeUpProps {
  readonly paymentId: string;
  readonly token: string;
}

/**
 * Reads the payment once more before saying that nothing was charged: it may have been paid in another tab.
 * The page shares this query, so a paid or waiting payment replaces this panel by itself.
 */
export function TimeUp({ paymentId, token }: TimeUpProps) {
  const payment = useQuery({
    queryKey: paymentQueryKey(paymentId),
    queryFn: () => getPayment(paymentId, token),
    refetchOnMount: "always",
  });
  if (payment.isFetching || !payment.isFetchedAfterMount) {
    return <Loading label="Checking your payment" blocks={[200]} />;
  }
  if (payment.isError) {
    return (
      <div className="panel">
        <FailureNotice error={payment.error} onRetry={() => void payment.refetch()} />
      </div>
    );
  }
  return <CheckoutEnded reason="expired" />;
}
