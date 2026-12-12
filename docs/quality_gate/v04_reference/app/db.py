"""SQLite pilot persistence. PostgreSQL + migration framework for production."""
import json
import os
import sqlite3
from pathlib import Path
from datetime import datetime, timezone


def utcnow():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


def root():
    return Path(os.getenv('RCN_DATA_DIR', './data')).resolve()


def connect():
    root().mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(root() / 'quality_gate.sqlite', timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA foreign_keys=ON')
    conn.execute('PRAGMA journal_mode=WAL')
    return conn


def init():
    with connect() as db:
        db.executescript('''
        CREATE TABLE IF NOT EXISTS jobs (
            id TEXT PRIMARY KEY, client TEXT NOT NULL, job_ref TEXT NOT NULL,
            name TEXT NOT NULL, region TEXT NOT NULL, requester_email TEXT NOT NULL,
            rdms_job_id TEXT NOT NULL DEFAULT '', due_at TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL, ai_consent INTEGER NOT NULL DEFAULT 0,
            created_by TEXT NOT NULL, created_at TEXT NOT NULL, scanned_at TEXT,
            scan_mode TEXT NOT NULL DEFAULT '', scan_coverage TEXT NOT NULL DEFAULT '',
            client_approved_at TEXT, lead_approved_at TEXT, qa_approved_at TEXT,
            released_at TEXT, client_token_hash TEXT, client_token_expiry TEXT,
            version INTEGER NOT NULL DEFAULT 1
        );
        CREATE TABLE IF NOT EXISTS documents (
            id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id),
            phase TEXT NOT NULL, filename TEXT NOT NULL, path TEXT NOT NULL,
            sha256 TEXT NOT NULL, pages INTEGER NOT NULL, uploaded_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS tasks (
            id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id),
            page INTEGER NOT NULL, source_file TEXT NOT NULL, description TEXT NOT NULL,
            evidence TEXT NOT NULL DEFAULT '', confidence REAL NOT NULL DEFAULT 0,
            kind TEXT NOT NULL DEFAULT 'redline', status TEXT NOT NULL DEFAULT 'open',
            verification TEXT NOT NULL DEFAULT '', completed_at TEXT, completed_by TEXT,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS checks (
            id INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL REFERENCES jobs(id),
            task_id TEXT, check_type TEXT NOT NULL, result TEXT NOT NULL,
            explanation TEXT NOT NULL, evidence TEXT NOT NULL DEFAULT '',
            model TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS time_entries (
            id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id),
            task_id TEXT NOT NULL REFERENCES tasks(id), actor TEXT NOT NULL,
            started_at TEXT NOT NULL, ended_at TEXT, minutes REAL
        );
        CREATE TABLE IF NOT EXISTS events (
            id INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL,
            actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS notifications (
            id TEXT PRIMARY KEY, job_id TEXT NOT NULL,
            kind TEXT NOT NULL, recipient TEXT NOT NULL, subject TEXT NOT NULL,
            body TEXT NOT NULL, status TEXT NOT NULL, error TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL, sent_at TEXT
        );
        CREATE TABLE IF NOT EXISTS rdms_sync (
            id TEXT PRIMARY KEY, job_id TEXT NOT NULL, payload TEXT NOT NULL,
            status TEXT NOT NULL, error TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL, synced_at TEXT
        );
        CREATE TABLE IF NOT EXISTS brain_artifacts (
            id INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL REFERENCES jobs(id),
            kind TEXT NOT NULL, model TEXT NOT NULL, prompt_version TEXT NOT NULL,
            payload TEXT NOT NULL, created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_task_job ON tasks(job_id);
        CREATE INDEX IF NOT EXISTS idx_time_job ON time_entries(job_id);
        CREATE INDEX IF NOT EXISTS idx_events_job ON events(job_id);
        CREATE INDEX IF NOT EXISTS idx_rdms_status ON rdms_sync(status);
        ''')


def row(db, statement, args=()):
    a = db.execute(statement, args).fetchone()
    return dict(a) if a else None


def rows(db, statement, args=()):
    return [dict(x) for x in db.execute(statement, args).fetchall()]


def audit(db, job_id, actor, action, data=None):
    db.execute('INSERT INTO events(job_id,actor,action,detail,created_at) VALUES(?,?,?,?,?)',
               (job_id, actor, action, json.dumps(data or {}, default=str), utcnow()))
