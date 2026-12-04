#include <opencv2/opencv.hpp>

#include <array>
#include <iomanip>
#include <iostream>
#include <sstream>
#include <vector>

extern "C"
{
#include "apriltag.h"
#include "apriltag_pose.h"
#include "tag36h11.h"
}

// UI Button definition
struct UIButton
{
    std::string label;
    cv::Rect rect;
    cv::Scalar bg_color;
    cv::Scalar text_color;
    bool pressed;
};

struct BoardTagTransform
{
    int id;
    cv::Vec3d board_tag_center_m;
};

struct BoardGeometry
{
    std::array<BoardTagTransform, 4> tags;
};

static constexpr double kCalibrationTagSizeMeters = 0.05;
static constexpr double kCalibrationTagCenterOffsetMeters = 0.055;
static constexpr double kBoardAxisLengthMeters = 0.06;

static const BoardGeometry kBoardGeometry = {
    std::array<BoardTagTransform, 4>{
        BoardTagTransform{0, cv::Vec3d(-kCalibrationTagCenterOffsetMeters, kCalibrationTagCenterOffsetMeters, 0.0)},
        BoardTagTransform{1, cv::Vec3d(kCalibrationTagCenterOffsetMeters, kCalibrationTagCenterOffsetMeters, 0.0)},
        BoardTagTransform{2, cv::Vec3d(-kCalibrationTagCenterOffsetMeters, -kCalibrationTagCenterOffsetMeters, 0.0)},
        BoardTagTransform{3, cv::Vec3d(kCalibrationTagCenterOffsetMeters, -kCalibrationTagCenterOffsetMeters, 0.0)},
    }
};

static cv::Scalar color_for_id(int id)
{
    static const std::array<cv::Scalar, 6> colors = {
        cv::Scalar(0, 255, 0),
        cv::Scalar(0, 165, 255),
        cv::Scalar(255, 0, 0),
        cv::Scalar(255, 255, 0),
        cv::Scalar(255, 0, 255),
        cv::Scalar(0, 255, 255),
    };

    return colors[static_cast<size_t>(id) % colors.size()];
}

static cv::Matx33d matd_to_matx33d(const matd_t* m)
{
    return cv::Matx33d(
        MATD_EL(m, 0, 0), MATD_EL(m, 0, 1), MATD_EL(m, 0, 2),
        MATD_EL(m, 1, 0), MATD_EL(m, 1, 1), MATD_EL(m, 1, 2),
        MATD_EL(m, 2, 0), MATD_EL(m, 2, 1), MATD_EL(m, 2, 2));
}

static cv::Vec3d matd_to_vec3d(const matd_t* m)
{
    return cv::Vec3d(
        MATD_EL(m, 0, 0),
        MATD_EL(m, 1, 0),
        MATD_EL(m, 2, 0));
}

struct BoardPoseEstimate
{
    cv::Matx33d rotation_cam = cv::Matx33d::eye();
    cv::Vec3d translation_cam = cv::Vec3d(0.0, 0.0, 0.0);
    int contributing_tags = 0;
};

static cv::Matx33d average_rotation_matrices(const std::vector<cv::Matx33d>& rotations)
{
    cv::Mat sum = cv::Mat::zeros(3, 3, CV_64F);

    for (const auto& rotation : rotations)
    {
        for (int r = 0; r < 3; ++r)
        {
            for (int c = 0; c < 3; ++c)
            {
                sum.at<double>(r, c) += rotation(r, c);
            }
        }
    }

    cv::SVD svd(sum, cv::SVD::FULL_UV);
    cv::Mat fused = svd.u * svd.vt;

    if (cv::determinant(fused) < 0.0)
    {
        cv::Mat u = svd.u.clone();
        u.col(2) *= -1.0;
        fused = u * svd.vt;
    }

    return cv::Matx33d(
        fused.at<double>(0, 0), fused.at<double>(0, 1), fused.at<double>(0, 2),
        fused.at<double>(1, 0), fused.at<double>(1, 1), fused.at<double>(1, 2),
        fused.at<double>(2, 0), fused.at<double>(2, 1), fused.at<double>(2, 2));
}

static bool get_board_tag_center(int id, cv::Vec3d& out_center)
{
    for (const auto& entry : kBoardGeometry.tags)
    {
        if (entry.id == id)
        {
            out_center = entry.board_tag_center_m;
            return true;
        }
    }

    return false;
}

static cv::Vec3d compute_board_translation_from_tag(
    const cv::Matx33d& tag_rotation_cam,
    const cv::Vec3d& tag_translation_cam,
    const cv::Vec3d& board_tag_center_m)
{
    const cv::Vec3d rotated_offset = tag_rotation_cam * board_tag_center_m;
    return tag_translation_cam - rotated_offset;
}

static bool estimate_board_pose_from_points(
    const std::vector<cv::Vec3d>& board_points,
    const std::vector<cv::Vec3d>& camera_points,
    const std::vector<cv::Matx33d>& tag_rotations_cam,
    BoardPoseEstimate& out_pose)
{
    if (board_points.empty() || board_points.size() != camera_points.size())
    {
        return false;
    }

    out_pose.contributing_tags = static_cast<int>(board_points.size());

    if (board_points.size() == 1)
    {
        out_pose.rotation_cam = tag_rotations_cam.front();
        out_pose.translation_cam = camera_points.front() - (out_pose.rotation_cam * board_points.front());
        return true;
    }

    if (board_points.size() == 2)
    {
        std::vector<cv::Vec3d> board_estimates;

        for (size_t i = 0; i < 2; ++i)
        {
            cv::Vec3d board_translation =
                camera_points[i]
                - (tag_rotations_cam[i] * board_points[i]);

            board_estimates.push_back(board_translation);
        }

        out_pose.translation_cam =
            (board_estimates[0] + board_estimates[1]) * 0.5;

        out_pose.rotation_cam =
            tag_rotations_cam[0];

        return true;
    }

    cv::Vec3d board_centroid(0.0, 0.0, 0.0);
    cv::Vec3d camera_centroid(0.0, 0.0, 0.0);
    for (size_t i = 0; i < board_points.size(); ++i)
    {
        board_centroid += board_points[i];
        camera_centroid += camera_points[i];
    }
    board_centroid *= 1.0 / static_cast<double>(board_points.size());
    camera_centroid *= 1.0 / static_cast<double>(camera_points.size());

    cv::Mat h = cv::Mat::zeros(3, 3, CV_64F);
    for (size_t i = 0; i < board_points.size(); ++i)
    {
        const cv::Vec3d p = board_points[i] - board_centroid;
        const cv::Vec3d q = camera_points[i] - camera_centroid;

        for (int r = 0; r < 3; ++r)
        {
            for (int c = 0; c < 3; ++c)
            {
                h.at<double>(r, c) += p[r] * q[c];
            }
        }
    }

    cv::SVD svd(h, cv::SVD::FULL_UV);
    cv::Mat v = svd.vt.t();
    cv::Mat u = svd.u;
    cv::Mat r = v * u.t();

    if (cv::determinant(r) < 0.0)
    {
        v.col(2) *= -1.0;
        r = v * u.t();
    }

    out_pose.rotation_cam = cv::Matx33d(
        r.at<double>(0, 0), r.at<double>(0, 1), r.at<double>(0, 2),
        r.at<double>(1, 0), r.at<double>(1, 1), r.at<double>(1, 2),
        r.at<double>(2, 0), r.at<double>(2, 1), r.at<double>(2, 2));
    out_pose.translation_cam = camera_centroid - (out_pose.rotation_cam * board_centroid);
    return true;
}

static void draw_tag_overlay(
    cv::Mat& frame,
    const apriltag_detection_t* det,
    const cv::Vec3d& tag_translation_cam,
    double tag_size_m,
    double pose_error)
{
    const cv::Scalar color = color_for_id(det->id);

    std::array<cv::Point, 4> corners;
    for (int i = 0; i < 4; ++i)
    {
        corners[i] = cv::Point(
            cvRound(det->p[i][0]),
            cvRound(det->p[i][1]));
    }

    for (int i = 0; i < 4; ++i)
    {
        cv::line(frame, corners[i], corners[(i + 1) % 4], color, 2, cv::LINE_AA);
    }

    const cv::Point center(
        cvRound(det->c[0]),
        cvRound(det->c[1]));
    cv::circle(frame, center, 4, color, cv::FILLED, cv::LINE_AA);

    const double distance_m = cv::norm(tag_translation_cam);
    std::ostringstream label;
    label << "ID " << det->id
          << "  d=" << std::fixed << std::setprecision(3) << distance_m << "m"
          << "  err=" << std::setprecision(4) << pose_error;
    cv::putText(frame, label.str(), center + cv::Point(10, -10),
        cv::FONT_HERSHEY_SIMPLEX, 0.5, color, 1, cv::LINE_AA);

    std::ostringstream translation;
    translation << "T=[" << std::fixed << std::setprecision(3)
                << tag_translation_cam[0] << ", "
                << tag_translation_cam[1] << ", "
                << tag_translation_cam[2] << "]";
    cv::putText(frame, translation.str(), center + cv::Point(10, 10),
        cv::FONT_HERSHEY_SIMPLEX, 0.45, color, 1, cv::LINE_AA);
}

static void draw_board_overlay(
    cv::Mat& frame,
    const cv::Matx33d& board_rotation_cam,
    const cv::Vec3d& board_translation_cam,
    double fx,
    double fy,
    double cx,
    double cy)
{
    cv::Mat rvec;
    cv::Rodrigues(cv::Mat(board_rotation_cam), rvec);

    cv::Mat tvec = (cv::Mat_<double>(3, 1) <<
        board_translation_cam[0],
        board_translation_cam[1],
        board_translation_cam[2]);

    cv::Mat camera_matrix = (cv::Mat_<double>(3, 3) <<
        fx, 0.0, cx,
        0.0, fy, cy,
        0.0, 0.0, 1.0);
    cv::Mat dist_coeffs = cv::Mat::zeros(4, 1, CV_64F);

    std::vector<cv::Point3d> axis_points = {
        {0.0, 0.0, 0.0},
        {kBoardAxisLengthMeters, 0.0, 0.0},
        {0.0, kBoardAxisLengthMeters, 0.0},
        {0.0, 0.0, kBoardAxisLengthMeters},
    };

    std::vector<cv::Point2d> projected;
    cv::projectPoints(axis_points, rvec, tvec, camera_matrix, dist_coeffs, projected);

    if (projected.size() == 4)
    {
        const cv::Point origin(cvRound(projected[0].x), cvRound(projected[0].y));
        const cv::Point x_end(cvRound(projected[1].x), cvRound(projected[1].y));
        const cv::Point y_end(cvRound(projected[2].x), cvRound(projected[2].y));
        const cv::Point z_end(cvRound(projected[3].x), cvRound(projected[3].y));

        cv::circle(frame, origin, 6, cv::Scalar(255, 255, 255), cv::FILLED, cv::LINE_AA);
        cv::line(frame, origin, x_end, cv::Scalar(0, 0, 255), 3, cv::LINE_AA);
        cv::line(frame, origin, y_end, cv::Scalar(0, 255, 0), 3, cv::LINE_AA);
        cv::line(frame, origin, z_end, cv::Scalar(255, 0, 0), 3, cv::LINE_AA);

        cv::putText(frame, "X", x_end + cv::Point(5, -5), cv::FONT_HERSHEY_SIMPLEX, 0.6, cv::Scalar(0, 0, 255), 2, cv::LINE_AA);
        cv::putText(frame, "Y", y_end + cv::Point(5, -5), cv::FONT_HERSHEY_SIMPLEX, 0.6, cv::Scalar(0, 255, 0), 2, cv::LINE_AA);
        cv::putText(frame, "Z", z_end + cv::Point(5, -5), cv::FONT_HERSHEY_SIMPLEX, 0.6, cv::Scalar(255, 0, 0), 2, cv::LINE_AA);
    }

    const double distance_m = cv::norm(board_translation_cam);
    std::ostringstream label;
    label << "Board T=[" << std::fixed << std::setprecision(3)
          << board_translation_cam[0] << ", "
          << board_translation_cam[1] << ", "
          << board_translation_cam[2] << "]"
          << "  d=" << std::setprecision(3) << distance_m << "m";
    cv::putText(frame, label.str(), cv::Point(20, 60),
        cv::FONT_HERSHEY_SIMPLEX, 0.65, cv::Scalar(255, 255, 255), 2, cv::LINE_AA);

    cv::Vec3d board_rvec(
        rvec.at<double>(0, 0),
        rvec.at<double>(1, 0),
        rvec.at<double>(2, 0));
    std::ostringstream orient;
    orient << "Board rvec=[" << std::fixed << std::setprecision(3)
           << board_rvec[0] << ", "
           << board_rvec[1] << ", "
           << board_rvec[2] << "]";
    cv::putText(frame, orient.str(), cv::Point(20, 85),
        cv::FONT_HERSHEY_SIMPLEX, 0.6, cv::Scalar(255, 255, 255), 2, cv::LINE_AA);
}

static std::vector<int> list_working_cameras(int max_cameras = 10)
{
    std::vector<int> working_indices;
    for (int i = 0; i < max_cameras; ++i)
    {
        cv::VideoCapture cap(i);
        if (cap.isOpened())
        {
            working_indices.push_back(i);
            cap.release();
        }
    }
    return working_indices;
}

static int select_camera(const std::vector<int>& working_indices)
{
    if (working_indices.empty())
    {
        std::cerr << "No working cameras found." << std::endl;
        return -1;
    }

    std::cout << "Available cameras:" << std::endl;
    for (int idx : working_indices)
    {
        std::cout << "  [" << idx << "] Camera " << idx << std::endl;
    }

    std::cout << "Enter the index of the camera to use: ";
    int selection = -1;
    std::cin >> selection;

    return selection;
}

// UI Button helper functions
static void draw_button(cv::Mat& frame, const UIButton& btn)
{
    cv::rectangle(frame, btn.rect, btn.bg_color, cv::FILLED);
    cv::rectangle(frame, btn.rect, cv::Scalar(0, 0, 0), 2);

    int baseline = 0;
    double font_scale = 0.5;
    int thickness = 1;
    cv::Size text_size = cv::getTextSize(btn.label, cv::FONT_HERSHEY_SIMPLEX, font_scale, thickness, &baseline);

    cv::Point text_pos(
        btn.rect.x + (btn.rect.width - text_size.width) / 2,
        btn.rect.y + (btn.rect.height + text_size.height) / 2
    );

    cv::putText(frame, btn.label, text_pos, cv::FONT_HERSHEY_SIMPLEX, font_scale, btn.text_color, thickness, cv::LINE_AA);
}

static bool is_point_in_rect(const cv::Point& pt, const cv::Rect& rect)
{
    return rect.x <= pt.x && pt.x <= rect.x + rect.width &&
           rect.y <= pt.y && pt.y <= rect.y + rect.height;
}

static void apply_zoom(const cv::Mat& src, cv::Mat& dst, float zoom_level)
{
    if (zoom_level <= 1.0f)
    {
        src.copyTo(dst);
        return;
    }

    const int crop_width = static_cast<int>(src.cols / zoom_level);
    const int crop_height = static_cast<int>(src.rows / zoom_level);
    const int crop_x = (src.cols - crop_width) / 2;
    const int crop_y = (src.rows - crop_height) / 2;

    const cv::Rect roi(crop_x, crop_y, crop_width, crop_height);

    // Copy the crop before resizing so source and destination never alias.
    const cv::Mat cropped = src(roi).clone();
    cv::resize(cropped, dst, src.size(), 0, 0, cv::INTER_CUBIC);
}

// Global state for mouse callback
struct MouseCallbackState
{
    cv::Point pos;
    bool clicked = false;
} g_mouse_state;

void mouse_callback(int event, int x, int y, int flags, void* userdata)
{
    (void)flags;
    (void)userdata;
    g_mouse_state.pos.x = x;
    g_mouse_state.pos.y = y;
    if (event == cv::EVENT_LBUTTONDOWN)
    {
        g_mouse_state.clicked = true;
    }
}

int main()
{
    std::vector<int> available_cameras = list_working_cameras();
    int selected_camera = select_camera(available_cameras);

    if (selected_camera < 0)
    {
        std::cerr << "Failed to select a camera. Exiting..." << std::endl;
        return -1;
    }

    cv::VideoCapture cap(selected_camera);
    if (!cap.isOpened())
    {
        std::cerr << "Failed to open selected camera (index " << selected_camera << ")" << std::endl;
        return -1;
    }

    apriltag_family_t* tf = tag36h11_create();
    apriltag_detector_t* td = apriltag_detector_create();
    apriltag_detector_add_family(td, tf);

    td->quad_decimate = 2.0;
    td->quad_sigma = 0.0;
    td->nthreads = 4;
    td->refine_edges = true;

    // AprilTag pose estimation expects the black-square size.
    constexpr double kTagSizeMeters = kCalibrationTagSizeMeters;
    constexpr double kFx = 600.0;
    constexpr double kFy = 600.0;

    float zoom_level = 1.0f;
    constexpr float kZoomStep = 0.1f;
    constexpr float kMinZoom = 1.0f;
    constexpr float kMaxZoom = 5.0f;

    // Main window name
    const std::string kWindowName = "AprilTag Visualizer";

    // UI buttons setup
    std::vector<UIButton> buttons = {
        {"+", cv::Rect(10, 10, 40, 30), cv::Scalar(200, 200, 200), cv::Scalar(0, 0, 0), false},
        {"-", cv::Rect(10, 45, 40, 30), cv::Scalar(200, 200, 200), cv::Scalar(0, 0, 0), false},
    };

    // Setup window and mouse callback
    cv::namedWindow(kWindowName);
    cv::setMouseCallback(kWindowName, mouse_callback, nullptr);

    while (true)
    {
        cv::Mat capture_frame;
        if (!cap.read(capture_frame) || capture_frame.empty())
        {
            break;
        }

        // Build a separate zoomed frame so detection and rendering both run on the
        // higher-pixel-density view instead of the original camera buffer.
        cv::Mat zoomed_frame;
        apply_zoom(capture_frame, zoomed_frame, zoom_level);

        cv::Mat gray;
        cv::cvtColor(zoomed_frame, gray, cv::COLOR_BGR2GRAY);
        if (!gray.isContinuous())
        {
            gray = gray.clone();
        }

        image_u8_t img{
            gray.cols,
            gray.rows,
            static_cast<int32_t>(gray.step),
            gray.data
        };

        zarray_t* detections = apriltag_detector_detect(td, &img);

        std::vector<cv::Vec3d> board_translations_cam;
        std::vector<cv::Vec3d> board_points;
        std::vector<cv::Vec3d> camera_points;
        std::vector<cv::Matx33d> tag_rotations_cam;
        std::vector<int> contributing_tag_ids;

        for (int i = 0; i < zarray_size(detections); ++i)
        {
            apriltag_detection_t* det = nullptr;
            zarray_get(detections, i, &det);

            apriltag_detection_info_t info{};
            info.det = det;
            info.tagsize = kTagSizeMeters;
            info.fx = kFx;
            info.fy = kFy;
            info.cx = gray.cols / 2.0;
            info.cy = gray.rows / 2.0;

            apriltag_pose_t pose{};
            const double pose_error = estimate_tag_pose(&info, &pose);

            const cv::Matx33d tag_rotation_cam = matd_to_matx33d(pose.R);
            const cv::Vec3d tag_translation_cam = matd_to_vec3d(pose.t);

            cv::Vec3d board_tag_center_m;
            if (get_board_tag_center(det->id, board_tag_center_m))
            {
                const cv::Vec3d board_translation_cam = compute_board_translation_from_tag(
                    tag_rotation_cam,
                    tag_translation_cam,
                    board_tag_center_m);

                board_translations_cam.push_back(board_translation_cam);
                board_points.push_back(board_tag_center_m);
                camera_points.push_back(tag_translation_cam);
                tag_rotations_cam.push_back(tag_rotation_cam);
                contributing_tag_ids.push_back(det->id);

                std::cout << "  Board T from tag " << det->id << " = ["
                          << std::fixed << std::setprecision(4)
                          << board_translation_cam[0] << ", "
                          << board_translation_cam[1] << ", "
                          << board_translation_cam[2] << "]"
                          << std::endl;
            }

            std::cout << "Tag ID: " << det->id
                      << "  Pose T=[" << std::fixed << std::setprecision(4)
                      << tag_translation_cam[0] << ", "
                      << tag_translation_cam[1] << ", "
                      << tag_translation_cam[2] << "]"
                      << "  Error: " << std::setprecision(6) << pose_error
                      << std::endl;

            draw_tag_overlay(
                zoomed_frame,
                det,
                tag_translation_cam,
                kTagSizeMeters,
                pose_error);

            matd_destroy(pose.R);
            matd_destroy(pose.t);
        }

        if (!board_translations_cam.empty())
        {
            BoardPoseEstimate fused_board_pose;
            if (!estimate_board_pose_from_points(
                    board_points,
                    camera_points,
                    tag_rotations_cam,
                    fused_board_pose))
            {
                apriltag_detections_destroy(detections);
                continue;
            }
            fused_board_pose.contributing_tags = static_cast<int>(contributing_tag_ids.size());

            std::cout << "Board Pose: ["
                      << std::fixed << std::setprecision(4)
                      << fused_board_pose.translation_cam[0] << ", "
                      << fused_board_pose.translation_cam[1] << ", "
                      << fused_board_pose.translation_cam[2] << "]"
                      << "  Contributing Tags: " << fused_board_pose.contributing_tags
                      << std::endl;

            draw_board_overlay(
                zoomed_frame,
                fused_board_pose.rotation_cam,
                fused_board_pose.translation_cam,
                kFx,
                kFy,
                gray.cols / 2.0,
                gray.rows / 2.0);
        }

        apriltag_detections_destroy(detections);

        // Draw UI buttons on the frame
        for (auto& btn : buttons)
        {
            draw_button(zoomed_frame, btn);
        }

        // Draw zoom level indicator
        std::ostringstream zoom_text;
        zoom_text << "Zoom: " << std::fixed << std::setprecision(1) << zoom_level << "x";
        cv::putText(zoomed_frame, zoom_text.str(), cv::Point(10, 90), cv::FONT_HERSHEY_SIMPLEX, 0.5, cv::Scalar(255, 255, 255), 1, cv::LINE_AA);

        // Draw exit hint
        cv::putText(zoomed_frame, "ESC to exit", cv::Point(zoomed_frame.cols - 120, 30), cv::FONT_HERSHEY_SIMPLEX, 0.5, cv::Scalar(255, 255, 255), 1, cv::LINE_AA);

        cv::imshow(kWindowName, zoomed_frame);

        // Handle button clicks
        if (g_mouse_state.clicked)
        {
            g_mouse_state.clicked = false; // Reset click

            for (auto& btn : buttons)
            {
                if (is_point_in_rect(g_mouse_state.pos, btn.rect))
                {
                    if (btn.label == "+")
                    {
                        zoom_level += kZoomStep;
                        if (zoom_level > kMaxZoom) zoom_level = kMaxZoom;
                    }
                    else if (btn.label == "-")
                    {
                        zoom_level -= kZoomStep;
                        if (zoom_level < kMinZoom) zoom_level = kMinZoom;
                    }
                }
            }
        }

        int key = cv::waitKey(1);
        if (key == 27)
        {
            break;
        }
    }

    apriltag_detector_destroy(td);
    tag36h11_destroy(tf);

    return 0;
}
