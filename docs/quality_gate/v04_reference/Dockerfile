FROM python:3.12-slim
WORKDIR /opt/rcn-quality-gate
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 RCN_DATA_DIR=/opt/rcn-quality-gate/data
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
COPY rule_packs ./rule_packs
EXPOSE 8000
CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
