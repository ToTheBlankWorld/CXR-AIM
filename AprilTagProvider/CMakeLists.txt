cmake_minimum_required(VERSION 3.15)

project(ApriltagTest LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

if(NOT DEFINED OpenCV_DIR)
    if(DEFINED ENV{OpenCV_DIR})
        set(OpenCV_DIR "$ENV{OpenCV_DIR}")
    elseif(EXISTS "C:/tools/opencv/build/x64/vc16/lib")
        set(OpenCV_DIR "C:/tools/opencv/build/x64/vc16/lib")
    endif()
endif()

find_package(OpenCV REQUIRED)

add_executable(
    ApriltagTest
    main.cpp
)

target_include_directories(
    ApriltagTest
    PRIVATE
    ${OpenCV_INCLUDE_DIRS}
    ${CMAKE_SOURCE_DIR}/apriltag
)

add_library(apriltag SHARED IMPORTED GLOBAL)
set_target_properties(apriltag PROPERTIES
    IMPORTED_IMPLIB_RELEASE "${CMAKE_SOURCE_DIR}/apriltag/build/Release/apriltag.lib"
    IMPORTED_LOCATION_RELEASE "${CMAKE_SOURCE_DIR}/apriltag/build/Release/apriltag.dll"
    MAP_IMPORTED_CONFIG_DEBUG RELEASE
    MAP_IMPORTED_CONFIG_RELWITHDEBINFO RELEASE
    MAP_IMPORTED_CONFIG_MINSIZEREL RELEASE
)

target_link_libraries(
    ApriltagTest
    PRIVATE
    ${OpenCV_LIBS}
    apriltag
)

add_custom_command(TARGET ApriltagTest POST_BUILD
    COMMAND ${CMAKE_COMMAND} -E copy_if_different
        "${CMAKE_SOURCE_DIR}/apriltag/build/Release/apriltag.dll"
        $<TARGET_FILE_DIR:ApriltagTest>
)

message(STATUS "OpenCV version: ${OpenCV_VERSION}")
