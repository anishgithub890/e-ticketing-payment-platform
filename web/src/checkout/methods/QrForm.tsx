import type { MethodFormProps } from "./payment-method";

interface QrFormProps extends MethodFormProps {
  readonly scheme: "UPI" | "QRIS";
}

function QrForm({ scheme, amount, isWorking, onPay }: QrFormProps) {
  return (
    <button
      type="button"
      disabled={isWorking}
      onClick={() => {
        onPay({ scheme });
      }}
    >
      {isWorking ? "Creating the code…" : `Show ${scheme} code for ${amount}`}
    </button>
  );
}

export function UpiForm(props: MethodFormProps) {
  return <QrForm scheme="UPI" {...props} />;
}

export function QrisForm(props: MethodFormProps) {
  return <QrForm scheme="QRIS" {...props} />;
}
