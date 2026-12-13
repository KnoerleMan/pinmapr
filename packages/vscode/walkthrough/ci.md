# The same checks in CI

The `pinmapr` command line tool is a single executable (no Node.js needed). In a pipeline:

```
pinmapr validate                 # all boards; JUnit or SARIF output available
pinmapr pack verify              # vendored device data unchanged
pinmapr generate --check         # generated files are up to date
pinmapr report --format html     # pin list for the hardware review
```

Board files, device data and generated code are committed, so CI needs no network.
