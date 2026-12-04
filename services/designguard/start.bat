@echo off
cd /d "%~dp0"
if not exist .venv (
  py -3.11 -m venv .venv 2>nul || python -m venv .venv
)
call .venv\Scripts\activate.bat
pip install -q -r requirements.txt
start "" http://127.0.0.1:8765
python run.py
