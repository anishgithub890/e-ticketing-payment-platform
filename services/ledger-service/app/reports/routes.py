from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import AwareDatetime

from app.common.api_response import ApiResponse, ErrorResponse, PageMeta, ok, ok_page
from app.common.client_auth import TICKET_SERVICE, ClientHashes, require_client
from app.common.database import Database
from app.reports.queries import Journal, TrialBalance, list_journals, trial_balance


def report_routes(database: Database, clients: ClientHashes) -> APIRouter:
    """Read-only routes for the backoffice, which the Ticket Service fronts."""
    router = APIRouter(
        prefix="/internal",
        dependencies=[Depends(require_client(clients, TICKET_SERVICE))],
        responses={"4XX": {"model": ErrorResponse}, 503: {"model": ErrorResponse}},
    )

    @router.get("/journal-entries", summary="Journals with their lines, newest first")
    def journals(
        page: Annotated[int, Query(ge=1, le=1_000_000)] = 1,
        limit: Annotated[int, Query(ge=1, le=100)] = 20,
    ) -> ApiResponse[list[Journal], PageMeta]:
        return ok_page(*list_journals(database, page, limit))

    @router.get("/trial-balance", summary="Debit and credit totals per account up to a time")
    def balance(before: Annotated[AwareDatetime, Query()]) -> ApiResponse[TrialBalance]:
        return ok(trial_balance(database, before))

    return router
