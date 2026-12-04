# Testing and Verification Guide

This guide describes how to run automated unit tests, execute synthetic localization benchmarks, and verify computer vision registration accuracy.

---

## 1. Automated Backend Unit Test Suite

The backend test suite is run with pytest against an isolated disposable database.

### Running Backend Tests
Use explicit pytest module paths (the release reports list the full protocol):
```powershell
.\pilssVenv\Scripts\python.exe -m pytest backend/tests/test_auth_endpoints.py -q
```

> **Warning:** do not use broad discovery (`unittest discover -s backend/tests`
> or bare `pytest backend/tests`). Several backend tests drop and recreate all
> tables, and four script-style modules perform heavy CV work at import.
> Destructive modules fail closed unless `DATABASE_URL` is a validated disposable
> test database.

### Specific Module Test Commands

| Component Under Test | PowerShell Command |
| :--- | :--- |
| **Scoring Rules & Rings** | `.\pilssVenv\Scripts\python.exe -m unittest backend/tests/test_scoring.py` |
| **CV Engine Localization** | `.\pilssVenv\Scripts\python.exe -m unittest backend/tests/test_cv_engine.py` |
| **Coordinate Transformation** | `.\pilssVenv\Scripts\python.exe -m unittest backend/tests/test_coordinate_transformer.py` |
| **Target Definitions** | `.\pilssVenv\Scripts\python.exe -m unittest backend/tests/test_target_definition.py` |
| **Camera & AprilTags** | `.\pilssVenv\Scripts\python.exe -m unittest backend/tests/test_camera_service.py` |

---

## 2. Synthetic Localization Benchmark Suite

The platform includes a synthetic evaluation runner to measure localization accuracy without physical gunfire.

### Benchmark Purpose
- Generates simulated target frames with known ground-truth bullet hole positions.
- Introduces controlled perspective distortion, random translational shifts, rotations, sensor noise, and illumination drops.
- Measures the Euclidean localization error between detected centers and ground-truth centers.

### Executing the Benchmark
Run the runner script from PowerShell:
```powershell
.\pilssVenv\Scripts\python.exe backend/src/evaluation/evaluation_runner.py
```

### Output Benchmark Report
The runner outputs a Markdown report at:
```
backend/experiments/localization/benchmark_report.md
```

### Acceptance Criteria
- **Mean Centroid Error**: Must not exceed $0.45\text{ mm}$ in the central target zone.
- **Precision / Recall**: Must achieve $>98\%$ detection rate with zero false positive tears.
- **Computation Time**: Frame registration and localization must complete in $<450\text{ ms}$ per shot.

---

## 3. Frame Registration and Quality Metrics Audit

When `alignment_visualization_enabled=True` in `CVEngine`, every detection run records alignment metrics to:
```
backend/data/registration_metrics.csv
```

### Monitored Metrics

```
Session_ID, Timestamp, ORB_Matches, Inlier_Ratio, Reprojection_Error_px, Det_H
sess_01, 1718000000, 482, 0.88, 0.42, 1.002
```

1. **ORB_Matches**: Number of paired keypoints between baseline and current frame. Value must exceed 100.
2. **Inlier_Ratio**: Ratio of RANSAC inliers to total matches. Values below 0.60 indicate poor optical contrast or severe camera movement.
3. **Reprojection_Error_px**: Root-mean-square distance error of transformed keypoints. Must remain $<1.5\text{ px}$.
4. **Det_H**: Determinant of the homography matrix. Values deviating significantly from 1.0 indicate scale deformation.

---

## 4. Frontend Component Testing

Frontend unit tests verify UI rendering, Zustand store mutations, and modal behaviors.

### Running Frontend Tests
1. Open PowerShell and navigate to the `frontend` directory:
   ```powershell
   cd frontend
   ```
2. Run the test runner:
   ```powershell
   npm test
   ```
3. Verify that all test suites (`useStore.test.ts`, `UnitAnalyticsView.test.tsx`, `PairDeviceModal.test.tsx`) pass with zero errors.
