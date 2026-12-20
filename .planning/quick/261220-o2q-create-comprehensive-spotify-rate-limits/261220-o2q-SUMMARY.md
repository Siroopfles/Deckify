---
quick_id: 261220-o2q
slug: create-comprehensive-spotify-rate-limits
status: complete
date: 2026-12-20
---

# Quick Task 261220-o2q Summary

Created `docs/SPOTIFY_RATE_LIMITS.md` as the single source of truth for Spotify Web API rate limits, Development Mode quotas (including November 2024 and February 2026 restrictions), per-endpoint batch/`limit` maximums, Deckify backend call inventory, Deckify circuit-breaker settings, live Steam Machine incidents, and an AI checklist.

## Changes

- Created `docs/SPOTIFY_RATE_LIMITS.md`.
- Added a direct reference in `GEMINI.md` under Architectural Constraints -> Rate Limiting so future AI sessions always consult it.

## Verification

- Verified all Deckify backend endpoints against `git grep -n "_spotify_api_request" py_modules/`.
- Verified current Spotify Development Mode / Nov 2024 / Feb 2026 rules via web search.
