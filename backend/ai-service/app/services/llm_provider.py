"""Provider abstraction for optional LLM-generated explanations.

The Phase 2 business logic does not depend on a specific provider.  When an
Anthropic API credential is configured, ``build_llm_provider`` returns an
Anthropic implementation.  Otherwise it returns ``None`` and callers use the
same deterministic explanation fallback used in tests and offline operation.
"""

from __future__ import annotations

import logging
import os
from abc import ABC, abstractmethod
from typing import Any

logger = logging.getLogger(__name__)


class ExplanationProvider(ABC):
    """Generate an explanation from already-supplied ML prediction data."""

    @abstractmethod
    def explain_delay(
        self,
        *,
        parcel_id: str,
        project_id: str | None,
        delay_days: float | None,
        reasons: list[str],
    ) -> str:
        """Return a plain-language explanation without changing ML values."""


class AnthropicExplanationProvider(ExplanationProvider):
    """Anthropic-backed explanation provider.

    Only parcel/project identifiers, delay duration, and ML reasons are sent;
    contact details and landowner names are deliberately excluded.
    """

    def __init__(self, client: Any, model: str, max_tokens: int = 512) -> None:
        self.client = client
        self.model = model
        self.max_tokens = max_tokens

    def explain_delay(
        self,
        *,
        parcel_id: str,
        project_id: str | None,
        delay_days: float | None,
        reasons: list[str],
    ) -> str:
        reason_text = "; ".join(reasons) if reasons else "No ML-provided reason"
        duration_text = "not supplied" if delay_days is None else f"{delay_days:g} days"
        prompt = (
            "Explain an ML-provided land-acquisition delay prediction for a land "
            "acquisition officer. Use only the supplied facts. Do not create or "
            "change predictions, legal conclusions, dependency relationships, or "
            "resolution claims. Keep the answer to two concise sentences.\n\n"
            f"Parcel ID: {parcel_id}\n"
            f"Project ID: {project_id or 'not supplied'}\n"
            f"Predicted delay duration: {duration_text}\n"
            f"ML-provided reasons: {reason_text}"
        )
        response = self.client.messages.create(
            model=self.model,
            max_tokens=self.max_tokens,
            output_config={"effort": "low"},
            messages=[{"role": "user", "content": prompt}],
        )
        text_blocks = [block.text.strip() for block in response.content if block.type == "text"]
        explanation = " ".join(block for block in text_blocks if block)
        if not explanation:
            raise RuntimeError("LLM returned no explanation text")
        return explanation


def build_llm_provider() -> ExplanationProvider | None:
    """Build the configured provider, or ``None`` for deterministic fallback.

    The official Anthropic SDK is imported lazily so Phase 2 works without a
    network credential or SDK installation.  Set ``ANTHROPIC_API_KEY`` (or use
    the SDK-supported ``ant auth login`` profile) to enable LLM explanations.
    ``AI_LLM_ENABLED=false`` explicitly disables outbound calls.
    """
    if os.getenv("AI_LLM_ENABLED", "true").strip().lower() in {"0", "false", "no", "off"}:
        return None
    try:
        import anthropic

        # The SDK resolves ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, or the
        # local `ant auth login` profile.  Construction fails cleanly when no
        # credential is configured, in which case deterministic fallback is used.
        client = anthropic.Anthropic()
        return AnthropicExplanationProvider(
            client=client,
            model=os.getenv("ANTHROPIC_MODEL", "claude-opus-5-5"),
        )
    except Exception as exc:  # pragma: no cover - depends on local credentials/SDK
        logger.warning("LLM provider unavailable; using deterministic fallback: %s", exc)
        return None
