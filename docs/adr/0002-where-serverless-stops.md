# ADR 0002: Serverless is the default, not the rule

**Status:** accepted

## Default
Request/response APIs and event-driven work go on Lambda + API Gateway + DynamoDB + EventBridge/SQS. For spiky, mostly idle traffic (a typical product service) this means no servers to patch, scaling to zero, and costs that follow usage.

## Where it stops being the right answer
| Signal | Why Lambda hurts | Paved alternative |
|---|---|---|
| Steady high throughput (busy 24/7) | Per-request pricing passes the cost of always-on containers | ECS on Fargate (Graviton), same IaC and CI pattern |
| Work over 15 minutes, or API calls over ~25 s | Hard timeouts (API Gateway: 29 s) | Step Functions for orchestration; Fargate tasks for long jobs |
| Many long-lived connections (live tutoring audio, WebSockets at scale) | Connection-based billing and limits; state lives outside the function | Fargate behind an ALB/NLB |
| GPU inference or large models in memory | No GPUs; 10 GB memory cap; cold starts loading weights | SageMaker or Bedrock endpoints, or GPU instances, called from a Lambda |
| p99 latency budget in low tens of ms at the edge of cold starts | Cold starts (smaller on Node 22 / arm64, but not zero) | Provisioned concurrency first; containers if that costs more |
| Relational queries across entities (reporting, ad-hoc joins) | DynamoDB is access-pattern-first | Aurora Serverless v2 / RDS; or stream DynamoDB to an analytics store |

## Rule of thumb
Start serverless when traffic is unknown or spiky. Move a workload when one of the signals above shows up in the metrics, not in advance. The module's `timeout_s` validation (max 25 s for API functions) exists to start that conversation early.
