# Tool walkthrough

Use list_hosts and pass a returned ID to connect as host. Keep session for subsequent calls. Replace identifiers below.

```json
{"session":"SESSION","command":"uname -a","timeout":30}
```

Use exec for the example. For system, processes and disk only session is required. Use output with session, job and offset 0, then advance to next. A job retains its most recent 1 MiB of characters, and expires ten minutes after close. Use cancel to close a channel. For terminal, send input with job and command including newline. For mql_start wait for the prompt, use mql_exec with a terminated command, then read output until __MQL_EOC__. Finish with mql_stop and disconnect.

Use list with path and offset (200 entries per call). read accepts regular UTF-8 files up to 1 MiB. upload and download use remote path and local dest, require a new destination, and compare SHA-256 after transfer. write replaces a text file. Review the full destination before approval.
