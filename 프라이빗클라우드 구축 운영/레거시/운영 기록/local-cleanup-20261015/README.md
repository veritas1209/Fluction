# Local archive consolidation — 2026-10-15

This directory preserves selected evidence before removing redundant local development files.

- The security and functional fixes in this commit were deployed and verified on 2026-10-08; this archival commit does not deploy or restart services.
- `security-findings-before-patch.md` is the original pre-remediation report, not the current vulnerability status.
- Live verification records demonstrate rejection of old sessions, rejection of logged-out tokens, CSP/HSTS, input validation, SVG rejection without generation/charging, and authenticated internal services.
- UI verification used mocked responses for some scenarios; it is not equivalent to a complete live end-to-end test.
- The document generator scripts preserve the previous planning drafts, not evidence that every planned activity was performed.
- The prior 33 server snapshots remain on `archive/server-versions-20260910`, commit `bf8318ad0c020b373beaf3f0e7069128a900787b`. All 2,128 archived file SHA-256 values were compared with their local manifests before cleanup.
- `MANIFEST.json` records SHA-256 values of this directory's archived payload files.

Excluded: session tokens, private keys, environment secrets, credentials, database files, dependency directories, build caches, opaque backup archives, personal submission forms and document preview caches.

Public archive contents do not replace a private, encrypted backup of live application data. The production server and its database are not modified by this cleanup.
