# P3C Recolor release and implementation plan

**Adopted 15 December 2026 · baseline [0a67bd0](https://github.com/bingsubandit/p3c-recolor/tree/0a67bd0)**

## Calibration handoff status

**Printed and photographed by Maia. Photos pending transfer to the lead.** Treat this as the original development set pending confirmation of filament identities. Keep the Bambu PLA Palette evaluation separate. No replacement print or new photography is scheduled.

_Note, Dec 21 2026: the five RAW photos of the Dec 13 card arrived on Dec 15 (handoff); the line above is the original text, kept as written._

1. While awaiting the files, continue cleanup and prepare the replay. Identify the exact card design and slot mapping used at print time from the original project or export. Save the uncalibrated predictions for that design before inspecting measured colours.
2. On receipt, retain the original photos and verify the physical materials, printed layout, assigned references and usable cells. Match the photos to the as-printed card even if the generator has since changed. Record any mismatch and which comparisons remain valid.
3. Use valid observations for calibration. Reserve separate unseen recipes for evaluating the fit. If an image fails, identify the affected regions and check the other captures first. Request another photo of the existing piece only if needed. A replacement print requires a documented physical defect or missing evidence that cannot be recovered from the existing piece.

## Start here

**Before the Claude-to-GPT handoff** · Start stage 0P immediately. The outgoing lead must transfer project knowledge into the repository and demonstrate a clean-session handoff. Future changes of model or tool must use the same rehearsal.

**One material representation, one prediction interface, multiple numerical solvers.** A solver change can ship independently of a fitting algorithm or a new optical assumption. Calibration remains optional. Every user can print from colour and TD alone. A preset never confers a fit. General filament sets, top surfaces and transparency must all work before public release.

**Next deliverable** · Show Maia a clean-browser estimate, a user-calibrated estimate and the matching exported assignments on one existing fixture. For each, show which code actually ran, where the material parameters came from, and which deployment, if any, was verified. No new print, solver promotion or broad rewrite is necessary to deliver this.

| Sequence                     | Finish with                                                                                                                     | Decision that follows                                                             |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 0 · Trace and stabilize      | A self-contained contributor workflow, release status page, isolated state, verified TD-aware estimates and a reproducible card | Can the team trust the inputs to the next comparison?                             |
| 1 · Measure                  | One replay command, independent scoring targets and a list of unknowns                                                          | Which real failure, if any, justifies the next print?                             |
| 2 · Select                   | Freeze one working prediction configuration for the opaque workflow                                                             | Carry forward the incumbent if the timebox expires. Record any failed gate.       |
| 3 · Deliver                  | Working general sets, tops and transparency from import through slicing                                                         | Confirm each on development stock. Keep work moving if one capability is blocked. |
| 4 · Control costs throughout | One queue of costed, decision-specific jobs                                                                                     | Reuse or combine evidence before spending.                                        |
| 5 · Confirm                  | Frozen evaluation on all five new Bambu PLA Palette filaments                                                                   | Publish the result as recorded, including any failure.                            |
| 6 · Release                  | One signed-off candidate and a verified live build                                                                              | Announce only after the required gates pass.                                      |

**Authority** · This consolidated handoff supersedes the earlier implementation-plan drafts. Once adopted in the repository, link it from the root README and the lead's instructions. Mark the older one-model release plan historical. Retain measurement rules and the original research record. All actions below are proposed work. A source inspection cannot establish the live deployment.

## Decisions for the next sprint

Keep both user workflows and all three release requirements. Start with the four checks below. They need no filament. All work in this revision is proposed. The reproduced setup failures came from temporary module-level probes on the baseline commit.

| Order | Deliverable                                            | Acceptance check                                                                                                                  |
| ----- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Isolate each set and its pending work                  | Switching from two to three filaments during a build cannot change the new set or its saved state.                                |
| 2     | Make the actual estimate match the advertised estimate | A fresh set reaches a TD-aware prediction without an advanced manual rebuild. It cannot silently inherit fitted owner values.     |
| 3     | Verify the exact card before slicing                   | Slot permutations produce equivalent material recipes. The card and the accepted measurements cover every parameter being fitted. |
| 4     | Separate measurement from prediction                   | Two competing model snapshots produce identical evaluation targets from the same held-out capture.                                |

**First physical decision** · Only after these checks pass, use the original set for the first missing end-to-end evidence. Start with the completed calibration print and existing photos. Before spending material, slice and cost the whole proposed job including its validation regions. The next print must answer a named open decision. Keep Bambu reserved.

**Release control** · The [Pages workflow](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/.github/workflows/pages.yml) can publish successful main pushes and manual dispatches. Verify current visibility and whether this is an intended development preview. Keep CI automatic. Require an explicit approved commit for public deployment, including manual runs. Preserve any intended development preview separately. Do not disable hosting or change visibility as part of the review.

## Product contract

Calibration is optional. Users can select filaments, preview, optimize, export and print immediately using best-effort estimates from colour and transmission distance (TD). Maia’s CMYKW set follows the same rules as every unfamiliar set. A matching saved user calibration may be reused. A catalogue match alone never grants calibrated status.

**Both workflows are shipping requirements.** No pre-calibrated set ships. No calibration prompt may block printing solely because a fit is absent. General filament sets, top-surface methods and transparency all gate the first public release. Intermediate milestones are internal.

| State                        | Prediction source                                                                      | Required behavior                                                                                                                                 |
| ---------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Estimate                     | User-entered or published colour and TD, common documented priors and process settings | Show “Estimated”. Enable preview, optimization and normal recoloured export. If TD is missing, disclose any generic assumption and allow editing. |
| User calibrated              | Compatible measurements from the user's own workflow                                   | Show provenance. Use the fitted model consistently for preview, optimization and export. Offer reset to estimates.                                |
| Changed, incomplete or stale | Fresh estimate for the changed configuration unless a compatible whole-set fit exists  | Explain what changed. Rebuild predictions and invalidate incompatible corrections. Keep printing available with estimates.                        |

Keep the formula, generic material priors and process assumptions versioned. Trace the **values** used by the estimate, including defaults inside workers. A generic initializer must not copy fitted optics from corresponding owner slots. To test this, change the archived owner assets to sentinel values in a test build. Estimates for identical inputs must remain unchanged under a fixed seed. Test with calibration storage empty and after reset. Exercise the complete estimate-only path with no card, account or saved fit and verify the exported recipes match the preview. Physical feasibility and corrupt-file checks still apply.

The finished product takes a supported coloured or textured model and a user-selected set of filaments, offers guided calibration, predicts attainable appearance across walls, slopes, tops and transparent regions, trades colour error against print cost, and exports a verifiable slicer project. Keep the existing P3C operating conditions fixed for initial validation. Keep material roles, printer profiles and surface methods configurable.

**Start now** with stage 0. Preserve the Bambu CMYKW family untouched. No new physical work is needed for cleanup. Do not start another optical model generation. This plan proposes sequencing and spending limits. It does not authorize print jobs or deployment.

## 0. Remove the special case and recover the baseline

**Owner** · Application lead, with a separate reviewer for migration and benchmark parity. **Print budget** · Zero.

### 0P. Make the repository sufficient for a new agent

**Deadline** · Complete the migration while the current Claude lead is available, before the planned GPT handoff in the next few weeks. Keep this a stage 0 deliverable with zero physical jobs. The first inventory fits inside the audit day. Repair blockers alongside correctness work. Do not wait for a model change to discover missing knowledge.

**Acceptance principle** · A fresh agent or human with a clean clone and the documented prerequisites can identify the current release, reproduce a result, make and check a change, and hand it off. The checkout must be sufficient without private memory, old chats, agent delegation, proprietary hooks or a particular editor. A new provider should require at most a small adapter.

#### Move authority into shared files

| Current dependency at 0a67bd0                                                                                                                                                                | Migration and verification                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Root `CLAUDE.md` carries the operating rules. `AGENTS.md` is mainly a generated Sudsy block.                                                                                                 | Put a short provider-neutral start sequence in `AGENTS.md` outside managed blocks. Link it from the root README. Preserve essential rules directly or through explicit relative Markdown links with a reading order. Make `CLAUDE.md` a thin pointer while Claude remains in use. Check that regenerating the Sudsy block preserves the shared instructions.              |
| `.claude/agents/{implementer,researcher,runner}.md` assigns model tiers, tools and mandatory delegation.                                                                                     | Extract task scopes, expected evidence, escalation and stop conditions into shared procedures. One agent can perform these tasks sequentially. Keep any required independent review explicit and mark it pending if unavailable. Model names, concurrency and tool syntax belong only in optional adapters.                                                               |
| `.claude/skills/sudsy/SKILL.md`, `.claude/settings.json` and `.mcp.json` assume editor events or optional integrations.                                                                      | Keep one tracked playbook per skill in `docs/workflows/` with inputs, runnable CLI, outputs, failure handling and checks. Link or generate any provider wrappers from that source. Preserve pinned versions. Run the documented lint, format and verification commands with hooks and MCP disabled. Keep ordinary Git hooks and CI functional.                            |
| `docs/standing-rules.md` references a dated handoff and routes workflow rules back to Claude. Historical briefs contain session trailers, paths and assumptions about pushing and deploying. | Preserve scientific and owner decisions with their rationale. Replace active circular pointers, fixed session URLs, model-specific attribution and machine paths. Record the current authorized Git, CI and deployment procedures once. Never fabricate attribution or infer persistent write authority from a historical chat. Keep past reports and Git history intact. |
| Research commands refer to scratch scripts, local paths and expiring CI artifacts.                                                                                                           | Recover release-critical scripts, configurations, seeds, manifests, input hashes and expected results now. Use repository-relative entry points and documented dependencies. For missing evidence record what cannot be reproduced and which claim it affects. Do not rerun every archived investigation.                                                                 |

Keep one source of truth per topic. The README covers installation and human navigation. `AGENTS.md` routes contributors to the current status, owner rules, workflow index and relevant tests. The release report owns verified build facts. The decision ledger owns rationale and rejected alternatives. The dataset manifest owns measurement eligibility. Historical handoffs remain evidence, with a link to their successor. Keep the normal startup reading short.

#### Transfer knowledge before switching providers

1. The outgoing lead inventories active assumptions and decisions that currently live only in memory, chats, local instructions, temporary branches or unmerged work. Reconcile them with code, tests and owner decisions. Record unresolved contradictions and their effect. Never silently convert an assistant suggestion into an owner requirement.
2. Use a **single current handoff** linked from the start sequence, with commit or branch, last verified result, open work and artifacts, next executable action, expected output, blocker, owner and stop condition. Update it when a task changes durable state or is interrupted. Link to the ledger and scorecard instead of copying scores. Record active simulation jobs and how to resume them without redispatch.
3. Capture the physical state explicitly. The original card has been printed and photographed. Transfer to the lead remains pending (as of Dec 15; done since, the photos owed now are in the [handoff](handoff.md)'s current file). Preserve the as-printed mapping, lock estimates before inspection and keep Bambu PLA Palette reserved. Track the remaining physical budget. Every agent must recover these facts from the repo without asking Maia.
4. Commit reusable project knowledge, scripts and safe fixtures. For restricted photos, sealed evaluation data and credentials, record only safe identifiers, access procedures, eligibility and pending status. Keep secrets, personal chats and unreleased measurements out of public history. Missing private inputs must permit a documented synthetic dry run with no accuracy claim.
5. Each active skill must have a discoverable, plain-language procedure a person can follow. Cover setup, quick checks, 3MF verification, card intake, benchmark replay, simulation dispatch and recovery, and release verification. Document prerequisites and side effects. Provide offline or read-only examples for actions that spend money, reveal holdouts or publish changes.

#### Rehearse the swap and repeat it for future providers

Give a fresh session only the checkout and the task **“Read the repository entry point, report release readiness and reproduce the smallest prediction fixture.”** Use a disposable clone with no agent history or global project settings. Run once without provider integrations before cutover. Repeat with the incoming GPT environment when available. Record each result separately. Do not claim GPT readiness from a Claude-only rehearsal.

- Recover the deployed versus candidate status, estimate and calibrated routes, next deliverable, closed experiments, protected data, pending photo transfer and remaining print budget. Cite the authoritative files. An unknown deployment is an acceptable answer when evidence is missing.
- Bootstrap using the documented tool versions and LFS steps. Run `cd app && npm ci && npm run check` and a named small prediction fixture added to the workflow index. Record actual commands and results, compare predictions within the declared tolerance, then exercise a harmless disposable edit through lint and tests. No push, deployment, paid run, physical print or Bambu access.
- Have a second empty session resume from the written checkpoint. If it needs a verbal hint, fix the source document or script and retry that step. Log the tested revision, environment, failures and remaining blockers. Missing access must be distinguishable from missing documentation.
- In CI, verify entry-point links, required handoff fields, wrapper consistency and executable examples. Flag provider-only commands, absolute machine paths and session URLs in active shared instructions. Exclude clearly scoped adapters and historical evidence. Keep the old adapter until the incoming rehearsal passes. Repeat after significant workflow changes or before any later model swap.

**Exit** · The project lead can leave without taking essential state with them. Track the provider-independent rehearsal and the incoming-provider rehearsal as separate checklist rows. The former gates stage 0 portability. The latter gates cutover. Continue other engineering while waiting for provider access. No additional documentation system or recurring meeting is required.

### Release status and repository audit

Start with a one-day inventory inside stage 0. Stop at the time limit, list unresolved items and continue the correctness work. No separate documentation project.

### Make the current release answerable in one page

Use one small machine-readable registry plus runtime evidence. Generate a concise `RELEASE_STATUS.md` or equivalent CI report from them. Keep human decisions in one ledger. Avoid maintaining duplicate lists in handoffs.

| What Maia should see    | Evidence required                                                                                                                                                                |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Live now                | Deployment URL, observed build ID, source SHA, artifact digest and date of last successful clean-profile smoke check. Show **unverified** while missing.                         |
| Candidate               | Tested artifact and SHA, changes since live, unresolved gate, owner and next action. Keep branch HEAD, candidate and live distinct.                                              |
| Prediction path         | For estimate, calibrated, top, mixed wall and transparent part, show initialization, fitting method, transport solver, corrections, table provenance and actual fallback reason. |
| Accuracy and cost       | Latest comparable score by workflow and material set, eligible samples, failures, runtime and spending. Link the report. Mark unknown or stale after a relevant change.          |
| Work outside production | What was retained, disabled, archived or removed, why, and the single condition that would justify revisiting it.                                                                |

Build a manifest containing the source revision, build ID, enabled routes, solver/configuration versions and asset hashes. Attach the artifact digest after packaging. Expose the build ID and effective prediction details in a local diagnostics view without collecting user data. A cached table must identify the solver that generated it. Capture the route actually taken by the worker, including fallbacks, rather than inferring it from a feature flag.

Run the browser smoke matrix against the built artifact in CI. Include both workflows, cached reload, a debug-free session, a failed solver and transparent and top fixtures as each lands. An unexpected route, stale cache or developer-only dependency fails the candidate check. Link the exact tested artifact to deployment. After an authorized deployment compare the served build ID and assets with the candidate and run the smoke check again. Record the last known good artifact for rollback. Do not label the site verified on the strength of a green build alone.

### Initial inventory from source at 0a67bd0

This is the starting list to verify. Neither deployment status nor acceptance against real prints is implied.

| Component                                           | Evidence in source                                                                                             | Disposition for this release                                                                    |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Historical owner table and fallback optics          | Default table, model and library lookups                                                                       | Reproduction fixtures only after cleanup. Keep generic metadata separate.                       |
| Instant linear preview and TD-based estimator       | Both present in `filaments.ts`                                                                                 | Keep provisional and final estimates distinct. Trace which feeds export.                        |
| Coordinate search and reciprocal Monte Carlo kernel | Normal calibration dialog, engine and 90° rebake                                                               | Current control. The rejected full v2 proposal did not retire this kernel.                      |
| LM and other parameter searches                     | Implemented alternatives in `calibrate.ts`                                                                     | Keep comparison evidence. No universal solver switch.                                           |
| Adding-doubling (AD)                                | Flat-top calculation in `bakeCoreV2.ts`. The v2 table build requires a v2 model and debug mode in `bakeV2.ts`. | Retain as a candidate for compatible slab geometries. No assumption that the normal UI uses it. |
| 2D cell solver and anchor GP                        | Optional routes in `v2/hybrid.ts` and `bakeV2.ts`                                                              | Preserve deterministic comparison fixtures. No default promotion on simulation agreement alone. |
| Transparent solid parts                             | `v2/transparent.ts` calls the Monte Carlo kernel                                                               | Keep experimental until stage 3C passes. Separate transparent mixtures.                         |

### Close the loose ends

- Walk imports from the real entry points, workers, generated assets, CLI scripts and workflows. Exercise feature flags. Inventory unreachable code, duplicate parameter formulas, orphan assets, temporary logs, outdated UI copy, stale docs and test skips. A text search alone cannot prove dead code.
- Give each item a disposition. **Production** needs a reachable route and test. **Candidate** needs one owner, a target gate, a bounded comparison and a decision date. **Reference** needs a reproducible command and fixtures outside the shipping bundle. **Retired** needs a reason and last reproducible commit. Unknowns get an owner and a checkpoint, never an implied pass.
- Keep cleanup commits small. Before removing a path, preserve its unique data, configuration, results and reproduction instructions. Check dynamic imports, workers, CI, supported imports and migrations. Archive superseded experiments by commit instead of carrying unused production branches. Remove generated debris only after verifying it is reproducible.
- Replace the template app README with setup, LFS requirements, test tiers, a production build walkthrough and links to the status report, model contract and decision ledger. Each route-changing change updates its evidence in the same review. Test one fresh checkout against those instructions.
- Bound the audit to correctness, traceability and the release-critical dependency graph. Unrelated housekeeping goes to the backlog. Finish stage 0 without waiting for every historical experiment to be curated.

### 0A. Capture evidence before changing behavior

1. Tag the starting commit in the experiment manifest. Record hashes of the current table, optics, card design and test fixtures. Capture the predictions for a small fixed recipe list through both the historical default and a clean custom-set session. Include the public uncalibrated workflow as a first-class benchmark arm.
2. Trace first launch, edit, copy, delete, reload, failed fit, reset, correction import and export. Record which optics, observations, recipe table, roof weight and corrections each path uses. Include worker initialization and asynchronous completion after a set change.
3. Preserve the legacy fit, table and benchmark in development fixtures. Keep enough information to reproduce earlier reports. Separate generic recipe enumeration, printer templates and material metadata from fitted colour values before removing imports.
4. Publish a short decision ledger. Each entry records the question, adopted components, rejected components, evidence, active code path and specific evidence needed to reopen it. Reconcile conflicting print names using image and physical-piece identifiers.

### 0B. Make calibration ownership explicit

| Starting point in the repository                                                                                                | Required change                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `app/src/lib/sets.ts`, `filaments.ts`, `filamentStatus.ts`, `trust.ts`                                                          | Replace automatic selection of a locked calibrated set with editable setup. Keep useful catalogue metadata. Remove privileged status, implicit forks and copying of fitted values. A printer preset may remain.                |
| `calibration/store.ts`, `calibration/library.ts`, `state/storage.ts` under `app/src/lib/`                                       | Persist provenance, configuration, calibration ID and schema version. Return an explicit uncalibrated state when no compatible user fit exists. Never silently restore the owner's optics.                                     |
| `app/src/lib/optimizer.ts`, `corrections.ts`, `App.tsx`                                                                         | Bind active predictions, caches and corrections to a calibration context. Slot numbers and ratios alone are insufficient. Invalidate in-flight work when the context changes.                                                  |
| `app/src/components/CalibrationDialog.tsx`, `app/src/lib/calibration/fit.ts`, `lightmodel/calibrate.ts`, `lightmodel/engine.ts` | Use the same fresh metadata-derived initialization and production fit for every first calibration. Make any reuse of previous user measurements explicit and reproducible. Validate before atomically replacing a working fit. |
| Production bundle, debug routes and public assets                                                                               | Exclude owner-specific fitted tables, photos, test tasks and privileged overrides from normal builds. Verify the emitted bundle and network requests. Keep intentional development entry points separate.                      |

Use stable material identities and recipe fractions, a printer/process fingerprint, and compatible model and calibration versions. The fingerprint must include settings that change deposition or geometry. A verified slot permutation can remap material identities. Otherwise require confirmation or recalibration. Never infer a spool identity from hex alone.

From launch on (owner, Dec 31; before launch older saved data is not supported): preserve legacy user data. Migrate only fits with verifiable provenance and compatibility. Quarantine ambiguous observations and global corrections for explicit export or reassociation. Show why an old session requires calibration. Resetting a fit must leave its profile uncalibrated. A failed replacement must preserve the previous compatible fit.

### 0B implementation checks

**A. Commit asynchronous results only to their originating configuration.** In a local probe, starting `rebuildActiveTable()` for two filaments, awaiting selection of a three-filament set and then awaiting the first rebuild left a two-filament table active under the three-filament key. The low-photon run tested state transitions only. See [sets.ts](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/app/src/lib/sets.ts#L675-L705) and [store.ts](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/app/src/lib/calibration/store.ts#L176-L212).

Capture set ID, configuration digest, storage key and unique request generation before work starts. Validate immediately before writing the library, active table or persisted calibration. Cancel obsolete work and discard late results even if cancellation fails. Use deterministic deferred promises to cover A→B, A→B→A, same-ID edits, reset and stale failures. Check state after reload. Importing another set with the same number of filaments must fail compatibility checks unless an explicit identity mapping succeeds.

**B. Eliminate both hidden sources of predictions.** With an empty user library, all five original metadata entries returned built-in optics through [lookupOptics](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/app/src/lib/calibration/library.ts#L218-L246). Remove this fallback and update tests that expect it. Trace shared constants in [modelSteps](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/app/src/lib/filaments.ts#L425-L449), including the fitted back reflector. Document generic defaults separately from the historical fit. Test that prior calibrations of unrelated sets cannot change a fresh estimate.

**C. Distinguish quick preview from a finished estimate.** For two newly saved unfamiliar profiles differing only in one TD value (1 versus 9 mm), the setup API kept the same linear 50/50 preview (#AD61B6) with no automatic rebuild timer in the probe. [quickTable](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/app/src/lib/filaments.ts#L557-L585) intentionally ignores TD. [saveSet](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/app/src/lib/sets.ts#L513-L548) schedules only certain rebuilds.

Use a provisional label during calculation. Automatically start or reuse a compatible estimate on creation, reload and edits. When an export is requested, finish the estimates needed for that export and refresh unlocked assignments consistently. Never require a calibration print. In a failure case, clearly disclose a simplified estimate if offered. Verify against an independent call to the TD-aware path using a sensitive fixture. Do not require every change in TD to change every displayed colour. Log prediction source, solver, seed and work budget in the scorecard.

### 0C. Close correctness gaps before collecting new evidence

- Regress the observed correction leak. In set A record green for slots 1 and 3 at 50/50. Activate set B whose base prediction is red. B must stay red, including after reload. Returning to A restores green. Cover reordered slots, mismatched imports and stale worker responses.
- Regress the observed 3MF parsing failure in `app/src/lib/threemf/load.ts`. Whitespace after an XML element name must preserve triangle count, paint and geometry. Test space, tab, CRLF and newline. Reject malformed or unexpectedly empty meshes with a clear error. Round-trip a painted project and verify the slicer preview.
- Exercise a clean browser with the original filament metadata and with a second synthetic set. Both start uncalibrated. Exercise successful calibration, reload, reset, storage failure, invalid photos and profile changes. A test-only fixture may supply observations, but the acceptance test must traverse the public UI and production worker.
- Run the repository quick checks, affected calibration and browser suites, and `python3 tools/check_3mf.py` on every generated 3MF. Retrieve required Git LFS binaries first. Report skipped fixtures explicitly. Preserve historical golden tests under their real scope and add new public-workflow tests.

**Exit** · A clean build can print both before and after calibration without any owner-fitted asset. No set can borrow another set's observations. Attach the migration report, test results and before/after comparison. Stop cleanup here. A general rewrite of React state or transport code is outside this stage.

## 1. Establish one production scorecard

**Owner** · Evaluation lead. **Print budget** · Zero for the initial report. **Timebox** · Two engineering days for an initial inventory and runnable report. Mark gaps unknown and assign the next action.

### What survived earlier investigations

| Question                                                                          | Starting disposition at the baseline commit                                                                                                                                    |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Was v2 adopted?                                                                   | The complete replacement failed selection. The reciprocal kernel survives in the user fit and 90° rebake with v1-style assumptions. Preserve this distinction in run metadata. |
| Which parameter search is configured?                                             | Two rounds of coordinate search in the normal dialog. LM exists as a candidate and did not pass the prior universal switch rule.                                               |
| Did the built-in refit or rebake replace the old table?                           | No. Archive both investigations. The old table becomes a historical comparator.                                                                                                |
| Was black fixed?                                                                  | The multiplier and recipe restriction were removed. Physical accuracy for dark mixtures remains unresolved.                                                                    |
| Were camera fitting, photon changes or air-gap modeling established as necessary? | No general improvement established for the customer workflow. Record the exact active settings from code. Leave further work closed until a measured failure warrants it.      |
| Are tops and transparency complete?                                               | Roof blending defaults to zero. The old table lacks dedicated flat-top values. Transparent solid-part support is experimental. Transparent mixtures need a separate test.      |

The historical 11-mixture result of median 3.68 and p90 5.67 ΔE00 used the owner's fitted optics and paper normalization. The coordinate-search study reported 9.69 and 13.44 on its check-print evaluation under different fitting conditions. Neither establishes the accuracy of a fresh user completing today's card. Do not subtract these scores to estimate a solver effect. Start each public-workflow score as **unknown**.

### Reporting contract

Implement one command, proposed as `npm --prefix app run benchmark:production`, that produces a machine-readable manifest and a concise Markdown report. Reuse the actual decoder, guards, calibration worker, table bake, optimizer and export path. A numerical replay that starts with extracted observations must be labelled as a component test. No low-photon override in acceptance runs.

For every physical piece, record material IDs, printer profile, orientation, backing, intended and sliced recipe, source photo hash, assigned references, registration, quality flags, processing version, and eligibility for fit, development, validation or confirmation. Register once and reuse the coordinates while geometry remains valid. Preserve raw data. Keep invalid observations with rejection reasons outside the score.

Report these separately for ordinary walls, dark mixtures, low doses, slopes, tops and each tested material family.

- **Prediction error** compares the frozen prediction for the actual recipe with its measured appearance under matched viewing conditions. Use the numerical appearance prediction before display lighting or screenshot processing.
- **Gamut and assignment error** compares the requested colour with the achievable predicted colour. Also report target-to-print error directly. These distances do not add.
- **Repeatability** compares predictions for a fixed recipe list after independent calibrations of the same card. Separate repeated captures from separate prints.
- **Cost and reliability** include grams, purge, machine time, fit time, manual minutes, rejected captures, unreadable regions and failed exports.

Show individual errors, signed Lab residuals, median, p90, worst result, number of distinct recipes, independent prints, photos and exclusions. Aggregate repeated photos per physical region first. Keep all photos of a piece together during validation. Treat small-sample p90 as descriptive. A failed required region needs a reshoot or an incomplete verdict. Never improve a score by silently dropping difficult regions.

### Keep evaluation targets independent of the predictor

The [calibration dialog](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/app/src/components/CalibrationDialog.tsx#L174-L185) supplies the current model's reference bases to [photo normalization](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/app/src/lib/calibration/measure.ts#L137-L160). This is a risk if the same machinery scores competing predictions. It does not establish that all historical results were biased.

1. Separate the customer's **fit inputs** from the evaluator's **held-out observations**. For scoring, lock a common reference convention independent of candidate parameters. Generate the eligible-region mask and numerical target table once. Hash both and pass them read-only to all methods.
2. Change the active model's black and white bases and rerun the evaluator. The target table and mask must be identical. Keep the assigned valid local references. Treat printed-reference-relative colour as relative. Do not claim absolute colour accuracy from a neutral grey card.
3. Predeclare how to handle missing-role sets. The [existing reference policy](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/app/src/lib/calibration/referenceContrast.ts#L26-L36) includes a paper path. Validate it separately as an assigned protocol for eligible cases. Never rescue a failed assigned strip with a different reference. Exclude diagnostic quality overrides from acceptance runs.
4. Predeclare the primary unit as one distinct unseen recipe per surface class. Publish matched before/after errors and per-recipe changes. Fix recipe weighting, the p90 calculation, required region coverage and retry rule before looking at results. Report the number of independent pieces. A single card with many patches cannot support claims about print-to-print variance.

### 1A. Share the material model across numerical methods

Use the current representation of RGB extinction in inverse mm and single-scattering albedo as the initial canonical form. Derive absorption as `μa = μt × (1 − α)` and scattering as `μs = μt × α`. Do not store two independently editable representations. Preserve supported anisotropy, assumptions, units, provenance and uncertainty. Version process geometry, backing, angular convention, interface behavior and the observable separately. Refuse incompatible conversions rather than silently dropping a parameter.

1. **Initialize** from colour, TD and versioned common priors. **Optionally refine** a copy using permitted user measurements. The fit optimizer chooses material parameters. The recipe optimizer chooses printable assignments. Neither selects a solver by the label “calibrated”.
2. **Predict** through one interface accepting an immutable material snapshot, ordered recipe, geometry, boundary conditions, requested observable and error or runtime budget. Return the predicted quantity, actual method, numerical settings and any approximation or fallback. Distinguish numerical error from disagreement with a real print.
3. **Route by supported physics.** Allow separate implementations for the same physical problem. Use the repository's geometry checks, including `adIsExact`, as eligibility checks. A 1D geometry match still has numerical discretization error. Explicitly handle unsupported geometries. Retain a compatible reference path. Never silently substitute a uniform slab for a mixed wall.
4. **Keep inference and display consistent.** Fitting and table generation can use different numerical methods only after a matched-parameter comparison bounds the discrepancy. Include material, process, recipe order, geometry, solver and correction versions in cache keys. Preserve physical stack order even when logical material IDs are remapped.
5. **Migrate incrementally.** Wrap the existing wall predictor first and compare its output to the old call with identical inputs. Then wire the fit, table generation, browser worker and benchmark through that boundary. Keep specialized implementations behind adapters. Do not launch a v3 migration.

| Case                               | First route to evaluate                                                    | Required comparison                                                                                                                                                   |
| ---------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Uniform solo-wall inversion        | Deterministic AD for eligible slabs                                        | Same target, backing, angle, interfaces and normalization. Compare forward values, recovered parameters and downstream mixtures against independent Monte Carlo runs. |
| Flat top stack                     | AD with deposited order and actual thickness                               | Cross-check against the reference calculation, then validate actual sliced tops in stage 3B.                                                                          |
| Mixed side walls, skins and slopes | Existing Monte Carlo control. Use the 2D cell solver only where supported. | Inspect angle-specific errors and runtime. Plain 1D AD is an approximation here.                                                                                      |
| Transparent slab                   | Existing kernel, with AD eligible for matched parallel layers              | Test reflection and transmission separately. Do not use a slab result to claim volumetric or haze accuracy.                                                           |
| Other complex geometry             | Validated reference solver within its supported domain                     | Report unsupported cases explicitly. No automatic claim of full 3D prediction.                                                                                        |

**One bounded numerical decision.** During stage 2A, permit a single no-print parity check of AD for solo inversion if the adapter is ready. Use fixed representative fixtures including dark, saturated, bright and high-TD cases. Commit tolerances and cost limits before evaluation. Compare against converged reference estimates with independent seeds. Record worst discrepancy, inversion failures, mixture changes, cold and warm time. Adopt only if agreement passes and stability or runtime improves without a release regression. Otherwise retain the incumbent, record why and continue. No extra day or physical job. This check is separate from evaluating a change in material physics.

**Preserve the distinction between corrections.** The [anchor GP study](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/project/research/anchor-gp-validation.md) approximates the 2D solver from AD. Its five-filament run took 126.6 seconds versus 61.3 for Monte Carlo on that runner. The proposed empirical residual learns disagreement with measured prints. Report these errors separately. Neither can establish the other's accuracy. See the [AD geometry study](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/project/research/ad-gate/summary.txt), [AD implementation](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/app/src/lib/lightmodel/v2/ad.ts) and [hybrid routes](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/app/src/lib/lightmodel/v2/hybrid.ts).

## 2. Choose the opaque baseline and stop tuning

**Owner** · Prediction lead. **Budget** · Two engineering days of offline comparison, then replay the existing card photos and use one additional model if existing evidence cannot cover the end-to-end run.

### 2A. Make colour and TD useful without a calibration print

**Deliverable** · A production estimate from a clean profile with zero measured swatches. Allocate the first day of the existing two-day comparison to this work. No extra print budget. Use the result immediately for the estimate-only workflow and as the starting point for optional user calibration.

**Inputs.** Keep published or user-entered sRGB, TD in mm, source and missing-value flags per material. Keep brand and spool IDs for provenance and splitting data. Never look up an owner's fitted optics by name or colour. Distinguish manufacturer colour, nominal process colour and measured printed colour. Only inputs a customer has before printing qualify. Label assumed TD. Check invalid, missing and extreme values. A clear and an opaque white filament may share the same hex.

**Baseline calculation.** Use [the production implementation](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/app/src/lib/filaments.ts#L388-L475) after isolating the owner's fitted defaults. Decode sRGB to linear light. The current empirical rule estimates a single extinction coefficient in inverse mm from TD and the brightest linear channel. Then solve for three scattering albedos by matching simulated solid-wall colours to the model's normalized linear target. Forward-simulate the actual printed stack for each candidate recipe, using the same layer geometry, backing and surface assumptions as the preview. Report any channel whose target lies outside the attainable interval. TD is a proxy for transmission. Hex and one TD value do not uniquely determine spectral absorption and scattering.

The baseline before guards is `μt = 3.06 × (TD / 2.5)^(-0.4) × (1.02 − max(linear RGB))^(-0.375)`. The app assumes 2.5 mm when missing, uses a separate dark floor with 2.15 mm when missing, caps extinction at 250 and has a high-TD override. Preserve these as a reproducible control. The published-colour target uses a 0.85 scale and a 0.02 floor per linear channel. Record sensitivity to these assumptions. Keep one shared estimator for application and benchmark to avoid the duplicate rule in `app/scripts/benchLib.ts`.

**Boundary test.** With #FFFFFF the current extinction estimate changes from 7.621 to 1.399 per mm between TD 10.00 and 10.01. This change is a consequence of the hard override. The [prior study](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/project/research/precalibration-prior.md) reports a maximum fitted TD of 7.6 mm. Sweep TD and near-black lightness across their branch boundaries under paired seeds. Flag changes in predicted mixtures and selected recipes. Test a continuous monotone transition as a candidate, preserving the translucent limit. Validate the high-TD range with stage 3C stock. Do not infer real transmission from this extrapolation.

**Reproduced numerical sensitivity.** A synthetic 50/50 vertical wall of #FFFFFF and #2456A0 (blue TD 3 mm) changed by 0.03–0.18 ΔE00 from white TD 9.99 to 10.00 and by 10.00–11.13 from 10.00 to 10.01. This used the baseline commit's modelFromSet and predict, 6,000 photons per simulation and paired seeds 7, 17, 27. These are differences between predictions. No real sample was measured and this test cannot determine which colour is more accurate.

**Run one matched comparison.** These arms require no observations of a new user's filament.

| Arm | Input and purpose                                                                                                                                                                                                                                                                                                                |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E0  | Linear-light interpolation of published colours by deposited fraction. Fast reference for what the quick preview delivers.                                                                                                                                                                                                       |
| E1  | Production physics with TD masked for every material. Isolates the value of the colour-dependent optical model.                                                                                                                                                                                                                  |
| E2  | Same physics with available TD. Compare paired errors against E1 only where at least one ingredient actually changes. Report the all-material result separately.                                                                                                                                                                 |
| E3  | One regularized correction learned on development materials only. Predict a small adjustment to log extinction from lightness, chroma, log TD and a missing-TD indicator. Shrink toward E2. Re-invert solo colours. No spool identifiers or fitted parameters from the withheld material. Skip if data coverage is insufficient. |

Use strict material-disjoint development folds. Remove every mixture involving a withheld material from training. Deduplicate equivalent SKUs across names. Score solos separately from mixtures. In evaluation only, compare published solo colour to measured solo colour. A repeat using measured solo inputs is a diagnostic for metadata error and is ineligible as an estimate-only result. Test missing TD by masking known values as well as reporting naturally missing values. Preserve a separate group with matched similar hex and different TD if available.

Use the existing Prusa material records for development, with their own geometry and measurement conventions. Previous holdouts have been examined. Do not present them as fresh confirmation. Use protocol-valid P3C data separately. The [previous reconciliation](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/project/research/prior-holdout-reconciliation.md) shows why seeds and normalization matter. Lock paired seeds, compare inversion and final predictions against a small independent numerical reference, and keep the same latency budget for all deployable alternatives. Report both simulation variability and runtime.

**Decision.** Publish matched median, p90, worst groups, and the error of recipes actually selected for fixed targets. Only promote E3 under the improvement and regression rules below. If TD mainly reduces outliers, retain it and document that benefit. If a group regresses, label it uncertain and use a simpler alternative only after validation. Keep the production prior if evidence is inconclusive. Finish with a clean-browser estimate through sliced export, then lock the selected estimator before Bambu use. The grey card never enters this predictor.

### 2B. Evaluate the optional calibration benefit

Use the second day for the existing-data comparison below. Keep calibration-conditioned empirical fits separate from E0–E3.

1. Use existing valid captures first. Replay repeated photographs, random seeds and fit starts against one fixed recipe list. Run synthetic parameter recovery. Report which errors exceed capture variation. Do not claim that residual variation uniquely identifies a physical mechanism.
2. Compare the public colour + TD estimate, current user fit, a regularized empirical baseline and physics with a small learned residual. For the empirical arm, start with measured solos and ridge-regularized pairwise ratio products. For the hybrid, fit signed Lab residuals with shrinkage toward zero. If the card cannot identify the parameters, reduce the basis or skip the arm. Do not add patches to rescue a candidate.
3. Give every calibrated arm the same allowed observations. Evaluate predictions for the same physical recipes. Select regularization within development folds only. Hold out entire material identities when testing transfer, allowing only the prescribed calibration card for a new set. Keep repeated photos together. A split within a single print supports a recipe test only.
4. If no valid paired data exist, mark the comparison inconclusive and carry frozen candidates into the already planned original-set print. Prefer the simpler incumbent on a tie. A proposed adoption rule is a paired median improvement of at least 1 ΔE00 or p90 improvement of at least 2, larger than capture variation, with no material regression in the other metric or a critical subgroup. Freeze the rule before scores are opened.
5. Generate estimate-only predictions first. Calibrate from the normal photo of the original set, starting clean. Freeze predictions again before measuring the test model. Include a dark mixture, pastel, ordinary pair and neutral. Score unseen recipes separately from card repeats. Record the actual sliced composition and backing. Check visual agreement under matched illumination.

**Exit** · Choose a baseline, record known failures and move engineering capacity to stage 3. Apply the card checks in 3A before any stage 2 card is printed. Retain the project's proposed median ≤5 ΔE00 and visual agreement as the calibrated wall target. Missing it keeps the release gate open. Continue independent surface and transparency work while the lead assigns one bounded fix to the largest reproducible failure. Do not restart an open-ended solver or physics search.

## 3. Deliver all three required capabilities

Start design and fixture work concurrently once the stage 0 interfaces are stable. Use one shared physical-print queue. Demonstrate both estimate-only and user-calibrated behavior for every supported configuration. A pooled score cannot hide a failed capability.

### 3A. General filament combinations

**Owner** · Materials and calibration lead. **Proposed ceiling** · Two compact development jobs using existing non-Bambu stock.

- Inventory available colours, TD, missing metadata, opacity and compatible print settings. Choose one set with a different colour basis and one that stresses missing black or white, similar colours or unusually high transmission. Include a different slot count in software tests. Select sets by coverage of assumptions rather than number of named palettes.
- Audit fixed CMYKW roles, five-slot indices, card generation, reference selection, fit dimensions, optimization and slicer mapping. Permuting material slots with equivalent recipes must preserve predictions within numerical tolerance.
- Resolve absence of black or white explicitly. Separate measurement references from mix ingredients where physically available. Otherwise validate a dedicated reference protocol before scoring. Never substitute paper, a grey card or another cell after a reference fails. Keep estimate-only export functional. If the supported custom calibration case still requires unavailable references, the gate remains open.
- Use some materials for development and withhold others from global selection. Score both genuinely unfamiliar combinations and familiar-material ratios. Virtual subsets are useful for code tests, but must not be counted as independent prints.

**Exit** · Demonstrate a non-CMYKW workflow and a missing-role case end to end, including usable calibration, held-out recipes and verified export. Publish the tested limits on slot count, materials and reference needs. Do not claim arbitrary combinations from two examples.

### Card checks required before using development stock

- The current [card planner](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/app/src/lib/calibration/card.ts#L310-L332) has **16 colour cells**, including 13 mixtures on the CMYKW path, plus reference observations. Older 12-cell notes are historical. A [slot-based selector](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/app/src/lib/calibration/print.ts) chooses the special design for dark in slot 4 and white in slot 5. Swapping those slots in a probe left only 4 of 13 mixtures in common after mapping back to material identity.
- Canonicalize the design in material space, then map to physical slots. Allow spatial rearrangement for tool changes. Compare the multiset of ingredients and ratios after permutation, including cases where the first three materials are unrelated to CMY. Version and save the exact plan with its print. A photo must bind to the plan that was printed.
- Check coverage after material compatibility filtering, cell limits and again after photo rejection. The generic eight-colour case without reference roles produced mixture counts of 7, 2, 2, 1, 1, 1, 1, 1 per material in a planner probe. Report individual coverage, shared references and sensitivity of fitted parameters. Do not claim a calibrated material on the basis of a global cell count. Keep underconstrained parameters at their prior and mark that scope estimated, or request a targeted reshoot.
- In [CalibrationDialog.tsx](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/app/src/components/CalibrationDialog.tsx#L338-L344), eligibility counts all measurements while the displayed count excludes reference strips. Test eight recipe cells plus two references against the ten-cell minimum. Count only accepted recipe cells toward that minimum. Check coverage independently. References can still be used for fitting as specified.

### 3B. Flat tops and slopes

**Owner** · Geometry and slicer lead. **Proposed ceiling** · One matched comparison job, with confirmation on the integration model.

- First inspect sliced layers for identical target colours on walls, 45° slopes, shallow slopes and flat tops. Verify backing, deposited order, shell thickness and available depth. Changing a preview shader alone cannot deliver a top construction.
- Compare current mixing, a dedicated top recipe over controlled backing, and a depth-controlled stack where the export can express it. Evaluate feasibility and predicted disagreement before printing. Place matched regions on the same coupon and keep target, wall geometry and finish comparable.
  - Amended Dec 24 (Maia): walls and tops may be on separate pieces, each with its own references; see `project/decisions.md`.
- Measure per-face prediction error and wall-to-top colour difference for a common target. Also check visible banding, seams, detail preservation, purge and time. Verify that the selected recipe survives slicing and does not alter unrelated geometry. Include thin roofs where the requested depth cannot fit.
- Deliver one working, automatically exported top method with a documented fallback for infeasible geometry. Escalate to custom toolpaths only if the slicer-compatible options fail a recorded requirement.

**Exit** · The selected construction survives export and slicing, meets the predeclared top accuracy criterion, and improves wall-to-top continuity beyond repeatability on the challenge cases without losing required detail. Confirm on a real model.

- Amended Dec 24 (lead): continuity is judged by one measured colour (C35M35Y30) and by eye on the real model, not by a test over the challenge cases. One colour is an example, not proof; see `project/decisions.md`.

### 3C. Transparent parts and mixtures

**Owner** · Optics and preview lead. **Proposed ceiling** · One thickness and backing job, then one mixture job.

- Use a clear and a tinted material where available. Test several thicknesses spanning useful printed parts over matched black and white backings. Keep wall construction, orientation, lighting and surface finish recorded. Reserve a thickness or material combination for prediction.
- Separately measure reflected appearance and transmission. For transmission, use fixed illumination and exposure with open and dark reference captures in the same geometry. Record a normalized transmitted signal and background contrast. A front-lit colour over white alone cannot establish transmission or haze. Avoid claiming laboratory haze measurements.
- Test unseen clear-plus-colour mixtures after pure-part behavior is characterized. Include at least two dose levels and a backing change. Validate whether colour and TD alone are adequate for an estimate and disclose assumptions about tint, scattering and thickness.
- Verify part assignment, thickness handling, preview against different backgrounds, optimizer choices and actual sliced interior. Preserve clear regions through their volume. Explicitly handle surface-only paint where a volumetric result cannot be produced. Keep opaque regression fixtures unchanged.

**Exit** · Clear and tinted parts and transparent mixtures have measured held-out results, a usable preview, and verified print construction. Freeze tolerances for transmission and background contrast before confirmation. Report colour differences separately. An experimental checkbox or sanity test alone cannot pass this gate.

## 4. Development photography and physical spending

Use the Datacolor SCK3-GC1 grey balance card for development diagnostics. Customers need no grey card. Its neutral reference helps monitor white balance and exposure. Its grayscale strip can reveal session drift and clipping. Datacolor publishes values for the six small patches (1E to 6E of the Spyder Checkr Photo chart) and the large 50 % field (4D), none for the 18 % field, and no illuminant, geometry or tolerance, so the card cannot establish absolute colour accuracy or a complete camera response.

1. Use diffuse stable light, avoid glare, and place the grey card next to the measured face in the same light and plane. For tops reposition it to match the top. Capture a controlled RAW/DNG frame with recorded settings, then an ordinary user-style frame without the card. Avoid changing the print or lighting. Record any automatic exposure changes.
2. Repeat the ordinary capture after repositioning the camera. Compare fixed-recipe predictions across valid independent fits. On a subset, repeat the controlled exposure to separate capture variability from processing differences.
3. Keep the primary customer result independent of grey-card settings and reference readings. Use the controlled frames to diagnose drift, never to repair an invalid customer observation. Verify the current row-wise white correction against the assigned-reference rules before using its scores.
4. Retain originals, hashes, corners, sampled areas, reference IDs, rejection masks and overlays. Reuse registrations for the same image and geometry. Invalidate derived readings after a decoder or geometry change. Keep failed observations visible and request a reshoot before any reprint.

### Make the proposed budget feasible

The two alternative-set jobs can cover two sets only if each job contains both the calibration card and a held-out fixed-recipe coupon. A coupon printed alongside its card tests prediction of unseen recipes within the same print. It cannot validate optimizer choices that depend on the new fit. Mask the coupon during calibration, lock predictions before scoring and use the original-set model or Bambu job B to check the complete sequence. If the parts cannot fit, slice and cost a revised schedule before spending contingency. Use the same logic for the transparency and top confirmation regions.

Track cumulative material by spool, purge, machine hours and human minutes. The job count alone cannot authorize spending. For each proposed job show which result would change the decision. Keep an untouched integration opportunity available until the feature methods are fixed. Freeze the preferred method before that confirmation. Count a combined print once.

### Proposed job ceiling

| Work                                  |   Jobs | Reuse                                                                       |
| ------------------------------------- | -----: | --------------------------------------------------------------------------- |
| Cleanup, replay, empirical comparison |      0 | Existing data and synthetic fixtures                                        |
| Original set                          |      1 | Card already printed and photographed. One potential model for validation.  |
| Alternative sets                      |      2 | Generalization and material holdouts                                        |
| Tops                                  |      1 | Matched slopes and walls                                                    |
| Transparency                          |      2 | Thickness and mixture series                                                |
| Bambu                                 |      2 | Ordinary calibration and independent evaluation                             |
| Contingency                           |      2 | Integration confirmation or a documented unresolved failure                 |
| **Remaining ceiling**                 | **10** | Includes two contingency jobs. One of the original eleven jobs is complete. |

This is the ceiling as set on Dec 15. What is allotted, printed and left now: [`print-queue.md`](print-queue.md#count-against-the-remaining-ceiling-of-10).

Use the existing 130 mm piece limit and validate every 3MF. Before a job, record the decision, competing predictions, minimum detectable difference, missing evidence, selected regions, assigned references, slicer settings, grams including purge, elapsed print time, manual minutes and stop rule. Combine jobs only if references and construction remain valid. Prefer cases where competing predictions diverge beyond measured repeatability. If every outcome leads to the same decision, cancel the job.

## 5. Protect the Bambu CMYKW evaluation

**Owner** · Evaluation lead acting as data custodian. Reserve this as the only additional complete CMYKW set. All five Bambu PLA Palette filaments are new to the project, as confirmed by Maia. No exploratory swatches, profile tuning, card redesign or global training on Bambu observations. Keep raw files outside normal development fixtures and exclude them from automated discovery, routine CI and agent prompts. Audit prior third-party data for exact material overlap and disclose any compromise.

**Material identity confirmed.** Bambu PLA Palette White is distinct from the PLA Basic Jade White used previously. Treat the complete Palette CMYKW set as a fresh material family. Record the five exact SKU identifiers separately. Never substitute Jade White's TD, hex or optics. Only use information available to customers for each Palette product. If unpublished, follow the same missing-value rule as for every other set.

| Point of commitment           | Required action                                                                                                                                                                                                                                                                                                |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Before any Bambu measurements | Pass the three capability gates on development stock. Freeze commit, starting priors, card algorithm, reference protocol, primary predictor, optional comparators, solver settings, metrics, physical evaluation design, exclusions, retry rules and pass criteria. Hash and commit the manifest.              |
| Before calibration            | Start with empty storage. Use only metadata available to a customer. Lock estimate-only predictions for the common recipe list. Predefine how any optimizer-selected recipes will be generated.                                                                                                                |
| Job A                         | Print the ordinary customer card. Run the frozen user workflow once using the first valid ordinary capture. Fitting Bambu-specific parameters through that procedure is allowed. No manual corrections, hand-selected best photo or global tuning.                                                             |
| Before evaluation readings    | Save the fitted state and hash all predictions, assignments, actual recipes and sliced settings. For recipes chosen by either optimizer, predict the union under both frozen states. Preserve separate target-to-print scores for each optimizer's own choices.                                                |
| Job B                         | Print the independent evaluation object. Include previously unseen ordinary, pastel, dark, neutral, low-dose and multi-colour recipes with matched surface regions. Keep repeats and shared card recipes outside the primary unseen score. Score all frozen predictors against the same eligible measurements. |
| After opening results         | Publish the primary result, failures and exclusions. If another method wins and is selected using these results, classify that choice as development. Disclose all uses of this set for subsequent development.                                                                                                |

A reserved recipe subset can test later recipe generalization. It cannot recreate a second new material family. A failed capture permits a protocol-defined reshoot, with all attempts retained. A valid poor prediction is a result. A failed user calibration counts against workflow reliability. Do not spend Bambu to validate transparency if those materials do not span the required optical behavior.

## 6. Release decision and ongoing ownership

### Stop rules for the project lead

Keep a single ordered list of unmet release requirements. At each checkpoint, identify the next user-visible demonstration, the owner, remaining budget and the result that would change the decision. Limit optional accuracy research to one active comparison across the project. Interface implementation, export checks and fixture work for the other capabilities continue independently.

| Outcome                            | Required next action                                                                                                                                                                                        |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pass                               | Promote the smallest verified component. Record the exact route and retain the previous control for regression.                                                                                             |
| Mixed result                       | Separate parameter initialization, fitting, numerical method, physical assumption and UI changes. Decide on each using its own evidence. No component inherits a pass or failure from a bundled experiment. |
| Fail or timebox expires            | Keep the incumbent, close the investigation and assign the next release deliverable. State which measurements, code and tests survive. No automatic successor experiment.                                   |
| A mandatory capability still fails | Keep that gate open. Assign the smallest corrective change tied to a reproducible failure. Escalate an exhausted budget with the evidence and options. Continue unrelated work.                             |

For every investigation append one row containing the gate, hypothesis, baseline, changed component, data IDs, commands, score and cost, decision, surviving assets, owner and reopening condition. A fresh idea alone does not reopen a closed investigation. Tie further work to new evidence or a specific unmet gate. Prohibit selecting a method on Bambu and reusing its score as independent confirmation.

### Acceptance checklist

**No public release until all required rows pass.** The implementation lead maintains one release checklist linking each row to a commit, test artifact, result and named owner. Set numerical criteria before opening confirmation data. The following are proposed engineering gates. They are not measurements or approved accuracy claims.

Before booking confirmation, fill a one-page acceptance table with the sample identities, tolerances, expected measurement variation and failure action for each gate. Define the colour-only comparator precisely, including colour space and ratio convention. For calibration, require a paired benefit over the estimate beyond repeatability on the prespecified challenge set, or an explicit documented decision that the estimate is already close enough. A low absolute error alone does not establish that the card earns its cost. Also report the difference in printing cost and target error when the two workflows choose different recipes.

If a weak result only concerns one printer condition, mark that limitation against its specific claim. Missing support for general sets, tops or transparency still blocks public release. Do not silently narrow those requirements.

| Gate                      | Evidence required                                                                                                                                                                                                                                     |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Estimate-only             | Clean launch through sliced export without calibration, visible uncertainty, no owner data dependency. Publish performance by family against a predeclared simple colour-only baseline. Require no regression in median or p90 against that baseline. |
| User calibration          | Ordinary card and normal photo, no special equipment. Proposed unseen opaque wall median ≤5 ΔE00, p90 ≤8 and median variation across repeated fits ≤1.5. Report each tested family separately and compare with estimates.                             |
| General sets              | Stage 3A including a missing-role case. No privileged material roles or hidden calibration dependency.                                                                                                                                                |
| Tops and slopes           | Stage 3B, verified export and real-model confirmation. Proposed top median ≤5 ΔE00 and continuity improvement beyond repeatability on challenge cases.                                                                                                |
| Transparency              | Stage 3C including mixed materials. Use development repeats to set an achievable error floor and product-relevant maximum tolerance for each metric before locking confirmation. If acceptable tolerances cannot be defined, keep this gate open.     |
| Reserved CMYKW evaluation | Both public modes scored under the frozen Bambu protocol. Apply the declared opaque criteria. Disclose the one-set limitation.                                                                                                                        |
| Integration               | Supported painted and textured examples import, optimize, export, slice and preserve geometry, assignments and transparency. Confirm the preview against a useful model. Remove debug assets and document support limits, assumptions and recovery.   |

If a gate fails, name the specific failed requirement and smallest discriminating test. Continue unrelated capability work. Any change to acceptance criteria after results requires a dated decision and fresh confirmation for the changed claim. A failed Bambu evaluation remains on record even if the product later improves.

Maintain a single roadmap and decision ledger, a machine-readable dataset manifest and a generated scorecard. Link these from the root README and mark superseded handoffs historical. At each milestone report what users can do now, what remains unverified, the next blocked decision, and cumulative grams, machine hours and manual minutes. Stop investigations at the agreed budget. Reopen only with new evidence and a stated decision that could change.

## Repository evidence for implementers

All paths below refer to the baseline commit. Check current code before making changes.

- [Original goals](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/docs/goals.md) and [measurement rules](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/docs/standing-rules.md)
- [Previous release plan](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/project/release-plan-v1.md) and [historical benchmark](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/data/benchmark/results.md)
- [Fit selection](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/project/research/fit-search-selection-2026-12.md), [v2 comparison](https://github.com/bingsubandit/p3c-recolor/tree/0a67bd0/project/research/v2-fair-test/stage2) and [production engine](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/app/src/lib/lightmodel/engine.ts)
- [Surface research](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/project/research/top-surface-colour-literature.md), [transparent part assumptions](https://github.com/bingsubandit/p3c-recolor/blob/0a67bd0/docs/transparency-model.md) and [Datacolor grey card guidance](https://spyder-support.datacolor.com/hc/en-us/articles/13877527954460-The-Spyder-Checkr-Photo-the-single-cards)
