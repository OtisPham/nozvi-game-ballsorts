# Core gameplay bug report

Reviewed on 2026-12-01 against the working tree. The findings below come from source and specification review. The reproduction steps are proposed regression checks. The previous verification run passed 321 core assertions and verified winning move sequences for 2,456 level and tier combinations across levels 1–500.

## Gameplay defects

### 1. High — Starting Daily can discard the campaign board

Campaign and Daily share one session storage key. Starting Daily with a saved campaign board produces a session mismatch, then the new-level path clears the saved session. M3 requires Daily to preserve the active campaign run.

**Regression check.** Make two campaign moves, record the board and move count, return Home, play Daily, then continue the campaign. The board and move count should match the recorded values.

[Session storage](src/core/storage.ts) · [Level startup](src/scenes/GameScene.ts) · [M3 §5](docs/specs/M3-progression-save-hint.md)

### 2. High — Undo after Extra Tube or Shuffle undercounts moves

Both boosters push a board snapshot without incrementing the move counter. Undo restores that snapshot and always subtracts one move. The displayed count and completion analytics can therefore understate how many moves the player made.

**Regression check.** Make two moves, successfully use Extra Tube, then undo. Verify that the board returns to its pre-booster state and the move count is still two. Repeat with Shuffle.

[GameSession](src/core/session.ts)

### 3. High — A newly unlocked target can remain full when the game checks for failure

Move resolution collects ready tubes before unlocking and revealing. If an unlocked tube is already full of its target color, the turn can end with that tube ready to collect. On a board with no legal transfers, the subsequent deadlock check can return `no_moves`. The mechanic specification describes the same ordering. The frequency on generated boards is unmeasured.

**Regression check.** Construct a board where collecting one target unlocks a second, already full target and leaves no legal transfer. Verify that the second target is collected and the win condition is evaluated before failure.

[Move resolution and deadlock detection](src/core/engine.ts) · [Mechanics §§4–5](docs/specs/mechanics/MEC-001-core-rules.md)

### 4. Medium — Fallback hints miss the bonus for revealing a mystery ball

The engine encodes hidden balls as their color plus 1000. The hint heuristic counts negative values when comparing hidden balls before and after a move. A reveal on a valid board therefore never earns the intended bonus.

**Regression check.** Score a move that exposes a mystery ball and an otherwise equivalent move on a board where that ball is already visible. Verify the intended reveal bonus in the fallback scoring path.

[Hidden ball encoding](src/core/engine.ts) · [Hint scoring](src/core/solver.ts)

### 5. Medium — Map replay can generate a board with the previous level's difficulty badge

Level startup generates the selected level using a badge derived from the saved current level before assigning the destination level. The level auditor derives its badge directly from the destination, so its generator checks bypass this mismatch.

**Regression check.** With campaign level 15 saved, open level 14 from the Map and generate a fresh board. Verify the generator receives the normal badge for level 14. Repeat across a boundary in the other direction with both levels unlocked.

[Map entry](src/scenes/MapScene.ts) · [Level startup](src/scenes/GameScene.ts) · [Level auditor](src/core/level_auditor.ts)

### 6. Medium — Session restore accepts inconsistent board state

Deserialization checks the column count against the initial board and target array. It can still accept mismatched capacity, lock or retired-column arrays, or a completed-target count above the level total. A partially corrupt snapshot can affect move legality or win detection.

**Regression check.** Starting from a valid serialized session, shorten each parallel array independently, then separately set the completed-target count above the total. Verify each invalid snapshot triggers the documented fresh-board fallback while preserving campaign progress.

[Session deserialization](src/core/storage.ts) · [M3 §2.3](docs/specs/M3-progression-save-hint.md)

## Design and measurement gaps

| Area | Finding | Follow-up |
|---|---|---|
| Rewards and streaks | M3 ties streaks to clean wins and rewards to level type. The current reward function increments the streak for every win. The victory modal checks Undo and Extra Tube for perfect status and multiplies the coin payout by five. A core reward test alone misses the final payout. | Confirm the intended reward and streak rules. Check final balances and streaks through the gameplay entry point for clean, assisted and Daily wins. [M3](docs/specs/M3-progression-save-hint.md) · [Meta state](src/core/meta.ts) · [Victory handling](src/scenes/GameScene.ts) |
| Puzzle variety and onboarding | The generator spec records fuller starting boards, more bottom balls already matching their targets, and constrained lock and mystery placement. A verified winning sequence establishes solvability. Player comprehension and strategic variety require separate evidence. | Remeasure density and bottom-color alignment on current seeds. Observe first-time players when mystery balls and locks appear at levels 6 and 11. [Generator limitations](docs/specs/TECH-level-generator.md) · [Playtest goals](docs/GDD.md) |
| Difficulty benchmark | The exported field `optimalMoves` contains the length of the first winning DFS path after shortening. The solver provides no shortest-path guarantee. | Label the metric as a found solution length or verify optimality independently before using it to rank levels. [Solver](src/core/solver.ts) · [Benchmark export](src/core/research.ts) |
| Recovery after reopening | M3 deliberately omits undo history from the save. A player can reopen a stuck board with unused Undo allowance and lose access to the preceding moves. | Evaluate this trade-off on a deadlocked board before and after reopening the app. [M3 §2.3](docs/specs/M3-progression-save-hint.md) · [Session restore](src/core/session.ts) |

The first regression checks to run are campaign recovery after Daily, move counting after booster Undo, and collection immediately after unlocking a full target.
