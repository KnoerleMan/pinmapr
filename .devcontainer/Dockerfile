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

# pnpm comes from Corepack; the exact version is pinned by "packageManager" in package.json
RUN corepack enable
