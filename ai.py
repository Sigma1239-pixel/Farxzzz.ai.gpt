"""
ai.py
Ollama integration and the /api/chat* streaming endpoints.

Architecture (per spec):
    Frontend -> Backend API (this file) -> Ollama -> Local AI model

The browser never talks to Ollama directly, and no API key is required from
the user — the model is configured entirely via the AI_MODEL environment
variable (see config.py).
"""
import json
import logging
from typing import AsyncGenerator, Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from config import settings
from database import get_db
from models import Conversation, Message, User
from auth import get_current_user
from schemas import ChatRequest, RegenerateRequest

logger = logging.getLogger("farxzz.ai")

router = APIRouter(prefix="/api/chat", tags=["chat"])

OLLAMA_ERROR_MESSAGE = "AI server sedang tidak tersedia. Silakan coba lagi."


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def _auto_title(text: str, max_len: int = 48) -> str:
    cleaned = " ".join(text.strip().split())
    if len(cleaned) <= max_len:
        return cleaned or "New Chat"
    return cleaned[:max_len].rstrip() + "…"


async def _stream_from_ollama(
    messages: list[dict],
    model: str,
    temperature: float,
    max_tokens: int,
) -> AsyncGenerator[str, None]:
    """Yields incremental text chunks from Ollama's streaming chat API."""
    url = f"{settings.OLLAMA_BASE_URL.rstrip('/')}/api/chat"
    body = {
        "model": model,
        "messages": messages,
        "stream": True,
        "options": {
            "temperature": temperature,
            "num_predict": max_tokens,
        },
    }
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(120.0, connect=10.0)) as client:
            async with client.stream("POST", url, json=body) as response:
                if response.status_code != 200:
                    logger.warning("Ollama returned status %s", response.status_code)
                    raise ConnectionError("ollama_bad_status")
                async for line in response.aiter_lines():
                    if not line:
                        continue
                    try:
                        chunk = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    if chunk.get("error"):
                        logger.warning("Ollama error chunk: %s", chunk.get("error"))
                        raise ConnectionError("ollama_error_chunk")
                    piece = chunk.get("message", {}).get("content", "")
                    if piece:
                        yield piece
                    if chunk.get("done"):
                        break
    except (httpx.ConnectError, httpx.ReadTimeout, httpx.ConnectTimeout, ConnectionError) as exc:
        logger.warning("Could not reach Ollama at %s: %s", url, exc)
        raise ConnectionError("ollama_unreachable") from exc


def _build_history(conversation: Conversation) -> list[dict]:
    history = [{"role": "system", "content": settings.AI_SYSTEM_PROMPT}]
    for m in conversation.messages:
        if m.role in ("user", "assistant"):
            history.append({"role": m.role, "content": m.content})
    return history


def _get_owned_conversation(db: Session, conversation_id: str, user: User) -> Conversation:
    conversation = db.get(Conversation, conversation_id)
    if conversation is None or conversation.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Percakapan tidak ditemukan.")
    return conversation


async def _generate_and_persist(
    request: Request,
    db: Session,
    conversation: Conversation,
    model: str,
    temperature: float,
    max_tokens: int,
) -> AsyncGenerator[str, None]:
    """Runs the Ollama stream, forwards SSE chunks to the client, and always
    persists whatever assistant text was produced (even on client disconnect)."""
    history = _build_history(conversation)
    accumulated = ""

    yield _sse("start", {"conversation_id": conversation.id})

    try:
        async for piece in _stream_from_ollama(history, model, temperature, max_tokens):
            if await request.is_disconnected():
                break
            accumulated += piece
            yield _sse("chunk", {"content": piece})
    except ConnectionError:
        yield _sse("error", {"message": OLLAMA_ERROR_MESSAGE})
    except Exception:  # noqa: BLE001 — never leak internals to the client
        logger.exception("Unexpected error while streaming AI response")
        yield _sse("error", {"message": OLLAMA_ERROR_MESSAGE})
    finally:
        if accumulated.strip():
            assistant_msg = Message(
                conversation_id=conversation.id,
                role="assistant",
                content=accumulated,
            )
            db.add(assistant_msg)
            db.commit()
            db.refresh(assistant_msg)
            yield _sse("done", {"message_id": assistant_msg.id, "conversation_id": conversation.id})
        else:
            yield _sse("done", {"message_id": None, "conversation_id": conversation.id})


@router.post("")
async def chat(
    payload: ChatRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if payload.conversation_id:
        conversation = _get_owned_conversation(db, payload.conversation_id, current_user)
    else:
        conversation = Conversation(user_id=current_user.id, title="New Chat")
        db.add(conversation)
        db.commit()
        db.refresh(conversation)

    is_first_message = len(conversation.messages) == 0

    user_msg = Message(conversation_id=conversation.id, role="user", content=payload.message)
    db.add(user_msg)
    if is_first_message or conversation.title == "New Chat":
        conversation.title = _auto_title(payload.message)
    db.commit()
    db.refresh(conversation)

    model = payload.model or current_user.ai_model or settings.AI_MODEL
    temperature = payload.temperature if payload.temperature is not None else float(current_user.ai_temperature)
    max_tokens = payload.max_tokens or current_user.ai_max_tokens or settings.AI_DEFAULT_MAX_TOKENS

    generator = _generate_and_persist(request, db, conversation, model, temperature, max_tokens)
    return StreamingResponse(generator, media_type="text/event-stream")


@router.post("/regenerate")
async def regenerate(
    payload: RegenerateRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    conversation = _get_owned_conversation(db, payload.conversation_id, current_user)

    # Drop the trailing assistant message (if any) so we regenerate fresh.
    if conversation.messages and conversation.messages[-1].role == "assistant":
        last = conversation.messages[-1]
        db.delete(last)
        db.commit()
        db.refresh(conversation)

    if not conversation.messages or conversation.messages[-1].role != "user":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tidak ada pesan pengguna untuk di-regenerate.",
        )

    model = payload.model or current_user.ai_model or settings.AI_MODEL
    temperature = payload.temperature if payload.temperature is not None else float(current_user.ai_temperature)
    max_tokens = payload.max_tokens or current_user.ai_max_tokens or settings.AI_DEFAULT_MAX_TOKENS

    generator = _generate_and_persist(request, db, conversation, model, temperature, max_tokens)
    return StreamingResponse(generator, media_type="text/event-stream")
