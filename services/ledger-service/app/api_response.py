from pydantic import BaseModel


class ApiError(BaseModel):
    code: str
    message: str


class ApiResponse[T](BaseModel):
    """The response shape shared by every service."""

    success: bool
    data: T | None = None
    error: ApiError | None = None
    meta: dict[str, object] | None = None


def ok[T](data: T) -> ApiResponse[T]:
    return ApiResponse[T](success=True, data=data)


def fail(code: str, message: str) -> ApiResponse[None]:
    return ApiResponse[None](success=False, error=ApiError(code=code, message=message))
