import cv2
import numpy as np
import os

def draw_target():
    # Create a 1000x1000 white canvas
    img = np.ones((1000, 1000, 3), dtype=np.uint8) * 245
    cx, cy = 500, 500

    # Draw high-contrast corner registration marks (Anchor features for ORB matching)
    cv2.rectangle(img, (20, 20), (100, 100), (15, 15, 15), -1)
    cv2.rectangle(img, (900, 20), (980, 100), (15, 15, 15), -1)
    cv2.rectangle(img, (20, 900), (100, 980), (15, 15, 15), -1)
    cv2.rectangle(img, (900, 900), (980, 980), (15, 15, 15), -1)
    
    # Draw crosshair helper lines
    cv2.line(img, (150, 500), (850, 500), (30, 30, 30), 1)
    cv2.line(img, (500, 150), (500, 850), (30, 30, 30), 1)

    # Concentric rings (10 down to 1)
    for i in range(1, 11):
        radius = (11 - i) * 40
        # Draw ring boundaries
        cv2.circle(img, (cx, cy), radius, (35, 35, 35), 2)
        # Add ring number annotations
        if radius > 40:
            cv2.putText(img, str(i), (cx - 5, cy - radius + 25), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (40, 40, 40), 1, cv2.LINE_AA)
            cv2.putText(img, str(i), (cx - 5, cy + radius - 15), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (40, 40, 40), 1, cv2.LINE_AA)

    # Bullseye center
    cv2.circle(img, (cx, cy), 15, (0, 0, 200), -1) # Red bullseye center
    return img

def add_jitter(img, shift_x=6.0, shift_y=4.0, angle=0.8):
    rows, cols, _ = img.shape
    M = cv2.getRotationMatrix2D((cols/2, rows/2), angle, 1.0)
    M[0, 2] += shift_x
    M[1, 2] += shift_y
    return cv2.warpAffine(img, M, (cols, rows), borderMode=cv2.BORDER_CONSTANT, borderValue=(255, 255, 255))

def save_case(directory, name, baseline, capture):
    base_path = os.path.join(directory, f"{name}_baseline.jpg")
    capt_path = os.path.join(directory, f"{name}_capture.jpg")
    cv2.imwrite(base_path, baseline)
    cv2.imwrite(capt_path, capture)
    print(f"Saved Case '{name}':")
    print(f"  - Baseline: {base_path}")
    print(f"  - Capture:  {capt_path}")

def main():
    out_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "outdoor_simulations")
    os.makedirs(out_dir, exist_ok=True)
    print(f"Generating outdoor simulations in: {out_dir}\n")

    # 1. Base targets
    clean_target = draw_target()
    
    # Capture target with simulated bullet holes
    clean_capture = clean_target.copy()
    cv2.circle(clean_capture, (470, 480), 8, (12, 12, 12), -1) # Hole 1
    cv2.circle(clean_capture, (530, 620), 9, (15, 15, 15), -1) # Hole 2
    cv2.circle(clean_capture, (660, 400), 7, (8, 8, 8), -1)    # Hole 3

    h, w, _ = clean_target.shape

    # ================= Scenario 1: Global Exposure Drop =================
    # Simulates cloud cover changing the illumination dynamically
    sc1_base = clean_target.copy()
    sc1_capt = (clean_capture.copy().astype(float) * 0.70).clip(0, 255).astype(np.uint8)
    sc1_capt = add_jitter(sc1_capt, 5.0, -3.0, 0.5)
    save_case(out_dir, "sc1_exposure", sc1_base, sc1_capt)

    # ================= Scenario 2: Sunlight Gradient =================
    # Simulates the sun hitting the target from a harsh side angle
    sc2_base = clean_target.copy()
    
    y, x = np.mgrid[0:h, 0:w]
    # Linear lighting gradient from top-left (bright) to bottom-right (darker)
    grad = 1.3 - 0.65 * (x + y) / (w + h)
    grad = np.repeat(grad[:, :, np.newaxis], 3, axis=2)
    
    sc2_capt = (clean_capture.copy().astype(float) * grad).clip(0, 255).astype(np.uint8)
    sc2_capt = add_jitter(sc2_capt, -4.0, 6.0, -0.6)
    save_case(out_dir, "sc2_gradient", sc2_base, sc2_capt)

    # ================= Scenario 3: Hard Shadow Cast =================
    # Simulates a target frame bar or structural shadow cast across the paper
    # (present in both baseline and capture, which represents static outdoor shadows)
    
    # Create shadow mask polygon
    shadow_mask = np.zeros((h, w), dtype=np.uint8)
    poly = np.array([[0, 250], [600, 0], [800, 1000], [0, 1000]], dtype=np.int32)
    cv2.fillPoly(shadow_mask, [poly], 255)
    # Smooth edges of shadow to simulate penumbra blur
    shadow_mask = cv2.GaussianBlur(shadow_mask, (31, 31), 0)
    
    # Darken shadow area by 40%
    shadow_factor = 1.0 - 0.40 * (shadow_mask.astype(float) / 255.0)
    shadow_factor = np.repeat(shadow_factor[:, :, np.newaxis], 3, axis=2)
    
    sc3_base = (clean_target.copy().astype(float) * shadow_factor).clip(0, 255).astype(np.uint8)
    sc3_capt = (clean_capture.copy().astype(float) * shadow_factor).clip(0, 255).astype(np.uint8)
    sc3_capt = add_jitter(sc3_capt, 8.0, 5.0, 0.9)
    save_case(out_dir, "sc3_shadow", sc3_base, sc3_capt)

    # ================= Scenario 4: Heat & Sensor Noise =================
    # Simulates sensor heat/noise on a hot day
    sc4_base = clean_target.copy()
    
    # Create Gaussian noise
    noise = np.random.normal(0, 12, clean_capture.shape).astype(np.int16)
    sc4_capt = np.clip(clean_capture.astype(np.int16) + noise, 0, 255).astype(np.uint8)
    sc4_capt = add_jitter(sc4_capt, 2.0, -2.0, -0.3)
    save_case(out_dir, "sc4_noise", sc4_base, sc4_capt)

    # ================= Scenario 5: Direct Glare Spot =================
    # Simulates direct sun ray causing a hot spot (glare/overexposure)
    sc5_base = clean_target.copy()
    
    y, x = np.mgrid[0:h, 0:w]
    # Circular radial glare hotspot at (300, 300)
    dist = np.sqrt((x - 300)**2 + (y - 300)**2)
    glare = 90.0 * np.exp(-(dist**2) / (2 * 150**2))
    glare = np.repeat(glare[:, :, np.newaxis], 3, axis=2)
    
    sc5_capt = np.clip(clean_capture.astype(float) + glare, 0, 255).astype(np.uint8)
    sc5_capt = add_jitter(sc5_capt, -5.0, -5.0, 0.4)
    save_case(out_dir, "sc5_glare", sc5_base, sc5_capt)

    print("\nSimulated images generated successfully! Use these scenarios to benchmark the system.")

if __name__ == "__main__":
    main()
