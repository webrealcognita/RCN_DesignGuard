"""Request bodies. Numbers are bounded here; the calculators check what a run needs."""
import re
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .terrain import RATE_KEYS

STATES = ("ACT", "NSW", "NT", "QLD", "SA", "TAS", "VIC", "WA")
LIMIT_KEYS = ("front", "rear", "left", "right", "coverage", "permeable", "height", "maxStoreys")
JOB_REF = re.compile(r"^[A-Z]\d-\d{4}-\d{2}(-(AV|CT|C)\d+)?$")
SLUG = r"^[a-z0-9-]*$"


class _M(BaseModel):
    model_config = ConfigDict(extra="ignore", allow_inf_nan=False)


def _text(v: str, lo: int, hi: int) -> str:
    v = (v or "").strip()
    if not lo <= len(v) <= hi:
        raise ValueError(f"use {lo} to {hi} characters")
    return v


class Product(_M):
    name: str = Field(min_length=1, max_length=80)
    type: str = Field("Single family", min_length=1, max_length=40)
    width: float = Field(gt=0, le=100)
    depth: float = Field(gt=0, le=100)
    area: float = Field(gt=0, le=5000)
    height: float = Field(gt=0, le=60)
    storeys: int = Field(ge=1, le=4)
    beds: int = Field(ge=0, le=20)
    base: float = Field(gt=0, le=1e8)
    living: Literal["front", "rear", "left", "right"]
    mirror: bool = False
    mirrorCost: float = Field(0, ge=0, le=1e7)


class CatalogueIn(_M):
    name: str
    client: str = Field("", max_length=150)
    products: list[Product] = Field(default_factory=list, max_length=200)

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        return _text(v, 3, 120)

    @model_validator(mode="after")
    def _unique(self):
        names = [p.name.strip().lower() for p in self.products]
        if len(set(names)) != len(names):
            raise ValueError("design names must be unique in a range")
        return self


class CatalogueUpdate(CatalogueIn):
    expected_version: int


class Versioned(_M):
    expected_version: int


class Limit(_M):
    value: Optional[float] = Field(None, ge=0, le=100000)
    source: str = Field("", max_length=300)


class Lot(_M):
    address: str = Field("", max_length=200)
    state: Literal["", "ACT", "NSW", "NT", "QLD", "SA", "TAS", "VIC", "WA"] = ""
    council: str = Field("", pattern=SLUG, max_length=80)
    estate: str = Field("", pattern=SLUG, max_length=80)
    zone: str = Field("", max_length=20)
    density_code: str = Field("", max_length=10)
    building_type: str = Field("single-dwelling", max_length=40)
    lat: Optional[float] = Field(None, ge=-90, le=90)
    lon: Optional[float] = Field(None, ge=-180, le=180)
    width: Optional[float] = Field(None, gt=0, le=500)
    depth: Optional[float] = Field(None, gt=0, le=500)
    facing: Literal["", "N", "E", "S", "W"] = ""
    corner: bool = False
    soil: str = Field("Unknown", max_length=40)
    overlays: str = Field("", max_length=500)
    land_cost: Optional[float] = Field(None, ge=0, le=1e9)
    source: str = Field("", max_length=300)
    verified: bool = False


class Exclusion(_M):
    name: str = Field("No-build zone", max_length=80)
    x: float = Field(ge=0, le=500)
    y: float = Field(ge=0, le=500)
    w: float = Field(gt=0, le=500)
    d: float = Field(gt=0, le=500)


class Costs(_M):
    site_base: Optional[float] = Field(None, ge=0, le=1e8)
    slope_rate: Optional[float] = Field(None, ge=0, le=1e7)
    fall: Optional[float] = Field(None, ge=0, le=100)
    contingency: Optional[float] = Field(None, ge=0, le=100)
    paving: Optional[float] = Field(None, ge=0, le=250000)
    facade: Optional[float] = Field(None, ge=0, le=1e8)
    estate: Optional[float] = Field(None, ge=0, le=1e8)
    services: Optional[float] = Field(None, ge=0, le=1e8)
    source: str = Field("", max_length=300)


class Corners(_M):
    fl: Optional[float] = Field(None, ge=-1000, le=9000)
    fr: Optional[float] = Field(None, ge=-1000, le=9000)
    rl: Optional[float] = Field(None, ge=-1000, le=9000)
    rr: Optional[float] = Field(None, ge=-1000, le=9000)


class Terrain(_M):
    mode: Literal["off", "corners", "grid"] = "off"
    source: str = Field("", max_length=300)
    survey_date: str = Field("", max_length=20)
    datum: str = Field("", max_length=40)
    corners: Corners = Field(default_factory=Corners)
    grid: Optional[list[list[float]]] = Field(None, max_length=101)
    fixed: Optional[float] = Field(None, ge=-1000, le=9000)
    rates: dict[str, Optional[float]] = Field(default_factory=dict)
    rate_source: str = Field("", max_length=500)

    @field_validator("grid")
    @classmethod
    def _grid(cls, v):
        if v is not None and any(len(r) > 101 for r in v):
            raise ValueError("at most 101 columns")
        return v

    @field_validator("rates")
    @classmethod
    def _rates(cls, v: dict) -> dict:
        unknown = [k for k in v if k not in RATE_KEYS]
        if unknown:
            raise ValueError(f"unknown rate {unknown[0]}")
        return {k: v.get(k) for k in RATE_KEYS}


class Brief(_M):
    budget: Optional[float] = Field(None, ge=0, le=1e9)
    bedrooms: Optional[int] = Field(None, ge=0, le=20)
    product_type: str = Field("Any", max_length=40)


class Part(_M):
    name: str = Field("Part", max_length=60)
    x: float = Field(ge=-500, le=500)
    y: float = Field(ge=-500, le=500)
    w: float = Field(gt=0, le=500)
    d: float = Field(gt=0, le=500)


class Plan(_M):
    name: str = Field("", max_length=120)
    revision: str = Field("", max_length=20)
    measured: bool = False
    height: Optional[float] = Field(None, gt=0, le=100)
    storeys: Optional[int] = Field(None, ge=1, le=4)
    parts: list[Part] = Field(default_factory=list, max_length=25)
    mode: Literal["auto", "fixed"] = "auto"
    x: Optional[float] = Field(None, ge=0, le=500)
    y: Optional[float] = Field(None, ge=0, le=500)
    mirror: bool = False


class Doc(_M):
    lot: Lot = Field(default_factory=Lot)
    limits: dict[str, Limit] = Field(default_factory=dict)
    exclusions: list[Exclusion] = Field(default_factory=list, max_length=30)
    exclusions_confirmed: bool = False
    costs: Costs = Field(default_factory=Costs)
    terrain: Terrain = Field(default_factory=Terrain)
    brief: Brief = Field(default_factory=Brief)
    plan: Plan = Field(default_factory=Plan)

    @field_validator("limits")
    @classmethod
    def _limits(cls, v: dict) -> dict:
        unknown = [k for k in v if k not in LIMIT_KEYS]
        if unknown:
            raise ValueError(f"unknown limit {unknown[0]}")
        return {k: v.get(k) or Limit() for k in LIMIT_KEYS}


def _job_ref(v: Optional[str]) -> Optional[str]:
    if v and not JOB_REF.match(v):
        raise ValueError("use a job number like A1-0001-26")
    return v or None


class AssessmentIn(_M):
    title: str
    client: str = Field("", max_length=150)
    job_ref: Optional[str] = None
    training: bool = False

    @field_validator("title")
    @classmethod
    def _title(cls, v: str) -> str:
        return _text(v, 3, 150)

    @field_validator("job_ref")
    @classmethod
    def _ref(cls, v: Optional[str]) -> Optional[str]:
        return _job_ref(v)


class AssessmentUpdate(_M):
    expected_version: int
    title: str
    client: str = Field("", max_length=150)
    catalogue_id: Optional[str] = Field(None, max_length=40)
    doc: Doc

    @field_validator("title")
    @classmethod
    def _title(cls, v: str) -> str:
        return _text(v, 3, 150)


class ChooseIn(_M):
    expected_version: int
    product: str = Field(min_length=1, max_length=80)


class ConsentIn(_M):
    scope: Literal["NONE", "LOCAL", "EXTERNAL"]


class LibraryIn(_M):
    expected_version: int
    library_id: str = Field(pattern=r"^[0-9a-f]{32}$")


class JobLinkIn(_M):
    job_ref: str

    @field_validator("job_ref")
    @classmethod
    def _ref(cls, v: str) -> str:
        if not JOB_REF.match(v):
            raise ValueError("use a job number like A1-0001-26")
        return v


class HandoverIn(_M):
    rapid_id: str = Field(pattern=r"^[0-9a-f]{32}$")


class BatchIn(_M):
    catalogue_id: str = Field(max_length=40)
    lots: list[dict] = Field(min_length=1, max_length=200)
