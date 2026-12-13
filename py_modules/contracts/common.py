"""Common pure-stdlib contract primitives and decorators."""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, TypeVar

_T = TypeVar("_T", bound=type[Any])


@dataclass(frozen=True)
class FieldMeta:
    """Metadata attached via typing.Annotated for codegen bounds and UI hints."""

    min: float | int | None = None
    max: float | int | None = None
    step: float | int | None = None
    options: tuple[str, ...] | None = None
    description: str | None = None
    deprecated_alias: str | None = None


def contract(*, passthrough: bool = False) -> Callable[[_T], _T]:
    """Mark a dataclass contract as strict (passthrough=False) or loose (passthrough=True)."""

    def decorator(cls: _T) -> _T:
        cls.__is_contract__ = True
        cls.__contract_passthrough__ = passthrough
        return cls

    return decorator


@contract(passthrough=False)
@dataclass
class RpcError:
    """Structured RPC error payload."""

    code: str
    message: str
    retryable: bool = False
    details: dict[str, Any] | None = None


@contract(passthrough=False)
@dataclass
class RpcEnvelope:
    """Uniform RPC response envelope."""

    ok: bool
    data: Any | None = None
    error: RpcError | None = None


@contract(passthrough=False)
@dataclass
class RpcResult:
    """Standardized RPC acknowledgment response."""

    ok: bool
    error: str | None = None
