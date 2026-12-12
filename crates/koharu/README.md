# koharu

Koharu's process.

It starts the app in the order the rest of it depends on, and owns what only
the process can: the logs, the console, and closing on a panic. The app itself,
its window and its commands, is `koharu-desktop`.

## Goal

Start cleanly with the runtime configured once, log diagnostics locally, and
close cleanly if a thread panics.

## 1. Start

The process starts in this order, each step needing the ones before it:

1. **Arguments**, then the panic handler, then the logs.
2. **One async runtime**, which the app's commands and the pipeline's scheduler
   share, so neither waits on the other's scheduler.
3. **The app**, handed the build's Tauri context.

## 2. Diagnostics

- **Logs.** INFO and up go to standard error, filtered by `RUST_LOG` (and
  `koharu.log` via `tauri-plugin-log`).
- **Panics.** A panic on any thread tells the user and closes the app, so it
  never runs on with a thread gone. A thread that panicked may have held a lock
  or left a model half loaded, and an app that seems to run but no longer answers
  loses work silently.
- **The console.** A Windows release build is a windowed program with no
  console of its own. Started from a terminal, it attaches to that terminal's
  console, so its logs still show there.
- **Linux.** CEF's Linux builds read glibc's 32-bit memory statistics, which
  overflow once the models' heap passes 2 GiB, so the program answers that call
  itself with figures that fit.
