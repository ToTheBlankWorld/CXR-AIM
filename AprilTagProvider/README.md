# AprilTagProvider

Standalone Windows AprilTag prototype for webcam-based detection and board pose visualization.

## What it does now

- Captures live webcam frames with OpenCV
- Converts frames to grayscale and passes them directly into the official AprilRobotics AprilTag detector
- Prints detected tag IDs and pose data to the console
- Draws the camera feed with tag overlays and board axes
- Fuses multiple visible tags into a shared board pose for deterministic spatial referencing

## Current scope

This project is currently focused on the Windows prototype only.

Not included yet:

- DLL wrapper
- Unity integration
- Android / Quest support
- Production pose filtering

## Build

The project is set up to link against the already-built AprilTag library and OpenCV.

Typical build flow:

```powershell
cmake -S . -B build
cmake --build .\build --config Release
```

The AprilTag DLL is copied beside the executable after build.

## Board assumptions

The current pose logic assumes the printed calibration sheet matches the code-side geometry.

Known physical measurements:

- AprilTags: `50 mm x 50 mm`
- Bottom black rectangle: `100 mm`

If the printed board changes, the board geometry in code must be updated to keep the pose stable and deterministic.

## Implementation notes

See [docs/AprilTagProvider_Implementation_Notes.md](docs/AprilTagProvider_Implementation_Notes.md) for the full explanation of the current pipeline, board model, and integration pitfalls.

