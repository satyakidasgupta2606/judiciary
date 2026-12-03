# Build context: backend/
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PORT=8080

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY app ./app

# Never run as root inside the container.
RUN useradd --create-home --uid 10001 api
USER api

EXPOSE 8080
# One worker: jobs run in-process and FAISS writes are locked per process (see README).
# Cloud Run injects $PORT; exec so uvicorn receives SIGTERM for a graceful shutdown.
CMD exec uvicorn app.main:create_app --factory --host 0.0.0.0 --port ${PORT} \
    --proxy-headers --forwarded-allow-ips="*" --timeout-graceful-shutdown 20
