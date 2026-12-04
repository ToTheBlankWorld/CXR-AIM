"""
Zone Scoring Engine for PILSS.
Evaluates scores from millimeter impact coordinates against circular, rectangular, and polygonal target zones.
"""

import math
import cv2
import numpy as np
from typing import Dict, Any, List, Optional
from src.target_definition.target_definition import TargetDefinition, Bullseye, ScoringRegion, PolygonRegion
from src.transformation.coordinate_transformer import CoordinateTransformer
from src.scoring.boundary_verification import BoundaryVerificationEngine

class ZoneScoringEngine:
    """Computes scoring and boundary crossings in millimeter coordinate space."""

    @staticmethod
    def calculate_distance(x1: float, y1: float, x2: float, y2: float) -> float:
        """Euclidean distance in mm."""
        return math.sqrt((x1 - x2) ** 2 + (y1 - y2) ** 2)

    def score_hole_in_mm(
        self,
        x_mm: float,
        y_mm: float,
        target: TargetDefinition,
        bullet_radius_mm: float = 2.25,
        localization_error_mm: float = 0.3
    ) -> Dict[str, Any]:
        """
        Scores a single shot impact against target definition (rings, rects, and polygons) in target mm space.
        """
        highest_score = 0
        nearest_zone_name = "Miss"
        nearest_zone_id = 0
        distance_to_nearest_boundary = float('inf')
        nearest_boundary_value = 0
        bullseye_id = 1
        distance_to_center = float('inf')

        # 1. Check Polygonal Regions
        if hasattr(target, "polygon_regions") and target.polygon_regions:
            for region in target.polygon_regions:
                poly_contour = np.array(region.polygon_mm, dtype=np.float32)
                # cv2.pointPolygonTest returns positive inside, negative outside, 0 on boundary
                d = cv2.pointPolygonTest(poly_contour, (x_mm, y_mm), True)
                # Edge distance: negative means overlapping/inside, positive means outside
                edge_dist = -d - bullet_radius_mm

                if edge_dist <= 0:
                    # Bullet overlaps the region
                    if region.value > highest_score:
                        highest_score = region.value
                        nearest_zone_name = region.name or f"Zone {region.id}"
                        nearest_zone_id = region.id

                # Keep track of nearest boundary
                if abs(edge_dist) < abs(distance_to_nearest_boundary):
                    distance_to_nearest_boundary = edge_dist
                    nearest_boundary_value = region.value
                    bullseye_id = region.id
                    distance_to_center = edge_dist

        # 2. Check Rectangular Regions
        if target.scoring_regions:
            for region in target.scoring_regions:
                cx = max(region.x_min_mm, min(x_mm, region.x_max_mm))
                cy = max(region.y_min_mm, min(y_mm, region.y_max_mm))
                center_dist = math.sqrt((x_mm - cx) ** 2 + (y_mm - cy) ** 2)

                if center_dist == 0:
                    d_left = x_mm - region.x_min_mm
                    d_right = region.x_max_mm - x_mm
                    d_top = y_mm - region.y_min_mm
                    d_bottom = region.y_max_mm - y_mm
                    boundary_dist = -min(d_left, d_right, d_top, d_bottom)
                else:
                    boundary_dist = center_dist

                edge_dist = boundary_dist - bullet_radius_mm

                if edge_dist <= 0:
                    if region.value > highest_score:
                        highest_score = region.value
                        nearest_zone_name = region.name or f"Zone {region.id}"
                        nearest_zone_id = region.id

                if abs(edge_dist) < abs(distance_to_nearest_boundary):
                    distance_to_nearest_boundary = edge_dist
                    nearest_boundary_value = region.value
                    bullseye_id = region.id
                    distance_to_center = edge_dist

        # 3. Check Bullseyes (Circular Rings)
        if target.bullseyes:
            # Find closest bullseye
            closest_bullseye = None
            min_center_dist = float('inf')
            for bullseye in target.bullseyes:
                dist = self.calculate_distance(x_mm, y_mm, bullseye.center_x_mm, bullseye.center_y_mm)
                if dist < min_center_dist:
                    min_center_dist = dist
                    closest_bullseye = bullseye

            if closest_bullseye:
                bull = closest_bullseye
                rule = bull.scoring_rule
                bullseye_id = bull.id
                distance_to_center = min_center_dist

                # Find highest scoring ring hit
                ring_score = 0
                ring_name = "Miss"
                ring_id = 0
                for ring in reversed(bull.rings):
                    if rule == "inward":
                        boundary = ring.outer_radius_mm + bullet_radius_mm
                    elif rule == "outward":
                        boundary = ring.outer_radius_mm - bullet_radius_mm
                    else:
                        continue

                    if min_center_dist <= boundary:
                        ring_score = ring.value
                        ring_name = f"Ring {ring.value}"
                        ring_id = ring.value
                        break

                if ring_score > highest_score:
                    highest_score = ring_score
                    nearest_zone_name = ring_name
                    nearest_zone_id = ring_id

                # Find closest ring boundary
                for ring in bull.rings:
                    if rule == "inward":
                        boundary = ring.outer_radius_mm + bullet_radius_mm
                    else:
                        boundary = ring.outer_radius_mm - bullet_radius_mm

                    dist_to_boundary = min_center_dist - boundary
                    if abs(dist_to_boundary) < abs(distance_to_nearest_boundary):
                        distance_to_nearest_boundary = dist_to_boundary
                        nearest_boundary_value = ring.value

        # 4. Decimal Scoring (only for bullseyes if supported)
        decimal_score = None
        if target.decimal_scoring_supported and target.bullseyes and highest_score > 0:
            closest_bullseye = min(target.bullseyes, key=lambda b: self.calculate_distance(x_mm, y_mm, b.center_x_mm, b.center_y_mm))
            ten_ring = next((r for r in closest_bullseye.rings if r.value == 10), None)
            if ten_ring and target.ring_spacing_mm and target.ring_spacing_mm > 0:
                rule = closest_bullseye.scoring_rule
                if rule == "inward":
                    d_10 = ten_ring.outer_radius_mm + bullet_radius_mm
                else:
                    d_10 = ten_ring.outer_radius_mm - bullet_radius_mm

                dist = self.calculate_distance(x_mm, y_mm, closest_bullseye.center_x_mm, closest_bullseye.center_y_mm)
                raw_dec = 10.0 + (d_10 - dist) / target.ring_spacing_mm
                decimal_score = max(0.0, min(10.9, round(raw_dec, 1)))
        
        if decimal_score is None:
            decimal_score = float(highest_score)

        # 5. Boundary Classification
        boundary_res = BoundaryVerificationEngine.verify_boundary(
            distance_to_nearest_ring_mm=distance_to_nearest_boundary,
            localization_error_mm=localization_error_mm
        )

        # Score confidence (lower confidence if close to boundary review)
        score_confidence = 1.0
        if boundary_res["status"] == "review_required":
            score_confidence = 0.7
        elif boundary_res["status"] == "probable":
            score_confidence = 0.9

        return {
            "score": highest_score,
            "decimal_score": decimal_score,
            "nearest_ring_value": nearest_boundary_value,
            "distance_to_nearest_ring_mm": distance_to_nearest_boundary,
            "bullseye_id": bullseye_id,
            "distance_to_center_mm": distance_to_center,
            "zone_name": nearest_zone_name,
            "zone_id": nearest_zone_id,
            "boundary_status": boundary_res["status"],
            "boundary_flag": boundary_res["status"] == "review_required",
            "score_confidence": score_confidence
        }

def score_hole_in_mm(
    x_mm: float,
    y_mm: float,
    target: TargetDefinition,
    bullet_radius_mm: float = 2.25,
    localization_error_mm: float = 0.3
) -> Dict[str, Any]:
    """Helper function matching the Phase 2 spec API."""
    engine = ZoneScoringEngine()
    return engine.score_hole_in_mm(x_mm, y_mm, target, bullet_radius_mm, localization_error_mm)

def project_zones_to_pixel_space(
    transformer: CoordinateTransformer,
    target: TargetDefinition
) -> Dict[str, List[Dict[str, Any]]]:
    """Projects canonical zones (scoring regions, bullseyes, polygon regions) to raw/warped pixel space."""
    scoring_regions = []
    polygon_regions = []
    bullseyes = []

    # 1. Project Rectangular Regions
    if target.scoring_regions:
        for region in target.scoring_regions:
            rx_min, ry_min = region.x_min_mm, region.y_min_mm
            rx_max, ry_max = region.x_max_mm, region.y_max_mm
            
            p1 = transformer.target_mm_to_raw_pixel(rx_min, ry_min)
            p2 = transformer.target_mm_to_raw_pixel(rx_max, ry_min)
            p3 = transformer.target_mm_to_raw_pixel(rx_max, ry_max)
            p4 = transformer.target_mm_to_raw_pixel(rx_min, ry_max)
            
            p1_w = transformer.target_mm_to_warped_pixel(rx_min, ry_min)
            p2_w = transformer.target_mm_to_warped_pixel(rx_max, ry_min)
            p3_w = transformer.target_mm_to_warped_pixel(rx_max, ry_max)
            p4_w = transformer.target_mm_to_warped_pixel(rx_min, ry_max)
            
            scoring_regions.append({
                "id": region.id,
                "name": region.name,
                "value": region.value,
                "polygon": [list(p1), list(p2), list(p3), list(p4)],
                "warped_polygon": [list(p1_w), list(p2_w), list(p3_w), list(p4_w)]
            })

    # 2. Project Polygonal Regions
    if hasattr(target, "polygon_regions") and target.polygon_regions:
        for region in target.polygon_regions:
            polygon = []
            warped_polygon = []
            for pt in region.polygon_mm:
                px, py = transformer.target_mm_to_raw_pixel(pt[0], pt[1])
                px_w, py_w = transformer.target_mm_to_warped_pixel(pt[0], pt[1])
                polygon.append([px, py])
                warped_polygon.append([px_w, py_w])

            polygon_regions.append({
                "id": region.id,
                "name": region.name,
                "value": region.value,
                "polygon": polygon,
                "warped_polygon": warped_polygon
            })

    # 3. Project Bullseyes
    if target.bullseyes:
        for b in target.bullseyes:
            cx_mm, cy_mm = b.center_x_mm, b.center_y_mm
            cx_px, cy_px = transformer.target_mm_to_raw_pixel(cx_mm, cy_mm)
            cx_w, cy_w = transformer.target_mm_to_warped_pixel(cx_mm, cy_mm)
            
            rings = []
            if b.rings:
                for ring in b.rings:
                    r_mm = ring.outer_radius_mm
                    theta = np.linspace(0, 2 * np.pi, 36)
                    polygon = []
                    for t in theta:
                        rx = cx_mm + r_mm * np.cos(t)
                        ry = cy_mm + r_mm * np.sin(t)
                        px, py = transformer.target_mm_to_raw_pixel(rx, ry)
                        polygon.append([px, py])
                    
                    # Generate warped polygon for the ring
                    warped_polygon = []
                    for t in theta:
                        rx = cx_mm + r_mm * np.cos(t)
                        ry = cy_mm + r_mm * np.sin(t)
                        px_w, py_w = transformer.target_mm_to_warped_pixel(rx, ry)
                        warped_polygon.append([px_w, py_w])

                    rx_w, ry_w = transformer.target_mm_to_warped_pixel(cx_mm + r_mm, cy_mm)
                    r_w_px = abs(rx_w - cx_w)
                    
                    rings.append({
                        "value": ring.value,
                        "outer_radius_mm": r_mm,
                        "polygon": polygon,
                        "warped_polygon": warped_polygon,
                        "warped_radius": float(r_w_px)
                    })
            
            bullseyes.append({
                "id": b.id,
                "center_pixel": [cx_px, cy_px],
                "center_warped": [cx_w, cy_w],
                "rings": rings
            })

    return {
        "scoring_regions": scoring_regions,
        "polygon_regions": polygon_regions,
        "bullseyes": bullseyes
    }
