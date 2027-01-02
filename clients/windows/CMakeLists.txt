cmake_minimum_required(VERSION 3.24)
project(win_client LANGUAGES CXX RC)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_MSVC_RUNTIME_LIBRARY MultiThreaded)

include(FetchContent)
FetchContent_Declare(webview2
  URL https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2/1.0.4443.33
  URL_HASH SHA256=a570cb0767db31c525040c4f889aa32cedbd71ff92d5fc2e0e98b85f9530d44b
  DOWNLOAD_NAME webview2.zip)
FetchContent_MakeAvailable(webview2)

file(WRITE "${CMAKE_CURRENT_BINARY_DIR}/app.rc" "1 ICON \"${CMAKE_CURRENT_SOURCE_DIR}/app.ico\"\n")
add_executable(win_client WIN32 win_client.cpp "${CMAKE_CURRENT_BINARY_DIR}/app.rc")
target_compile_options(win_client PRIVATE /W3 /utf-8)
target_include_directories(win_client PRIVATE "${webview2_SOURCE_DIR}/build/native/include")
target_link_libraries(win_client PRIVATE "${webview2_SOURCE_DIR}/build/native/x64/WebView2LoaderStatic.lib")
