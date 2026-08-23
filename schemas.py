"""
schemas.py
Pydantic schemas used for request validation and response serialization.
"""
import re
from datetime import datetime
from typing import Optional, List

from pydantic import BaseModel, EmailStr, field_validator, ConfigDict

USERNAME_RE = re.compile(r"^[a-zA-Z0-9_]{3,30}$")


# ---------- Auth ----------

class RegisterRequest(BaseModel):
    username: str
    email: EmailStr
    password: str
    confirm_password: str

    @field_validator("username")
    @classmethod
    def validate_username(cls, v: str) -> str:
        if not USERNAME_RE.match(v):
            raise ValueError(
                "Username harus 3-30 karakter, hanya huruf, angka, dan underscore."
            )
        return v

    @field_validator("password")
    @classmethod
    def validate_password(cls, v: str) -> str:
        if len(v) < 8:
            raise ValueError("Password minimal 8 karakter.")
        if not re.search(r"[A-Za-z]", v) or not re.search(r"[0-9]", v):
            raise ValueError("Password harus mengandung huruf dan angka.")
        return v

    @field_validator("confirm_password")
    @classmethod
    def validate_confirm(cls, v: str, info) -> str:
        password = info.data.get("password")
        if password is not None and v != password:
            raise ValueError("Konfirmasi password tidak cocok.")
        return v


class LoginRequest(BaseModel):
    identifier: str  # username or email
    password: str
    remember_me: bool = False


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, v: str) -> str:
        if len(v) < 8:
            raise ValueError("Password minimal 8 karakter.")
        if not re.search(r"[A-Za-z]", v) or not re.search(r"[0-9]", v):
            raise ValueError("Password harus mengandung huruf dan angka.")
        return v


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    username: str
    email: str
    created_at: datetime
    theme: str
    ai_model: Optional[str] = None
    ai_temperature: str
    ai_max_tokens: int
    enter_to_send: str
    auto_scroll: str
    save_history: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserResponse


class UpdateProfileRequest(BaseModel):
    username: Optional[str] = None
    email: Optional[EmailStr] = None

    @field_validator("username")
    @classmethod
    def validate_username(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and not USERNAME_RE.match(v):
            raise ValueError(
                "Username harus 3-30 karakter, hanya huruf, angka, dan underscore."
            )
        return v


class UpdateSettingsRequest(BaseModel):
    theme: Optional[str] = None
    ai_model: Optional[str] = None
    ai_temperature: Optional[float] = None
    ai_max_tokens: Optional[int] = None
    enter_to_send: Optional[bool] = None
    auto_scroll: Optional[bool] = None
    save_history: Optional[bool] = None

    @field_validator("theme")
    @classmethod
    def validate_theme(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in ("light", "dark", "system"):
            raise ValueError("Theme harus 'light', 'dark', atau 'system'.")
        return v

    @field_validator("ai_temperature")
    @classmethod
    def validate_temperature(cls, v: Optional[float]) -> Optional[float]:
        if v is not None and not (0.0 <= v <= 2.0):
            raise ValueError("Temperature harus antara 0.0 dan 2.0.")
        return v

    @field_validator("ai_max_tokens")
    @classmethod
    def validate_max_tokens(cls, v: Optional[int]) -> Optional[int]:
        if v is not None and not (16 <= v <= 8192):
            raise ValueError("Max tokens harus antara 16 dan 8192.")
        return v


class DeleteAccountRequest(BaseModel):
    password: str


# ---------- Conversations ----------

class ConversationCreate(BaseModel):
    title: Optional[str] = "New Chat"


class ConversationRename(BaseModel):
    title: str


class MessageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    role: str
    content: str
    created_at: datetime


class ConversationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    title: str
    created_at: datetime
    updated_at: datetime


class ConversationDetailResponse(ConversationResponse):
    messages: List[MessageResponse] = []


# ---------- Chat ----------

class ChatRequest(BaseModel):
    conversation_id: Optional[str] = None
    message: str
    model: Optional[str] = None
    temperature: Optional[float] = None
    max_tokens: Optional[int] = None

    @field_validator("message")
    @classmethod
    def validate_message(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Pesan tidak boleh kosong.")
        if len(v) > 8000:
            raise ValueError("Pesan terlalu panjang (maksimum 8000 karakter).")
        return v


class RegenerateRequest(BaseModel):
    conversation_id: str
    model: Optional[str] = None
    temperature: Optional[float] = None
    max_tokens: Optional[int] = None
