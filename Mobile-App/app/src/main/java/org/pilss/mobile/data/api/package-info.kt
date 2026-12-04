/**
 * Data layer — remote API definitions (Retrofit/OkHttp).
 *
 * Stage 1 contains no network code. Stage 4/6 will add Retrofit services
 * mirroring the backend contract documented in docs/mobile/API_CONTRACT.md
 * (auth, sessions, shots, statistics, units, WebSocket). Compose UI never
 * references this package directly — only repositories do.
 */
package org.pilss.mobile.data.api
