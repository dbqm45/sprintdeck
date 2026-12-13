# The Sprintdeck image the suite's server runs (dbqm45/di-deploy). Next.js inlines the NEXT_PUBLIC_* values and the
# Supabase origin of the Content Security Policy at build time, so the image is built for one Supabase project: the
# image job in .github/workflows/ci.yml passes them from the repository's Actions variables. They stay in the image's
# environment too, since server code also reads them while it runs (suiteConfig(process.env), /api/pdi-results). Secrets
# and per-server settings (SUITE_*, PDI_SPRINTDECK_SECRET, SPRINTDECK_PUBLIC_URL) come from the container's environment.
FROM node:22-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_SUITE_SIGN_IN
ARG NEXT_PUBLIC_PDI_URL
ARG NEXT_PUBLIC_TURNSTILE_SITE_KEY
RUN test -n "$NEXT_PUBLIC_SUPABASE_URL" && test -n "$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY" \
  || { echo "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are required" >&2; exit 1; }
RUN SPRINTDECK_STANDALONE=1 npm run build

FROM node:22-alpine
WORKDIR /app
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_SUITE_SIGN_IN
ARG NEXT_PUBLIC_PDI_URL
ARG NEXT_PUBLIC_TURNSTILE_SITE_KEY
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY \
  NEXT_PUBLIC_SUITE_SIGN_IN=$NEXT_PUBLIC_SUITE_SIGN_IN \
  NEXT_PUBLIC_PDI_URL=$NEXT_PUBLIC_PDI_URL \
  NEXT_PUBLIC_TURNSTILE_SITE_KEY=$NEXT_PUBLIC_TURNSTILE_SITE_KEY
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/api/health > /dev/null || exit 1
CMD ["node", "server.js"]
