FROM node:22-alpine AS frontend
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/index.html frontend/tsconfig.json frontend/vite.config.ts frontend/postcss.config.js frontend/tailwind.config.ts ./
COPY frontend/public public
COPY frontend/src src
ENV VITE_API_URL=/dbars-api
RUN npm run build

FROM python:3.12-slim
WORKDIR /srv
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd --create-home dbars
COPY backend/app backend/app
COPY dataset dataset
COPY deployment/site.py deployment/site.py
COPY --from=frontend /build/dist frontend/dist
RUN mkdir -p /srv/backend/artifacts && chown dbars:dbars /srv/backend/artifacts
COPY --chown=dbars:dbars backend/artifacts/metrics.json backend/artifacts/metrics.json
ENV PYTHONPATH=/srv/backend PYTHONUNBUFFERED=1 ENV=production
USER dbars
EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn deployment.site:app --host 0.0.0.0 --port ${PORT:-8000}"]
