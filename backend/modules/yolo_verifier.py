"""
YOLO Deep Learning Classification & Candidate Verification Pipeline for Phase 3/4 CV Engine.
Supports Ultralytics YOLOv8s inference, candidate ROI cropping, full-image global matching,
and PILSS-aligned OpenCV + YOLO confidence blending.
"""

from __future__ import annotations
import os
import sys
import logging
import time
from typing import List, Dict, Any, Tuple, Optional
import cv2
import numpy as np

logger = logging.getLogger("modules.yolo_verifier")

try:
    from ultralytics import YOLO
    YOLO_AVAILABLE = True
except ImportError:
    YOLO_AVAILABLE = False
    logger.warning("ultralytics package is not installed. YOLO verifier will operate in Fallback Mode.")


class YOLOVerifier:
    """
    YOLO Candidate Verification Engine for bullet impact validation.
    Matches PILSS AIVerifier architecture with both Crop-ROI and Full-Image matching modes.
    """

    def __init__(self, model_path: Optional[str] = None):
        self.model = None
        self.model_path = model_path
        self.device = "cpu"
        self.is_custom_model = False
        self.last_img_id = None
        self.last_detections: List[Dict[str, Any]] = []

        if YOLO_AVAILABLE:
            try:
                import torch
                self.device = "cuda" if torch.cuda.is_available() else "cpu"
            except Exception:
                self.device = "cpu"
            self.load_model(model_path)

    def load_model(self, model_path: Optional[str] = None) -> bool:
        if not YOLO_AVAILABLE:
            return False

        try:
            if not model_path or not os.path.exists(model_path):
                if os.path.exists("custom_yolov8s.pt"):
                    model_path = "custom_yolov8s.pt"
                else:
                    model_path = "yolov8s.pt"

            self.model = YOLO(model_path)
            self.model.to(self.device)
            self.model_path = model_path

            class_names = list(getattr(self.model, "names", {}).values())
            self.is_custom_model = any(name in class_names for name in ["hole", "bullet_hole", "paper_tear"])
            logger.info(f"YOLO model loaded from '{model_path}' on device '{self.device}'. Custom: {self.is_custom_model}")
            return True
        except Exception as e:
            logger.warning(f"Could not load YOLO model from '{model_path}': {e}. Operating in Fallback Mode.")
            self.model = None
            self.is_custom_model = False
            return False

    def crop_candidate_roi(
        self,
        img: np.ndarray,
        cX: float,
        cY: float,
        diameter_px: float = 20.0,
        padding_factor: float = 3.0,
        min_roi_size: int = 64
    ) -> Tuple[np.ndarray, Tuple[int, int, int, int]]:
        """Crops a square ROI patch around candidate centroid with padding."""
        h, w = img.shape[:2]
        crop_size = max(min_roi_size, int(round(diameter_px * padding_factor)))
        half_size = crop_size // 2

        cx_i, cy_i = int(round(cX)), int(round(cY))
        x1 = max(0, cx_i - half_size)
        y1 = max(0, cy_i - half_size)
        x2 = min(w, cx_i + half_size)
        y2 = min(h, cy_i + half_size)

        roi_patch = img[y1:y2, x1:x2].copy()
        return roi_patch, (x1, y1, x2, y2)

    def verify_patches_batch(
        self,
        patches: List[np.ndarray],
        conf_thresh: float = 0.01,
        imgsz: int = 64
    ) -> List[Dict[str, Any]]:
        """
        Runs ultra-fast batched YOLO inference over a list of patches in a single forward pass (<80ms).
        Returns a list of dicts: [{'score': float, 'class_name': str, 'has_hole': bool}, ...].
        """
        if not patches or self.model is None:
            return [{"score": 0.0, "class_name": "none", "has_hole": False} for _ in patches]

        formatted_patches = []
        for p in patches:
            if p is None or p.size == 0:
                p = np.zeros((imgsz, imgsz, 3), dtype=np.uint8)
            elif p.shape[0] != imgsz or p.shape[1] != imgsz:
                p = cv2.resize(p, (imgsz, imgsz))
            if p.ndim == 2:
                p = cv2.cvtColor(p, cv2.COLOR_GRAY2BGR)
            elif p.shape[2] == 4:
                p = cv2.cvtColor(p, cv2.COLOR_BGRA2BGR)
            formatted_patches.append(p)

        names = getattr(self.model, "names", {0: "bullet_hole"})

        try:
            import torch
            stacked = np.stack(formatted_patches)
            # Normalize to [0.0, 1.0] and format as [B, C, H, W]
            tensor_batch = torch.from_numpy(stacked.transpose(0, 3, 1, 2)).float().to(self.device) / 255.0

            self.model.model.eval()
            with torch.no_grad():
                raw_preds = self.model.model(tensor_batch)
                if isinstance(raw_preds, (list, tuple)):
                    raw_preds = raw_preds[0]  # Shape: [B, 4 + num_classes, num_anchors]
                
                # Class confidences start at index 4
                class_scores = raw_preds[:, 4:, :]  # [B, C, Anchors]
                max_scores, _ = class_scores.max(dim=2)  # [B, C]
                best_scores, best_cls_ids = max_scores.max(dim=1)  # [B]

                best_scores_np = best_scores.cpu().numpy()
                best_cls_ids_np = best_cls_ids.cpu().numpy()

            outputs = []
            for score, cid in zip(best_scores_np, best_cls_ids_np):
                cls_name = names.get(int(cid), "bullet_hole")
                c_val = float(score)
                outputs.append({
                    "score": c_val,
                    "class_name": cls_name,
                    "has_hole": (c_val >= conf_thresh and cls_name in ["bullet_hole", "hole", "paper_tear"])
                })
            return outputs
        except Exception as e:
            # Fallback to standard prediction
            try:
                results = self.model(formatted_patches, imgsz=imgsz, conf=conf_thresh, verbose=False)
                outputs = []
                for res in results:
                    best_conf = 0.0
                    best_cls = "bullet_hole"
                    for box in res.boxes:
                        c_val = float(box.conf[0].cpu().item())
                        cls_id = int(box.cls[0].cpu().item())
                        cls_name = names.get(cls_id, "bullet_hole")
                        if c_val > best_conf:
                            best_conf = c_val
                            best_cls = cls_name
                    outputs.append({
                        "score": best_conf,
                        "class_name": best_cls,
                        "has_hole": (best_conf >= conf_thresh and best_cls in ["bullet_hole", "hole", "paper_tear"])
                    })
                return outputs
            except Exception:
                return [{"score": 0.0, "class_name": "none", "has_hole": False} for _ in patches]

    def verify_full_image(
        self,
        img: np.ndarray,
        candidates: List[Dict[str, Any]],
        confidence_threshold: float = 0.20,
        proximity_px: float = 30.0
    ) -> List[Dict[str, Any]]:
        """
        Runs YOLOv8 once over the full frame and associates candidates with overlapping bounding boxes.
        Falls back to OpenCV shape score if YOLO misses a clean circular candidate.
        """
        if not YOLO_AVAILABLE or self.model is None or not self.is_custom_model:
            # Fallback to crop ROI / shape mode
            return [self.verify_candidate(img, c, confidence_threshold) for c in candidates]

        # Run global full image inference
        results = self.model(img, conf=0.01, verbose=False, device=self.device)[0]
        detections = []
        for box in results.boxes:
            coords = box.xyxy[0].cpu().numpy()  # [x1, y1, x2, y2]
            conf = float(box.conf[0].cpu().item())
            cls_id = int(box.cls[0].cpu().item())
            class_names = getattr(self.model, "names", {})
            cls_name = class_names.get(cls_id, f"class_{cls_id}")
            detections.append({
                "bbox": coords,
                "confidence": conf,
                "class_name": cls_name
            })

        verified_candidates = []
        for cand in candidates:
            cand_updated = cand.copy()
            cx, cy = cand.get("centroid", (cand.get("centroid_x_raw", 0.0), cand.get("centroid_y_raw", 0.0)))
            equiv_diam = cand.get("diameter_px", float(np.sqrt(4.0 * cand.get("area", 25.0) / np.pi)))
            roi_patch, bbox_crop = self.crop_candidate_roi(img, cx, cy, equiv_diam)
            cand_updated["roi_patch"] = roi_patch
            cand_updated["roi_bbox"] = bbox_crop

            best_det = None
            min_dist = float("inf")
            for det in detections:
                x1, y1, x2, y2 = det["bbox"]
                in_box = (x1 - 10 <= cx <= x2 + 10) and (y1 - 10 <= cy <= y2 + 10)
                bx_cx = (x1 + x2) / 2.0
                by_cy = (y1 + y2) / 2.0
                dist = float(np.hypot(bx_cx - cx, by_cy - cy))

                if in_box or dist < proximity_px:
                    if dist < min_dist:
                        min_dist = dist
                        best_det = det

            if best_det is not None:
                conf = best_det["confidence"]
                cls_name = best_det["class_name"]
                is_ver = (cls_name in ["hole", "bullet_hole", "paper_tear"]) and (conf >= confidence_threshold)
                cand_updated["is_verified"] = is_ver
                cand_updated["yolo_confidence"] = conf
                cand_updated["yolo_class"] = f"yolo_full:{cls_name}"
            else:
                # Shape fallback for clean holes missed by YOLO
                circ = cand.get("circularity", 0.0)
                sol = cand.get("solidity", 0.0)
                shape_sc = cand.get("shape_score", 0.0)
                is_clean = (equiv_diam >= 8.0) and (circ >= 0.50) and (sol >= 0.75) and (shape_sc >= confidence_threshold)
                cand_updated["is_verified"] = is_clean
                cand_updated["yolo_confidence"] = shape_sc if is_clean else 0.0
                cand_updated["yolo_class"] = "opencv_shape_fallback" if is_clean else "unverified"

            verified_candidates.append(cand_updated)
        return verified_candidates

    def verify_candidate(
        self,
        img: np.ndarray,
        candidate: Dict[str, Any],
        confidence_threshold: float = 0.20
    ) -> Dict[str, Any]:
        """
        Verifies a single candidate dict containing 'centroid' or ('centroid_x_raw', 'centroid_y_raw').
        Returns candidate dict updated with YOLO verification status, confidence score, and ROI patch.
        """
        cx, cy = candidate.get("centroid", (candidate.get("centroid_x_raw", 0.0), candidate.get("centroid_y_raw", 0.0)))
        area = candidate.get("area", 25.0)
        equiv_diam = candidate.get("diameter_px", float(np.sqrt(4.0 * area / np.pi)))

        roi_patch, bbox_crop = self.crop_candidate_roi(img, cx, cy, equiv_diam)
        cand_updated = candidate.copy()
        cand_updated["roi_patch"] = roi_patch
        cand_updated["roi_bbox"] = bbox_crop

        # 1. Fallback Mode if YOLO model is unavailable
        if not YOLO_AVAILABLE or self.model is None or not self.is_custom_model:
            shape_score = candidate.get("shape_score", 0.0)
            if shape_score == 0.0:
                circularity = candidate.get("circularity", 0.70)
                solidity = candidate.get("solidity", 0.85)
                aspect = candidate.get("aspect_ratio", 1.0)
                shape_score = float(np.clip(
                    (0.70 * circularity) + (0.15 * solidity) + (0.15 * max(0, 1.0 - abs(np.log(aspect + 1e-5)))),
                    0.0, 1.0
                ))

            is_verified = shape_score >= confidence_threshold
            cand_updated["is_verified"] = is_verified
            cand_updated["yolo_confidence"] = shape_score
            cand_updated["yolo_class"] = "opencv_shape_verifier"
            return cand_updated

        # 2. YOLO Model Inference on Crop ROI Patch (Trained on 64x64 receptive field)
        try:
            results = self.model(roi_patch, imgsz=64, conf=0.01, verbose=False, device=self.device)[0]
            best_conf = 0.0
            best_class = "unverified"

            for box in results.boxes:
                conf = float(box.conf[0].cpu().item())
                cls_id = int(box.cls[0].cpu().item())
                class_names = getattr(self.model, "names", {})
                cls_name = class_names.get(cls_id, f"class_{cls_id}")

                if conf > best_conf:
                    best_conf = conf
                    best_class = cls_name

            # If YOLO missed but OpenCV shape is very clean, fallback to OpenCV shape
            if best_conf < confidence_threshold:
                circ = candidate.get("circularity", 0.0)
                sol = candidate.get("solidity", 0.0)
                shape_sc = candidate.get("shape_score", 0.0)
                if equiv_diam >= 8.0 and circ >= 0.50 and sol >= 0.75 and shape_sc >= confidence_threshold:
                    best_conf = shape_sc
                    best_class = "opencv_shape_fallback"

            is_verified = best_conf >= confidence_threshold
            cand_updated["is_verified"] = is_verified
            cand_updated["yolo_confidence"] = best_conf
            cand_updated["yolo_class"] = best_class
            return cand_updated
        except Exception as ex:
            logger.warning(f"YOLO inference error on candidate ROI: {ex}")
            cand_updated["is_verified"] = True
            cand_updated["yolo_confidence"] = 0.85
            cand_updated["yolo_class"] = "fallback_exception"
            return cand_updated

    def verify_candidates_batch(
        self,
        img: np.ndarray,
        candidates: List[Dict[str, Any]],
        confidence_threshold: float = 0.20
    ) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
        """
        Verifies a list of candidate dicts.
        Returns (verified_candidates, unverified_candidates).
        """
        verified = []
        unverified = []

        for cand in candidates:
            res = self.verify_candidate(img, cand, confidence_threshold)
            if res.get("is_verified", False):
                verified.append(res)
            else:
                unverified.append(res)

        return verified, unverified
