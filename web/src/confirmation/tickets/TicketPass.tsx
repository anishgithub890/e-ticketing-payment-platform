import { QRCodeSVG } from "qrcode.react";
import { cx } from "../../common/cx";
import type { AdmissionPass } from "./admission-pass";
import { QR_SETTINGS } from "./qr-squares";
import styles from "./TicketPass.module.css";

const CODE_SIZE = 208;

interface TicketPassProps {
  readonly pass: AdmissionPass;
  readonly isWorking: boolean;
  readonly onDownload: () => void;
}

export function TicketPass({ pass, isWorking, onDownload }: TicketPassProps) {
  return (
    <li className={styles.item}>
      <article className={cx(styles.pass, styles[pass.code.toLowerCase()])} aria-label={`${pass.category}, ${pass.position}`}>
        <div className={styles.face}>
          <div>
            <h3>{pass.category}</h3>
            <p className={styles.price}>{pass.price}</p>
            <p>{pass.position}</p>
          </div>
          <dl className={styles.facts}>
            {pass.facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className={styles.stub}>
          <QRCodeSVG
            value={pass.admissionCode}
            size={CODE_SIZE}
            {...QR_SETTINGS}
            title={`Admission code of ticket ${pass.ticketNo}`}
          />
          <p className={styles.number}>{pass.ticketNo}</p>
          <p className="quiet">Show this code at the entrance. It is not a payment code.</p>
        </div>
      </article>
      <button type="button" className="secondary no-print" disabled={isWorking} onClick={onDownload}>
        Download PDF <span className="visually-hidden">of ticket {pass.ticketNo}</span>
      </button>
    </li>
  );
}
