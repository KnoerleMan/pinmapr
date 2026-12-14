# Node.js 22 + TypeScript base image for dev containers (Debian bookworm)
FROM mcr.microsoft.com/devcontainers/typescript-node:1-22-bookworm

# - xvfb, xauth (needed by xvfb-run) and GUI libraries: run VS Code headless for extension integration tests (@vscode/test-electron)
# - g++: syntax-check generated C++ headers against a stub MCAL in tests
# - cmake: run the example CMake generator (examples/generators/cmake) in tests
RUN apt-get update \
    && export DEBIAN_FRONTEND=noninteractive \
    && apt-get install -y --no-install-recommends \
        xvfb xauth \
        libnss3 libatk1.0-0 libatk-bridge2.0-0 libgtk-3-0 libgbm1 libasound2 \
        libxkbfile1 libsecret-1-0 \
        g++ \
        cmake \
    && rm -rf /var/lib/apt/lists/*

# Optional extra root CAs (TLS-inspecting proxies), see certs/README.md. Without *.crt files nothing changes.
# Node.js and pip use their own CA bundles, so point them at the system store.
COPY certs/ /tmp/extra-certs/
RUN find /tmp/extra-certs -name '*.crt' -exec cp {} /usr/local/share/ca-certificates/ \; \
    && update-ca-certificates \
    && rm -rf /tmp/extra-certs
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt \
    PIP_CERT=/etc/ssl/certs/ca-certificates.crt \
    REQUESTS_CA_BUNDLE=/etc/ssl/certs/ca-certificates.crt

# pnpm comes from Corepack; the exact version is pinned by "packageManager" in package.json
RUN corepack enable
