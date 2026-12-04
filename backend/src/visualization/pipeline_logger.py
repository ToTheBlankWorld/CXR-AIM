import os
import csv
import time
import queue
import threading
import logging
from typing import Dict, Any

logger = logging.getLogger("app.pipeline_logger")

_log_queue: queue.Queue = queue.Queue()
_writer_thread: threading.Thread = None
_csv_path: str = None
_stop_event = threading.Event()

def _get_csv_path() -> str:
    base = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "..", "data"))
    os.makedirs(base, exist_ok=True)
    return os.path.join(base, "pipeline_timing.csv")

_fieldnames = [
    "timestamp", "session_id",
    "total_ms",
    "lane_resolve_ms", "capture_ms", "frame_save_ms", "db_image_ms",
    "prep_ms",
    "detection_total_ms",
    "cv_load_ms", "cv_align_ms", "cv_preproc_ms", "cv_edges_ms",
    "cv_diffA_ms", "cv_ssim_ms", "cv_combine_ms", "cv_excl_ms",
    "cv_paper_ms", "cv_morph_ms", "cv_contour_ms", "cv_scoring_ms",
    "cv_dedup_ms", "cv_ai_ms", "cv_debug_ms",
    "scoring_db_ms", "debug_ms", "response_ms",
    "n_holes", "n_contours", "n_ai_calls", "align_accepted"
]

def _writer_loop():
    global _csv_path
    _csv_path = _get_csv_path()
    file_exists = os.path.exists(_csv_path)
    f = open(_csv_path, "a", newline="", encoding="utf-8")
    try:
        writer = csv.DictWriter(f, fieldnames=_fieldnames)
        if not file_exists or os.path.getsize(_csv_path) == 0:
            writer.writeheader()
            f.flush()

        while not _stop_event.is_set():
            try:
                row = _log_queue.get(timeout=1.0)
                if row is None:
                    break
                writer.writerow(row)
                f.flush()
            except queue.Empty:
                continue
            except Exception as e:
                logger.error(f"Pipeline logger write error: {e}")
    finally:
        try:
            f.close()
        except Exception:
            pass

def start():
    global _writer_thread
    if _writer_thread is not None and _writer_thread.is_alive():
        return
    _stop_event.clear()
    _writer_thread = threading.Thread(target=_writer_loop, daemon=True, name="pipeline-logger")
    _writer_thread.start()
    logger.info("Async pipeline timing logger started -> %s", _get_csv_path())

def stop():
    _stop_event.set()
    if _writer_thread is not None:
        _writer_thread.join(timeout=3)

def log_timing(data: Dict[str, Any]):
    row = {"timestamp": time.strftime("%Y-%m-%d %H:%M:%S")}
    row.update(data)
    _log_queue.put(row)
