# Redis: needed or not?

For the owner and developers. Decided from the code on 24 December 2026.

## Decision

**Not needed, also not on the free plans. Do not open an Upstash account yet.** One API instance does everything Redis would do. Redis becomes necessary with the second instance.

## Current status

The API works with or without `REDIS_URL`:

| Task | Without Redis | With Redis |
|---|---|---|
| Background jobs (exports, renewals, webhooks) | In the memory of the API process | In a queue (BullMQ), shared by all instances |
| Limits on sign-in attempts and requests | Counted for each process | Counted together |
| Live updates between screens | One instance only | Still one instance only: the needed adapter is not built |
| Start of the API | Independent | Waits for Redis |

**What is lost at a restart without Redis:** counters of attempts start at zero, and an export that is running has to be started again. **No sale, stock movement, payment or journal entry is ever kept in Redis or only in memory.** They are written to PostgreSQL in one transaction. Subscription payments and webhooks are recorded in PostgreSQL first and are picked up again every few minutes.

## When it becomes necessary

Any one of these:

- a second API instance, for load or for updates without interruption;
- a separate worker for background jobs;
- many heavy exports that slow down billing.

Before a second instance, the live updates must also be extended (backlog). Redis alone is not enough.

## Configuration required (later)

| Setting | Value |
|---|---|
| `REDIS_URL` | `rediss://…` with **two s**: encrypted. Render only, never in the website |
| Region | Singapore, next to the API |
| Eviction | Off. The queue breaks when entries are removed silently |

## External dependencies

None now. Later an Upstash account, or Redis in a container on AWS, which `docker-compose.prod.yml` already contains.

## Cost considerations

- The queue asks Redis all the time, even when nothing happens. Paying for each command therefore adds up, and [Upstash recommends a fixed plan for BullMQ](https://upstash.com/docs/redis/integrations/bullmq).
- The free plan's 500,000 commands a month are not enough for a queue that never rests.

## Security concerns

- Use only encrypted connections, and a password of its own for each environment.
- Job data can contain names and record numbers. Treat Redis like the database: no public access.

## Failure and invalidation

- **Redis fails while running:** requests are still accepted, and limits are not counted during that time. `/health` reports it. Jobs wait.
- **Redis is missing at the start:** the API does not start. With Redis, it is therefore one more thing that can stop a deployment.
- **Cached business data:** none. Prices, stock, permissions and plans are always read from PostgreSQL, so nothing can be out of date and nothing has to be cleared. Counters expire by themselves.

## Test requirements (later)

Start with Redis, stop it while selling, start it again, run an export with two instances, and check that a schedule runs once and not twice.

## Migration considerations

Queue contents need not be moved. Stop the API, wait until the queue is empty, change `REDIS_URL`, start again.
