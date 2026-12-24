# JobWorkerp Admin UI

A modern administrative interface for managing [JobWorkerp](https://github.com/jobworkerp-rs/jobworkerp-rs), built with React, Vite, and TypeScript.

> **Note:** This is an alpha version implemented by a coding agent. APIs and behavior may change without notice.

## Overview

This dashboard allows administrators effectively manage background job processing, including:
- Monitoring system health and job metrics.
- Managing Workers and Runners.
- Enqueuing and tracking jobs.
- Viewing and analyzing job execution results.
- Performing system maintenance (cleanup, restoration).

## Tech Stack

- **Framework**: React 19, Vite
- **Language**: TypeScript
- **Styling**: Tailwind CSS, shadcn/ui
- **Communication**: gRPC-Web (via `nice-grpc-web`), Protobuf
- **State Management**: React Query (TanStack Query)
- **Charts**: Recharts

## Features

- **Dashboard**: Real-time overview of job statuses and worker health.
- **Workers**: Create, edit, and manage worker configurations.
- **Worker Instances**: Monitor running worker processes, heartbeats, channel capacity, and host information (OS, CPU, memory, GPUs, disks, load, and labels).
- **Runners**: Manage runner plugins and configurations.
- **Jobs**:
    - Enqueue new jobs with dynamic forms based on Protocol Buffers schemas.
    - View job history and details.
    - Cancel running or pending jobs.
    - Status consistency checks (find stuck jobs).
- **Console**: Use a command of a COMMAND, DOCKER or SANDBOX worker on a terminal in the browser.
    - The job goes on when the connection is lost or the page is reloaded, and the console continues where it was.
    - A job without a connection is cancelled after 5 minutes, unless "Keep running while disconnected" is selected. "Disconnect" leaves the job running; "Terminate" stops it.
    - An open console uses one connection to the server. Over HTTP/1.1, browsers allow only 6 to one server, so put a TLS proxy with HTTP/2 in front to open many consoles.
- **Results**:
    - Inspect detailed job execution outputs (decoded from Protobuf).
    - Bulk deletion and retry capabilities.
- **Function Sets**: Manage reusable function definitions.
- **System**:
    - Data cleanup (job status retention).
    - Job restoration (from RDB backup to Redis queue).

## Getting Started

### Prerequisites

- Node.js (v22.13+)
- pnpm (the version in `packageManager` of `package.json`; `corepack enable` selects it)
- A running instance of JobWorkerp backend with gRPC-Web proxy enabled (Envoy or internal proxy).

### Installation

```bash
pnpm install
```

### Development

Start the development server:

```bash
pnpm dev
```

The application will be available at `http://localhost:5173`.

### Build

Build for production:

```bash
pnpm build
```

The output will be in the `dist` directory.

### Testing

Run unit tests (Vitest):

```bash
pnpm test
```

Run E2E tests (Playwright):

```bash
pnpm exec playwright test
```

## Configuration

Environment variables can be set in `.env` files (e.g., `.env.local`).

| Variable | Description | Default |
|----------|-------------|---------|
| `VITE_GRPC_ENDPOINT` | Base URL for the gRPC-Web API | `http://localhost:9000` |

### Authentication

When `AUTH_TOKEN` is set on the server, enter the token with the key button in the header. It is kept until the browser tab is closed.

### CORS

When the browser connects directly to jobworkerp (`VITE_GRPC_ENDPOINT` points to another origin), add the origin serving admin-ui to jobworkerp's `GRPC_WEB_ALLOWED_ORIGINS` (e.g. `GRPC_WEB_ALLOWED_ORIGINS=http://localhost:5173`). jobworkerp rejects cross-origin requests by default; `*` allows every origin and should be used for development only.

## License

[MIT](LICENSE)
