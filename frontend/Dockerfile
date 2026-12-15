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

FROM nginxinc/nginx-unprivileged:stable-alpine
COPY --from=frontend /build/dist /usr/share/nginx/html
COPY deployment/nginx.conf /etc/nginx/conf.d/default.conf
USER 101
EXPOSE 8080
