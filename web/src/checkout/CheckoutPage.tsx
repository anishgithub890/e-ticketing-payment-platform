import { createElement } from "react";
import { Navigate, useParams } from "react-router";
import { Loading } from "../common/Loading";
import { FailureNotice } from "../common/Notice";
import { PageHeading } from "../common/PageHeading";
import { useSecondsLeft } from "../common/use-seconds-left";
import { OrderSummary } from "../tickets/OrderSummary";
import { CheckoutEnded } from "./CheckoutEnded";
import { HoldCountdown } from "./HoldCountdown";
import { PayPanel } from "./PayPanel";
import { waitingPanelFor } from "./methods/registry";
import { type Checkout, useCheckout } from "./use-checkout";

export function CheckoutPage() {
  const { orderId = "" } = useParams();
  const checkout = useCheckout(orderId);
  if (checkout.kind === "ready" && checkout.payment.status === "SUCCEEDED") {
    return <Navigate to={`/confirmation/${orderId}`} replace />;
  }
  return (
    <>
      <PageHeading>Checkout</PageHeading>
      <div className="columns">
        <CheckoutContent checkout={checkout} />
      </div>
    </>
  );
}

function CheckoutContent({ checkout }: { readonly checkout: Checkout }) {
  switch (checkout.kind) {
    case "loading":
      return <Loading label="Loading your order" blocks={[360]} />;
    case "failed":
      return (
        <div className="panel">
          <FailureNotice error={checkout.error} onRetry={checkout.retry} />
        </div>
      );
    case "ended":
      return <CheckoutEnded reason={checkout.reason} />;
    case "ready":
      return <OpenCheckout {...checkout} />;
  }
}

function OpenCheckout({ order, payment, token }: Extract<Checkout, { kind: "ready" }>) {
  const secondsLeft = useSecondsLeft(order.expiresAt, order.clockOffsetMs);
  const isWaiting = payment.status === "PROCESSING";
  return (
    <>
      {/* A started payment counts even if the hold ends, so a countdown would only worry people. */}
      {!isWaiting && <HoldCountdown secondsLeft={secondsLeft} />}
      {isWaiting ? (
        <div className="panel">
          {createElement(waitingPanelFor(payment), { payment, clockOffsetMs: order.clockOffsetMs })}
        </div>
      ) : (
        <PayPanel payment={payment} token={token} isTimeUp={secondsLeft === 0} />
      )}
      <OrderSummary lines={order.items} totalMinor={order.totalMinor} currency={order.currency} />
    </>
  );
}
