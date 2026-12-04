import os
import json
from typing import Dict, Any

ADJUSTMENTS_FILE = os.path.join(
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
    "data",
    "calibration_adjustments.json"
)

def load_calibration_adjustments(session_id: str) -> Dict[str, float]:
    """Loads calibration adjustments (shifts & scales) for a session."""
    default_adj = {
        "offset_x": 0.0,
        "offset_y": 0.0,
        "scale_x": 1.0,
        "scale_y": 1.0,
        "rotation": 0.0,
        "auto_calibrate": 0.0
    }
    
    if not os.path.exists(ADJUSTMENTS_FILE):
        return default_adj
        
    try:
        with open(ADJUSTMENTS_FILE, "r") as f:
            data = json.load(f)
        return data.get(session_id, default_adj)
    except Exception:
        return default_adj

def save_calibration_adjustments(session_id: str, adjustments: Dict[str, float]) -> None:
    """Saves calibration adjustments (shifts & scales) for a session."""
    data = {}
    if os.path.exists(ADJUSTMENTS_FILE):
        try:
            with open(ADJUSTMENTS_FILE, "r") as f:
                data = json.load(f)
        except Exception:
            pass
            
    data[session_id] = {
        "offset_x": float(adjustments.get("offset_x", 0.0)),
        "offset_y": float(adjustments.get("offset_y", 0.0)),
        "scale_x": float(adjustments.get("scale_x", 1.0)),
        "scale_y": float(adjustments.get("scale_y", 1.0)),
        "rotation": float(adjustments.get("rotation", 0.0)),
        "auto_calibrate": float(adjustments.get("auto_calibrate", 0.0))
    }
    
    os.makedirs(os.path.dirname(ADJUSTMENTS_FILE), exist_ok=True)
    with open(ADJUSTMENTS_FILE, "w") as f:
        json.dump(data, f, indent=2)
