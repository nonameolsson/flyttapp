# The spec has no version line, and each decision is its own file

Date: 2026-12-23. Status: ✅ Decided (no version line), 🟡 Default (a file per decision). Affects: the spec's status line, §13.

Every pull request added to the version line at the top of the spec and to the
end of the table in section 13, so each merge gave all other open pull requests
a conflict there. The version line had also grown to 25,000 characters that
repeated the changelog and the decisions. The status line is now fixed text, and
new decisions are files in this folder.
