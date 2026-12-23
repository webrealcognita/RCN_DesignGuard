"""Text PostgreSQL cannot hold (NUL characters, lone surrogates) is cleaned on the way in, never a server error."""
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from app import db


def test_unstorable_characters_are_cleaned_in_text_and_json():
    with db.get_engine().connect() as conn:
        assert conn.execute(sa.text("SELECT CAST(:v AS text)"), {"v": "a\x00b \ud800 m²"}).scalar() == "ab ? m²"
        doc = {"note": ["a\x00b", {"k\x00": "\ud800 😀"}], "n": 1.5, "none": None}
        stored = conn.execute(sa.select(sa.cast(sa.literal(doc, JSONB), JSONB))).scalar()
        assert stored == {"note": ["ab", {"k": "? 😀"}], "n": 1.5, "none": None}
