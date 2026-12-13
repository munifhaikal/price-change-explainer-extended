# Production image: build with dev dependencies, run with only the built output.
# From the repository root: docker build -f src/Dockerfile -t pcx .   (prompts and sample data are copied in)
FROM node:24-bookworm-slim AS build
WORKDIR /app/src
COPY src/package.json src/package-lock.json ./
RUN npm ci --ignore-scripts
COPY src/ ./
RUN npx nuxt prepare && npx nuxt build

FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0 \
    DATABASE_PATH=/data/pcx.sqlite PROMPTS_DIR=/app/prompts SAMPLE_DATA_DIR=/app/sample_data AI_LOG_FILE=/data/logs/ai_runs.jsonl
WORKDIR /app/src
COPY --from=build /app/src/.output ./.output
COPY src/scripts ./scripts
COPY prompts /app/prompts
COPY sample_data /app/sample_data
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>r.json()).then(j=>process.exit(j.status==='ok'?0:1)).catch(()=>process.exit(1))"
CMD ["node", ".output/server/index.mjs"]
