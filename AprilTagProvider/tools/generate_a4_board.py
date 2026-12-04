#!/usr/bin/env python3
"""Generate a reproducible A4 AprilTag board for shared-origin XR tests.

This script uses the official AprilTag DLL to render tag36h11 images, then
assembles a centered A4 portrait board with true physical dimensions.

Outputs:
  - PNG board image
  - PDF board sheet at exact A4 size
"""

from __future__ import annotations

import argparse
import ctypes
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas


PAGE_W_MM = 210.0
PAGE_H_MM = 297.0

TAG_SIZE_MM = 70.0
TAG_GAP_MM = 20.0
BOARD_SIZE_MM = (TAG_SIZE_MM * 2.0) + TAG_GAP_MM
BOARD_TAG_CENTER_OFFSET_MM = (TAG_SIZE_MM + TAG_GAP_MM) / 2.0

BOARD_TAG_CENTERS_MM = {
    0: (-BOARD_TAG_CENTER_OFFSET_MM, BOARD_TAG_CENTER_OFFSET_MM),
    1: (BOARD_TAG_CENTER_OFFSET_MM, BOARD_TAG_CENTER_OFFSET_MM),
    2: (-BOARD_TAG_CENTER_OFFSET_MM, -BOARD_TAG_CENTER_OFFSET_MM),
    3: (BOARD_TAG_CENTER_OFFSET_MM, -BOARD_TAG_CENTER_OFFSET_MM),
}

TAG_IDS = (0, 1, 2, 3)


class ImageU8(ctypes.Structure):
    _fields_ = [
        ("width", ctypes.c_int32),
        ("height", ctypes.c_int32),
        ("stride", ctypes.c_int32),
        ("buf", ctypes.POINTER(ctypes.c_uint8)),
    ]


def mm_to_px(mm: float, dpi: int) -> int:
    return int(round(mm * dpi / 25.4))


def resolve_repo_root() -> Path:
    return Path(__file__).resolve().parents[1]


def find_apriltag_dll(repo_root: Path) -> Path:
    candidates = [
        repo_root / "apriltag" / "build" / "Release" / "apriltag.dll",
        repo_root / "build" / "Release" / "apriltag.dll",
    ]

    for candidate in candidates:
        if candidate.exists():
            return candidate

    raise FileNotFoundError(
        "Could not find apriltag.dll. Expected one of: "
        + ", ".join(str(path) for path in candidates)
    )


def load_apriltag_library(dll_path: Path):
    lib = ctypes.CDLL(str(dll_path))

    lib.tag36h11_create.restype = ctypes.c_void_p
    lib.tag36h11_create.argtypes = []

    lib.tag36h11_destroy.restype = None
    lib.tag36h11_destroy.argtypes = [ctypes.c_void_p]

    lib.apriltag_to_image.restype = ctypes.POINTER(ImageU8)
    lib.apriltag_to_image.argtypes = [ctypes.c_void_p, ctypes.c_uint32]

    lib.image_u8_destroy.restype = None
    lib.image_u8_destroy.argtypes = [ctypes.POINTER(ImageU8)]

    return lib


def load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    windir = os.environ.get("WINDIR", os.environ.get("SystemRoot", r"C:\Windows"))
    font_candidates = [
        Path(windir) / "Fonts" / "segoeui.ttf",
        Path(windir) / "Fonts" / "arial.ttf",
        Path(windir) / "Fonts" / "calibri.ttf",
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
        Path("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"),
    ]
    for path in font_candidates:
        if path.exists():
            return ImageFont.truetype(str(path), size=size)

    return ImageFont.load_default()


def image_u8_to_pillow(image_ptr: ctypes.POINTER(ImageU8)) -> Image.Image:
    image = image_ptr.contents
    raw = ctypes.string_at(image.buf, image.height * image.stride)

    # Copy row-by-row because the AprilTag image uses a padded stride.
    contiguous = bytearray(image.width * image.height)
    for y in range(image.height):
        src_start = y * image.stride
        src_end = src_start + image.width
        dst_start = y * image.width
        contiguous[dst_start : dst_start + image.width] = raw[src_start:src_end]

    return Image.frombytes("L", (image.width, image.height), bytes(contiguous))


def render_tag(lib, family_ptr, tag_id: int, scale_px: int) -> Image.Image:
    tag_ptr = lib.apriltag_to_image(family_ptr, tag_id)
    try:
        base = image_u8_to_pillow(tag_ptr)
        scaled = base.resize((scale_px, scale_px), Image.Resampling.NEAREST)
        return scaled.convert("RGB")
    finally:
        lib.image_u8_destroy(tag_ptr)


def draw_crosshair(draw: ImageDraw.ImageDraw, center_x: int, center_y: int, dpi: int) -> None:
    arm = mm_to_px(18.0, dpi)
    color = (60, 60, 60)
    draw.line((center_x - arm, center_y, center_x + arm, center_y), fill=color, width=max(1, mm_to_px(0.4, dpi)))
    draw.line((center_x, center_y - arm, center_x, center_y + arm), fill=color, width=max(1, mm_to_px(0.4, dpi)))
    draw.text((center_x + mm_to_px(3.0, dpi), center_y - mm_to_px(7.0, dpi)), "+X", fill=color, font=load_font(mm_to_px(4.0, dpi)))
    draw.text((center_x + mm_to_px(3.0, dpi), center_y + mm_to_px(2.0, dpi)), "0", fill=color, font=load_font(mm_to_px(4.0, dpi)))
    draw.text((center_x - mm_to_px(6.0, dpi), center_y - arm - mm_to_px(8.0, dpi)), "+Y", fill=color, font=load_font(mm_to_px(4.0, dpi)))


def draw_scale_bar(draw: ImageDraw.ImageDraw, dpi: int) -> None:
    bar_length_mm = 100.0
    tick_height_mm = 4.0
    y_mm_from_top = PAGE_H_MM - 18.0
    x0_mm = (PAGE_W_MM - bar_length_mm) / 2.0
    x1_mm = x0_mm + bar_length_mm

    x0 = mm_to_px(x0_mm, dpi)
    x1 = mm_to_px(x1_mm, dpi)
    y = mm_to_px(y_mm_from_top, dpi)
    tick_h = mm_to_px(tick_height_mm, dpi)

    color = (20, 20, 20)
    draw.line((x0, y, x1, y), fill=color, width=max(1, mm_to_px(0.5, dpi)))

    for tick_mm in range(0, 101, 10):
        x = mm_to_px(x0_mm + tick_mm, dpi)
        extra = tick_h if tick_mm % 50 == 0 else tick_h // 2
        draw.line((x, y - extra, x, y + extra), fill=color, width=max(1, mm_to_px(0.35, dpi)))

    font = load_font(mm_to_px(4.0, dpi))
    label_y = y + mm_to_px(6.0, dpi)
    draw.text((x0, label_y), "0", fill=color, font=font)
    draw.text((x0 + mm_to_px(46.0, dpi), label_y), "50 mm", fill=color, font=font)
    draw.text((x1 - mm_to_px(10.0, dpi), label_y), "100", fill=color, font=font)
    draw.text((x0, label_y + mm_to_px(6.0, dpi)), "Scale check: 100 mm", fill=color, font=font)


def board_center_to_page_px(mm_x: float, mm_y: float, dpi: int) -> tuple[int, int]:
    page_center_x_mm = PAGE_W_MM / 2.0
    page_center_y_mm = PAGE_H_MM / 2.0
    page_x_mm = page_center_x_mm + mm_x
    page_y_mm = page_center_y_mm - mm_y
    return mm_to_px(page_x_mm, dpi), mm_to_px(page_y_mm, dpi)


def paste_tag(canvas_img: Image.Image, tag_img: Image.Image, center_mm_x: float, center_mm_y: float, dpi: int) -> None:
    center_x_px, center_y_px = board_center_to_page_px(center_mm_x, center_mm_y, dpi)
    half_tag_px = mm_to_px(TAG_SIZE_MM / 2.0, dpi)
    top_left_x = center_x_px - half_tag_px
    top_left_y = center_y_px - half_tag_px
    canvas_img.paste(tag_img, (top_left_x, top_left_y))


def draw_tag_id(draw: ImageDraw.ImageDraw, tag_id: int, center_mm_x: float, center_mm_y: float, dpi: int) -> None:
    center_x_px, center_y_px = board_center_to_page_px(center_mm_x, center_mm_y, dpi)
    font = load_font(mm_to_px(5.0, dpi))
    label = f"{tag_id}"
    text_bbox = draw.textbbox((0, 0), label, font=font)
    text_w = text_bbox[2] - text_bbox[0]
    text_h = text_bbox[3] - text_bbox[1]
    x = center_x_px - text_w // 2
    y = center_y_px + mm_to_px(TAG_SIZE_MM / 2.0 + 2.0, dpi)
    draw.text((x, y), label, fill=(0, 0, 0), font=font)


def generate_board(output_dir: Path, dpi: int) -> tuple[Path, Path]:
    output_dir.mkdir(parents=True, exist_ok=True)

    repo_root = resolve_repo_root()
    dll_path = find_apriltag_dll(repo_root)
    lib = load_apriltag_library(dll_path)

    family_ptr = lib.tag36h11_create()
    try:
        page_w_px = mm_to_px(PAGE_W_MM, dpi)
        page_h_px = mm_to_px(PAGE_H_MM, dpi)
        tag_px = mm_to_px(TAG_SIZE_MM, dpi)

        page = Image.new("RGB", (page_w_px, page_h_px), "white")
        draw = ImageDraw.Draw(page)

        # Light board boundary for print verification.
        board_left_x_mm = (PAGE_W_MM - BOARD_SIZE_MM) / 2.0
        board_top_y_mm = (PAGE_H_MM - BOARD_SIZE_MM) / 2.0
        board_right_x_mm = board_left_x_mm + BOARD_SIZE_MM
        board_bottom_y_mm = board_top_y_mm + BOARD_SIZE_MM
        draw.rectangle(
            (
                mm_to_px(board_left_x_mm, dpi),
                mm_to_px(board_top_y_mm, dpi),
                mm_to_px(board_right_x_mm, dpi),
                mm_to_px(board_bottom_y_mm, dpi),
            ),
            outline=(180, 180, 180),
            width=max(1, mm_to_px(0.3, dpi)),
        )

        for tag_id in TAG_IDS:
            tag_img = render_tag(lib, family_ptr, tag_id, tag_px)
            center_mm_x, center_mm_y = BOARD_TAG_CENTERS_MM[tag_id]
            paste_tag(page, tag_img, center_mm_x, center_mm_y, dpi)
            draw_tag_id(draw, tag_id, center_mm_x, center_mm_y, dpi)

        center_x_px, center_y_px = board_center_to_page_px(0.0, 0.0, dpi)
        draw_crosshair(draw, center_x_px, center_y_px, dpi)
        draw_scale_bar(draw, dpi)

        title_font = load_font(mm_to_px(6.0, dpi))
        draw.text(
            (mm_to_px(8.0, dpi), mm_to_px(8.0, dpi)),
            "A4 AprilTag board | tag36h11 | 70 mm tags | 20 mm gap",
            fill=(0, 0, 0),
            font=title_font,
        )
        draw.text(
            (mm_to_px(8.0, dpi), mm_to_px(15.0, dpi)),
            "Board origin is centered on the page",
            fill=(0, 0, 0),
            font=load_font(mm_to_px(4.5, dpi)),
        )

        png_path = output_dir / "shared_origin_a4_board.png"
        pdf_path = output_dir / "shared_origin_a4_board.pdf"
        page.save(png_path, dpi=(dpi, dpi))

        pdf = canvas.Canvas(str(pdf_path), pagesize=A4)
        pdf.drawImage(ImageReader(page), 0, 0, width=A4[0], height=A4[1], preserveAspectRatio=True, mask="auto")
        pdf.showPage()
        pdf.save()

        return png_path, pdf_path
    finally:
        lib.tag36h11_destroy(family_ptr)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Generate a reproducible A4 AprilTag board.")
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path(__file__).resolve().parent / "generated",
        help="Directory to place the PNG and PDF outputs.",
    )
    parser.add_argument(
        "--dpi",
        type=int,
        default=300,
        help="Raster resolution used for the PNG output and internal drawing.",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    png_path, pdf_path = generate_board(args.output_dir, args.dpi)
    print(f"PNG: {png_path}")
    print(f"PDF: {pdf_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
