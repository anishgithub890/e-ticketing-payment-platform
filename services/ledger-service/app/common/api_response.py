from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel


class ApiModel(BaseModel):
    """Python names inside the service, camelCase names in JSON. Unknown fields are refused."""

    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, extra="forbid", frozen=True
    )


class ErrorBody(BaseModel):
    code: str
    message: str
    details: list[str] = []


class ErrorMeta(ApiModel):
    correlation_id: str


class PageMeta(ApiModel):
    total: int
    page: int
    limit: int


class ApiResponse[T, M = None](BaseModel):
    """The response shape shared by every service."""

    success: bool
    data: T | None = None
    error: ErrorBody | None = None
    meta: M | None = None


type ErrorResponse = ApiResponse[None, ErrorMeta]


def ok[T](data: T) -> ApiResponse[T]:
    return ApiResponse[T](success=True, data=data)


def ok_page[T](data: T, meta: PageMeta) -> ApiResponse[T, PageMeta]:
    return ApiResponse[T, PageMeta](success=True, data=data, meta=meta)
