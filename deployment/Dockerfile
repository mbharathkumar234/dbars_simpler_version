FROM python:3.12-slim AS search
WORKDIR /catalogue
COPY backend/app/ml/data_loader.py backend/app/ml/text.py backend/app/ml/distance.py backend/app/ml/route_geometry.py backend/app/ml/
COPY dataset/routes_cleaned.csv dataset/stops_cleaned.csv dataset/
COPY deployment/build_search.py deployment/
RUN python deployment/build_search.py --backend

FROM node:22-alpine AS frontend
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/index.html frontend/tsconfig.json frontend/vite.config.ts frontend/postcss.config.js frontend/tailwind.config.ts ./
COPY frontend/public public
COPY frontend/src src
COPY --from=search /catalogue/frontend/src/services/ src/services/
ENV VITE_API_URL=/dbars-api
RUN npm run bundle

FROM python:3.12-slim
RUN apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/*
ENV CORS_ORIGINS=https://dbars-bengaluru.onrender.com
WORKDIR /srv
COPY backend/requirements.txt .
# Offline research, test and document tools are not imported by the API.
RUN grep -Ev '^(numpy|scipy|scikit-learn|python-docx|pytest)' requirements.txt > runtime.txt && pip install --no-cache-dir -r runtime.txt && useradd --create-home dbars
COPY backend/app backend/app
COPY dataset dataset
COPY --from=search /catalogue/routes.jsonl /srv/routes.jsonl
ENV DATASET_PATH=/srv/routes.jsonl
COPY deployment/site.py deployment/site.py
COPY --from=frontend /build/dist frontend/dist
RUN mkdir -p /srv/backend/artifacts && chown dbars:dbars /srv/backend/artifacts
COPY --chown=dbars:dbars backend/artifacts/metrics.json backend/artifacts/metrics.json
ENV PYTHONPATH=/srv/backend PYTHONUNBUFFERED=1 ENV=production
USER dbars
EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn deployment.site:app --no-access-log --host 0.0.0.0 --port ${PORT:-8000}"]
