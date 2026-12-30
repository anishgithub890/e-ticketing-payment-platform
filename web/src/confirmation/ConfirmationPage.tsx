import { Link, Navigate, useParams } from "react-router";
import { CheckoutEnded } from "../checkout/CheckoutEnded";
import { useCheckout } from "../checkout/use-checkout";
import { Loading } from "../common/Loading";
import { FailureNotice } from "../common/Notice";
import { PageHeading } from "../common/PageHeading";
import { Receipt } from "./Receipt";

export function ConfirmationPage() {
  const { orderId = "" } = useParams();
  const checkout = useCheckout(orderId, true);
  if (checkout.kind === "ready" && checkout.payment.transaction === null) {
    return <Navigate to={`/checkout/${orderId}`} replace />;
  }
  if (checkout.kind === "ready") {
    return (
      <>
        <PageHeading>Payment complete</PageHeading>
        <Receipt order={checkout.order} payment={checkout.payment} />
        <p>
          <Link to="/">Buy more tickets</Link>
        </p>
      </>
    );
  }
  return (
    <>
      <PageHeading>Your order</PageHeading>
      <div className="columns">
        {checkout.kind === "loading" && <Loading label="Loading your receipt" blocks={[360]} />}
        {checkout.kind === "ended" && <CheckoutEnded reason={checkout.reason} />}
        {checkout.kind === "failed" && (
          <div className="panel">
            <FailureNotice error={checkout.error} onRetry={checkout.retry} />
          </div>
        )}
      </div>
    </>
  );
}
