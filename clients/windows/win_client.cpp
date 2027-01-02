// Windows shell for the web client: see openspec/changes/add-windows-client. It writes no log.
#define UNICODE
#define _UNICODE
#define NOMINMAX
#include <windows.h>
#include <windowsx.h>
#include <commctrl.h>
#include <mmsystem.h>
#include <shellapi.h>
#include <shlobj.h>
#include <urlmon.h>
#include <wrl.h>
#include <WebView2.h>

#include <algorithm>
#include <cstdint>
#include <cstring>
#include <map>
#include <string>
#include <vector>

#pragma comment(lib, "comctl32.lib")
#pragma comment(lib, "normaliz.lib")
#pragma comment(lib, "urlmon.lib")
#pragma comment(lib, "version.lib")
#pragma comment(lib, "winmm.lib")
#pragma comment(linker, "/manifestdependency:\"type='win32' name='Microsoft.Windows.Common-Controls' version='6.0.0.0' "\
    "processorArchitecture='*' publicKeyToken='6595b64144ccf1df' language='*'\"")

using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;
using std::wstring;

static const wchar_t* APP = L"Private Messenger";
static const wchar_t* CLASS_NAME = L"PrivateMessengerShell";
enum { CMD_SETTINGS = 0x1000, CMD_OPEN = 0x1010, CMD_EXIT = 0x1020 };
enum { WM_TRAY = WM_APP + 1, WM_FATAL };
enum { TIMER_REPEAT = 1, TIMER_RETRY };
enum { ID_SERVER = 100, ID_CERTS, ID_NOTIFY, ID_DESKTOP, ID_VOLUME, ID_REPEAT, ID_TRAY, ID_RETRY };

struct Settings {
    wstring server;
    bool badCerts = true, notify = true, desktop = true, tray = false, retry = true;
    int volume = 100, repeat = 0;
};
struct View {
    ComPtr<ICoreWebView2Controller> controller;
    ComPtr<ICoreWebView2> web;
};

static HINSTANCE g_inst;
static HWND g_main;
static Settings g_set;
static wstring g_ini;
static ComPtr<ICoreWebView2Environment> g_env;
static std::map<HWND, View> g_views;  // main and meeting windows; callbacks look the window up, so none outlives it
static bool g_unread, g_failed, g_trayShown, g_dialogOpen, g_notifying;
static wstring g_sender;  // the latest name, in memory only
static UINT g_taskbarCreated, g_buttonCreated;
static ComPtr<ITaskbarList3> g_taskbar;
static HICON g_trayIcon, g_dotIcon;
static UINT64 g_navId;

/* ---------- pure parts, covered by --selftest ---------- */

// scheme://host[:port] of an http(s) address without user info, or "".
static wstring OriginOf(const wstring& url) {
    ComPtr<IUri> uri;
    if (FAILED(CreateUri(url.c_str(), Uri_CREATE_CANONICALIZE, 0, &uri))) return L"";
    auto text = [&](Uri_PROPERTY p) {
        BSTR b = nullptr;
        wstring s;
        if (uri->GetPropertyBSTR(p, &b, 0) == S_OK && b) s = b;
        SysFreeString(b);
        return s;
    };
    wstring scheme = text(Uri_PROPERTY_SCHEME_NAME), host = text(Uri_PROPERTY_HOST);
    if ((scheme != L"http" && scheme != L"https") || host.empty() || !text(Uri_PROPERTY_USER_INFO).empty()) return L"";
    wchar_t ascii[256];
    int n = IdnToAscii(0, host.c_str(), (int)host.size(), ascii, 256);
    if (n > 0) host.assign(ascii, n);
    CharLowerBuffW(&host[0], (DWORD)host.size());
    if (host.find(L':') != wstring::npos && host[0] != L'[') host = L"[" + host + L"]";
    DWORD port = 0;
    uri->GetPort(&port);
    wstring origin = scheme + L"://" + host;
    if (port && port != (scheme == L"http" ? 80u : 443u)) origin += L":" + std::to_wstring(port);
    return origin;
}

// What the user typed, as the origin to load. An address without a scheme is https.
static wstring NormalizeAddress(wstring s) {
    size_t a = s.find_first_not_of(L" \t\r\n"), b = s.find_last_not_of(L" \t\r\n");
    if (a == wstring::npos) return L"";
    s = s.substr(a, b - a + 1);
    if (s.find(L"://") == wstring::npos) s = L"https://" + s;
    return OriginOf(s);
}

enum Message { MSG_OTHER, MSG_SOUND, MSG_FLAG_ON, MSG_FLAG_OFF, MSG_SENDER };
// The page builds these with JSON.stringify, so the fields can be matched as text.
static Message ParseMessage(const wstring& json) {
    if (json.find(L"\"type\":\"sound\"") != wstring::npos) return MSG_SOUND;
    if (json.find(L"\"type\":\"sender\"") != wstring::npos) return MSG_SENDER;
    if (json.find(L"\"type\":\"flag\"") == wstring::npos) return MSG_OTHER;
    if (json.find(L"\"on\":true") != wstring::npos) return MSG_FLAG_ON;
    return json.find(L"\"on\":false") != wstring::npos ? MSG_FLAG_OFF : MSG_OTHER;
}

// The string after "name":" with its JSON escapes undone. Control characters become spaces.
static wstring SenderName(const wstring& json) {
    wstring name;
    size_t i = json.find(L"\"name\":\"");
    if (i == wstring::npos) return name;
    for (i += 8; i < json.size() && json[i] != L'"'; i++) {
        wchar_t c = json[i];
        if (c == L'\\' && i + 1 < json.size()) {
            c = json[++i];
            if (c == L'u' && i + 4 < json.size()) {
                c = (wchar_t)wcstoul(json.substr(i + 1, 4).c_str(), nullptr, 16);
                i += 4;
            } else if (wcschr(L"bfnrt", c)) {
                c = L' ';
            }
        }
        name += c < 32 ? L' ' : c;
    }
    return name;
}

// Whole seconds from 0 to 10000, or -1.
static int ParseInterval(const wstring& s) {
    if (s.empty() || s.size() > 5 || s.find_first_not_of(L"0123456789") != wstring::npos) return -1;
    int v = std::stoi(s);
    return v <= 10000 ? v : -1;
}

// Scales the samples of a 16-bit PCM WAV file in place. False, and unchanged, for anything else.
static bool ScaleWav(std::vector<uint8_t>& w, int percent) {
    auto u16 = [&](size_t i) { return (uint32_t)(w[i] | w[i + 1] << 8); };
    auto u32 = [&](size_t i) { return u16(i) | u16(i + 2) << 16; };
    if (w.size() < 12 || memcmp(&w[0], "RIFF", 4) || memcmp(&w[8], "WAVE", 4)) return false;
    bool pcm16 = false;
    for (size_t i = 12; i + 8 <= w.size();) {
        size_t len = std::min<size_t>(u32(i + 4), w.size() - i - 8), body = i + 8;
        if (!memcmp(&w[i], "fmt ", 4) && len >= 16) {
            uint32_t tag = u16(body);
            if (tag == 0xFFFE && len >= 26) tag = u16(body + 24);  // extensible: the sub-format
            pcm16 = tag == 1 && u16(body + 14) == 16;
        } else if (!memcmp(&w[i], "data", 4)) {
            if (!pcm16) return false;
            for (size_t p = body; p + 2 <= body + len; p += 2) {
                int v = (int16_t)u16(p) * percent / 100;
                w[p] = (uint8_t)(v & 0xFF);
                w[p + 1] = (uint8_t)((v >> 8) & 0xFF);
            }
            return true;
        }
        i = body + len + (len & 1);
    }
    return false;
}

// 0 when everything passes, else the line of the first failed check.
static int SelfTest() {
#define CHECK(x) do { if (!(x)) return __LINE__; } while (0)
    CHECK(NormalizeAddress(L"chat.example.org:8443") == L"https://chat.example.org:8443");
    CHECK(NormalizeAddress(L" https://Example.org:443/#add=code ") == L"https://example.org");
    CHECK(NormalizeAddress(L"http://host:80/path?q=1") == L"http://host");
    CHECK(NormalizeAddress(L"").empty());
    CHECK(NormalizeAddress(L"file:///C:/x").empty());
    CHECK(NormalizeAddress(L"ftp://example.org").empty());
    CHECK(NormalizeAddress(L"mailto:a@example.org").empty());
    CHECK(OriginOf(L"https://a.example/r/1#h=2") == L"https://a.example");
    CHECK(OriginOf(L"https://a.example.evil/") != L"https://a.example");
    CHECK(ParseMessage(L"{\"type\":\"sound\",\"kind\":\"message\"}") == MSG_SOUND);
    CHECK(ParseMessage(L"{\"type\":\"flag\",\"on\":true}") == MSG_FLAG_ON);
    CHECK(ParseMessage(L"{\"type\":\"flag\",\"on\":false}") == MSG_FLAG_OFF);
    CHECK(ParseMessage(L"{\"type\":\"other\",\"on\":true}") == MSG_OTHER);
    CHECK(ParseMessage(L"{\"type\":\"sender\",\"name\":\"Ann\"}") == MSG_SENDER);
    CHECK(SenderName(L"{\"type\":\"sender\",\"name\":\"Ann \\\"A\\\" \\\\ B\"}") == L"Ann \"A\" \\ B");
    CHECK(SenderName(L"{\"type\":\"sender\",\"name\":\"a\\u0041\\nb \x0416\"}") == L"aA b \x0416");
    const wchar_t* tricky = L"{\"type\":\"sender\",\"name\":\"\\\"type\\\":\\\"flag\\\"\"}";
    CHECK(ParseMessage(tricky) == MSG_SENDER && SenderName(tricky) == L"\"type\":\"flag\"");
    CHECK(ParseInterval(L"0") == 0 && ParseInterval(L"10000") == 10000);
    CHECK(ParseInterval(L"10001") == -1 && ParseInterval(L"1.5") == -1 && ParseInterval(L"-1") == -1 && ParseInterval(L"") == -1);
    const uint8_t wav[] = { 'R','I','F','F', 40,0,0,0, 'W','A','V','E', 'f','m','t',' ', 16,0,0,0, 1,0, 1,0, 0x40,0x1F,0,0,
                            0x80,0x3E,0,0, 2,0, 16,0, 'd','a','t','a', 4,0,0,0, 0xE8,0x03, 0x18,0xFC };  // 1000, -1000
    std::vector<uint8_t> w(wav, wav + sizeof wav), bad(12, 0);
    CHECK(ScaleWav(w, 50));
    CHECK((int16_t)(w[44] | w[45] << 8) == 500 && (int16_t)(w[46] | w[47] << 8) == -500);
    CHECK(!ScaleWav(bad, 50));
    return 0;
#undef CHECK
}

/* ---------- settings file ---------- */

static void LoadSettings() {
    wchar_t buf[2048];
    auto num = [&](const wchar_t* key, int def) { return (int)GetPrivateProfileIntW(L"settings", key, def, g_ini.c_str()); };
    GetPrivateProfileStringW(L"settings", L"server", L"", buf, 2048, g_ini.c_str());
    g_set.server = NormalizeAddress(buf);
    g_set.badCerts = num(L"allowInvalidCertificates", 1) != 0;
    g_set.notify = num(L"notifications", 1) != 0;
    g_set.desktop = num(L"desktop", 1) != 0;
    g_set.tray = num(L"tray", 0) != 0;
    g_set.retry = num(L"retry", 1) != 0;
    g_set.volume = std::max(0, std::min(100, num(L"volume", 100)));
    GetPrivateProfileStringW(L"settings", L"repeatSeconds", L"0", buf, 2048, g_ini.c_str());
    g_set.repeat = std::max(0, ParseInterval(buf));
}

static bool SaveSettings() {
    // A new file gets a UTF-16 mark, or the profile functions would write it as ANSI.
    HANDLE f = CreateFileW(g_ini.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (f != INVALID_HANDLE_VALUE) {
        DWORD n;
        WriteFile(f, "\xFF\xFE", 2, &n, nullptr);
        CloseHandle(f);
    }
    bool ok = true;
    auto put = [&](const wchar_t* key, const wstring& v) {
        ok = WritePrivateProfileStringW(L"settings", key, v.c_str(), g_ini.c_str()) && ok;
    };
    put(L"server", g_set.server);
    put(L"allowInvalidCertificates", std::to_wstring(g_set.badCerts));
    put(L"notifications", std::to_wstring(g_set.notify));
    put(L"desktop", std::to_wstring(g_set.desktop));
    put(L"tray", std::to_wstring(g_set.tray));
    put(L"retry", std::to_wstring(g_set.retry));
    put(L"volume", std::to_wstring(g_set.volume));
    put(L"repeatSeconds", std::to_wstring(g_set.repeat));
    return ok;
}

/* ---------- sound ---------- */

// The Windows notification sound at the chosen volume. A new call restarts it.
static void PlayNotification() {
    static std::vector<uint8_t> wav;  // PlaySound reads it while it plays
    PlaySoundW(nullptr, nullptr, 0);
    if (!g_set.notify || !g_set.volume) return;
    wchar_t path[MAX_PATH] = L"";
    DWORD size = sizeof path;
    if (RegGetValueW(HKEY_CURRENT_USER, L"AppEvents\\Schemes\\Apps\\.Default\\Notification.Default\\.Current", nullptr,
                     RRF_RT_REG_SZ, nullptr, path, &size) != ERROR_SUCCESS || !*path) return;  // set to none
    wav.clear();
    HANDLE f = CreateFileW(path, GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, 0, nullptr);
    if (f != INVALID_HANDLE_VALUE) {
        DWORD len = GetFileSize(f, nullptr), got = 0;
        if (len != INVALID_FILE_SIZE && len && len < 16 * 1024 * 1024) {
            wav.resize(len);
            if (!ReadFile(f, wav.data(), len, &got, nullptr) || got != len) wav.clear();
        }
        CloseHandle(f);
    }
    if (ScaleWav(wav, g_set.volume))
        PlaySoundW((LPCWSTR)wav.data(), nullptr, SND_MEMORY | SND_ASYNC | SND_NODEFAULT);
    else  // another format, or a bare file name that PlaySound finds itself: played unscaled
        PlaySoundW(path, nullptr, SND_FILENAME | SND_ASYNC | SND_NODEFAULT);
}

static void RestartRepeat() {
    KillTimer(g_main, TIMER_REPEAT);
    if (g_unread && (g_set.notify || g_set.desktop) && g_set.repeat) SetTimer(g_main, TIMER_REPEAT, g_set.repeat * 1000, nullptr);
}

/* ---------- icon, unread mark, tray ---------- */

static HICON AppIcon(int size) {
    return (HICON)LoadImageW(g_inst, MAKEINTRESOURCEW(1), IMAGE_ICON, size, size, LR_SHARED);
}

// A red dot, alone or in the corner of the application icon.
static HICON MakeDotIcon(bool onAppIcon) {
    int n = GetSystemMetrics(SM_CXSMICON);
    BITMAPINFO bi = {};
    bi.bmiHeader = { sizeof(BITMAPINFOHEADER), n, -n, 1, 32, BI_RGB };
    uint32_t* px = nullptr;
    HBITMAP color = CreateDIBSection(nullptr, &bi, DIB_RGB_COLORS, (void**)&px, nullptr, 0);
    if (!color) return nullptr;
    HDC dc = CreateCompatibleDC(nullptr);
    HGDIOBJ old = SelectObject(dc, color);
    if (onAppIcon) DrawIconEx(dc, 0, 0, AppIcon(n), n, n, 0, nullptr, DI_NORMAL);
    GdiFlush();
    double r = onAppIcon ? n * 0.3 : n * 0.5, cx = n - r, cy = n - r;
    for (int y = 0; y < n; y++)
        for (int x = 0; x < n; x++)
            if ((x + .5 - cx) * (x + .5 - cx) + (y + .5 - cy) * (y + .5 - cy) <= r * r) px[y * n + x] = 0xFFE53935;
    SelectObject(dc, old);
    DeleteDC(dc);
    std::vector<uint8_t> zero(((n + 15) / 16) * 2 * n, 0);
    HBITMAP mask = CreateBitmap(n, n, 1, 1, zero.data());
    ICONINFO info = { TRUE, 0, 0, mask, color };
    HICON icon = CreateIconIndirect(&info);
    DeleteObject(mask);
    DeleteObject(color);
    return icon;
}

static NOTIFYICONDATAW TrayData() {
    NOTIFYICONDATAW d = { sizeof d };
    d.hWnd = g_main;
    d.uID = 1;
    d.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP | NIF_SHOWTIP;
    d.uCallbackMessage = WM_TRAY;
    d.hIcon = g_unread ? g_trayIcon : AppIcon(GetSystemMetrics(SM_CXSMICON));
    lstrcpynW(d.szTip, g_unread ? L"Private Messenger: unread messages" : APP, ARRAYSIZE(d.szTip));
    return d;
}

// Adds, updates or removes the tray icon and the taskbar overlay to match the settings and the unread flag.
static void UpdateMarks() {
    NOTIFYICONDATAW d = TrayData();
    if (!g_set.tray && !g_unread && !g_notifying) {  // out of tray mode only while there is something to tell
        if (g_trayShown) Shell_NotifyIconW(NIM_DELETE, &d);
        g_trayShown = false;
    } else if (!g_trayShown || !Shell_NotifyIconW(NIM_MODIFY, &d)) {
        g_trayShown = Shell_NotifyIconW(NIM_ADD, &d) != FALSE;
        d.uVersion = NOTIFYICON_VERSION_4;
        if (g_trayShown) Shell_NotifyIconW(NIM_SETVERSION, &d);
    }
    if (g_taskbar) g_taskbar->SetOverlayIcon(g_main, g_unread ? g_dotIcon : nullptr, g_unread ? L"Unread messages" : L"");
}

// Removes the desktop notification. UpdateMarks then drops a tray icon that is no longer needed.
static void HideNotice() {
    if (!g_notifying) return;
    g_notifying = false;
    NOTIFYICONDATAW d = TrayData();
    d.uFlags |= NIF_INFO;  // with no text
    Shell_NotifyIconW(NIM_MODIFY, &d);
}

static void ShowNotice() {
    if (!g_set.desktop || g_sender.empty() || GetForegroundWindow() == g_main) return;
    HideNotice();  // or a repeat queues behind the one still up
    g_notifying = true;
    UpdateMarks();  // Windows shows a notification only for a tray icon
    NOTIFYICONDATAW d = TrayData();
    d.uFlags |= NIF_INFO;
    d.dwInfoFlags = NIIF_NOSOUND | NIIF_RESPECT_QUIET_TIME;
    lstrcpynW(d.szInfo, g_sender.c_str(), ARRAYSIZE(d.szInfo));
    Shell_NotifyIconW(NIM_MODIFY, &d);
}

static void SetUnread(bool on) {
    if (on == g_unread) return;  // the page repeats itself: the time to the next sound stays
    g_unread = on;
    if (!on) HideNotice();
    UpdateMarks();
    RestartRepeat();
}

/* ---------- web views ---------- */

static void CreateView(HWND hwnd);
static void SetupView(HWND hwnd, ICoreWebView2Controller* controller);

static View* FindView(HWND hwnd) {
    auto it = g_views.find(hwnd);
    return it == g_views.end() || !it->second.web ? nullptr : &it->second;
}

static void Fit(HWND hwnd) {
    if (View* v = FindView(hwnd)) {
        RECT r;
        GetClientRect(hwnd, &r);
        v->controller->put_Bounds(r);
    }
}

static void Navigate() {
    View* v = FindView(g_main);
    if (v && !g_set.server.empty()) v->web->Navigate((g_set.server + L"/").c_str());
}

static wstring Take(LPWSTR s) {
    wstring r = s ? s : L"";
    CoTaskMemFree(s);
    return r;
}

static bool IsWeb(const wstring& url) {
    return !_wcsnicmp(url.c_str(), L"http:", 5) || !_wcsnicmp(url.c_str(), L"https:", 6);
}

static void OpenOutside(const wstring& url) {
    if (IsWeb(url) && !OriginOf(url).empty()) ShellExecuteW(nullptr, L"open", url.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
}

static HWND CreateShellWindow() {
    return CreateWindowExW(0, CLASS_NAME, APP, WS_OVERLAPPEDWINDOW, CW_USEDEFAULT, CW_USEDEFAULT, 1100, 750,
                           nullptr, nullptr, g_inst, nullptr);
}

static void Fatal(const wchar_t* text) {
    PostMessageW(g_main, WM_FATAL, 0, (LPARAM)text);  // no message box inside a WebView2 callback
}

static HRESULT OnNewWindow(ICoreWebView2NewWindowRequestedEventArgs* args) {
    LPWSTR raw = nullptr;
    args->get_Uri(&raw);
    wstring url = Take(raw);
    args->put_Handled(TRUE);
    if (OriginOf(url) != g_set.server) {
        OpenOutside(url);
        return S_OK;
    }
    ComPtr<ICoreWebView2NewWindowRequestedEventArgs> keep = args;
    ComPtr<ICoreWebView2Deferral> deferral;
    args->GetDeferral(&deferral);
    HWND hwnd = CreateShellWindow();
    g_views[hwnd] = {};
    ShowWindow(hwnd, SW_SHOWNORMAL);
    g_env->CreateCoreWebView2Controller(hwnd, Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(
        [hwnd, keep, deferral](HRESULT hr, ICoreWebView2Controller* c) -> HRESULT {
            if (SUCCEEDED(hr) && c && g_views.count(hwnd)) {
                SetupView(hwnd, c);
                if (View* v = FindView(hwnd)) keep->put_NewWindow(v->web.Get());
            } else if (c) {
                c->Close();
            }
            deferral->Complete();
            return S_OK;
        }).Get());
    return S_OK;
}

// One set of rules for the main window and meeting windows. Bridge messages and retries are the main window's only.
static void SetupView(HWND hwnd, ICoreWebView2Controller* controller) {
    View& v = g_views[hwnd];
    v.controller = controller;
    controller->get_CoreWebView2(&v.web);
    if (!v.web) return;
    ICoreWebView2* web = v.web.Get();
    EventRegistrationToken token;
    Fit(hwnd);
    controller->put_IsVisible(IsWindowVisible(hwnd) && !IsIconic(hwnd));

    web->add_NavigationStarting(Callback<ICoreWebView2NavigationStartingEventHandler>(
        [hwnd](ICoreWebView2*, ICoreWebView2NavigationStartingEventArgs* args) -> HRESULT {
            LPWSTR raw = nullptr;
            args->get_Uri(&raw);
            wstring url = Take(raw);
            if (IsWeb(url) && OriginOf(url) == g_set.server) {
                if (hwnd == g_main) args->get_NavigationId(&g_navId);
                return S_OK;
            }
            if (!url.rfind(L"blob:", 0) || !url.rfind(L"about:", 0) || !url.rfind(L"data:", 0)) return S_OK;
            args->put_Cancel(TRUE);
            OpenOutside(url);
            return S_OK;
        }).Get(), &token);

    web->add_NewWindowRequested(Callback<ICoreWebView2NewWindowRequestedEventHandler>(
        [](ICoreWebView2*, ICoreWebView2NewWindowRequestedEventArgs* args) -> HRESULT { return OnNewWindow(args); }).Get(), &token);

    web->add_WindowCloseRequested(Callback<ICoreWebView2WindowCloseRequestedEventHandler>(
        [hwnd](ICoreWebView2*, IUnknown*) -> HRESULT {
            if (hwnd != g_main) PostMessageW(hwnd, WM_CLOSE, 0, 0);
            return S_OK;
        }).Get(), &token);

    web->add_ProcessFailed(Callback<ICoreWebView2ProcessFailedEventHandler>(
        [hwnd](ICoreWebView2* sender, ICoreWebView2ProcessFailedEventArgs* args) -> HRESULT {
            COREWEBVIEW2_PROCESS_FAILED_KIND kind;
            args->get_ProcessFailedKind(&kind);
            if (kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED) sender->Reload();
            else if (kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED)
                PostMessageW(hwnd, WM_CLOSE, 1, 0);  // 1: the browser is gone
            return S_OK;
        }).Get(), &token);

    ComPtr<ICoreWebView2_14> web14;
    if (SUCCEEDED(v.web.As(&web14))) {
        web14->add_ServerCertificateErrorDetected(Callback<ICoreWebView2ServerCertificateErrorDetectedEventHandler>(
            [](ICoreWebView2*, ICoreWebView2ServerCertificateErrorDetectedEventArgs* args) -> HRESULT {
                LPWSTR raw = nullptr;
                args->get_RequestUri(&raw);
                wstring url = Take(raw);
                if (!url.rfind(L"wss:", 0)) url = L"https:" + url.substr(4);
                if (g_set.badCerts && OriginOf(url) == g_set.server)
                    args->put_Action(COREWEBVIEW2_SERVER_CERTIFICATE_ERROR_ACTION_ALWAYS_ALLOW);
                return S_OK;
            }).Get(), &token);
    }

    ComPtr<ICoreWebView2_18> web18;
    if (SUCCEEDED(v.web.As(&web18))) {
        web18->add_LaunchingExternalUriScheme(Callback<ICoreWebView2LaunchingExternalUriSchemeEventHandler>(
            [](ICoreWebView2*, ICoreWebView2LaunchingExternalUriSchemeEventArgs* args) -> HRESULT {
                args->put_Cancel(TRUE);
                return S_OK;
            }).Get(), &token);
    }

    if (hwnd != g_main) return;

    web->add_NavigationCompleted(Callback<ICoreWebView2NavigationCompletedEventHandler>(
        [](ICoreWebView2*, ICoreWebView2NavigationCompletedEventArgs* args) -> HRESULT {
            UINT64 id = 0;
            args->get_NavigationId(&id);
            if (id != g_navId) return S_OK;  // a cancelled link or a download, not the server's page
            BOOL ok = FALSE;
            COREWEBVIEW2_WEB_ERROR_STATUS status = COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN;
            args->get_IsSuccess(&ok);
            args->get_WebErrorStatus(&status);
            int http = 0;
            ComPtr<ICoreWebView2NavigationCompletedEventArgs2> args2;
            if (SUCCEEDED(args->QueryInterface(IID_PPV_ARGS(&args2)))) args2->get_HttpStatusCode(&http);
            if (!ok && status == COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED) return S_OK;
            g_failed = !ok || http >= 500;
            if (g_failed && g_set.retry) SetTimer(g_main, TIMER_RETRY, 10000, nullptr);
            else KillTimer(g_main, TIMER_RETRY);
            return S_OK;
        }).Get(), &token);

    web->add_WebMessageReceived(Callback<ICoreWebView2WebMessageReceivedEventHandler>(
        [](ICoreWebView2*, ICoreWebView2WebMessageReceivedEventArgs* args) -> HRESULT {
            LPWSTR raw = nullptr;
            args->get_Source(&raw);
            if (OriginOf(Take(raw)) != g_set.server) return S_OK;
            raw = nullptr;
            if (FAILED(args->TryGetWebMessageAsString(&raw))) return S_OK;
            const wstring json = Take(raw);
            switch (ParseMessage(json)) {
            case MSG_SOUND: PlayNotification(); break;
            case MSG_FLAG_ON: SetUnread(true); break;
            case MSG_FLAG_OFF: SetUnread(false); break;
            case MSG_SENDER: g_sender = SenderName(json); ShowNotice(); break;
            default: break;
            }
            return S_OK;
        }).Get(), &token);
}

// The main window's view, at start and again after the browser process has exited.
static void CreateView(HWND hwnd) {
    HRESULT started = g_env->CreateCoreWebView2Controller(hwnd, Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(
        [hwnd](HRESULT hr, ICoreWebView2Controller* c) -> HRESULT {
            if (FAILED(hr) || !c) {
                Fatal(L"WebView2 could not start. Check that the application's folder can be written.");
                return S_OK;
            }
            SetupView(hwnd, c);
            Navigate();
            return S_OK;
        }).Get());
    if (FAILED(started)) Fatal(L"WebView2 could not start.");
}

static void CreateEnvironment() {
    HRESULT hr = CreateCoreWebView2EnvironmentWithOptions(nullptr, nullptr, nullptr,
        Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(
            [](HRESULT result, ICoreWebView2Environment* env) -> HRESULT {
                if (FAILED(result) || !env) {
                    Fatal(L"WebView2 could not start. Check that the application's folder can be written.");
                    return S_OK;
                }
                g_env = env;
                CreateView(g_main);
                return S_OK;
            }).Get());
    if (FAILED(hr)) Fatal(L"WebView2 could not start.");
}

static void ClosePopups() {
    std::vector<HWND> popups;
    for (auto& v : g_views)
        if (v.first != g_main) popups.push_back(v.first);
    for (HWND h : popups) DestroyWindow(h);
}

/* ---------- settings dialog ---------- */

static HWND Add(HWND dlg, const wchar_t* cls, const wchar_t* text, DWORD style, int id, int x, int y, int w, int h) {
    RECT r = { x, y, x + w, y + h };
    MapDialogRect(dlg, &r);
    HWND c = CreateWindowExW(wcscmp(cls, L"EDIT") ? 0 : WS_EX_CLIENTEDGE, cls, text, WS_CHILD | WS_VISIBLE | style,
                             r.left, r.top, r.right - r.left, r.bottom - r.top, dlg, (HMENU)(INT_PTR)id, g_inst, nullptr);
    SendMessageW(c, WM_SETFONT, SendMessageW(dlg, WM_GETFONT, 0, 0), TRUE);
    return c;
}

static INT_PTR CALLBACK SettingsProc(HWND dlg, UINT msg, WPARAM wp, LPARAM lp) {
    if (msg == WM_INITDIALOG) {
        auto* s = (Settings*)lp;
        SetWindowLongPtrW(dlg, DWLP_USER, lp);
        SendMessageW(dlg, WM_SETICON, ICON_SMALL, (LPARAM)AppIcon(GetSystemMetrics(SM_CXSMICON)));
        const DWORD check = WS_TABSTOP | BS_AUTOCHECKBOX;
        // Creation order is the tab order, and each label names the control after it.
        Add(dlg, L"STATIC", L"&Server address", 0, -1, 8, 8, 224, 10);
        Add(dlg, L"EDIT", s->server.c_str(), WS_TABSTOP | ES_AUTOHSCROLL, ID_SERVER, 8, 19, 224, 13);
        Add(dlg, L"BUTTON", L"&Allow invalid or self-signed certificates", check, ID_CERTS, 8, 37, 224, 11);
        Add(dlg, L"BUTTON", L"Notification s&ound", check, ID_NOTIFY, 8, 51, 224, 11);
        Add(dlg, L"BUTTON", L"&Desktop notifications", check, ID_DESKTOP, 8, 65, 224, 11);
        Add(dlg, L"STATIC", L"Notification &volume", 0, -1, 8, 82, 90, 10);
        HWND volume = Add(dlg, TRACKBAR_CLASSW, L"Notification volume", WS_TABSTOP | TBS_NOTICKS | TBS_TOOLTIPS, ID_VOLUME, 98, 79, 134, 15);
        Add(dlg, L"STATIC", L"&Repeat every (seconds, 0 = once)", 0, -1, 8, 100, 164, 10);
        Add(dlg, L"EDIT", std::to_wstring(s->repeat).c_str(), WS_TABSTOP | ES_NUMBER, ID_REPEAT, 176, 98, 56, 13);
        Add(dlg, L"BUTTON", L"System &tray mode", check, ID_TRAY, 8, 117, 224, 11);
        Add(dlg, L"BUTTON", L"Retr&y automatically", check, ID_RETRY, 8, 131, 224, 11);
        Add(dlg, L"BUTTON", L"OK", WS_TABSTOP | BS_DEFPUSHBUTTON, IDOK, 126, 154, 50, 14);
        Add(dlg, L"BUTTON", L"Cancel", WS_TABSTOP, IDCANCEL, 182, 154, 50, 14);
        SendMessageW(volume, TBM_SETRANGE, TRUE, MAKELPARAM(0, 100));
        SendMessageW(volume, TBM_SETPOS, TRUE, s->volume);
        CheckDlgButton(dlg, ID_CERTS, s->badCerts);
        CheckDlgButton(dlg, ID_NOTIFY, s->notify);
        CheckDlgButton(dlg, ID_DESKTOP, s->desktop);
        CheckDlgButton(dlg, ID_TRAY, s->tray);
        CheckDlgButton(dlg, ID_RETRY, s->retry);
        SetForegroundWindow(dlg);
        SetFocus(GetDlgItem(dlg, ID_SERVER));
        return FALSE;
    }
    if (msg != WM_COMMAND) return FALSE;
    if (LOWORD(wp) == IDCANCEL) return EndDialog(dlg, IDCANCEL);
    if (LOWORD(wp) != IDOK) return FALSE;
    auto* s = (Settings*)GetWindowLongPtrW(dlg, DWLP_USER);
    wchar_t text[2048];
    GetDlgItemTextW(dlg, ID_SERVER, text, 2048);
    wstring server = NormalizeAddress(text);
    GetDlgItemTextW(dlg, ID_REPEAT, text, 2048);
    int repeat = ParseInterval(text);
    if (server.empty() || repeat < 0) {
        MessageBoxW(dlg, server.empty() ? L"Enter an http or https server address."
                                        : L"The repeat interval is a whole number from 0 to 10000.", APP, MB_ICONWARNING);
        SetFocus(GetDlgItem(dlg, server.empty() ? ID_SERVER : ID_REPEAT));
        return TRUE;
    }
    s->server = server;
    s->repeat = repeat;
    s->volume = (int)SendDlgItemMessageW(dlg, ID_VOLUME, TBM_GETPOS, 0, 0);
    s->badCerts = IsDlgButtonChecked(dlg, ID_CERTS) == BST_CHECKED;
    s->notify = IsDlgButtonChecked(dlg, ID_NOTIFY) == BST_CHECKED;
    s->desktop = IsDlgButtonChecked(dlg, ID_DESKTOP) == BST_CHECKED;
    s->tray = IsDlgButtonChecked(dlg, ID_TRAY) == BST_CHECKED;
    s->retry = IsDlgButtonChecked(dlg, ID_RETRY) == BST_CHECKED;
    return EndDialog(dlg, IDOK);
}

static bool ShowSettings(Settings& s) {
    static const struct {
        DLGTEMPLATE t;
        WORD menu, cls;
        wchar_t title[9];
        WORD points;
        wchar_t font[9];
    } tmpl = { { DS_MODALFRAME | DS_SETFONT | DS_CENTER | WS_POPUP | WS_CAPTION | WS_SYSMENU, 0, 0, 0, 0, 240, 176 },
               0, 0, L"Settings", 9, L"Segoe UI" };
    g_dialogOpen = true;
    INT_PTR r = DialogBoxIndirectParamW(g_inst, &tmpl.t, IsWindowVisible(g_main) ? g_main : nullptr, SettingsProc, (LPARAM)&s);
    g_dialogOpen = false;
    return r == IDOK;
}

static void ShowMain() {
    ShowWindow(g_main, IsIconic(g_main) ? SW_RESTORE : SW_SHOW);
    SetForegroundWindow(g_main);
}

static void EditSettings() {
    if (g_dialogOpen) return;
    Settings next = g_set;
    if (!ShowSettings(next)) return;
    Settings old = g_set;
    g_set = next;
    if (!SaveSettings()) MessageBoxW(g_main, L"The settings could not be saved.", APP, MB_ICONWARNING);
    bool otherServer = old.server != g_set.server;
    if (otherServer) {
        ClosePopups();
        g_sender.clear();
        SetUnread(false);
        HideNotice();
    }
    if (!g_set.desktop) HideNotice();
    UpdateMarks();
    if (!g_set.tray && !IsWindowVisible(g_main)) ShowMain();
    RestartRepeat();
    if (!g_set.retry) KillTimer(g_main, TIMER_RETRY);
    else if (g_failed) SetTimer(g_main, TIMER_RETRY, 10000, nullptr);
    if (!otherServer && old.badCerts == g_set.badCerts) return;
    KillTimer(g_main, TIMER_RETRY);
    g_failed = false;
    View* v = FindView(g_main);
    ComPtr<ICoreWebView2_14> web14;
    if (v && SUCCEEDED(v->web.As(&web14)))  // allowed certificates are cached until cleared
        web14->ClearServerCertificateErrorActions(Callback<ICoreWebView2ClearServerCertificateErrorActionsCompletedHandler>(
            [](HRESULT) -> HRESULT { Navigate(); return S_OK; }).Get());
    else
        Navigate();
}

/* ---------- windows ---------- */

static void TrayMenu(int x, int y) {
    HMENU menu = CreatePopupMenu();
    AppendMenuW(menu, MF_STRING, CMD_OPEN, L"&Open");
    AppendMenuW(menu, MF_STRING, CMD_SETTINGS, L"&Settings...");
    AppendMenuW(menu, MF_STRING, CMD_EXIT, L"E&xit");
    SetMenuDefaultItem(menu, CMD_OPEN, FALSE);
    SetForegroundWindow(g_main);  // or the menu stays open after a click elsewhere
    int cmd = TrackPopupMenu(menu, TPM_RETURNCMD | TPM_RIGHTBUTTON, x, y, 0, g_main, nullptr);
    DestroyMenu(menu);
    if (cmd == CMD_OPEN) ShowMain();
    else if (cmd == CMD_SETTINGS) EditSettings();
    else if (cmd == CMD_EXIT) DestroyWindow(g_main);
}

static LRESULT CALLBACK WndProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
    const bool main = hwnd == g_main;
    if (main && msg == g_taskbarCreated) {  // Explorer restarted: its icons are gone
        g_trayShown = false;
        UpdateMarks();
        return 0;
    }
    if (main && msg == g_buttonCreated) {
        if (SUCCEEDED(CoCreateInstance(CLSID_TaskbarList, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&g_taskbar))))
            g_taskbar->HrInit();
        UpdateMarks();
        return 0;
    }
    switch (msg) {
    case WM_SIZE:
        // The page must see a minimised or hidden window as hidden, or messages in the open chat count as read.
        if (View* v = FindView(hwnd)) v->controller->put_IsVisible(wp != SIZE_MINIMIZED && IsWindowVisible(hwnd));
        if (wp != SIZE_MINIMIZED) Fit(hwnd);
        return 0;
    case WM_SHOWWINDOW:  // to and from the tray
        if (View* v = FindView(hwnd)) v->controller->put_IsVisible(wp != 0);
        break;
    case WM_MOVE:
        if (View* v = FindView(hwnd)) v->controller->NotifyParentWindowPositionChanged();
        return 0;
    case WM_ACTIVATE:  // the user is here: nothing left to announce
        if (main && LOWORD(wp) != WA_INACTIVE) {
            HideNotice();
            UpdateMarks();
        }
        break;
    case WM_SETFOCUS:
        if (View* v = FindView(hwnd)) v->controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
        return 0;
    case WM_DPICHANGED: {
        RECT* r = (RECT*)lp;
        SetWindowPos(hwnd, nullptr, r->left, r->top, r->right - r->left, r->bottom - r->top, SWP_NOZORDER | SWP_NOACTIVATE);
        return 0;
    }
    case WM_SYSCOMMAND:
        if (main && (wp & 0xFFF0) == CMD_SETTINGS) {
            EditSettings();
            return 0;
        }
        break;
    case WM_TIMER:
        if (wp == TIMER_REPEAT) {
            PlayNotification();
            ShowNotice();
        }
        if (wp == TIMER_RETRY) {
            KillTimer(hwnd, TIMER_RETRY);  // set again if this attempt fails
            Navigate();
        }
        return 0;
    case WM_TRAY:
        if (LOWORD(lp) == NIN_SELECT || LOWORD(lp) == NIN_KEYSELECT) ShowMain();
        else if (LOWORD(lp) == NIN_BALLOONUSERCLICK || LOWORD(lp) == NIN_BALLOONTIMEOUT) {
            g_notifying = false;
            if (LOWORD(lp) == NIN_BALLOONUSERCLICK) ShowMain();
            UpdateMarks();
        }
        else if (LOWORD(lp) == WM_CONTEXTMENU) TrayMenu(GET_X_LPARAM(wp), GET_Y_LPARAM(wp));
        return 0;
    case WM_FATAL:
        MessageBoxW(hwnd, (const wchar_t*)lp, APP, MB_ICONERROR);
        DestroyWindow(g_main);
        return 0;
    case WM_CLOSE:
        if (main && wp == 1) {  // the browser process exited: start the view again
            if (View* v = FindView(hwnd)) v->controller->Close();
            g_views[hwnd] = {};
            CreateView(hwnd);
        } else if (main && g_set.tray) {
            ShowWindow(hwnd, SW_HIDE);
        } else {
            DestroyWindow(hwnd);
        }
        return 0;
    case WM_DESTROY: {
        auto it = g_views.find(hwnd);
        if (it != g_views.end()) {
            if (it->second.controller) it->second.controller->Close();
            g_views.erase(it);
        }
        if (main) {
            ClosePopups();
            g_set.tray = g_unread = g_notifying = false;
            UpdateMarks();  // removes the tray icon
            PostQuitMessage(0);
        }
        return 0;
    }
    }
    return DefWindowProcW(hwnd, msg, wp, lp);
}

int WINAPI wWinMain(HINSTANCE inst, HINSTANCE, PWSTR cmd, int show) {
    if (wcsstr(cmd, L"--selftest")) return SelfTest();
    g_inst = inst;
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    if (FAILED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED))) return 1;
    INITCOMMONCONTROLSEX icc = { sizeof icc, ICC_BAR_CLASSES | ICC_STANDARD_CLASSES };
    InitCommonControlsEx(&icc);

    wchar_t exe[MAX_PATH], probe[MAX_PATH];
    GetModuleFileNameW(nullptr, exe, MAX_PATH);
    wstring dir(exe);
    dir.resize(dir.find_last_of(L'\\'));
    g_ini = dir + L"\\win_client.ini";
    if (!GetTempFileNameW(dir.c_str(), L"pm", 0, probe)) {
        MessageBoxW(nullptr, L"The application's folder cannot be written. Move the application to another folder.", APP, MB_ICONERROR);
        return 1;
    }
    DeleteFileW(probe);
    LPWSTR version = nullptr;
    if (FAILED(GetAvailableCoreWebView2BrowserVersionString(nullptr, &version)) || !version) {
        MessageBoxW(nullptr, L"The Microsoft Edge WebView2 Runtime is missing.", APP, MB_ICONERROR);
        return 1;
    }
    CoTaskMemFree(version);

    WNDCLASSEXW wc = { sizeof wc };
    wc.lpfnWndProc = WndProc;
    wc.hInstance = inst;
    wc.hIcon = AppIcon(GetSystemMetrics(SM_CXICON));
    wc.hIconSm = AppIcon(GetSystemMetrics(SM_CXSMICON));
    wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    wc.hbrBackground = (HBRUSH)(COLOR_WINDOW + 1);
    wc.lpszClassName = CLASS_NAME;
    RegisterClassExW(&wc);
    g_taskbarCreated = RegisterWindowMessageW(L"TaskbarCreated");
    g_buttonCreated = RegisterWindowMessageW(L"TaskbarButtonCreated");
    g_trayIcon = MakeDotIcon(true);
    g_dotIcon = MakeDotIcon(false);
    g_main = CreateShellWindow();
    if (!g_main) return 1;
    AppendMenuW(GetSystemMenu(g_main, FALSE), MF_STRING, CMD_SETTINGS, L"Se&ttings...");

    LoadSettings();
    if (g_set.server.empty()) {  // first start
        Settings next = g_set;
        if (!ShowSettings(next)) return 0;
        g_set = next;
        if (!SaveSettings()) MessageBoxW(nullptr, L"The settings could not be saved.", APP, MB_ICONWARNING);
    }
    ShowWindow(g_main, show);
    UpdateMarks();
    CreateEnvironment();

    MSG m;
    while (GetMessageW(&m, nullptr, 0, 0) > 0) {
        TranslateMessage(&m);
        DispatchMessageW(&m);
    }
    CoUninitialize();
    return 0;
}
