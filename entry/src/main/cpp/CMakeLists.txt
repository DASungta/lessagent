cmake_minimum_required(VERSION 3.5.0)
project(t3device LANGUAGES CXX)

add_library(t3device SHARED decoder.cpp)
target_compile_features(t3device PRIVATE cxx_std_17)
target_compile_options(t3device PRIVATE -Wall -Wextra)
target_link_libraries(t3device PUBLIC libace_napi.z.so libnative_media_vdec.so
  libnative_media_core.so libnative_media_codecbase.so libnative_window.so)

set(RATEX_LIB_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../../../libs/${OHOS_ARCH}")
add_library(ratex_ohos SHARED IMPORTED)
set_target_properties(ratex_ohos PROPERTIES
  IMPORTED_LOCATION "${RATEX_LIB_DIR}/libratex_ohos.so"
)

add_library(t3math SHARED t3math.cpp)
target_include_directories(t3math PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/ratex-ohos/include")
target_compile_features(t3math PRIVATE cxx_std_17)
target_compile_options(t3math PRIVATE -Wall -Wextra)
target_link_libraries(t3math PUBLIC ratex_ohos libace_napi.z.so libnative_drawing.so)
