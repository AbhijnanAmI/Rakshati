interface Env {
  JOURNEYS: DurableObjectNamespace<import('./journey').Journey>
  CREATE_LIMIT: RateLimit
  EXPAND_LIMIT: RateLimit
  OVERDUE_GRACE_MS: string
}
