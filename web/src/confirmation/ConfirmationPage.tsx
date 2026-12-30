import { Link, Navigate, useParams } from "react-router";
import { CheckoutEnded } from "../checkout/CheckoutEnded";
import { useCheckout } from "../checkout/use-checkout";
import { Loading } from "../common/Loading";
import { FailureNotice } from "../common/Notice";
import { PageHeading } from "../common/PageHeading";
import { Receipt } from "./Receipt";
import { IssuedTickets } from "./tickets/IssuedTickets";

export function ConfirmationPage() {
  const { orderId = "" } = useParams();
  const checkout = useCheckout(orderId, true);
  if (checkout.kind === "ready") {
    const { order, payment, token } = checkout;
    if (payment.transaction === null) {
      return <Navigate to={`/checkout/${orderId}`} replace />;
    }
    return (
      <>
        <div className="no-print">
          <PageHeading>Payment complete</PageHeading>
          <Receipt order={order} payment={payment} />
        </div>
        <IssuedTickets
          orderId={orderId}
          token={token}
          isPaid={order.status === "PAID"}
          transactionNo={payment.transaction.transactionId}
        />
        <p className="no-print">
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
