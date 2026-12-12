# AGENTS.md — Rules for AI assistants working on this project

## No rebuild/install APK
- NEVER run `./gradlew assembleDebug` or `adb install` unless explicitly asked.
- Android native code changes (java, kt, xml) require a rebuild, but the user will handle it themselves.
- JavaScript/TypeScript changes are picked up by Metro bundler automatically in debug mode — no rebuild needed.

## No emulator control
- NEVER start, stop, or restart the emulator unless explicitly asked.
- `adb` commands are OK for debugging/logging, but don't modify the device.

## General
- Prefer editing existing files over creating new ones.
- Follow existing code conventions and patterns.
- Use TypeScript types already defined in the project.
- Minimize changes — only edit what's needed for the task.
