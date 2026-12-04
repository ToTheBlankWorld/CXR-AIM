"""
Low-Level GStreamer Pipeline Lifecycle Controller.
"""

from __future__ import annotations
import threading
import logging
from typing import Callable, Optional, Dict, Any

from modules.camera.gstreamer_runtime import initialize_gstreamer
Gst, _ = initialize_gstreamer()

from modules.camera.appsink_handler import AppSinkHandler
from modules.camera.decoder import IngestedFrame

logger = logging.getLogger("gst_capture")


class GstCapture:
    """
    Controls initialization, execution, and teardown of a GStreamer pipeline,
    actively monitoring the GStreamer bus for asynchronous errors and state changes.
    """

    def __init__(
        self,
        pipeline_description: str,
        source_name: str,
        frame_callback: Callable[[IngestedFrame], None],
    ) -> None:
        self.pipeline_description = pipeline_description
        self.source_name = source_name

        self._pipeline: Optional[Gst.Pipeline] = None
        self._appsink_handler = AppSinkHandler(
            source_name=source_name,
            frame_callback=frame_callback,
        )

        self._running = False
        self._last_error: Optional[str] = None
        self._last_warning: Optional[str] = None
        self._eos_received = False
        self._bus_thread: Optional[threading.Thread] = None
        self._stop_bus_event = threading.Event()
        self._error_event = threading.Event()
        self._lock = threading.Lock()

    @property
    def is_running(self) -> bool:
        with self._lock:
            return self._running

    def get_last_error(self) -> Optional[str]:
        """Returns the most recent error message from the GStreamer bus, if any."""
        with self._lock:
            return self._last_error

    def get_last_warning(self) -> Optional[str]:
        """Returns the most recent warning message from the GStreamer bus, if any."""
        with self._lock:
            return self._last_warning

    def has_error(self) -> bool:
        """Returns True if an unrecoverable error occurred on the pipeline bus."""
        with self._lock:
            return self._last_error is not None

    def is_eos(self) -> bool:
        """Returns True if the pipeline received an End-of-Stream signal."""
        with self._lock:
            return self._eos_received

    def _bus_monitor_loop(self) -> None:
        """
        Dedicated background worker continuously polling the GStreamer bus.
        Captures asynchronous network connection drops, 401 Unauthorized errors,
        missing plugins, format negotiation errors, and EOS events.
        """
        if self._pipeline is None:
            return

        try:
            bus = self._pipeline.get_bus()
        except Exception as e:
            logger.error(f"Failed to obtain GstBus for pipeline '{self.source_name}': {e}")
            return

        if bus is None:
            return

        msg_mask = (
            Gst.MessageType.ERROR |
            Gst.MessageType.WARNING |
            Gst.MessageType.EOS
        )

        while not self._stop_bus_event.is_set():
            try:
                # 100ms timeout per iteration allows responsive thread termination
                msg = bus.timed_pop_filtered(100 * Gst.MSECOND, msg_mask)
            except Exception as e:
                logger.debug(f"Exception during bus timed_pop_filtered: {e}")
                break

            if msg is None:
                continue

            if msg.type == Gst.MessageType.ERROR:
                try:
                    gerror, debug = msg.parse_error()
                    src_name = msg.src.get_name() if msg.src else "pipeline"
                    err_msg = f"[{src_name}] {gerror.message}"
                    if debug:
                        err_msg += f" (Details: {debug})"
                except Exception as e:
                    err_msg = f"Unknown GStreamer bus error: {e}"

                with self._lock:
                    self._last_error = err_msg
                    self._running = False
                self._error_event.set()
                logger.error(f"GStreamer Pipeline Error ({self.source_name}): {err_msg}")
                break

            elif msg.type == Gst.MessageType.WARNING:
                try:
                    gerror, debug = msg.parse_warning()
                    src_name = msg.src.get_name() if msg.src else "pipeline"
                    warn_msg = f"[{src_name}] {gerror.message}"
                    if debug:
                        warn_msg += f" (Details: {debug})"
                except Exception as e:
                    warn_text = f"Unknown GStreamer bus warning: {e}"
                    warn_msg = warn_text

                with self._lock:
                    self._last_warning = warn_msg
                logger.warning(f"GStreamer Pipeline Warning ({self.source_name}): {warn_msg}")

            elif msg.type == Gst.MessageType.EOS:
                with self._lock:
                    self._eos_received = True
                logger.info(f"GStreamer Pipeline ({self.source_name}) reached End-of-Stream (EOS).")
                break

    def start(self) -> None:
        """Parses and starts the GStreamer pipeline, launching the bus listener thread."""
        with self._lock:
            if self._running:
                return

            self._last_error = None
            self._last_warning = None
            self._eos_received = False
            self._stop_bus_event.clear()
            self._error_event.clear()

            try:
                self._pipeline = Gst.parse_launch(self.pipeline_description)
            except Exception as e:
                err_msg = f"Failed to parse GStreamer pipeline launch string: {e}\nPipeline: {self.pipeline_description}"
                self._last_error = err_msg
                raise RuntimeError(err_msg)

            appsink = self._pipeline.get_by_name("video_sink")
            if appsink is None:
                self._pipeline.set_state(Gst.State.NULL)
                self._pipeline = None
                err_msg = "GStreamer pipeline missing required appsink named 'video_sink'"
                self._last_error = err_msg
                raise RuntimeError(err_msg)

            appsink.connect("new-sample", self._appsink_handler.on_new_sample)

            result = self._pipeline.set_state(Gst.State.PLAYING)
            if result == Gst.StateChangeReturn.FAILURE:
                self._pipeline.set_state(Gst.State.NULL)
                self._pipeline = None
                err_msg = f"Failed to set GStreamer pipeline to PLAYING state.\nPipeline: {self.pipeline_description}"
                self._last_error = err_msg
                raise RuntimeError(err_msg)

            self._running = True

            # Start bus monitoring thread
            self._bus_thread = threading.Thread(
                target=self._bus_monitor_loop,
                name=f"GstBusMonitor-{self.source_name}",
                daemon=True
            )
            self._bus_thread.start()

    def stop(self) -> None:
        """Stops the pipeline, shuts down the bus listener, and releases all resources."""
        self._stop_bus_event.set()
        self._error_event.set()

        pipeline = None
        with self._lock:
            self._running = False
            pipeline = self._pipeline
            self._pipeline = None

        if pipeline is not None:
            try:
                pipeline.set_state(Gst.State.NULL)
            except Exception as e:
                logger.warning(f"Error setting pipeline to NULL state: {e}")

        if self._bus_thread and self._bus_thread.is_alive():
            self._bus_thread.join(timeout=0.5)
        self._bus_thread = None

    def get_stats(self) -> Dict[str, Any]:
        """Returns live statistics from the appsink handler and bus state."""
        stats = self._appsink_handler.get_stats()
        with self._lock:
            stats["has_error"] = (self._last_error is not None)
            stats["last_error"] = self._last_error
            stats["last_warning"] = self._last_warning
            stats["eos"] = self._eos_received
        return stats
