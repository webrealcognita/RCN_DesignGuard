"""Product ranges: a builder's designs (footprint, height, storeys, bedrooms, base price, living side, mirror).

An edit makes a range a draft again (version + 1); someone other than the last editor reviews it, and only a
reviewed range is matched to real lots. The training range is the V4 prototype's fictional designs: it is never
reviewed and is used only by training assessments."""
import sqlalchemy as sa

from . import db
from .common import STALE, Problem, new_id, now, who

TRAINING_NAME = "RCN demo range (fictional)"
TRAINING_PRODUCTS = [
    {"name": "RCN Aspire 190", "type": "Single family", "width": 10.5, "depth": 19, "area": 190, "height": 4.5,
     "storeys": 1, "beds": 3, "base": 275000, "living": "rear", "mirror": True, "mirrorCost": 1500},
    {"name": "RCN Horizon 230", "type": "Single family", "width": 11.6, "depth": 21, "area": 230, "height": 4.8,
     "storeys": 1, "beds": 4, "base": 322000, "living": "left", "mirror": True, "mirrorCost": 2000},
    {"name": "RCN Summit 280", "type": "Single family", "width": 10.4, "depth": 16.8, "area": 280, "height": 7.6,
     "storeys": 2, "beds": 4, "base": 388000, "living": "rear", "mirror": True, "mirrorCost": 2000},
    {"name": "RCN Dual 260", "type": "Dual key", "width": 12.5, "depth": 22, "area": 260, "height": 4.7,
     "storeys": 1, "beds": 5, "base": 372000, "living": "right", "mirror": False, "mirrorCost": 0},
    {"name": "RCN Compact 155", "type": "Single family", "width": 8.5, "depth": 17, "area": 155, "height": 4.4,
     "storeys": 1, "beds": 3, "base": 242000, "living": "rear", "mirror": True, "mirrorCost": 1000},
]
SUMMARY = ("id", "name", "client", "training", "status", "version", "last_editor", "reviewed_by", "reviewed_at",
           "updated_at")


def get(conn, cid: str, lock: bool = False):
    q = sa.select(db.catalogues).where(db.catalogues.c.id == cid)
    row = conn.execute(q.with_for_update() if lock else q).mappings().first()
    if row is None:
        raise Problem(404, "Product range not found.")
    return row


def view(conn, cid: str) -> dict:
    return dict(get(conn, cid))


def list_all(conn) -> list[dict]:
    rows = conn.execute(sa.select(db.catalogues).order_by(db.catalogues.c.training, db.catalogues.c.name)).mappings()
    return [{k: r[k] for k in SUMMARY} | {"designs": len(r["products"])} for r in rows]


def create(conn, name: str, client: str, products: list[dict], user: dict | None, training: bool = False) -> str:
    me, cid, t = who(user), new_id(), now()
    conn.execute(db.catalogues.insert().values(
        id=cid, name=name, client=client, training=training, products=products, status="DRAFT", version=1,
        last_editor=me["name"], last_editor_id=me["id"], created_at=t, updated_at=t))
    return cid


def training_range(conn, user: dict | None) -> str:
    row = conn.execute(sa.select(db.catalogues.c.id).where(db.catalogues.c.training.is_(True))
                       .order_by(db.catalogues.c.created_at)).first()
    return row[0] if row else create(conn, TRAINING_NAME, "", TRAINING_PRODUCTS, user, training=True)


def update(conn, cid: str, expected: int, name: str, client: str, products: list[dict], user: dict | None) -> None:
    row = get(conn, cid, lock=True)
    if row["version"] != expected:
        raise Problem(409, STALE)
    if row["training"]:
        raise Problem(409, "The training range is fixed: make your own range for real designs.")
    me = who(user)
    conn.execute(db.catalogues.update().where(db.catalogues.c.id == cid).values(
        name=name, client=client, products=products, status="DRAFT", version=row["version"] + 1,
        last_editor=me["name"], last_editor_id=me["id"], reviewed_by=None, reviewed_by_id=None, reviewed_at=None,
        updated_at=now()))


def review(conn, cid: str, expected: int, user: dict | None) -> None:
    row = get(conn, cid, lock=True)
    if row["version"] != expected:
        raise Problem(409, STALE)
    if row["training"]:
        raise Problem(409, "The training range is fictional and can never be reviewed.")
    if row["status"] == "REVIEWED":
        raise Problem(409, "This version is already reviewed.")
    if not row["products"]:
        raise Problem(409, "Add at least one design before review.")
    me = who(user)
    if me["id"] is not None and me["id"] == row["last_editor_id"]:
        raise Problem(403, "Someone other than the last editor reviews the range.")
    conn.execute(db.catalogues.update().where(db.catalogues.c.id == cid).values(
        status="REVIEWED", reviewed_by=me["name"], reviewed_by_id=me["id"], reviewed_at=now()))


def delete(conn, cid: str) -> None:
    row = get(conn, cid, lock=True)
    if row["training"]:
        raise Problem(409, "The training range cannot be deleted.")
    conn.execute(db.catalogues.delete().where(db.catalogues.c.id == cid))
