# 0005: Decky Loader `__name__ == "_"` Sandbox Handling

- Status: Accepted
- Date: 2026-12-03

## Context and Problem Statement

Decky Loader's `plugin_loader` imports and executes each plugin's `main.py` in a custom sandboxed module context where `__name__` is set to `"_"` rather than `"main"` or `"__main__"`, and that `"_"` module object is not necessarily registered under `sys.modules["_"]`. Any code in `main.py` that indexes `sys.modules[__name__]` directly raises a `KeyError: '_'` at plugin load time, crashing Deckify before `Plugin._main()` can start.

Historically, Deckify also stored `_PLUGIN_MODULE_REF` / `common._MAIN_MODULE` as a global module reference so helper modules could look up `_save_settings` and `_exec` dynamically, which coupled backend modules to `main.py`'s fragile sandboxed module identity.

## Decision Drivers

- **Decky Loader compatibility:** `main.py` must load cleanly when `plugin_loader` executes it with `__name__ == "_"`, as well as when imported normally in `unittest` (`__name__ == "main"`).
- **Eliminate hidden global module state:** Subsystems should not depend on `sys.modules[__name__]` or `common._MAIN_MODULE` to locate `settings`, `save_settings`, `exec_fn`, or `logger`.
- **Testability:** Unit tests must be able to instantiate and test subsystems with explicit dependencies without patching global module attributes.

## Considered Options

1. **Use `sys.modules.get(__name__)` safely in `main.py` and inject dependencies explicitly via `AppContext`**
2. **Assume `sys.modules[__name__]` exists or manually register `sys.modules["_"] = ...`**
3. **Move all logic out of `main.py` without an explicit DI container (keep `common._MAIN_MODULE`)**

## Decision Outcome

Chosen option: **Use `sys.modules.get(__name__)` safely in `main.py` and inject dependencies explicitly via `AppContext`**, because `sys.modules.get(__name__)` never raises `KeyError` under Decky Loader's `__name__ == "_"` sandbox, and `AppContext` (`py_modules/core/app_context.py`) replaces implicit `common._MAIN_MODULE` attribute lookups with explicit constructor/function injection.

### Consequences

- **Positive:**
  - Eliminates `KeyError: '_'` crashes when Decky Loader loads `main.py`.
  - Removes implicit global coupling (`common._MAIN_MODULE`), making dependencies explicit and unit-testable via `AppContext`.
- **Negative:**
  - Subsystem constructors and RPC handlers must accept `AppContext` (or explicit callbacks) rather than reaching into a global module reference.

## Pros and Cons of the Options

### Option 1: `sys.modules.get(__name__)` + explicit `AppContext` DI

- **Good, because** `sys.modules.get(__name__)` is safe in both Decky Loader (`__name__ == "_"`) and standard Python (`unittest`).
- **Good, because** `AppContext` makes all runtime dependencies (`settings`, `save_settings`, `exec_fn`, `logger`, `emit`, `feature_registry`) explicit.
- **Bad, because** refactoring legacy callers from global lookups to `AppContext` requires updating signatures or maintaining transitional shims.

### Option 2: Assume `sys.modules[__name__]` or mutate `sys.modules["_"]`

- **Good, because** it requires minimal initial code changes.
- **Bad, because** `sys.modules[__name__]` crashes with `KeyError` in Decky Loader, and mutating `sys.modules["_"]` risks colliding with other plugins loaded by `plugin_loader`.

### Option 3: Keep `common._MAIN_MODULE` global lookup

- **Good, because** helper modules need no signature changes.
- **Bad, because** it preserves hidden circular/global coupling between `main.py` and `py_modules/` and breaks if `_PLUGIN_MODULE_REF` is `None`.

## References

- `main.py` (`_PLUGIN_MODULE_REF = sys.modules.get(__name__)`, line 75)
- `py_modules/core/app_context.py` (`AppContext` dataclass)
- `GEMINI.md` / `.planning/codebase/ARCHITECTURE.md` (Decky Loader Plugin Sandbox)
