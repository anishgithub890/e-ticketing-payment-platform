import SwaggerUIBundle from "swagger-ui-dist/swagger-ui-bundle.js";
import SwaggerUIStandalonePreset from "swagger-ui-dist/swagger-ui-standalone-preset.js";
import "swagger-ui-dist/swagger-ui.css";
import ledgerService from "../../../contracts/ledger-service.json?url";
import paymentService from "../../../contracts/payment-service.json?url";
import ticketService from "../../../contracts/ticket-service.json?url";

/** The same files that the services' tests compare with their real API. */
SwaggerUIBundle({
  dom_id: "#docs",
  urls: [
    { name: "Ticket Service", url: ticketService },
    { name: "Payment Service", url: paymentService },
    { name: "Ledger Service (private)", url: ledgerService },
  ],
  presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],
  layout: "StandaloneLayout",
});
