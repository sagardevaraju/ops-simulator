# Data Model

**Status: approved by Sagar on 2026-10-31.** Item 3 of the design. It fills in "Data and deletion", "Server routes" and "Group play on the server". Solo play stores nothing on the server, apart from a saved scenario code. "(inferred)" marks what the design does not state.

## Schema

SQLite types on Turso. Times are whole milliseconds since 1970, UTC. Ids are random text. "JSON" means a `TEXT` column. Each table's columns with an asterisk are additions to the design's starting list (inferred).

| Table and key | Columns | Foreign keys | Other indexes |
| --- | --- | --- | --- |
| `sessions`, `id` | class_code, scenario_copy JSON, attempt_seeds* JSON (one secret seed per attempt), versions JSON, admin_token_hash, version, attempt, revealed_attempt (null until reveal), guided_rounds, phase (`guided`, `decision`, `revealed`, `ended`), instructor_name* (empty shows as Instructor), last_activity_at*, created_at, expires_at | | Unique class_code. Unique admin_token_hash. expires_at |
| `groups`, `id` | session_id, group_code, number*, version, summary JSON, last_seq*, last_hash*, flagged*, locked*, last_activity_at | session_id to `sessions` | Unique group_code. session_id |
| `members`, `id` | group_id, nickname, token_hash, seat (1 to 3), stations* JSON, left_at*, last_chat_at* | group_id to `groups` | Unique token_hash. Unique (group_id, seat) where left_at is null. group_id |
| `actions`, (group_id, seq), without rowid | action_id, payload JSON, hash (null on a server written marker), summary JSON (null likewise), flagged, created_at | group_id to `groups` | Unique (group_id, action_id) |
| `decisions`, (group_id, attempt) | session_id*, method, value (cards, or for a rate a share of plan in parts per million, assumed under Sagar's instruction of 2026-10-31), prediction JSON, created_at | group_id to `groups`, session_id to `sessions` | (session_id, attempt) |
| `chat_messages`, `id` autoincrement | group_id, member_id (null for the admin), text (up to 500), created_at | group_id to `groups`, member_id to `members` | (group_id, id). member_id |
| `codes`, `code` | kind (`scenario`, `class`, `group`), target_id, expires_at (scenario codes only, null when kept. Null on class and group codes, which follow their session on read) | None, as the target varies by kind | target_id |
| `scenarios`, `code` | settings JSON, versions JSON, keep, created_at, expires_at (null when kept) | None. A session holds its own copy | expires_at |
| `saved_results`, `id` | labels JSON, decisions JSON, predictions JSON, outcomes JSON, versions* JSON, created_at | None, as it outlives its session | |
| `settings`, `id` always 1 | rooms_on, session_count, count_month* | | |
| `clearing_runs`, `id` | ran_at, counts JSON, expires_at | | ran_at |
| `failed_lookups`, (address_hash, kind*, window_start) | count, expires_at. kind is `lookup` or `join`, since joins also have a rate limit | | expires_at |

*   **Foreign keys:** none cascade, so a missed child row raises an error and does not vanish silently. Whether Turso enforces them on each connection is confirmed in the hosting spike (item 22). `npm run test:api` tests this.
*   **Expiry:** only `sessions` holds the expiry for a session's records. `groups`, `members`, `actions`, `decisions` and `chat_messages` follow their session. A read uses the session's effective expiry, and the nightly job finds child rows through the session they belong to.
*   **Deletion order:** `chat_messages`, `decisions`, `actions`, `members`, `codes`, `groups`, `sessions`, so group codes can still be found through their group. "End session" deletes `chat_messages` at once, clears every member's nickname at once, and sets the phase to `ended`. Member rows stay until the nightly clear, so the next poll returns the `ended` phase and polling stops, and not `invalid_token`.
*   **Lock:** a class code always starts a new group, and a group code joins an existing one, as in the design. `groups.locked` refuses new players at that group's code, with `group_locked`. Its members keep playing. A class code join at the 30 group limit returns `session_full`.
*   **No names in the log:** `actions` and `decisions` have no member column, so removing names leaves them whole.
*   **Polled rows:** one poll reads `members` by token_hash, then `groups` and `sessions` by key, in one statement of 3 indexed rows. An admin summary first reads the session's version and its groups' latest activity. Only when either moved does it read the session, its groups with a player (up to 30), their members and this attempt's commits, never a decision's content. A poll never writes.
*   **Activity:** `sessions.last_activity_at` is bumped by every action and chat message, at most every 5 seconds, separately from the session version, which moves when a summary changes and on a join, leave, lock or commit. A group that only chats still counts as active. A poll never bumps it.
*   **The attempt seeds** are a separate column, because `join` returns the scenario copy and each seed must stay on the server until its attempt is revealed. See "Hidden capacity" in `docs/plant_spec.md`.

## Scenario fields

One versioned JSON object, used by share links, `scenarios.settings` and `sessions.scenario_copy`. "Gate" means a gate output, so the field may change.

| Field | Type and limit | Notes |
| --- | --- | --- |
| `schema` | Whole number | Scenario format version |
| `label` | Text, up to 60 | Inferred |
| `versions` | `{ app, engine, plant, methods }` | Refused on a mismatch |
| `method` | Id from the method list | |
| `params` | By the module's `ParamSpec` | Slide card counts only in hand play |
| `lineLength` | 1 to 10 | Exactly 3 in hand play |
| `mode` | `slide` or `batch` | |
| `handOff` | `literal` or `none` | Always literal in hand play. Gate sets the rest |
| `handPlaySeed`, `decisionSeed` | 0 to 4,294,967,295 | `decisionSeed` is for solo play. A session ignores it and draws its own attempt seeds |
| `stations` | `[{ successPpm, k, breakdownStartPpm, breakdownLengthRounds }]` | Per station. See `docs/plant_spec.md` |
| `breakdownWindows` | `[{ station, fromRound, rounds }]` | Admin windows |
| `capacityForm` | `plan` or `success` | `plan` by default. `success` scales the stations, for E2b and the robustness row. Assumed under Sagar's instruction of 2026-10-31 |
| `capacityError` | `{ lowPpm, highPpm }` or null, signed, at least minus 999,999 | The planner's error range under the plan form, assumed under Sagar's instruction of 2026-10-31 |
| `planCapacityPpm` | 0 to 1,000,000 | Ignored when `capacityError` is set, since each attempt derives its own plan figure. Assumed under Sagar's instruction of 2026-10-31 |
| `orders` | `{ pattern: "none" \| "steady" \| "random", ratePpm, loadAtPlanPpm }` | With `capacityError`, `ratePpm` is set per attempt from `loadAtPlanPpm` and that attempt's plan figure. Assumed under Sagar's instruction of 2026-10-31 |
| `releasePacing` | `even` or `random` | Gate |
| `horizon`, `warmUp` | Up to 100,000 rounds, warm up below horizon. Measures game rounds `warmUp` + 1 to `horizon`, which is the gate's rounds `warmup` to `horizon` - 1 | The built in course robustness check skips the validator. See `docs/module_contract.md`, contradiction 3 |
| `replications` | 1 to 10,000 | Inferred, gate sets the value |
| `guidedRounds` | 0 to 20, default 2 | Upper limit inferred |
| `decision` | `{ menu, objective: { floorWipLimit, outputShareMin, backlogGrowthMax }, settleGrowthMax, predicted, baselines, timeBudget }` or null | `customerWaitTarget` is dropped, since wait depends on the run length in most cells. Assumed under Sagar's instruction of 2026-10-31. Time budget by Nov 15 |

The shared validator checks shape and limits. Warnings at or above 100% utilization and the tight cap dry run are browser only. Up to 100 cards, as in item 11.

## Error codes

The `{ code }` body comes with the status. The interface maps each code to one message.

| Status | Codes |
| --- | --- |
| 400 (not in the design's list, approved by Sagar on 2026-10-31) | `invalid_request`, `invalid_settings` |
| 401 | `missing_token`, `invalid_token`, `token_expired`, `invalid_instructor_code`, `invalid_admin_token` |
| 403 | `wrong_seat`, `wrong_group`, `not_admin`, `rooms_off`, `removed_from_group`, `group_locked`, `cron_secret_required` |
| 404 | `code_not_active`, `not_found` |
| 409 | `group_full`, `sequence_conflict`, `wrong_version`, `already_committed`, `rewind_after_commit`, `session_limit_reached`, `session_full`, `session_ended`, `not_in_this_phase`, `action_limit_reached` |
| 429 | `rate_limited` |

**Client only:** `server_unreachable`, `wrong_format` (a code box entry that cannot be a code), `seed_out_of_range`.

**Engine errors, thrown and never sent to the server:** `plant_index_out_of_range`, `invariant_broken`, `release_exceeds_orders`, `rewind_out_of_range`, `replay_failed` (stops the game and offers a debug bundle), and the physical limits in `docs/module_contract.md`.

## `src/transport/transport.ts`

One method per route, with the same interface on `localFake.ts` and `polling.ts`. Tokens stay inside the transport, and the screens never see them.

```ts
type Result<T> = { ok: true; value: T } | { ok: false; code: ErrorCode; retryAfterMs?: number }

interface Transport {
  status(): Promise<Result<{ roomsOn: boolean }>>
  lookup(code: string): Promise<Result<LookupResult>>            // kind, plus settings for a scenario
  createSession(instructorCode: string, from: { scenarioCode: string } | { settings: Scenario }): Promise<Result<SessionCreated>>
  join(code: string, nickname: string): Promise<Result<Joined>>  // group, group code, seat, scenario, versions, hand play seed
  leave(): Promise<Result<void>>
  sendAction(action: Action): Promise<Result<{ seq: number; version: number }>>
  poll(since: { groupId: string; version: number; seq: number; chatId: number }): Promise<Result<PollUpdate>>
  sendChat(text: string, groupId?: string): Promise<Result<{ messageId: number }>> // groupId for the admin
  commit(decision: { proposalSeq: number; method: string; value: number; prediction: number[] }): Promise<Result<void>>
  reveal(): Promise<Result<Revealed>>
  adminLogin(token: string): Promise<Result<void>>
  adminSummary(since: { version: number; stamp: number }): Promise<Result<AdminOverview | null>> // null when unchanged
  adminManage(command: AdminCommand): Promise<Result<void>>
  saveResults(rows: SavedResult[]): Promise<Result<{ id: string }>>
  readResults(instructorCode: string): Promise<Result<SavedResult[]>>
  deleteResults(instructorCode: string, id: string): Promise<Result<void>>
  saveScenario(instructorCode: string, settings: Scenario, keep: boolean): Promise<Result<{ code: string }>>
  deleteScenario(instructorCode: string, code: string): Promise<Result<void>>
  setRooms(instructorCode: string, on: boolean): Promise<Result<void>>
}

type PollUpdate = { changed: false } | {
  changed: true; version: number; actions: Action[]; chat: ChatMessage[]
  phase: Phase; attempt: number; members: { seat: number; nickname: string; stations: number[] }[]
  revealed: Revealed | null
}
type Revealed = { attempt: number; attemptSeed: number; decisions: GroupDecision[] } // only this attempt's seed
type AdminCommand =
  | { kind: "removePlayer"; groupId: string; seat: number } | { kind: "reassign"; groupId: string; station: number; seat: number }
  | { kind: "lock"; groupId: string; locked: boolean } | { kind: "startDecision" }
  | { kind: "startNextAttempt" } | { kind: "endSession" }
```

The nightly clear is not in this interface, because only the cron calls it.

## Points for Sagar

**Decision:**

1.  **Decided by Sagar, 2026-10-31:** child rows hold no copy of `expires_at`. The design says every record with an expiry has it, but a child's own copy could cut off an extended session if the nightly job had failed, and each extension would rewrite every child row.

**Gaps in the design, filled here, approved by Sagar on 2026-10-31:**

2.  **`poll`** names a last version and last chat id, but no last sequence number. The version also moves on chat and phase changes, so it cannot say which actions are new. Added.
3.  **Server written `committed` marker:** the server does not run the engine, so it cannot give a hash or summary. These are null there, and clients skip the check at that sequence.
4.  **Status 400:** the design lists 401, 403, 404, 409 and 429, with nothing for malformed requests or a failed validator. Added, and it could map to 409 instead.
5.  **`saved_results`** has no versions column in the design's table, though "Rollout" requires one. Added.
6.  **Duplicate retries:** a repeated (group, action id) returns the original sequence number, so a retry after a lost reply does nothing twice (inferred).
7.  **Leaving:** `members.left_at` marks a player who left or was removed, so their chat stays attached until "End session".

**Gaps filled by the live round (items 26, 34 and 35), inferred, not reviewed by Sagar. No column or table changed, so the schema stays at version 2:**

8.  **A commit names its proposal.** The body carries the proposal's sequence number and repeats its method, value and prediction. The server refuses `invalid_request` when they differ or the proposal is not this attempt's, and `sequence_conflict` when a teammate proposed something newer, so nobody commits over an idea they have not seen. The `committed` marker's payload is `{ kind, attempt, seat, round: 0 }`, so teammates see who committed.
9.  **The round's menu and prediction** are Plan's: push at 60% to 120% of plan in steps of 5 (stored in parts per million), or 1 to 20 cards. A prediction is `[shipped percent of plan, 1 or 0 for levels off, jobs on the floor or -1]`.
10. **The admin summary** returns `AdminOverview`: the class code, phase, attempt, joins lock, pinned versions, and for each group with a player its number, nicknames, whether it committed (never what), last activity, last sequence, version, lock and out of sync flag. Its short reply compares the session version and a stamp, the latest `groups.last_activity_at`, so a proposal or chat message that changes no summary still refreshes the ages. An unchanged call is one read after the credential.
11. **Chat** moves the group's version and `groups.last_activity_at`, not the session version. The once a second limit is checked in the insert itself, by the poster's last message (the admin's per group), and `members.last_chat_at` is kept as well. A retried message after a lost reply posts twice, since `chat_messages` has no client message id.
12. **`admin/login`** sets `admin_token` as `HttpOnly; Secure; SameSite=Strict; Path=/api`, for as long as the session lives. **Reveal** works with rooms off, since polls still answer, and a repeat answers the same.

**Gaps filled by group hand play (item 47), inferred, not reviewed by Sagar. The schema moves to version 3:**

13. **`sessions.instructor_name`** signs the admin's chat messages. `session` takes an optional `instructorName`, trimmed and checked as a nickname is, up to 30 characters. Blank or left out stores an empty name, which every screen shows as Instructor. A poll returns it as an admin message's `nickname`, read through the group's session by key, and the admin summary returns it as `instructorName`. A database built at version 2 takes `ALTER TABLE sessions ADD COLUMN instructor_name TEXT NOT NULL DEFAULT '';`.
14. **`admin/manage` `startDecision`** moves the session from `guided` to `decision` and moves the session's and every group's version, so each member's next poll carries the new phase. It answers `not_in_this_phase` from any other phase, so a repeat changes nothing, and `session_ended` once ended.
15. **A `hold` action**, taking a machine down or bringing it back up, belongs to that machine's station, so only its player sends it. Its `by` must be the station itself, not the sender's seat: only the holder can bring a machine back up, and stations are dealt again when a teammate joins, so a hold signed by a seat could leave a machine down that nobody may bring up. Anything else is `invalid_request`.
