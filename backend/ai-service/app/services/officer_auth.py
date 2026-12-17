"""Fail-closed officer authentication integration interface.

This backend currently has no authentication middleware. Production hosts must
install a verifier that validates their session/JWT and returns a trusted
principal. Client-provided IDs, request booleans, and headers are never treated
as authentication evidence.
"""

from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class OfficerPrincipal:
    officer_id: str
    roles: frozenset[str]


class OfficerAuthenticator(Protocol):
    def authenticate_request(self, request) -> OfficerPrincipal | None:
        """Return a trusted officer only after verifying host credentials."""


class UnconfiguredOfficerAuthenticator:
    """Safe default: refuse privileged actions until host auth is connected."""

    def authenticate_request(self, request) -> OfficerPrincipal | None:
        return None
