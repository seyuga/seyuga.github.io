# Resource optimization ideas

These are future measurements, not guaranteed savings.

1. Profile memory while editing multi-page logs; keep only changed pages resident where possible without breaking search or undo.
2. Measure undo-history memory and consider a clear, configurable limit.
3. Compare Rust release profiles for binary size, startup time, and large-file behavior. A smaller binary does not automatically use less RAM.
4. Profile real startup and search delays before adding background work; extra concurrency can increase memory use.
5. Measure GTK libraries separately from the editor, since shared system libraries are not fully attributable to one process.
