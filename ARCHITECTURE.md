# Krikbuzz Live — Architecture & Engineering Design

This document describes the system architecture, database schema, real-time WebSocket replay protocol, prediction scoring engine, AI moderation pipeline, grounded Ask the Match assistant, security controls, and scaling roadmap for **Krikbuzz Live**.

## 1. High-Level System Architecture

```mermaid
flowchart LR
  subgraph Client["Frontend (React + Vite + Tailwind)"]
    UI["Match Centre UI"]
    WSC["Native WebSocket Client (seq tracking)"]
    HTTP["Axios REST Client"]
  end

  subgraph Backend["Backend (Node.js + Express + ws)"]
    API["REST API + Zod + Helmet"]
    AUTH["JWT + RBAC Middleware"]
    SIM["Always-Live Ball Simulator"]
    SCORE["Scoreboard & Prediction Engine"]
    MOD["Rule Prefilter + Gemini Moderation"]
    ASK["Controlled SQL + Gemini Grounded QA"]
    WORKER["Async Commentary Worker Queue"]
    HUB["Match WebSocket Hub (/ws)"]
  end

  subgraph Data["Persistence & Optional Scaling"]
    PG[("PostgreSQL (Source of Truth)")]
    REDIS[("Redis Pub/Sub (Optional)")]
    GEMINI["Google Gemini API (@google/genai)"]
  end

  UI --> HTTP --> API --> AUTH
  UI <--> WSC <--> HUB
  API --> PG
  SIM -->|"1. Persist Ball (TX)"| PG
  SIM -->|"2. Publish Ball Immediately"| HUB
  SIM -->|"3. Enqueue Job"| WORKER
  SIM -->|"4. Score Completed Over (TX)"| SCORE --> PG
  WORKER --> GEMINI
  WORKER -->|"Save commentary"| PG
  WORKER -->|"Broadcast commentary"| HUB
  MOD --> GEMINI
  ASK --> PG
  ASK --> GEMINI
  HUB <--> REDIS
```

## 2. Database ER Diagram

```mermaid
erDiagram
  USERS ||--o{ PREDICTIONS : submits
  USERS ||--o{ CHAT_MESSAGES : sends
  MATCHES ||--o{ BALLS : records
  MATCHES ||--o{ PREDICTIONS : scopes
  MATCHES ||--o{ PREDICTION_RESULTS : finalizes
  MATCHES ||--o{ CHAT_MESSAGES : hosts

  USERS {
    uuid id PK
    varchar name
    varchar email UK
    text password_hash
    varchar role
    timestamptz created_at
    timestamptz updated_at
  }

  MATCHES {
    varchar id PK
    varchar home_team
    varchar away_team
    varchar venue
    varchar status
    int match_cycle
    int current_innings
    numeric current_over
    int legal_balls
    int total_runs
    int total_wickets
    int target
    bigint last_seq
  }

  BALLS {
    uuid id PK
    varchar match_id FK
    int match_cycle
    bigint seq
    int innings
    int over_number
    int ball_number
    varchar batsman
    varchar bowler
    int batter_runs
    int extra_runs
    varchar extra_type
    int total_runs
    boolean is_wicket
    boolean is_legal
    text commentary
    varchar commentary_source
  }

  PREDICTIONS {
    uuid id PK
    uuid user_id FK
    varchar match_id FK
    int match_cycle
    int innings
    int over_number
    varchar bucket
    int points
    boolean scored
  }

  PREDICTION_RESULTS {
    uuid id PK
    varchar match_id FK
    int match_cycle
    int innings
    int over_number
    int total_runs
    varchar actual_bucket
    timestamptz completed_at
  }

  CHAT_MESSAGES {
    uuid id PK
    uuid user_id FK
    varchar match_id FK
    varchar username
    text message
    varchar moderation_status
    text moderation_reason
    timestamptz created_at
  }
```

Key relational guarantees:
- `balls` enforces `UNIQUE(match_id, seq)` — sequence numbers strictly increase and delivery rows are never overwritten during normal generation.
- `matches.id` uses the exact identifier `demo` for the continuous live match.
- `match_cycle` enables continuous looping of the demo match after innings 2 finishes while keeping every historical ball row and prediction intact.
- `predictions` enforces `UNIQUE(user_id, match_id, match_cycle, innings, over_number)` (one prediction per user per over).
- `prediction_results` enforces `UNIQUE(match_id, match_cycle, innings, over_number)` (idempotent scoring even across restarts).
- Indexes: `balls(match_id, seq)`, `balls(match_id, match_cycle, innings, over_number)`, `predictions(match_id, innings, over_number)`, `chat_messages(match_id, created_at)`, `users(email)`.

## 3. WebSocket Reconnection & Missed-Ball Replay

```mermaid
sequenceDiagram
  participant C as Browser Client
  participant WS as MatchWebSocketHub (/ws)
  participant DB as PostgreSQL

  Note over C: Drops connection after seq=100
  C->>WS: Connect /ws?matchId=demo&since=100
  Note over WS: Step 1: Register client in BUFFERING mode
  WS->>DB: SELECT * FROM balls WHERE match_id='demo' AND seq > 100 ORDER BY seq ASC
  Note over WS: Ball seq=103 arrives live during DB query -> buffered!
  DB-->>WS: Returns [seq=101, seq=102]
  WS-->>C: Send seq=101 (replayed)
  WS-->>C: Send seq=102 (replayed)
  Note over WS: Step 2: Flush buffer sorted by seq, dedup via seenSeqs
  WS-->>C: Send seq=103 (live)
  Note over WS: Step 3: Switch client to LIVE mode
  WS-->>C: connected { replayedCount: 2, lastSeq: 103 }
```

This **buffering subscriber** pattern eliminates the classic replay race condition where a ball committed between the database query and live subscription would silently vanish.

## 4. Prediction & Scoring Workflow

```mermaid
flowchart TD
  A["Fan submits POST /api/matches/:id/predictions"] --> B{"Valid bucket & over?"}
  B -->|No| E1["400 Validation Error"]
  B -->|Yes| C{"Any ball bowled in that over?"}
  C -->|Yes| E2["409 Over Locked"]
  C -->|No| D{"Already predicted?"}
  D -->|Yes| E3["409 Duplicate Prediction"]
  D -->|No| F["Insert prediction (points=0, scored=false)"]
  G["6th legal delivery completes over"] --> H["TX: INSERT INTO prediction_results ON CONFLICT DO NOTHING"]
  H -->|Already scored| I["No-op (idempotent)"]
  H -->|Newly inserted| J["Award 10 (exact) / 3 (adjacent) / 0"]
  J --> K["Broadcast updated leaderboard via WebSocket"]
```

## 5. Fan Chat & Moderation Pipeline

1. Authenticated user calls `POST /api/matches/:id/chat`.
2. Server-side sliding-window rate limiter enforces **max 5 messages per 10 seconds per user** (`HTTP 429`).
3. Deterministic rule-based prefilter catches profanity, threats, hate speech, and spam bursts immediately (works even if Gemini is unavailable).
4. If configured, Google Gemini evaluates contextual abuse/harassment.
5. Blocked messages return `HTTP 422`, are never broadcast, and are excluded from public chat history (logged with `moderation_status = 'blocked'` for admin audit only).
6. Approved messages persist to PostgreSQL and broadcast immediately to the match room.

## 6. Asynchronous AI Ball-by-Ball Commentary

```mermaid
flowchart LR
  S["Ball Simulator"] --> DB["Persist Ball (TX)"] --> WS["Immediate WS Broadcast"]
  S --> Q["Bounded In-Memory Worker Queue"]
  Q --> G["Gemini generateContent (1-line fact-only prompt)"]
  G -->|OK| U["Update balls.commentary (gemini)"]
  G -->|Error / Timeout / No Key| F["Deterministic Template Fallback"] --> U2["Keep/Save fallback commentary"]
  U --> WS2["Broadcast type:'commentary' update"]
```

AI latency or outages **never** block delivery persistence or live WebSocket delivery.

## 7. Grounded Ask the Match AI

1. **Question classification**: Regex/rule intent classifier maps natural language questions to controlled read-only intents (`top_scorer`, `top_bowler`, `wickets`, `run_rate`, `sixes`, `fours`, `last_over`, `specific_over`, `score`, `player_runs`).
2. **Controlled DB retrieval**: Structured facts are derived solely from persisted `balls` rows using parameterized queries — the LLM never writes or executes SQL.
3. **Constrained generation**: Only the retrieved facts JSON is passed to Gemini.
4. **Numeric grounding validation**: Every numeric token in Gemini's output is verified against the retrieved facts. If Gemini hallucinates any number, the service falls back to a deterministic factual response.
5. **Explicit refusal**: Unsupported questions return `"I don't have enough match data to answer that question."`.

## 8. Security Decisions

- Passwords hashed with `bcryptjs` (cost 12); `password_hash` is never returned in API responses.
- Public signup strictly forces `role = 'fan'`, ignoring any client-supplied role field.
- Admin accounts are created only via the database seed script.
- WebSocket authentication uses short-lived single-use tickets (`POST /api/ws-ticket`) or frame-based auth so long-lived JWTs are never placed in query strings.
- Security headers via `helmet`, strict CORS origin list, JSON body size cap (`100kb`), Zod input validation, and global Express rate limiting.

## 9. Scaling Architecture & Roadmap

| Scale | Architecture | Key Bottlenecks & Solutions |
|---|---|---|
| **50 concurrent clients** (verified by integration test) | Single Node.js instance, PostgreSQL pool (20), local `ws` hub | Sub-second fan-out; bounded memory for replay buffers |
| **1,000 concurrent clients** | Single or 2–3 Node.js instances behind L7 LB + Upstash **Redis Pub/Sub** | Sticky or stateless WS routing; DB read replicas for `/balls?since=` burst reconnects; shared rate limiter in Redis |
| **100,000 concurrent clients** | Horizontally autoscaled WS edge tier + Kafka/Redis Streams + dedicated simulator worker + PG primary/replicas + CDN caching | Separate simulator & commentary workers from WS edge nodes; batch/coalesce JSON serialization per broadcast; short-TTL cache for hot `/balls?since=` replays; connection-count-aware autoscaling |

> Note: Automated tests in this repository verify **50 simultaneous WebSocket clients** with sub-second fan-out. Higher scale tiers represent the documented production scaling architecture, not claims of current single-instance load testing.

## 10. Key Trade-Offs

- **`match_cycle` column vs resetting `demo` rows**: Keeps `balls` strictly append-only and preserves global monotonic `seq` while allowing infinite demo playback.
- **Native `ws` vs Socket.IO**: Required exact `/ws?matchId=demo&since=<seq>` standard WebSocket protocol with lower framing overhead and explicit buffering control.
- **In-memory commentary queue vs external broker**: Zero extra infrastructure for single-instance deployment; interface (`commentaryWorker.enqueue`) can swap cleanly to BullMQ/SQS at scale.
- **Deterministic fallback for AI**: Ensures 100% availability and predictable interview demos even when `GEMINI_API_KEY` is unset or rate-limited.
