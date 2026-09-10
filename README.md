# Fluction web-server version archive — 2026-09-10

Production-host source snapshots, stored separately from `main`. Each following commit adds one named snapshot under `snapshots/`. Source files are byte-for-byte copies, not local work-in-progress. The manifest records SHA-256, size, original path, file mode and the observed Next.js build ID. Directory dates define approximate chronology; preserved filesystem mtimes are not deployment timestamps.

## Scope and exclusions

This is a SOURCE archive, not a disk image, database backup, or ready-to-run binary release. It covers web-host deployment folders only, not all GPU/LB/DB hosts. Runtime `.env*`, `keys/`, symlinks, node_modules, `.next*`, logs, build caches and HTTP smoke outputs are excluded. `env-note.txt` and `scripts/create-admin.ts` are conservatively retained only on the host. No user originals, databases or credentials are intentionally included. Public gallery assets are part of the UI.

`full-source` means the principal Next.js source/config/lock files are present, not that a clean restore was tested. `partial-backup` snapshots are overlays ONLY and must not be deployed by themselves. Staging folders and `incomplete-baseline` do not represent verified working releases.

## Restore safely

1. Select a snapshot and verify each source file against its manifest SHA-256. Restore its `source/` tree to a NEW staging directory; recover Unix modes from the manifest where needed.
2. Obtain compatible runtime configuration and signing keys from the separately protected host copies. They are deliberately absent from GitHub.
3. Match the deployment Node/npm environment, run `npm ci` and the project's build, then test in isolation. Rebuilding changes BUILD_ID; the recorded ID identifies the historical observed build only.
4. Check compatibility with the current database schema, credit ledger, LB/workflow and moderation services before any production switch. An old frontend is NOT a safe automatic rollback of a newer credit system. No database downgrade or destructive migration is authorized by this archive.
5. The current `/home/ubuntu/limbus` and immediately previous `/home/ubuntu/limbus-before-moderation-category-20260909` stay intact on the host. Partial backups stay until their reconstruction is validated. Old full-source folders may retain only private config or deliberately excluded helper files after cleanup.

No production application restart or DB mutation is needed for archival cleanup. See `INDEX.json` for commit-to-version mapping.
