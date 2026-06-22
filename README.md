# s3-drive-manga

**A personal cloud drive backed by S3 and MongoDB — any image folder becomes a paginated manga reader with prefetched signed URLs.**

![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178c6?logo=typescript&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-10.x-e0234e?logo=nestjs&logoColor=white)
![React](https://img.shields.io/badge/React-18.x-61dafb?logo=react&logoColor=black)
![AWS S3](https://img.shields.io/badge/AWS-S3-ff9900?logo=amazon-aws&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-7.x-47a248?logo=mongodb&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)

---

## The Problem

Consumer cloud-storage tools (Google Drive, Dropbox) treat image folders as flat galleries.
Comic readers expect ordered, paginated views with fast pre-loading of the next spread.
This project bridges that gap: upload once to S3, flip a `viewMode` flag on any folder,
and the same file tree becomes a paginated manga reader — without re-uploading or copying bytes.

---

## Architecture

```mermaid
flowchart TD
  A["Browser"] -->|"multipart presign request"| B["NestJS API"]
  B -->|"presigned URLs"| C["AWS S3 (direct upload)"]
  A -->|"PUT parts directly"| C
  C -->|"complete call"| B
  B --> D["MongoDB: VirtualNode tree"]
  D -->|"folder flagged manga_mode"| E["MangaReaderController"]
  E -->|"signed GET URLs batch"| A
  A -->|"prefetch next page"| E
```

Bytes never pass through the server — the API issues S3 presigned URLs for each multipart part.
MongoDB holds a virtual file tree (`path`, `parentId`, `s3Key`, `viewMode`, `acl`).
Setting `viewMode: manga` on a folder activates the reader, which returns batched signed GET URLs
and persists reading progress so the user resumes exactly where they left off.

---

## Features

| Feature | Status |
|---|---|
| S3 presigned multipart upload (bytes bypass the server) | Implemented |
| Virtual file system tree (CRUD, move, trash, path resolution) | Implemented |
| `viewMode` toggle on folders (drive / manga) | Implemented |
| Manga reader: ordered image list + signed URL batch per page | **Implemented** |
| Manga reader: double-page spread + keyboard navigation (← → S) | **Implemented** |
| Per-user reading progress (persist + restore last page) | Implemented |
| Client-side multipart chunking with progress reporting | Implemented |
| Thumbnail key on VFS nodes | **Implemented** (`thumbKey` field on schema; worker callback endpoint `PATCH /vfs/:id/thumb-key`; generation itself is a **stub** — Lambda/worker hook clearly marked) |
| JWT authentication guard | **Stub** (token shape defined, enforcement not wired) |
| Public share links (create / resolve / revoke) | **Implemented** (HMAC-SHA256 signed token with TTL; `SHARE_LINK_SECRET` required) |
| ACL enforcement on shared resources | **Stub** (schema field present, no middleware reads it) |

---

## Project Structure

```
s3-drive-manga/
├── LICENSE
├── README.md
├── .gitignore
├── .env.example                          # all vars documented, no real secrets
├── apps/
│   ├── api/                              # NestJS backend (Node.js + TypeScript)
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── main.ts                   # bootstrap: CORS, validation pipe, Swagger
│   │       ├── app.module.ts             # root module wiring
│   │       ├── storage/
│   │       │   ├── storage.module.ts
│   │       │   ├── storage.service.ts    # IMPL: createMultipartUpload, presignPart, completeMultipart
│   │       │   └── s3.client.ts          # S3Client factory (AWS SDK v3)
│   │       ├── vfs/
│   │       │   ├── vfs.module.ts
│   │       │   ├── vfs.service.ts        # IMPL: children, pathTo, move, trash
│   │       │   ├── vfs.controller.ts     # REST: CRUD + viewMode toggle
│   │       │   ├── schemas/
│   │       │   │   └── virtual-node.schema.ts  # Mongoose: path, parentId, s3Key, viewMode, acl
│   │       │   └── dto/
│   │       │       ├── create-node.dto.ts
│   │       │       └── set-view-mode.dto.ts
│   │       ├── upload/
│   │       │   ├── upload.module.ts
│   │       │   ├── upload.controller.ts  # POST /upload/init, /part-url, /complete
│   │       │   └── upload.service.ts     # orchestrates storage + vfs
│   │       ├── manga/
│   │       │   ├── manga.module.ts
│   │       │   ├── manga.controller.ts   # GET /manga/:folderId/page?cursor=
│   │       │   ├── manga.service.ts      # IMPL: ordered list, signed URL batch, prefetch hint
│   │       │   └── schemas/
│   │       │       └── reading-progress.schema.ts
│   │       └── auth/
│   │           ├── auth.module.ts
│   │           └── jwt.guard.ts          # STUB: validates Bearer JWT
│   └── web/                              # React + Vite frontend (TypeScript)
│       ├── package.json
│       ├── tsconfig.json
│       └── src/
│           ├── main.tsx                  # React entry point
│           ├── App.tsx                   # router: /drive, /manga/:id
│           ├── drive/
│           │   ├── DriveView.tsx         # file tree browser + upload trigger
│           │   └── UploadManager.tsx     # IMPL: multipart chunking + progress
│           ├── manga/
│           │   ├── MangaReader.tsx       # IMPL: paginated display, prefetch at N-1
│           │   └── useReadingProgress.ts # persist/restore last page
│           └── lib/
│               ├── api.ts                # typed API client
│               └── s3Upload.ts          # client-side multipart upload helper
```

---

## Getting Started

### Prerequisites

- Node.js 20+
- MongoDB 7+ (replica set for transactions — `mongod --replSet rs0`)
- AWS account with an S3 bucket and an IAM user that has `s3:PutObject` / `s3:GetObject` / `s3:AbortMultipartUpload`

### Install

```bash
git clone https://github.com/dadadadas111/s3-drive-manga.git
cd s3-drive-manga

# install API deps
cd apps/api && npm install

# install web deps
cd ../web && npm install
```

### Configuration

Copy `.env.example` to `apps/api/.env` and fill in the values:

| Variable | Description | Example |
|---|---|---|
| `AWS_S3_BUCKET` | S3 bucket name | `my-drive-bucket` |
| `AWS_REGION` | Bucket region | `ap-southeast-1` |
| `AWS_ACCESS_KEY_ID` | IAM access key | `AKIA...` |
| `AWS_SECRET_ACCESS_KEY` | IAM secret | `wJalr...` |
| `S3_PRESIGN_EXPIRY_SECONDS` | URL TTL in seconds | `3600` |
| `MONGODB_URI` | MongoDB connection string | `mongodb://localhost:27017/s3drive` |
| `JWT_SECRET` | HS256 signing secret (min 32 chars) | `change_me` |
| `JWT_EXPIRY` | Token lifetime | `7d` |
| `PORT` | API listen port | `3001` |
| `CORS_ORIGIN` | Allowed CORS origin | `http://localhost:5173` |
| `MANGA_PAGE_SIZE` | Signed URLs per page | `20` |
| `MANGA_PREFETCH_PAGES` | Extra pages to hint for prefetch | `2` |

### Run (development)

```bash
# Terminal 1 — API
cd apps/api && npm run start:dev

# Terminal 2 — Web
cd apps/web && npm run dev
```

API: `http://localhost:3001`  
Web: `http://localhost:5173`  
Swagger: `http://localhost:3001/api/docs`

---

## What's Implemented vs Stubbed

| Area | File(s) | Status | Notes |
|---|---|---|---|
| Presigned multipart upload (API) | `storage/storage.service.ts` | **Implemented** | AWS SDK v3 `CreateMultipartUploadCommand`, `UploadPartCommand`, `CompleteMultipartUploadCommand` |
| VFS CRUD + tree queries | `vfs/vfs.service.ts`, `vfs.controller.ts` | **Implemented** | children list, path resolution, move, soft-delete (trash), restore, list-trash; `trashedAt` timestamp on schema |
| `viewMode` toggle | `vfs/vfs.controller.ts`, `set-view-mode.dto.ts` | **Implemented** | PATCH endpoint sets `viewMode: drive | manga` on a folder node |
| Manga signed URL batch | `manga/manga.service.ts`, `manga.controller.ts` | **Implemented** | sorted by `s3Key`, cursor-paginated, returns `prefetchCursor` hint |
| Reading progress | `manga/schemas/reading-progress.schema.ts`, `manga/manga.service.ts` | **Implemented** | upsert per `(userId, folderId)` |
| Client multipart upload | `web/src/lib/s3Upload.ts`, `UploadManager.tsx` | **Implemented** | splits file into 5 MB chunks, PUT to presigned URLs, reports per-part progress |
| JWT guard | `auth/jwt.guard.ts` | **Stub** | extracts and decodes token; full signature verification not wired |
| Sharing / ACL enforcement | `vfs/schemas/virtual-node.schema.ts` | **Stub** | `acl` field defined on schema; no middleware checks it yet |

---

## API Reference

Full interactive docs are available at `http://localhost:3001/api/docs` (Swagger UI) when running locally.

### Upload handshake

The upload is a three-phase handshake. Bytes never pass through the server.

| Step | Endpoint | Payload | Returns |
|---|---|---|---|
| 1. Init | `POST /upload/init` | `{ filename, contentType, parentId? }` | `{ uploadId, s3Key }` |
| 2. Get part URL | `POST /upload/part-url` | `{ s3Key, uploadId, partNumber }` | `{ url }` (presigned PUT) |
| 3. PUT chunk | `PUT <presigned url>` (direct to S3) | raw bytes | ETag header |
| 4. Complete | `POST /upload/complete` | `{ s3Key, uploadId, parts[], filename, contentType, size, parentId? }` | VirtualNode |

### Manga reader

| Endpoint | Description |
|---|---|
| `GET /manga/:folderId/page?cursor=` | Returns `{ urls[], thumbUrls[], nextCursor, prefetchCursor, totalImages }`. Omit `cursor` for the first page; pass `nextCursor` from the previous response for subsequent pages. |
| `GET /manga/:folderId/progress` | Returns the user's stored reading progress `{ lastS3Key, lastIndex }` or `null`. |

### Share links

| Endpoint | Auth | Description |
|---|---|---|
| `POST /share` | Bearer JWT | Create a signed, expiring share link for a node. Body: `{ nodeId, label? }`. |
| `GET /share` | Bearer JWT | List your active (non-revoked) share links. |
| `GET /share/:token/node` | None (public) | Resolve a token to its VirtualNode. Returns 401 on invalid/expired token, 410 on revoked. |
| `DELETE /share/:id` | Bearer JWT | Revoke a share link by its document ID. |

### VFS (Virtual File System)

| Endpoint | Description |
|---|---|
| `POST /vfs` | Create a file or folder node |
| `GET /vfs/children?folderId=` | List children of a folder (omit `folderId` for root) |
| `GET /vfs/trash` | List top-level trashed nodes |
| `GET /vfs/:id/path` | Resolve breadcrumb path from root to node |
| `PATCH /vfs/:id/move` | Move a node: body `{ newParentId }` |
| `PATCH /vfs/:id/view-mode` | Toggle view mode: body `{ viewMode: 'drive' \| 'manga' }` |
| `PATCH /vfs/:id/thumb-key` | Worker callback to record a thumbnail key: body `{ thumbKey }` |
| `PATCH /vfs/:id/restore` | Restore a trashed node |
| `DELETE /vfs/:id` | Trash a node (soft delete) |

---

## Roadmap

Items that are explicitly stubbed or not yet started:

- **Real thumbnail worker** — wire an AWS Lambda (or S3 ObjectCreated trigger) to generate thumbnails and call `PATCH /vfs/:id/thumb-key`. The schema field and endpoint are ready.
- **Full JWT signature verification** — `auth/jwt.guard.ts` currently decodes without verifying; wire `@nestjs/jwt` `JwtService.verify()` to enforce signatures and expiry.
- **ACL enforcement** — `VirtualNode.acl` is persisted but no middleware reads it. A guard that checks the calling user's ACL entry before serving shared content is the next step.
- **Permanent delete + S3 cleanup** — a scheduled job to permanently delete nodes that have been in the trash for > 30 days and clean up their S3 objects (`DeleteObjectCommand`).
- **Jitter on share-link TTL** — add a random ±10 % jitter to `SHARE_LINK_TTL_SECONDS` so tokens don't all expire in the same second under load.
- **Folder cover image** — allow a manga folder to designate one of its images as the cover shown in the drive grid; stored as `coverS3Key` on the VirtualNode schema.

---

## Credits

Inspired by [myDrive](https://github.com/subnub/myDrive) (MIT) — a full-featured personal cloud drive with chunked encrypted uploads and a storage-adapter pattern.
`s3-drive-manga` is an **original implementation** built from scratch; it was not forked from myDrive.
The key differentiator here is the manga-reader mode: presigned direct-to-S3 multipart uploads, a virtual file tree with a `viewMode` field, and cursor-paginated signed GET URL batches with client-side prefetch.

---

## License

MIT — see [LICENSE](LICENSE).
