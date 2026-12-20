# Project instructions

- Keep SVG geometry and physical units independent of editor overlays and host UI. Preserve original inputs and verify export round trips.
- Keep laser preview explicitly read-only. Report unsupported G-code and coordinate assumptions; do not present partial output as a machine simulation.
- Make changes testable with local fixtures and Chromium pointer or keyboard tests. Include before/after geometry or an undo assertion for interactive edits.
- Keep browser UI and machine-independent document logic reusable outside Hermes; put host-specific integration behind an adapter.
- Do not publish, push, or add device control as a side effect of project initialization.
