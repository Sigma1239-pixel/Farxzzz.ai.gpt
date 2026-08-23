"""
config.py
Central configuration for FARXZZ AI backend.
All secrets/config come from environment variables (.env) — nothing is hard-coded.
"""
import os
from dotenv import load_dotenv

load_dotenv()


def _get_bool(name: str, default: str) -> bool:
    return os.getenv(name, default).strip().lower() in ("1", "true", "yes", "on")


def _get_list(name: str, default: str) -> list[str]:
    raw = os.getenv(name, default)
    return [item.strip() for item in raw.split(",") if item.strip()]


class Settings:
    # --- App ---
    APP_NAME: str = os.getenv("APP_NAME", "FARXZZ AI")
    ENV: str = os.getenv("ENV", "development")
    DEBUG: bool = _get_bool("DEBUG", "true")

    # --- Database ---
    DATABASE_URL: str = os.getenv("DATABASE_URL", "sqlite:///../data/farxzz.db")

    # --- Auth / JWT ---
    JWT_SECRET: str = os.getenv("JWT_SECRET", "")
    JWT_ALGORITHM: str = os.getenv("JWT_ALGORITHM", "HS256")
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60"))
    REMEMBER_ME_EXPIRE_DAYS: int = int(os.getenv("REMEMBER_ME_EXPIRE_DAYS", "30"))

    # --- CORS ---
    CORS_ORIGINS: list[str] = _get_list("CORS_ORIGINS", "http://localhost:5500,http://127.0.0.1:5500,http://localhost:8080")

    # --- Ollama / AI ---
    OLLAMA_BASE_URL: str = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434")
    AI_MODEL: str = os.getenv("AI_MODEL", "deepseek-r1")
    AI_DEFAULT_TEMPERATURE: float = float(os.getenv("AI_DEFAULT_TEMPERATURE", "0.7"))
    AI_DEFAULT_MAX_TOKENS: int = int(os.getenv("AI_DEFAULT_MAX_TOKENS", "2048"))
    AI_SYSTEM_PROMPT: str = os.getenv(
        "AI_SYSTEM_PROMPT",
        "Kamu adalah FARXZZ AI, asisten AI general-purpose yang membantu pengguna dalam "
        "tanya jawab, belajar, matematika, coding, debugging, menulis, meringkas, "
        "menerjemahkan, brainstorming, analisis teks, dan pekerjaan sehari-hari. "
        "Jawablah dengan jelas dan jujur, akui bila kamu tidak tahu sesuatu, dan jangan "
        "mengarang fakta. Tolak permintaan yang ilegal, berbahaya, atau dapat merugikan "
        "orang lain (misalnya pencurian akun, malware, penipuan, atau pencurian kredensial), "
        "dan tawarkan alternatif yang aman bila memungkinkan. Untuk permintaan yang ambigu "
        "namun berpotensi aman, minta klarifikasi terlebih dahulu.",
    )

    # --- Rate limiting (simple in-memory, dev-grade) ---
    RATE_LIMIT_AUTH_MAX: int = int(os.getenv("RATE_LIMIT_AUTH_MAX", "10"))
    RATE_LIMIT_AUTH_WINDOW_SECONDS: int = int(os.getenv("RATE_LIMIT_AUTH_WINDOW_SECONDS", "60"))

    def validate(self) -> None:
        if not self.JWT_SECRET or self.JWT_SECRET == "change-me":
            if self.ENV == "production":
                raise RuntimeError(
                    "JWT_SECRET belum diatur dengan aman. Set JWT_SECRET di file .env "
                    "sebelum menjalankan di production."
                )


settings = Settings()
