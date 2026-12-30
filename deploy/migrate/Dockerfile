# All database migrations of one release, so they always match its services.
FROM ghcr.io/amacneil/dbmate:2.39.0
COPY services/ticket-service/db/migrations /migrations/ticket
COPY services/payment-service/db/migrations /migrations/payment
COPY services/ledger-service/db/migrations /migrations/ledger
COPY deploy/migrate/migrate.sh /migrate.sh
USER 10001
ENTRYPOINT ["sh", "/migrate.sh"]
