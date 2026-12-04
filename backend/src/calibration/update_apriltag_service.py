import os

backend_dir = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
file_path = os.path.join(backend_dir, "app", "services", "apriltag_service.py")

with open(file_path, "r") as f:
    lines = f.readlines()

keep_lines = []
for line in lines:
    if line.startswith("class AprilTagService:"):
        break
    keep_lines.append(line)

header = "".join(keep_lines)

new_content = """def deduplicate_detected_tags(tags: list) -> list:
    \"\"\"Deduplicates tags that are physically at the same location (within 8.0 pixels).\"\"\"
    deduped = []
    for t in tags:
        found_dup = False
        for i, existing in enumerate(deduped):
            dist = np.linalg.norm(t["center"] - existing["center"])
            if dist < 8.0:
                found_dup = True
                if t["decision_margin"] > existing["decision_margin"]:
                    deduped[i] = t
                break
        if not found_dup:
            deduped.append(t)
    return deduped


class AprilTagService:
    \"\"\"
    Service wrapper around AprilTag detection + A4 warp.
    Used by CameraService to replace contour-based paper detection.
    \"\"\"

    def __init__(self, tag_family: str = "tag36h11", tag_size_mm: float = 15.0,
                 margin: float = 0.2, auto_margin: bool = True, min_tags: int = 3):
        self.tag_family = tag_family
        self.tag_size_mm = tag_size_mm
        self.margin = margin
        self.auto_margin = auto_margin
        self.min_tags = min_tags

    def detect_and_warp(
        self, 
        image: np.ndarray,
        tag_size_mm: Optional[float] = None,
        tag_margin_mm: Optional[float] = None,
        target_width_mm: Optional[float] = None,
        target_height_mm: Optional[float] = None
    ) -> Tuple[Optional[np.ndarray], Optional[np.ndarray], list]:
        \"\"\"
        Detect AprilTags in image, recover paper corners using exact physical specifications,
        and warp image.
        \"\"\"
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        
        actual_tag_size = tag_size_mm if tag_size_mm is not None else self.tag_size_mm
        actual_margin = tag_margin_mm if tag_margin_mm is not None else TAG_MARGIN_MM
        actual_w = target_width_mm if target_width_mm is not None else 210.0
        actual_h = target_height_mm if target_height_mm is not None else 297.0
        
        tags = detect_tags(gray, self.tag_family, actual_tag_size)
        tags = [t for t in tags if t["decision_margin"] >= 0.5]
        tags = deduplicate_detected_tags(tags)
        
        if len(tags) < self.min_tags:
            return None, None, tags

        # Reconstruct paper corners using exact real-world dimensions of AprilTags and margin
        try:
            centers_mm, corners_mm = get_template_tag_data(actual_tag_size, actual_margin, actual_w, actual_h)
            
            best_error = float('inf')
            best_H_pixel_to_mm = None
            best_H_mm_to_pixel = None
            best_perm = None
            best_positions = None
            
            import itertools
            
            # Try 4-tag permutations first if we have at least 4 tags
            if len(tags) >= 4:
                for perm in itertools.permutations(tags, 4):
                    src_centers = np.array([t["center"] for t in perm], dtype=np.float32)
                    dst_centers = np.array([centers_mm[0], centers_mm[1], centers_mm[2], centers_mm[3]], dtype=np.float32)
                    
                    H_pixel_to_mm, _ = cv2.findHomography(src_centers, dst_centers)
                    if H_pixel_to_mm is None:
                        continue
                    try:
                        H_mm_to_pixel = np.linalg.inv(H_pixel_to_mm)
                    except np.linalg.LinAlgError:
                        continue
                        
                    # Calculate error on tag corners
                    total_err = 0.0
                    for pos_idx in range(4):
                        tag = perm[pos_idx]
                        det_corners = tag["corners"] # raw corners from detector, already in clockwise order
                        tpl_corners = corners_mm[pos_idx]
                        proj_corners = cv2.perspectiveTransform(tpl_corners.reshape(-1, 1, 2), H_mm_to_pixel).reshape(4, 2)
                        
                        best_tag_err = float('inf')
                        for shift in range(4):
                            shifted_det = np.roll(det_corners, shift, axis=0)
                            err = np.sum(np.linalg.norm(shifted_det - proj_corners, axis=1))
                            if err < best_tag_err:
                                best_tag_err = err
                        total_err += best_tag_err
                        
                    if total_err < best_error:
                        paper_corners_mm = np.array([
                            [0.0, 0.0],
                            [actual_w, 0.0],
                            [actual_w, actual_h],
                            [0.0, actual_h]
                        ], dtype=np.float32)
                        cand_corners = cv2.perspectiveTransform(paper_corners_mm.reshape(-1, 1, 2), H_mm_to_pixel).reshape(4, 2)
                        if is_convex_quadrilateral(cand_corners):
                            best_error = total_err
                            best_H_pixel_to_mm = H_pixel_to_mm
                            best_H_mm_to_pixel = H_mm_to_pixel
                            best_perm = perm
                            best_positions = [0, 1, 2, 3]

            # Fall back to 3-tag permutations if 4-tag fails or we only have 3 tags
            if best_H_pixel_to_mm is None and len(tags) >= 3:
                active_sets = {
                    0: [1, 2, 3],
                    1: [0, 2, 3],
                    2: [0, 1, 3],
                    3: [0, 1, 2]
                }
                for missing_idx, active_pos in active_sets.items():
                    for perm in itertools.permutations(tags, 3):
                        src_tri = np.array([centers_mm[p] for p in active_pos], dtype=np.float32)
                        dst_tri = np.array([perm[i]["center"] for i in range(3)], dtype=np.float32)
                        try:
                            A = cv2.getAffineTransform(src_tri, dst_tri)
                            p_missing = centers_mm[missing_idx]
                            p_missing_h = np.array([p_missing[0], p_missing[1], 1.0], dtype=np.float32)
                            c_missing_px = np.dot(A, p_missing_h)
                        except Exception:
                            continue
                            
                        centers_px = {}
                        for i in range(3):
                            centers_px[active_pos[i]] = perm[i]["center"]
                        centers_px[missing_idx] = c_missing_px
                        
                        src_centers = np.array([centers_px[0], centers_px[1], centers_px[2], centers_px[3]], dtype=np.float32)
                        dst_centers = np.array([centers_mm[0], centers_mm[1], centers_mm[2], centers_mm[3]], dtype=np.float32)
                        
                        H_pixel_to_mm, _ = cv2.findHomography(src_centers, dst_centers)
                        if H_pixel_to_mm is None:
                            continue
                        try:
                            H_mm_to_pixel = np.linalg.inv(H_pixel_to_mm)
                        except np.linalg.LinAlgError:
                            continue
                            
                        total_err = 0.0
                        for i in range(3):
                            pos_idx = active_pos[i]
                            tag = perm[i]
                            det_corners = tag["corners"]
                            tpl_corners = corners_mm[pos_idx]
                            proj_corners = cv2.perspectiveTransform(tpl_corners.reshape(-1, 1, 2), H_mm_to_pixel).reshape(4, 2)
                            
                            best_tag_err = float('inf')
                            for shift in range(4):
                                shifted_det = np.roll(det_corners, shift, axis=0)
                                err = np.sum(np.linalg.norm(shifted_det - proj_corners, axis=1))
                                if err < best_tag_err:
                                    best_tag_err = err
                            total_err += best_tag_err
                            
                        if total_err < best_error:
                            paper_corners_mm = np.array([
                                [0.0, 0.0],
                                [actual_w, 0.0],
                                [actual_w, actual_h],
                                [0.0, actual_h]
                            ], dtype=np.float32)
                            cand_corners = cv2.perspectiveTransform(paper_corners_mm.reshape(-1, 1, 2), H_mm_to_pixel).reshape(4, 2)
                            if is_convex_quadrilateral(cand_corners):
                                best_error = total_err
                                best_H_pixel_to_mm = H_pixel_to_mm
                                best_H_mm_to_pixel = H_mm_to_pixel
                                best_perm = perm
                                best_positions = active_pos
                                
            if best_H_pixel_to_mm is None:
                raise ValueError("No valid tag matching permutation found.")
                
            # Final high-precision refinement using all corners of matched tags
            src_pts = []
            dst_pts = []
            for tag, pos in zip(best_perm, best_positions):
                det_corners = tag["corners"]
                tpl_corners = corners_mm[pos]
                proj_corners = cv2.perspectiveTransform(tpl_corners.reshape(-1, 1, 2), best_H_mm_to_pixel).reshape(4, 2)
                
                best_shift = 0
                best_tag_err = float('inf')
                for shift in range(4):
                    shifted_det = np.roll(det_corners, shift, axis=0)
                    err = np.sum(np.linalg.norm(shifted_det - proj_corners, axis=1))
                    if err < best_tag_err:
                        best_tag_err = err
                        best_shift = shift
                
                aligned_det = np.roll(det_corners, best_shift, axis=0)
                for px, mm in zip(aligned_det, tpl_corners):
                    src_pts.append(px)
                    dst_pts.append(mm)
            src_pts = np.array(src_pts, dtype=np.float32)
            dst_pts = np.array(dst_pts, dtype=np.float32)
            
            H_pixel_to_mm, _ = cv2.findHomography(src_pts, dst_pts, cv2.RANSAC, 5.0)
            H_mm_to_pixel = np.linalg.inv(H_pixel_to_mm)
            paper_corners_mm = np.array([
                [0.0, 0.0],
                [actual_w, 0.0],
                [actual_w, actual_h],
                [0.0, actual_h]
            ], dtype=np.float32)
            corners = cv2.perspectiveTransform(paper_corners_mm.reshape(-1, 1, 2), H_mm_to_pixel).reshape(4, 2)
        except Exception as e:
            logger.warning(f"Homography matching failed ({e}), falling back to older recover method.")
            corners = recover_paper_corners(tags, image, self.margin, self.auto_margin)
            
        if corners is None:
            return None, None, tags

        # Warp to canonical shape
        if target_width_mm is not None and target_height_mm is not None:
            scale_px_per_mm = 5.0
            w_px = int(actual_w * scale_px_per_mm)
            h_px = int(actual_h * scale_px_per_mm)
            dst_pts = np.array([
                [0, 0], [w_px - 1, 0], [w_px - 1, h_px - 1], [0, h_px - 1]
            ], dtype=np.float32)
            H_warp = cv2.getPerspectiveTransform(corners, dst_pts)
            warped = cv2.warpPerspective(image, H_warp, (w_px, h_px),
                                        flags=cv2.INTER_LINEAR,
                                        borderMode=cv2.BORDER_CONSTANT,
                                        borderValue=255)
        else:
            warped = warp_to_a4(image, corners)
            
        return warped, corners, tags

    def estimate_camera_distance(self, tags: list, tag_size_mm: float, zoom_factor: float = 1.0, image_width: int = 1920) -> Optional[float]:
        \"\"\"
        Estimates distance from camera to target paper in mm using AprilTags.
        \"\"\"
        if not tags:
            return None
        tag_size_px_list = []
        for tag in tags:
            c = tag["corners"]
            side_01 = np.linalg.norm(c[0] - c[1])
            side_12 = np.linalg.norm(c[1] - c[2])
            side_23 = np.linalg.norm(c[2] - c[3])
            side_30 = np.linalg.norm(c[3] - c[0])
            avg_side = (side_01 + side_12 + side_23 + side_30) / 4.0
            tag_size_px_list.append(avg_side)
            
        if not tag_size_px_list:
            return None
            
        avg_tag_size_px = np.mean(tag_size_px_list)
        focal_length_px = image_width * 1.25 # focal length approx. 70 deg FOV
        
        # Adjust for zoom
        raw_tag_size_px = avg_tag_size_px / zoom_factor
        if raw_tag_size_px <= 0:
            return None
            
        estimated_distance_mm = (focal_length_px * tag_size_mm) / raw_tag_size_px
        return float(estimated_distance_mm)

    def get_tag_count(self, image: np.ndarray) -> int:
        \"\"\"Quick check: how many AprilTags are visible in the image.\"\"\"
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        tags = detect_tags(gray, self.tag_family, self.tag_size_mm)
        tags = [t for t in tags if t["decision_margin"] >= 0.5]
        tags = deduplicate_detected_tags(tags)
        return len(tags)


apriltag_service = AprilTagService()


def _order_quad_points(points: np.ndarray) -> np.ndarray:
    \"\"\"Order a 4-point contour as TL, TR, BR, BL.\"\"\"
    pts = np.array(points, dtype=np.float32).reshape(4, 2)
    ordered = np.zeros((4, 2), dtype=np.float32)
    s = pts.sum(axis=1)
    diff = np.diff(pts, axis=1).reshape(-1)
    ordered[0] = pts[np.argmin(s)]  # top-left
    ordered[2] = pts[np.argmax(s)]  # bottom-right
    ordered[1] = pts[np.argmin(diff)]  # top-right
    ordered[3] = pts[np.argmax(diff)]  # bottom-left
    return ordered


def _quad_center(quad: np.ndarray) -> Tuple[float, float]:
    quad = np.asarray(quad, dtype=np.float32).reshape(4, 2)
    return float(np.mean(quad[:, 0])), float(np.mean(quad[:, 1]))


def _dedupe_quad_candidates(candidates: list) -> list:
    \"\"\"Suppress repeated detections of the same rectangle across threshold sweeps.\"\"\"
    deduped = []
    for cand in candidates:
        found_dup = False
        for existing in deduped:
            if (
                abs(cand["cx"] - existing["cx"]) < 12.0
                and abs(cand["cy"] - existing["cy"]) < 12.0
                and abs(cand["w"] - existing["w"]) < 18.0
                and abs(cand["h"] - existing["h"]) < 18.0
            ):
                found_dup = True
                break
        if not found_dup:
            deduped.append(cand)
    return deduped


def _detect_scoring_zone_quads(gray: np.ndarray) -> list:
    \"\"\"
    Detect candidate 4-corner scoring zones in a rectified baseline image.
    Uses threshold sweeps because the printed target zones can be light or dark
    depending on capture exposure and paper contrast.
    \"\"\"
    candidates = []
    h, w = gray.shape[:2]
    min_area = 400.0
    max_area = 0.95 * float(h * w)

    for th_val in range(50, 221, 5):
        for thresh_mode in (cv2.THRESH_BINARY, cv2.THRESH_BINARY_INV):
            _, thresh = cv2.threshold(gray, th_val, 255, thresh_mode)
            contours, _ = cv2.findContours(thresh, cv2.RETR_TREE, cv2.CHAIN_APPROX_SIMPLE)
            for contour in contours:
                area = cv2.contourArea(contour)
                if area < min_area or area > max_area:
                    continue

                peri = cv2.arcLength(contour, True)
                if peri <= 0:
                    continue

                approx = cv2.approxPolyDP(contour, 0.02 * peri, True)
                if len(approx) != 4 or not cv2.isContourConvex(approx):
                    continue

                ordered = _order_quad_points(approx.reshape(4, 2))
                TL, TR, BR, BL = ordered[0], ordered[1], ordered[2], ordered[3]
                w_actual = (np.linalg.norm(TR - TL) + np.linalg.norm(BR - BL)) / 2.0
                h_actual = (np.linalg.norm(BL - TL) + np.linalg.norm(BR - TR)) / 2.0
                if h_actual <= 0 or w_actual <= 0:
                    continue

                cx = (TL[0] + TR[0] + BR[0] + BL[0]) / 4.0
                cy = (TL[1] + TR[1] + BR[1] + BL[1]) / 4.0
                if not (0.05 * w <= cx <= 0.95 * w and 0.05 * h <= cy <= 0.95 * h):
                    continue

                aspect_ratio = w_actual / h_actual
                if not (0.3 <= aspect_ratio <= 2.2):
                    continue

                candidates.append({
                    "quad": ordered,
                    "area": float(area),
                    "cx": float(cx),
                    "cy": float(cy),
                    "w": float(w_actual),
                    "h": float(h_actual),
                    "aspect_ratio": float(aspect_ratio),
                })

    return _dedupe_quad_candidates(candidates)


def _match_quad_to_region(cand: dict, region: any, target_width_mm: float, target_height_mm: float) -> float:
    \"\"\"Lower score means a better match between a detected quad and a theoretical region.\"\"\"
    th_w = max(region.x_max_mm - region.x_min_mm, 1e-3)
    th_h = max(region.y_max_mm - region.y_min_mm, 1e-3)
    th_cx = (region.x_min_mm + region.x_max_mm) / 2.0
    th_cy = (region.y_min_mm + region.y_max_mm) / 2.0
    th_area = th_w * th_h

    obs_w_mm = cand["w"] * (target_width_mm / 1000.0)
    obs_h_mm = cand["h"] * (target_height_mm / 1000.0)
    obs_area = obs_w_mm * obs_h_mm
    obs_cx_mm = cand["cx"] * (target_width_mm / 1000.0)
    obs_cy_mm = cand["cy"] * (target_height_mm / 1000.0)

    size_score = (
        abs(obs_w_mm - th_w) / th_w
        + abs(obs_h_mm - th_h) / th_h
        + abs(obs_area - th_area) / th_area
    )
    center_score = np.hypot(obs_cx_mm - th_cx, obs_cy_mm - th_cy) / max(target_width_mm, target_height_mm, 1.0)
    aspect_score = abs(cand["aspect_ratio"] - (th_w / th_h))
    return float((1.5 * size_score) + (1.0 * center_score) + (0.5 * aspect_score))


def _detect_scoring_zone_ellipses(gray: np.ndarray) -> list:
    \"\"\"
    Detect candidate circular/elliptical scoring rings in a rectified baseline image.
    Uses threshold sweeps because the print lines can be light or dark.
    \"\"\"
    candidates = []
    h, w = gray.shape[:2]
    min_area = 50.0
    max_area = 0.85 * float(h * w)

    for th_val in range(50, 221, 5):
        for thresh_mode in (cv2.THRESH_BINARY, cv2.THRESH_BINARY_INV):
            _, thresh = cv2.threshold(gray, th_val, 255, thresh_mode)
            contours, _ = cv2.findContours(thresh, cv2.RETR_TREE, cv2.CHAIN_APPROX_SIMPLE)
            for contour in contours:
                if len(contour) < 5:
                    continue
                area = cv2.contourArea(contour)
                if area < min_area or area > max_area:
                    continue

                try:
                    ellipse = cv2.fitEllipse(contour)
                    (cx, cy), (axis_minor, axis_major), angle = ellipse
                except Exception:
                    continue

                if axis_major <= 0 or axis_minor <= 0:
                    continue

                ellipse_area = np.pi * (axis_minor / 2.0) * (axis_major / 2.0)
                if abs(area - ellipse_area) / ellipse_area > 0.25:
                    continue

                aspect_ratio = axis_minor / axis_major
                if aspect_ratio < 0.55:
                    continue

                candidates.append({
                    "center": (cx, cy),
                    "axes": (axis_minor, axis_major),
                    "angle": angle,
                    "area": area,
                    "aspect_ratio": aspect_ratio
                })

    return _dedupe_ellipse_candidates(candidates)


def _dedupe_ellipse_candidates(candidates: list) -> list:
    \"\"\"Suppress repeated ellipse detections of the same physical ring.\"\"\"
    deduped = []
    for cand in candidates:
        found_dup = False
        cx, cy = cand["center"]
        axis_minor, axis_major = cand["axes"]
        for existing in deduped:
            ecx, ecy = existing["center"]
            e_minor, e_major = existing["axes"]
            if (
                abs(cx - ecx) < 12.0
                and abs(cy - ecy) < 12.0
                and abs(axis_minor - e_minor) < 18.0
                and abs(axis_major - e_major) < 18.0
            ):
                found_dup = True
                break
        if not found_dup:
            deduped.append(cand)
    return deduped


def get_adjusted_target_definition(target: any, baseline_path: Optional[str], corners: Optional[np.ndarray]) -> any:
    \"\"\"
    Detects the real-world scoring-zone geometry (rectangular regions and circular bullseyes)
    in the rectified baseline image and stores a homography that maps the ideal digital target
    into the observed print.
    \"\"\"
    if not baseline_path or not os.path.exists(baseline_path) or corners is None:
        return target

    try:
        from src.transformation.coordinate_transformer import CoordinateTransformer
        import math
        import logging
        local_logger = logging.getLogger(__name__)

        img = cv2.imread(baseline_path)
        if img is None:
            return target

        # STEP 1: Build initial transformer without correction
        transformer_initial = CoordinateTransformer(
            corners_pixel=np.array(corners, dtype=np.float32),
            target_width_mm=target.width_mm,
            target_height_mm=target.height_mm,
            rotation_angle_rad=0.0
        )

        # Warp image to 1000x1000 square perspective
        warped_initial = cv2.warpPerspective(img, transformer_initial.H_pixel_to_warped, (1000, 1000))
        gray_initial = cv2.cvtColor(warped_initial, cv2.COLOR_BGR2GRAY)

        scale_x = target.width_mm / 1000.0
        scale_y = target.height_mm / 1000.0

        template_pts = []
        observed_pts = []
        rotation_angles = []

        # Part A: Match Rectangular Scoring Regions (Quads)
        if hasattr(target, "scoring_regions") and target.scoring_regions:
            candidates_quad = _detect_scoring_zone_quads(gray_initial)
            if candidates_quad:
                matched_quads = []
                used_region_ids = set()
                used_cand_idxs = set()

                region_pairings = []
                for region in target.scoring_regions:
                    for idx, cand in enumerate(candidates_quad):
                        score = _match_quad_to_region(cand, region, target.width_mm, target.height_mm)
                        if score <= 2.0:
                            region_pairings.append((score, region, idx, cand))

                region_pairings.sort(key=lambda x: x[0])
                for score, region, idx, cand in region_pairings:
                    if region.id in used_region_ids or idx in used_cand_idxs:
                        continue
                    used_region_ids.add(region.id)
                    used_cand_idxs.add(idx)
                    matched_quads.append((region, cand))

                for region, cand in matched_quads:
                    template_quad = np.array([
                        [region.x_min_mm, region.y_min_mm],
                        [region.x_max_mm, region.y_min_mm],
                        [region.x_max_mm, region.y_max_mm],
                        [region.x_min_mm, region.y_max_mm],
                    ], dtype=np.float32)

                    observed_quad_px = np.array(cand["quad"], dtype=np.float32)
                    observed_quad_mm = observed_quad_px * np.array([scale_x, scale_y], dtype=np.float32)

                    template_pts.extend(template_quad.tolist())
                    observed_pts.extend(observed_quad_mm.tolist())

                    top_edge = observed_quad_mm[1] - observed_quad_mm[0]
                    bottom_edge = observed_quad_mm[2] - observed_quad_mm[3]
                    rotation_angles.append((math.atan2(float(top_edge[1]), float(top_edge[0])) + math.atan2(float(bottom_edge[1]), float(bottom_edge[0]))) / 2.0)

        # Part B: Match Circular Bullseye Rings (Ellipses)
        if hasattr(target, "bullseyes") and target.bullseyes:
            candidates_ellipse = _detect_scoring_zone_ellipses(gray_initial)
            if candidates_ellipse:
                matched_ellipses = []
                for bullseye in target.bullseyes:
                    # Filter candidates for clustering: 1.5 <= radius <= max_r * 1.15
                    max_r = max([r.outer_radius_mm for r in bullseye.rings]) if bullseye.rings else 25.0
                    
                    bullseye_candidates = []
                    for cand in candidates_ellipse:
                        cx_mm = cand["center"][0] * scale_x
                        cy_mm = cand["center"][1] * scale_y
                        obs_r_px = (cand["axes"][0] + cand["axes"][1]) / 4.0
                        obs_r_mm = obs_r_px * scale_x
                        if 1.5 <= obs_r_mm <= max_r * 1.15:
                            bullseye_candidates.append((cx_mm, cy_mm, cand))

                    best_center = None
                    max_cluster_size = 0
                    cluster_cands = []
                    
                    for cx_mm, cy_mm, cand in bullseye_candidates:
                        close_cands = []
                        for ocx, ocy, ocand in bullseye_candidates:
                            if np.hypot(cx_mm - ocx, cy_mm - ocy) < 6.0:
                                close_cands.append(ocand)
                        if len(close_cands) > max_cluster_size:
                            max_cluster_size = len(close_cands)
                            cluster_cands = close_cands

                    if cluster_cands:
                        mean_cx = np.mean([c["center"][0] for c in cluster_cands]) * scale_x
                        mean_cy = np.mean([c["center"][1] for c in cluster_cands]) * scale_y
                        offset_x = mean_cx - bullseye.center_x_mm
                        offset_y = mean_cy - bullseye.center_y_mm
                    else:
                        offset_x, offset_y = 0.0, 0.0

                    corrected_cx = bullseye.center_x_mm + offset_x
                    corrected_cy = bullseye.center_y_mm + offset_y

                    used_ring_values = set()
                    used_cand_idxs = set()
                    
                    pairings = []
                    for ring in bullseye.rings:
                        th_r = ring.outer_radius_mm
                        for c_idx, cand in enumerate(candidates_ellipse):
                            obs_cx_mm = cand["center"][0] * scale_x
                            obs_cy_mm = cand["center"][1] * scale_y
                            obs_r_px = (cand["axes"][0] + cand["axes"][1]) / 4.0
                            obs_r_mm = obs_r_px * scale_x
                            
                            size_score = abs(obs_r_mm - th_r) / th_r
                            center_score = np.hypot(obs_cx_mm - corrected_cx, obs_cy_mm - corrected_cy) / max(target.width_mm, target.height_mm)
                            score = size_score + 2.0 * center_score
                            
                            if score <= 0.25:
                                pairings.append((score, ring, c_idx, cand))

                    pairings.sort(key=lambda x: x[0])
                    for score, ring, c_idx, cand in pairings:
                        if ring.value in used_ring_values or c_idx in used_cand_idxs:
                            continue
                        used_ring_values.add(ring.value)
                        used_cand_idxs.add(c_idx)
                        matched_ellipses.append((bullseye, ring, cand))

                for bullseye, ring, cand in matched_ellipses:
                    theta = np.radians(cand["angle"])
                    a_px = cand["axes"][1] / 2.0
                    b_px = cand["axes"][0] / 2.0
                    cx_px, cy_px = cand["center"]

                    for phi in np.linspace(0, 2 * np.pi, 8, endpoint=False):
                        x_tpl = bullseye.center_x_mm + ring.outer_radius_mm * np.cos(phi)
                        y_tpl = bullseye.center_y_mm + ring.outer_radius_mm * np.sin(phi)

                        t = phi - theta
                        x_obs_px = cx_px + a_px * np.cos(t) * np.cos(theta) - b_px * np.sin(t) * np.sin(theta)
                        y_obs_px = cy_px + a_px * np.cos(t) * np.sin(theta) + b_px * np.sin(t) * np.cos(theta)

                        x_obs_mm = x_obs_px * scale_x
                        y_obs_mm = y_obs_px * scale_y

                        template_pts.append([x_tpl, y_tpl])
                        observed_pts.append([x_obs_mm, y_obs_mm])

        if not template_pts:
            return target

        template_pts_arr = np.array(template_pts, dtype=np.float32)
        observed_pts_arr = np.array(observed_pts, dtype=np.float32)

        geometry_h = None
        if len(template_pts_arr) >= 4:
            geometry_h, _ = cv2.findHomography(template_pts_arr, observed_pts_arr, cv2.RANSAC, 4.0)
            if geometry_h is None:
                local_logger.warning("Zone geometry fit failed; falling back.")
                geometry_h = None

        if geometry_h is None:
            rotation_angle_rad = float(np.median(rotation_angles)) if rotation_angles else 0.0
            return target.copy(update={"rotation_angle_rad": rotation_angle_rad})

        try:
            reproj = cv2.perspectiveTransform(template_pts_arr.reshape(-1, 1, 2), geometry_h).reshape(-1, 2)
            reproj_error = float(np.mean(np.linalg.norm(reproj - observed_pts_arr, axis=1)))
        except Exception:
            reproj_error = float("inf")

        if not np.isfinite(reproj_error) or reproj_error > 8.0:
            local_logger.warning(f"Zone geometry fit rejected due to high reprojection error: {reproj_error:.2f} mm")
            rotation_angle_rad = float(np.median(rotation_angles)) if rotation_angles else 0.0
            return target.copy(update={"rotation_angle_rad": rotation_angle_rad})

        rotation_angle_rad = float(np.median(rotation_angles)) if rotation_angles else 0.0
        target_copy = target.copy(update={
            "rotation_angle_rad": rotation_angle_rad,
            "geometry_homography_mm": geometry_h.tolist()
        })
        local_logger.info(
            "Detected scoring-zone geometry for target '%s' using matched elements (reprojection error %.2f mm).",
            target.name,
            reproj_error
        )
        return target_copy
    except Exception as e:
        import logging
        logging.getLogger(__name__).warning(f"Failed to fit score-zone geometry: {e}")
        return target
"""

with open(file_path, "w") as f:
    f.write(header + new_content)

print("apriltag_service.py successfully updated!")
