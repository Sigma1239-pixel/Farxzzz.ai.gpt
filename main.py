"""
main.py
FastAPI application entrypoint for FARXZZ AI backend.

Wires together:
  - auth router      (/api/auth/*)
  - chat/ai router    (/api/chat*)
  - conversations API (/api/conversations*)
  - account/settings API (/api/account/*, /api/settings)
  - health check      (/api/health)
"""
import logging

from fastapi import FastAPI, Depends, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from config import settings
from database import get_db, init_db
from models import Conversation, User
import schemas
import auth
import ai

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("farxzz.main")

settings.validate()

app = FastAPI(title=settings.APP_NAME, debug=settings.DEBUG)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.on_event("startup")
def on_startup():
    init_db()
    logger.info("%s backend started (env=%s, model=%s)", settings.APP_NAME, settings.ENV, settings.AI_MODEL)


# ---------------------------------------------------------------------------
# Global error handling — never leak stack traces or internals to clients.
# ---------------------------------------------------------------------------

@app.exception_handler(SQLAlchemyError)
async def db_error_handler(request, exc):
    logger.exception("Database error")
    return JSONResponse(status_code=500, content={"detail": "Terjadi masalah pada server."})


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request, exc):
    # Surface the first, human-readable validation message rather than a raw trace.
    errors = exc.errors()
    message = errors[0]["msg"] if errors else "Data yang dikirim tidak valid."
    return JSONResponse(status_code=422, content={"detail": message})


@app.exception_handler(Exception)
async def unhandled_error_handler(request, exc):
    logger.exception("Unhandled server error")
    return JSONResponse(status_code=500, content={"detail": "Terjadi masalah pada server."})


# ---------------------------------------------------------------------------
# Routers
# ---------------------------------------------------------------------------

app.include_router(auth.router)
app.include_router(ai.router)


@app.get("/api/health")
def health():
    return {"status": "ok", "app": settings.APP_NAME}


# ---------------------------------------------------------------------------
# Conversations
# ---------------------------------------------------------------------------

conversations_router_prefix = "/api/conversations"


@app.get(conversations_router_prefix, response_model=list[schemas.ConversationResponse])
def list_conversations(
    q: str | None = None,
    limit: int = 30,
    offset: int = 0,
    db: Session = Depends(get_db),
    current_user: User = Depends(auth.get_current_user),
):
    limit = max(1, min(limit, 100))
    query = db.query(Conversation).filter(Conversation.user_id == current_user.id)
    if q:
        query = query.filter(Conversation.title.ilike(f"%{q}%"))
    query = query.order_by(Conversation.updated_at.desc()).offset(offset).limit(limit)
    return query.all()


@app.post(conversations_router_prefix, response_model=schemas.ConversationResponse)
def create_conversation(
    payload: schemas.ConversationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(auth.get_current_user),
):
    conversation = Conversation(user_id=current_user.id, title=payload.title or "New Chat")
    db.add(conversation)
    db.commit()
    db.refresh(conversation)
    return conversation


@app.get(conversations_router_prefix + "/{conversation_id}", response_model=schemas.ConversationDetailResponse)
def get_conversation(
    conversation_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(auth.get_current_user),
):
    conversation = ai._get_owned_conversation(db, conversation_id, current_user)
    return conversation


@app.patch(conversations_router_prefix + "/{conversation_id}", response_model=schemas.ConversationResponse)
def rename_conversation(
    conversation_id: str,
    payload: schemas.ConversationRename,
    db: Session = Depends(get_db),
    current_user: User = Depends(auth.get_current_user),
):
    conversation = ai._get_owned_conversation(db, conversation_id, current_user)
    title = payload.title.strip()
    if not title:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Judul tidak boleh kosong.")
    conversation.title = title[:255]
    db.commit()
    db.refresh(conversation)
    return conversation


@app.delete(conversations_router_prefix + "/{conversation_id}")
def delete_conversation(
    conversation_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(auth.get_current_user),
):
    conversation = ai._get_owned_conversation(db, conversation_id, current_user)
    db.delete(conversation)
    db.commit()
    return {"message": "Percakapan dihapus."}


# ---------------------------------------------------------------------------
# Account / profile / settings
# ---------------------------------------------------------------------------

@app.patch("/api/account/profile", response_model=schemas.UserResponse)
def update_profile(
    payload: schemas.UpdateProfileRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(auth.get_current_user),
):
    if payload.username and payload.username != current_user.username:
        clash = db.query(User).filter(User.username == payload.username).first()
        if clash:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Username sudah digunakan.")
        current_user.username = payload.username
    if payload.email and payload.email != current_user.email:
        clash = db.query(User).filter(User.email == payload.email).first()
        if clash:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email sudah digunakan.")
        current_user.email = payload.email
    db.commit()
    db.refresh(current_user)
    return current_user


@app.post("/api/account/change-password")
def change_password(
    payload: schemas.ChangePasswordRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(auth.get_current_user),
):
    if not auth.verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Password saat ini salah.")
    current_user.password_hash = auth.hash_password(payload.new_password)
    db.commit()
    return {"message": "Password berhasil diubah."}


@app.delete("/api/account")
def delete_account(
    payload: schemas.DeleteAccountRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(auth.get_current_user),
):
    if not auth.verify_password(payload.password, current_user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Password salah.")
    db.delete(current_user)
    db.commit()
    return {"message": "Akun berhasil dihapus."}


@app.patch("/api/settings", response_model=schemas.UserResponse)
def update_settings(
    payload: schemas.UpdateSettingsRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(auth.get_current_user),
):
    data = payload.model_dump(exclude_unset=True)
    if "theme" in data:
        current_user.theme = data["theme"]
    if "ai_model" in data:
        current_user.ai_model = data["ai_model"]
    if "ai_temperature" in data:
        current_user.ai_temperature = str(data["ai_temperature"])
    if "ai_max_tokens" in data:
        current_user.ai_max_tokens = data["ai_max_tokens"]
    if "enter_to_send" in data:
        current_user.enter_to_send = "true" if data["enter_to_send"] else "false"
    if "auto_scroll" in data:
        current_user.auto_scroll = "true" if data["auto_scroll"] else "false"
    if "save_history" in data:
        current_user.save_history = "true" if data["save_history"] else "false"
    db.commit()
    db.refresh(current_user)
    return current_user
