# Target Configuration Manual

This manual explains how to define, configure, and validate target geometry profiles in the TARIS platform.

---

## 1. Target Profile Architecture

Target profiles define the physical geometry, coordinate bounds, and scoring rules for shooting targets. All target profiles are stored as JSON files in:
```
backend/configs/targets/
```

The system dynamically loads these definitions at runtime using the [`TargetDefinition`](../../backend/src/target_definition/target_definition.py) parser.

---

## 2. Complete JSON Schema Specification

Target definitions support three distinct scoring geometry primitives:
1. **Concentric Bullseye Rings**: For standard precision targetry (ISSF, NRA).
2. **Rectangular Scoring Regions**: For grid or box scoring zones.
3. **Polygonal Regions**: For irregular military silhouette shapes (Figure 11, Figure 12).

### Schema Reference Template
```json
{
  "name": "Figure 11 Combat Target with 47mm Tags",
  "type": "figure_eleven",
  "width_mm": 210.0,
  "height_mm": 297.0,
  "tag_size_mm": 47.0,
  "tag_margin_mm": 10.0,
  "scoring_type": "polygon",
  "bullseyes": [
    {
      "id": 1,
      "center_x_mm": 105.0,
      "center_y_mm": 148.5,
      "rings": [
        {
          "ring_id": 10,
          "radius_mm": 25.0,
          "value": 10,
          "is_inner_ten": true
        },
        {
          "ring_id": 9,
          "radius_mm": 50.0,
          "value": 9,
          "is_inner_ten": false
        }
      ]
    }
  ],
  "polygon_regions": [
    {
      "id": 1,
      "name": "Head Zone",
      "value": 10,
      "polygon_mm": [
        [90.0, 30.0],
        [120.0, 30.0],
        [125.0, 70.0],
        [85.0, 70.0]
      ]
    },
    {
      "id": 2,
      "name": "Chest Zone",
      "value": 8,
      "polygon_mm": [
        [75.0, 70.0],
        [135.0, 70.0],
        [140.0, 160.0],
        [70.0, 160.0]
      ]
    }
  ]
}
```

---

## 3. Field Definitions and Units

| Field Name | Type | Unit | Description |
| :--- | :--- | :--- | :--- |
| `name` | String | N/A | Human-readable label displayed in the dashboard dropdown. |
| `type` | String | N/A | Unique slug identifier (for example: `issf_10m_air_rifle`). |
| `width_mm` | Float | Millimeters | Total physical width of the target paper sheet. |
| `height_mm` | Float | Millimeters | Total physical height of the target paper sheet. |
| `tag_size_mm` | Float | Millimeters | Outer edge width of the corner AprilTag fiducial squares. |
| `tag_margin_mm` | Float | Millimeters | Distance from paper edge to the outer corner of each AprilTag. |
| `center_x_mm` | Float | Millimeters | Horizontal coordinate of the bullseye center. |
| `center_y_mm` | Float | Millimeters | Vertical coordinate of the bullseye center. |
| `radius_mm` | Float | Millimeters | Outer boundary radius of a concentric scoring circle. |
| `polygon_mm` | Array of [X, Y] | Millimeters | Ordered vertices defining a closed 2D polygon boundary. |

---

## 4. Standard Pre-Packaged Target Profiles

The repository includes several production configurations:

### 1. `issf_10m_air_rifle.json`
- **Purpose**: Precision 10-meter Olympic air rifle target.
- **Dimensions**: $170\text{ mm} \times 170\text{ mm}$.
- **Concentric Rings**: Rings 1 (radius $22.5\text{ mm}$) through 10 (radius $0.25\text{ mm}$ pinhead).
- **Scoring**: Inward scoring rule with 4.5 mm (.177) projectile standard.

### 2. `figure_eleven.json`
- **Purpose**: Military combat silhouette target.
- **Dimensions**: $210\text{ mm} \times 297\text{ mm}$ (Standard A4).
- **Regions**: Polygonal Head (10 pts), Heart / Chest (10 pts), Torso (8 pts), Outer Body (5 pts).
- **Scoring**: Inward tangential caliber line-breaking rule.

### 3. `fig11_47mm_tag.json`
- **Purpose**: Production military Figure 11 sheet with integrated AprilTag corner markers.
- **Tags**: 47 mm `tag36h11` squares at corners with 10 mm quiet margins.

---

## 5. Step-by-Step: Adding a New Custom Target Profile

Follow these steps to create and activate a new target profile:

### Step 1: Measure Target Paper Dimensions
1. Use a calibrated metric ruler or caliper.
2. Measure the total paper width and height in millimeters.
3. Note the coordinate system: Origin $(0, 0)$ is the **Top-Left corner** of the paper.

### Step 2: Calculate Zone Coordinates
- For concentric circles: Locate the exact center $(c_x, c_y)$ and measure the outer radius for each ring.
- For polygons: Record the $(x, y)$ coordinates for each polygon vertex in clockwise order.

### Step 3: Write and Save the JSON File
1. Create a new text file named after your profile (for example: `custom_combat_target.json`).
2. Add the JSON structure shown in Section 2.
3. Save the file directly to:
   ```
   backend/configs/targets/custom_combat_target.json
   ```

### Step 4: Validate Target Configuration
Execute the target definition test from PowerShell:
```powershell
.\pilssVenv\Scripts\python.exe -m unittest backend/tests/test_target_definition.py
```
If the JSON format is valid, the test suite reports `OK`. The new profile immediately appears in the frontend session creation dialog.
