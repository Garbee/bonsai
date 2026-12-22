# Documentation links

Use Markdown reference syntax for every link under `doc/`, including links
in templates. Put definitions at the end of the file and reuse the same
label for repeated destinations. Avoid inline links, autolinks, and bare URLs.
Use relative paths for files in this repository.

```markdown
See the [DDR guide][ddr-guide] and the [upstream license][license].

[ddr-guide]: ddr/README.md
[license]: https://web.archive.org/web/<timestamp>/<original-url>
```

## Public external resources

Link to a specific Internet Archive Wayback Machine snapshot. The timestamp
and URL above are placeholders. Always copy the verified snapshot URL.

1. Check the repository for an existing snapshot of the same resource and
   version. Reuse it if it contains the material you cite.
2. Otherwise, open `https://web.archive.org/`, enter the public URL, and
   select a capture date and time. Check that the capture shows the relevant
   content and version.
3. If no suitable capture exists, open `https://web.archive.org/save/`,
   paste the public URL into **Save Page Now**, and submit it once. Never
   submit private, internal, authenticated, or token-bearing URLs.
4. Open the resulting snapshot and verify the cited content loads. Copy the
   full timestamped URL into the reference definition. If the page cannot
   be archived, flag it for review instead of inventing a snapshot URL.

## Respect Internet Archive rate limits

Deduplicate URLs before making requests and keep a local record of results.
Process one URL at a time. Avoid parallel requests, repeated polling, and
bulk capture of linked pages. On HTTP 429, pause all requests and honor
`Retry-After`. If it is absent, wait progressively longer between retries.
If throttling persists, stop and resume later using the results already saved.
