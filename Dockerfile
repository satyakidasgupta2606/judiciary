# One image: the React app built and served by the FastAPI API on the same address.
# Build context: the repository root.
#   docker build -t assistance-to-judges \
#     --build-arg VITE_FIREBASE_API_KEY=... --build-arg VITE_FIREBASE_AUTH_DOMAIN=... \
#     --build-arg VITE_FIREBASE_PROJECT_ID=... --build-arg VITE_FIREBASE_APP_ID=... .

FROM node:24-slim AS frontend
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
# The Firebase web config is public by design (it names the project); it is baked into the build.
ARG VITE_FIREBASE_API_KEY
ARG VITE_FIREBASE_AUTH_DOMAIN
ARG VITE_FIREBASE_PROJECT_ID
ARG VITE_FIREBASE_APP_ID
ENV VITE_FIREBASE_API_KEY=$VITE_FIREBASE_API_KEY \
    VITE_FIREBASE_AUTH_DOMAIN=$VITE_FIREBASE_AUTH_DOMAIN \
    VITE_FIREBASE_PROJECT_ID=$VITE_FIREBASE_PROJECT_ID \
    VITE_FIREBASE_APP_ID=$VITE_FIREBASE_APP_ID
RUN npm run build

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PORT=8080 \
    FRONTEND_DIST_DIR=/app/frontend-dist
WORKDIR /app
COPY backend/requirements.txt .
RUN pip install -r requirements.txt
COPY backend/app ./app
COPY --from=frontend /frontend/dist ./frontend-dist

# Never run as root inside the container.
RUN useradd --create-home --uid 10001 api
USER api

EXPOSE 8080
# One worker: jobs run in-process and FAISS writes are locked per process (see README).
# exec so uvicorn is PID 1 and receives SIGTERM for a graceful shutdown.
CMD exec uvicorn app.main:create_app --factory --host 0.0.0.0 --port ${PORT} \
    --proxy-headers --forwarded-allow-ips="*" --timeout-graceful-shutdown 20
