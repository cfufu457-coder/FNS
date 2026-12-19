# Native module project files

A compile-time registered overlay module can declare codecs with
`CanvasModule::project_formats`. The built-in mount API offers
`host.projectFile("open" | "save", "ora")`; currently OpenRaster is the only
file format accepted by the host. This API is not exposed to browser pages
or future third-party WASM modules.

The host provides its own Open/Save dialogs. The WebView and the module
cannot supply arbitrary paths; the module gets or returns bounded bytes.
Opening scopes the dialog to the current board generation and module
instance, stages immutable layer assets, and persists the new board snapshot.
A canceled picker does nothing. Saving writes atomically and leaves the board
untouched. Paths and file bytes are never sent through the WebView bridge.

Codecs must leave the existing document unchanged when an import fails.
The host also validates the staged asset batch against board quotas. Native
standalone and module views may differ in supported editing tools: document
format compatibility does not alone imply full tool parity.
