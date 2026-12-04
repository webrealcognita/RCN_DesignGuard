FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
RUN useradd --create-home --uid 10001 engine
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
# The data volume is mounted here; create it owned by the engine user so a new volume is writable.
RUN mkdir -p /app/data && chown -R engine:engine /app/data
USER engine
EXPOSE 8765
CMD ["python", "run.py"]