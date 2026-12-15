"""Collect knowledge from the module engines and turn each item into one Engine entry.

Every entry gets one review status, whatever its module calls it:
  REVIEWED  checked by a second named person and in date: the only status AI and checks may treat as fact
  DRAFT     not yet reviewed (or fictional training content, which is never fact)
  STALE     was reviewed, but its source changed or its review date passed
  RETIRED   archived, superseded or retired in its module
The modules stay the place where knowledge is written and reviewed; the Engine only reads them."""
import base64
import json
from datetime import date, timedelta

import httpx

from . import config, service_auth

REVIEWED, DRAFT, STALE, RETIRED = "REVIEWED", "DRAFT", "STALE", "RETIRED"
STATUSES = (REVIEWED, DRAFT, STALE, RETIRED)
CATEGORIES = ("technical", "client", "workflow")
KINDS = ("RULE", "SOURCE", "GUIDE", "KNOWLEDGE", "RATE_LIBRARY", "PRODUCT_RANGE")
MODULES = tuple(config.MODULE_URL_KEYS)
BODY_CAP = 4000

# The Engine reads the modules as itself: view permissions only, never edit or review.
SYSTEM_USER = {"id": "system:intelligence", "name": "AI Intelligence Engine",
               "permissions": ["designguard.view", "designguard.library.view", "qg.view", "est.view",
                               "l2h.view"]}

KB_CATEGORY = {"CLIENT_STANDARD": "client", "REGIONAL_REQUIREMENT": "technical",
               "INTERNAL_PROCEDURE": "workflow", "HISTORICAL_ERROR": "workflow"}
KB_STATUS = {"REVIEWED": REVIEWED, "OVERDUE": STALE, "DRAFT": DRAFT, "RETIRED": RETIRED}


class ModuleError(Exception):
    """A module could not be read; its previous entries are kept."""


# ------------------------------------------------------------------ reading the modules

def _headers() -> dict:
    raw = json.dumps(SYSTEM_USER).encode("utf-8")
    h = {"X-Acting-User": base64.urlsafe_b64encode(raw).decode().rstrip("=")}
    token = service_auth.configured_token()
    if token:
        h["X-Service-Token"] = token
    return h


def _get(base: str, path: str) -> list[dict]:
    try:
        r = httpx.get(f"{base}{path}", headers=_headers(), timeout=30)
    except httpx.HTTPError as e:
        raise ModuleError(f"not reachable ({type(e).__name__})") from e
    if r.status_code != 200:
        raise ModuleError(f"{path} answered {r.status_code}")
    data = r.json()
    if not isinstance(data, list):
        raise ModuleError(f"{path} did not return a list")
    return data


def fetch(module: str) -> list[dict]:
    """Every entry one module holds now, as Engine entries. Raises ModuleError when it cannot be read."""
    base = config.module_url(module)
    if base is None:
        raise ModuleError("not connected")
    today = date.today()
    if module == "designguard":
        return ([rule_entry(r, today) for r in _get(base, "/api/rules")]
                + [source_entry(s, today) for s in _get(base, "/api/sources")]
                + [guide_entry(g) for g in _get(base, "/api/guides")])
    if module == "quality_gate":
        return [kb_entry(k) for k in _get(base, "/api/kb")]
    if module == "land_to_home":
        return [product_range_entry(c) for c in _get(base, "/api/catalogues")]
    return [rate_library_entry(lib, today) for lib in _get(base, "/api/rate-libraries")]


# ------------------------------------------------------------------ one entry per item

def _day(value) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def _join(*parts) -> str:
    return ". ".join(str(p).strip() for p in parts if p not in (None, "") and str(p).strip())[:BODY_CAP]


def _entry(module: str, kind: str, native_id: str, **f) -> dict:
    e = {"id": f"{module}:{kind.lower()}:{native_id}", "module": module, "kind": kind, "subkind": None,
         "category": "technical", "title": "", "body": "", "client": None, "region": None, "status": DRAFT,
         "status_note": None, "source": None, "owner": None, "version": None, "review_due": None,
         "updated_on": None, "link": None}
    e.update(f)
    e["title"] = (e["title"] or native_id)[:300]
    return e


def _due(checked: date | None) -> date | None:
    return checked + timedelta(days=config.review_days()) if checked else None


def rule_entry(r: dict, today: date) -> dict:
    """A DesignGuard rule. Fictional training libraries are never fact, whatever their validated flag says."""
    checked = _day(r.get("last_verified_on")) or _day(r.get("validated_on"))
    if r.get("archived"):
        status, note = RETIRED, "Archived"
    elif r.get("library_status") == "training":
        status, note = DRAFT, "Fictional training rule"
    elif r.get("stale"):
        status, note = STALE, r.get("stale_reason") or "Needs re-verifying"
    elif r.get("validated"):
        status, note = REVIEWED, f"Validated by {r['validated_by']}" if r.get("validated_by") else "Validated"
    else:
        status, note = DRAFT, "Draft rule: awaiting a qualified reviewer"
    layer = r.get("layer")
    region = r.get("library_id") if layer == "state" else "National" if layer == "national" else None
    value = r.get("value")
    return _entry(
        "designguard", "RULE", f"{r.get('library_id')}/{r.get('id')}",
        subkind=layer, category="client" if layer == "client" else "technical",
        title=f"{r.get('id')}: {r.get('title') or ''}".strip(": "),
        body=_join(r.get("clause"), r.get("title"), f"Value {value}" if value not in (None, "") else None,
                   r.get("library")),
        client=r.get("library") if layer == "client" else None, region=region, status=status, status_note=note,
        source=_join(r.get("source"), r.get("edition")) or None, owner=r.get("validated_by"),
        version=str(r.get("rule_version") or r.get("library_version") or "") or None,
        review_due=_due(checked), updated_on=checked,
        link=f"/designguard/rules/{r.get('library_id')}/{r.get('id')}")


def source_entry(s: dict, today: date) -> dict:
    """A DesignGuard official source. Its page check counts as its review."""
    checked = _day(s.get("checked_on"))
    due = _due(checked)
    if s.get("status") == "superseded":
        status, note = RETIRED, f"Superseded by {s['superseded_by']}" if s.get("superseded_by") else "Superseded"
    elif (s.get("watch_status") or "").lower().startswith("update"):
        status, note = STALE, "Update found on the official page: needs review"
    elif checked is None:
        status, note = DRAFT, "Not checked yet"
    elif due and due < today:
        status, note = STALE, "Check overdue"
    else:
        status, note = REVIEWED, f"Checked by {s['checked_by']}" if s.get("checked_by") else "Checked"
    return _entry(
        "designguard", "SOURCE", str(s.get("id")), subkind=s.get("issuer"),
        title=f"{s.get('title')} ({s.get('edition')})" if s.get("edition") else s.get("title"),
        body=_join(s.get("issuer"), s.get("notes"), f"Cited by {s.get('rule_count', 0)} rules"),
        region=s.get("jurisdiction"), status=status, status_note=note,
        source=_join(s.get("issuer"), s.get("edition"), s.get("url")) or None, owner=s.get("checked_by"),
        version=s.get("edition"), review_due=due, updated_on=checked, link="/designguard/sources")


def guide_entry(g: dict) -> dict:
    """A council or estate compliance guide: reviewed once its figures are decided and it is published."""
    published = _day(g.get("published_on"))
    decided, cells = g.get("decided", 0), g.get("cells", 0)
    if published:
        status, note = REVIEWED, f"Published; rows confirmed by {g.get('rows_confirmed_by') or 'a reviewer'}"
    else:
        status, note = DRAFT, f"Unreviewed: {decided} of {cells} figures decided"
    return _entry(
        "designguard", "GUIDE", str(g.get("id")), subkind=g.get("authority"),
        title=g.get("name"), body=_join(g.get("authority"), g.get("state"), f"{g.get('rows', 0)} rows"),
        region=g.get("state"), status=status, status_note=note,
        source=f"{g.get('name')}, edition {g.get('edition', 1)}", owner=g.get("rows_confirmed_by"),
        version=str(g.get("edition", 1)), review_due=_due(published),
        updated_on=_day(g.get("updated_on")) or _day(g.get("uploaded_on")), link=f"/designguard/guides/{g.get('id')}")


def kb_entry(k: dict) -> dict:
    """A Quality Gate knowledge entry (client standard, regional requirement, procedure or past error)."""
    state = k.get("state") or k.get("status")
    status = KB_STATUS.get(state, DRAFT)
    note = {REVIEWED: f"Reviewed by {k.get('reviewed_by')}" if k.get("reviewed_by") else "Reviewed",
            STALE: "Review date passed", DRAFT: "Draft: awaiting a second reviewer", RETIRED: "Retired"}[status]
    return _entry(
        "quality_gate", "KNOWLEDGE", str(k.get("id")), subkind=k.get("kind"),
        category=KB_CATEGORY.get(k.get("kind"), "workflow"), title=k.get("title"), body=_join(k.get("body")),
        client=k.get("client"), region=k.get("region"), status=status, status_note=note, source=k.get("source"),
        owner=k.get("owner"), version=str(k.get("version") or "") or None, review_due=_day(k.get("review_due")),
        updated_on=_day(k.get("updated_at")), link=f"/quality-gate/knowledge/{k.get('id')}")


def rate_library_entry(lib: dict, today: date) -> dict:
    """A client rate library from AI Estimating; old effective dates go stale like any other review."""
    effective = _day(lib.get("effective_date"))
    due = _due(effective)
    missing = lib.get("missing") or []
    if lib.get("status") != "REVIEWED":
        status, note = DRAFT, "Draft: awaiting a second estimator"
    elif due and due < today:
        status, note = STALE, "Effective date over a year ago"
    else:
        status, note = REVIEWED, f"Reviewed by {lib.get('reviewed_by')}" if lib.get("reviewed_by") else "Reviewed"
    return _entry(
        "estimating", "RATE_LIBRARY", str(lib.get("id")), subkind="rates", category="client",
        title=f"Rate library: {lib.get('client')} ({lib.get('region')})",
        body=_join(f"Client rate library for {lib.get('client')}, {lib.get('region')}",
                   f"{len(missing)} lines incomplete" if missing else "All lines complete"),
        client=lib.get("client"), region=lib.get("region"), status=status, status_note=note,
        source=f"Rate library v{lib.get('version')}, effective {effective or 'not set'}",
        owner=lib.get("reviewed_by") or lib.get("last_editor"), version=str(lib.get("version") or "") or None,
        review_due=due, updated_on=_day(lib.get("updated_at")), link=f"/estimating/rates/{lib.get('id')}")


def product_range_entry(c: dict) -> dict:
    """A builder's product range from Land-to-Home; the fictional training range is never fact."""
    if c.get("training"):
        status, note = DRAFT, "Fictional training range"
    elif c.get("status") == "REVIEWED":
        status, note = REVIEWED, f"Reviewed by {c.get('reviewed_by')}" if c.get("reviewed_by") else "Reviewed"
    else:
        status, note = DRAFT, "Draft: awaiting review by someone other than the last editor"
    return _entry(
        "land_to_home", "PRODUCT_RANGE", str(c.get("id")), subkind="designs", category="client",
        title=f"Product range: {c.get('name')}",
        body=_join(f"{c.get('designs', 0)} designs matched to lots by Land-to-Home",
                   f"Builder: {c.get('client')}" if c.get("client") else ""),
        client=c.get("client") or None, region=None, status=status, status_note=note,
        source=f"Product range v{c.get('version')}", owner=c.get("reviewed_by") or c.get("last_editor"),
        version=str(c.get("version") or "") or None, review_due=None, updated_on=_day(c.get("updated_at")),
        link=f"/land-to-home/ranges/{c.get('id')}")
