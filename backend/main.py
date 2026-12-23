"""Single-owner character sheet API. The SQLite database is the source of truth."""
import base64
import binascii
import os
import secrets
import sqlite3
from contextlib import asynccontextmanager, contextmanager
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, model_validator

ROOT = Path(__file__).resolve().parents[1]
ABILITY_KEYS = ("str", "dex", "con", "int", "wis", "cha")
SKILL_KEYS = ("acrobatics", "animal", "arcana", "athletics", "deception", "history", "perception",
              "intimidation", "investigation", "medicine", "nature", "insight", "performance",
              "persuasion", "religion", "sleight", "stealth", "survival")
ShortText = Annotated[str, Field(max_length=200)]
LongText = Annotated[str, Field(max_length=40000)]
CharacterID = Annotated[str, Field(pattern=r"^[a-zA-Z0-9-]{1,100}$")]

class Attack(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: ShortText = ""
    bonus: Annotated[str, Field(max_length=100)] = ""
    damage: ShortText = ""

class Character(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    id: CharacterID
    name: LongText = ""
    className: LongText = ""
    race: LongText = ""
    background: LongText = ""
    alignment: LongText = ""
    player: LongText = ""
    speed: LongText = ""
    hitDice: LongText = ""
    equipment: LongText = ""
    languages: LongText = ""
    features: LongText = ""
    traits: LongText = ""
    ideals: LongText = ""
    bonds: LongText = ""
    flaws: LongText = ""
    notes: LongText = ""
    spells: LongText = ""
    level: int = Field(1, ge=1, le=20)
    xp: int = Field(0, ge=0, le=99999999)
    ac: int = Field(10, ge=0, le=99)
    hpMax: int = Field(0, ge=0, le=99999)
    hp: int = Field(0, ge=0, le=99999)
    tempHp: int = Field(0, ge=0, le=99999)
    inspiration: Literal[0, 1] = 0
    successes: int = Field(0, ge=0, le=3)
    failures: int = Field(0, ge=0, le=3)
    cp: int = Field(0, ge=0, le=999999)
    sp: int = Field(0, ge=0, le=999999)
    ep: int = Field(0, ge=0, le=999999)
    gp: int = Field(0, ge=0, le=999999)
    pp: int = Field(0, ge=0, le=999999)
    abilities: dict[str, Annotated[int, Field(ge=1, le=30)]] = Field(default_factory=lambda: dict.fromkeys(ABILITY_KEYS, 10))
    saves: dict[str, Literal[0, 1]] = Field(default_factory=lambda: dict.fromkeys(ABILITY_KEYS, 0))
    skills: dict[str, Literal[0, 1, 2]] = Field(default_factory=lambda: dict.fromkeys(SKILL_KEYS, 0))
    attacks: list[Attack] = Field(default_factory=list, max_length=50)

    @model_validator(mode="after")
    def validate_character(self):
        if self.hp > self.hpMax:
            raise ValueError("hp exceeds hpMax")
        for values, keys in ((self.abilities, ABILITY_KEYS), (self.saves, ABILITY_KEYS), (self.skills, SKILL_KEYS)):
            if set(values) != set(keys):
                raise ValueError("invalid ability or skill keys")
        return self

class Update(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    character: Character
    revision: int = Field(ge=1)

class Record(BaseModel):
    character: Character
    revision: int

def create_app(db_path: str | Path | None = None, password: str | None = None, username: str | None = None):
    db = Path(db_path or os.environ.get("DND_DB_PATH", "data/characters.db"))
    secret = password if password is not None else os.environ.get("DND_PASSWORD", "")
    user = username if username is not None else os.environ.get("DND_USERNAME", "player")

    @contextmanager
    def connect():
        conn = sqlite3.connect(db, timeout=5)
        try:
            with conn:
                conn.row_factory = sqlite3.Row
                yield conn
        finally:
            conn.close()

    @asynccontextmanager
    async def lifespan(_app):
        if not secret:
            raise RuntimeError("Set DND_PASSWORD before starting the server.")
        db.parent.mkdir(parents=True, exist_ok=True)
        with connect() as conn:
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("""CREATE TABLE IF NOT EXISTS characters (
                id TEXT PRIMARY KEY, payload TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1
            )""")
        yield

    app = FastAPI(title="D&D Character Sheet", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

    @app.middleware("http")
    async def security(request: Request, call_next):
        header = request.headers.get("authorization", "")
        valid = False
        try:
            scheme, token = header.split(" ", 1)
            decoded = base64.b64decode(token, validate=True).decode("utf-8")
            supplied_user, supplied_password = decoded.split(":", 1)
            valid = (scheme.lower() == "basic" and
                     secrets.compare_digest(supplied_user.encode(), user.encode()) and
                     secrets.compare_digest(supplied_password.encode(), secret.encode()))
        except (ValueError, UnicodeError, binascii.Error):
            pass
        if not valid:
            return Response(status_code=401, headers={"WWW-Authenticate": 'Basic realm="D&D Character Sheet", charset="UTF-8"', "Cache-Control": "no-store"})
        if request.method in ("POST", "PUT", "PATCH", "DELETE"):
            origin = request.headers.get("origin")
            if origin:
                parsed = urlsplit(origin)
                if parsed.scheme not in ("http", "https") or parsed.netloc != request.headers.get("host"):
                    return JSONResponse({"detail": "Cross-origin request forbidden"}, status_code=403)
            if request.headers.get("sec-fetch-site") == "cross-site":
                return JSONResponse({"detail": "Cross-site request forbidden"}, status_code=403)
            if request.method in ("POST", "PUT") and request.headers.get("content-type", "").split(";")[0] != "application/json":
                return JSONResponse({"detail": "Expected application/json"}, status_code=415)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
        return response

    def from_row(row):
        return Record(character=Character.model_validate_json(row["payload"]), revision=row["revision"])

    @app.get("/api/characters", response_model=list[Record])
    def list_characters():
        with connect() as conn:
            return [from_row(row) for row in conn.execute("SELECT payload, revision FROM characters ORDER BY rowid")]

    @app.post("/api/characters", response_model=Record, status_code=201)
    def add_character(character: Character):
        try:
            with connect() as conn:
                conn.execute("INSERT INTO characters(id,payload) VALUES (?,?)", (character.id, character.model_dump_json()))
        except sqlite3.IntegrityError:
            raise HTTPException(409, "Character already exists")
        return Record(character=character, revision=1)

    @app.put("/api/characters/{character_id}", response_model=Record)
    def update_character(character_id: str, payload: Update):
        if character_id != payload.character.id:
            raise HTTPException(400, "Character ID mismatch")
        with connect() as conn:
            changed = conn.execute("UPDATE characters SET payload=?,revision=revision+1 WHERE id=? AND revision=?",
                                   (payload.character.model_dump_json(), character_id, payload.revision)).rowcount
            if not changed:
                if conn.execute("SELECT 1 FROM characters WHERE id=?", (character_id,)).fetchone():
                    raise HTTPException(409, "Character changed in another session")
                raise HTTPException(404, "Character not found")
        return Record(character=payload.character, revision=payload.revision+1)

    @app.delete("/api/characters/{character_id}", status_code=204)
    def delete_character(character_id: str, revision: int):
        with connect() as conn:
            changed = conn.execute("DELETE FROM characters WHERE id=? AND revision=?", (character_id, revision)).rowcount
            if not changed:
                raise HTTPException(409, "Character missing or changed in another session")
        return Response(status_code=204)

    @app.get("/api/health")
    def health():
        with connect() as conn:
            conn.execute("SELECT 1").fetchone()
        return {"status": "ok"}

    app.mount("/", StaticFiles(directory=ROOT / "frontend", html=True), name="frontend")
    return app

app = create_app()
