import logging
from uuid import UUID

from fastapi import APIRouter, Depends, Response

from app.common.api_response import ApiModel, ApiResponse, ErrorResponse, ok
from app.common.client_auth import PAYMENT_SERVICE, ClientHashes, require_client
from app.common.database import Database
from app.common.errors import ApiError
from app.journals.events import PaymentEvent
from app.journals.journal_store import post_journal
from app.journals.posting_rules import posting_for

logger = logging.getLogger(__name__)


class PostedJournal(ApiModel):
    journal_id: UUID


def journal_routes(database: Database, clients: ClientHashes) -> APIRouter:
    router = APIRouter(
        prefix="/internal",
        dependencies=[Depends(require_client(clients, PAYMENT_SERVICE))],
        responses={"4XX": {"model": ErrorResponse}, 503: {"model": ErrorResponse}},
    )

    @router.post(
        "/events",
        summary="Post a payment event",
        status_code=201,
        responses={200: {"model": ApiResponse[PostedJournal], "description": "Already posted"}},
    )
    def receive_event(event: PaymentEvent, response: Response) -> ApiResponse[PostedJournal]:
        context = {
            "eventId": event.event_id,
            "orderId": event.data.order_id,
            "paymentId": event.data.payment_id,
            "transactionNo": event.data.transaction_no,
        }
        try:
            journal_id, is_new = post_journal(database, event, posting_for(event))
        except ApiError as error:
            # Money was reported that the books cannot accept, so a person must look at it.
            logger.error("Event refused with %s", error.code, extra={"context": context})
            raise
        except Exception:
            # The error itself is logged by the error handlers. This line says which payment it was.
            logger.error("Posting failed", extra={"context": context})
            raise
        logger.info(
            "Journal posted" if is_new else "Event was already posted",
            extra={"context": {**context, "journalId": journal_id}},
        )
        response.status_code = 201 if is_new else 200
        return ok(PostedJournal(journal_id=journal_id))

    return router
