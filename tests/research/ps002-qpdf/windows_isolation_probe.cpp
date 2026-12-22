// Research-only synthetic isolation canary. No PDF/password input or product integration.
#define WIN32_LEAN_AND_MEAN
#define _WIN32_WINNT 0x0A00
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <userenv.h>
#include <sddl.h>
#include <aclapi.h>
#include <objbase.h>
#include <initguid.h>
#include <fwpmu.h>
#include <rpc.h>
#include <iostream>
#include <string>
#include <vector>
#include <filesystem>
#include <stdexcept>
#include <algorithm>
#include <cstring>
#pragma comment(lib, "userenv.lib")
#pragma comment(lib, "advapi32.lib")
#pragma comment(lib, "ws2_32.lib")
#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "fwpuclnt.lib")
#pragma comment(lib, "rpcrt4.lib")

using std::wstring;
namespace fs = std::filesystem;
static void check(bool valid, const char* stage) {
    if (!valid) throw std::runtime_error(std::string(stage) + " (Win32 " +
                                         std::to_string(GetLastError()) + ")");
}
struct Handle {
    HANDLE value = nullptr;
    explicit Handle(HANDLE h = nullptr) : value(h) {}
    ~Handle() { reset(); }
    Handle(const Handle&) = delete;
    Handle& operator=(const Handle&) = delete;
    void reset() { if (value && value != INVALID_HANDLE_VALUE) CloseHandle(value); value = nullptr; }
    operator HANDLE() const { return value; }
};
struct LocalBlock {
    HLOCAL value = nullptr;
    ~LocalBlock() { if (value) LocalFree(value); }
};
struct TaskMemBlock {
    PWSTR value = nullptr;
    ~TaskMemBlock() { if (value) CoTaskMemFree(value); }
};
struct EnvCanary {
    EnvCanary() { check(SetEnvironmentVariableW(L"PS002_RESEARCH_ENV_CANARY",
                                               L"synthetic-not-a-secret") != 0, "host env canary"); }
    ~EnvCanary() { SetEnvironmentVariableW(L"PS002_RESEARCH_ENV_CANARY", nullptr); }
};
struct Profile {
    wstring name;
    PSID sid = nullptr;
    ~Profile() { if (sid) { FreeSid(sid); DeleteAppContainerProfile(name.c_str()); } }
};
struct Attrs {
    std::vector<unsigned char> data;
    LPPROC_THREAD_ATTRIBUTE_LIST value = nullptr;
    ~Attrs() { if (value) DeleteProcThreadAttributeList(value); }
};
struct Socket {
    SOCKET value = INVALID_SOCKET;
    ~Socket() { if (value != INVALID_SOCKET) closesocket(value); }
};
struct Module {
    HMODULE value = nullptr;
    ~Module() { if (value) FreeLibrary(value); }
};
struct LoopbackConfig {
    DWORD count = 0;
    PSID_AND_ATTRIBUTES entries = nullptr;
    ~LoopbackConfig() {
        if (entries) {
            for (DWORD i = 0; i < count; ++i) HeapFree(GetProcessHeap(), 0, entries[i].Sid);
            HeapFree(GetProcessHeap(), 0, entries);
        }
    }
};
// Read-only API; never alter system loopback exceptions or firewall policy.
// Microsoft documents the individually heap-allocated SIDs and array here:
// https://learn.microsoft.com/windows/win32/api/networkisolation/nf-networkisolation-networkisolationgetappcontainerconfig
static void verify_no_loopback_exemption(PSID subject) {
    using Query = DWORD (WINAPI*)(DWORD*, PSID_AND_ATTRIBUTES*);
    Module library{LoadLibraryExW(L"FirewallAPI.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32)};
    check(library.value != nullptr, "read-only loopback config library");
    const auto get_config = reinterpret_cast<Query>(GetProcAddress(library.value,
                                       "NetworkIsolationGetAppContainerConfig"));
    check(get_config != nullptr, "read-only loopback config API");
    LoopbackConfig config;
    const DWORD rc = get_config(&config.count, &config.entries);
    if (rc != ERROR_SUCCESS) { SetLastError(rc); check(false, "read loopback config"); }
    check(config.count == 0 || config.entries != nullptr, "loopback config array");
    for (DWORD i = 0; i < config.count; ++i) {
        check(config.entries[i].Sid && IsValidSid(config.entries[i].Sid), "loopback config SID");
        check(EqualSid(subject, config.entries[i].Sid) == 0, "fresh probe SID not loopback exempt");
    }
    std::cout << "Read-only configuration confirms exact probe SID has no loopback exemption\n";
}
struct WfpEngine {
    HANDLE value = nullptr;
    ~WfpEngine() { if (value) FwpmEngineClose0(value); }
};
struct WfpEnum {
    HANDLE engine = nullptr, value = nullptr;
    ~WfpEnum() { if (value) FwpmNetEventDestroyEnumHandle0(engine, value); }
};
// WFP API allocations are freed as a single allocation, not element by element.
template<typename T> struct WfpMemory {
    T* value = nullptr;
    ~WfpMemory() { if (value) { void* p = value; FwpmFreeMemory0(&p); } }
};
static void wfp_ok(DWORD code, const char* stage) {
    if (code != ERROR_SUCCESS) { SetLastError(code); check(false, stage); }
}
// All fields must identify the single fresh disposable executable and local
// listener during this attempt. A timeout alone, any generic drop, or even
// a drop for a different AppContainer is deliberately insufficient evidence.
static bool matching_drop_identity(const FWPM_NET_EVENT2& event, const FILETIME& started,
                                   const FILETIME& ended, PSID subject, const FWP_BYTE_BLOB& expected_app,
                                   unsigned short port) {
    const auto& h = event.header;
    constexpr UINT32 required = FWPM_NET_EVENT_FLAG_IP_VERSION_SET |
        FWPM_NET_EVENT_FLAG_IP_PROTOCOL_SET | FWPM_NET_EVENT_FLAG_REMOTE_ADDR_SET |
        FWPM_NET_EVENT_FLAG_REMOTE_PORT_SET | FWPM_NET_EVENT_FLAG_APP_ID_SET |
        FWPM_NET_EVENT_FLAG_PACKAGE_ID_SET;
    // FWPM_NET_EVENT_CLASSIFY_DROP2 documents this outbound direction value.
    constexpr UINT32 outbound = 0x00003901L;
    if (event.type != FWPM_NET_EVENT_TYPE_CLASSIFY_DROP || !event.classifyDrop ||
        !event.classifyDrop->isLoopback || !event.classifyDrop->filterId ||
        event.classifyDrop->msFwpDirection != outbound ||
        (h.flags & required) != required || h.ipVersion != FWP_IP_VERSION_V4 ||
        h.ipProtocol != IPPROTO_TCP || h.remoteAddrV4 != INADDR_LOOPBACK || h.remotePort != port ||
        CompareFileTime(&h.timeStamp, &started) < 0 || CompareFileTime(&h.timeStamp, &ended) > 0 ||
        !h.packageSid || !IsValidSid(h.packageSid) || !EqualSid(h.packageSid, subject) ||
        !h.appId.data || h.appId.size != expected_app.size ||
        memcmp(h.appId.data, expected_app.data, expected_app.size) != 0) return false;
    return true;
}
static void test_wfp_identity(PSID subject) {
    // Synthetic identity matcher tests only; success NEVER substitutes for the
    // real kernel drop and filter lookup required for a pending network probe.
    BYTE name[]{1, 2, 3}, unrelated_name[]{1, 2, 4};
    FWP_BYTE_BLOB app{static_cast<UINT32>(sizeof(name)), name};
    FILETIME start{10, 0}, end{20, 0};
    FWPM_NET_EVENT_CLASSIFY_DROP2 drop{};
    drop.filterId = 1; drop.isLoopback = TRUE; drop.msFwpDirection = 0x00003901L;
    FWPM_NET_EVENT2 valid{};
    valid.type = FWPM_NET_EVENT_TYPE_CLASSIFY_DROP; valid.classifyDrop = &drop;
    auto& h = valid.header;
    h.flags = FWPM_NET_EVENT_FLAG_IP_VERSION_SET | FWPM_NET_EVENT_FLAG_IP_PROTOCOL_SET |
        FWPM_NET_EVENT_FLAG_REMOTE_ADDR_SET | FWPM_NET_EVENT_FLAG_REMOTE_PORT_SET |
        FWPM_NET_EVENT_FLAG_APP_ID_SET | FWPM_NET_EVENT_FLAG_PACKAGE_ID_SET;
    h.ipVersion = FWP_IP_VERSION_V4; h.ipProtocol = IPPROTO_TCP;
    h.remoteAddrV4 = INADDR_LOOPBACK; h.remotePort = 1234; h.timeStamp = FILETIME{15, 0};
    h.appId = app; h.packageSid = static_cast<SID*>(subject);
    auto match = [&](const FWPM_NET_EVENT2& e) { return matching_drop_identity(e, start, end, subject, app, 1234); };
    check(match(valid), "synthetic match positive fixture");
    auto wrong = valid; wrong.header.remotePort = 1235; check(!match(wrong), "reject unrelated WFP port");
    wrong = valid; wrong.header.remoteAddrV4 = 0; check(!match(wrong), "reject nonloopback WFP endpoint");
    wrong = valid; wrong.header.timeStamp = FILETIME{9, 0}; check(!match(wrong), "reject stale WFP event");
    wrong = valid; wrong.header.timeStamp = FILETIME{21, 0}; check(!match(wrong), "reject future WFP event");
    wrong = valid; wrong.header.flags &= ~FWPM_NET_EVENT_FLAG_PACKAGE_ID_SET; check(!match(wrong), "reject missing WFP package flag");
    wrong = valid; wrong.header.appId.data = unrelated_name; check(!match(wrong), "reject unrelated WFP application");
    wrong = valid; wrong.header.packageSid = nullptr; check(!match(wrong), "reject missing WFP package SID");
    DWORD sid_size = SECURITY_MAX_SID_SIZE;
    std::vector<unsigned char> other(sid_size);
    check(CreateWellKnownSid(WinWorldSid, nullptr, other.data(), &sid_size) != 0, "synthetic other SID");
    wrong = valid; wrong.header.packageSid = reinterpret_cast<SID*>(other.data()); check(!match(wrong), "reject unrelated WFP SID");
    wrong = valid; wrong.type = FWPM_NET_EVENT_TYPE_CLASSIFY_ALLOW; check(!match(wrong), "reject WFP allow event");
    auto other_drop = drop; other_drop.msFwpDirection = 0x00003900L;
    wrong = valid; wrong.classifyDrop = &other_drop; check(!match(wrong), "reject inbound WFP event");
    std::cout << "Synthetic identity matcher positive and 10 negative fixtures passed (not kernel evidence)\n";
}
static bool matching_drop(const FWPM_NET_EVENT2& event, const FILETIME& started,
                          const FILETIME& ended, PSID subject, const FWP_BYTE_BLOB& expected_app,
                          unsigned short port, HANDLE engine, unsigned& identity_count,
                          unsigned& ale_count) {
    if (!matching_drop_identity(event, started, ended, subject, expected_app, port)) return false;
    ++identity_count;
    WfpMemory<FWPM_LAYER0> layer;
    wfp_ok(FwpmLayerGetById0(engine, event.classifyDrop->layerId, &layer.value), "read matched WFP layer");
    if (!layer.value || !IsEqualGUID(layer.value->layerKey, FWPM_LAYER_ALE_AUTH_CONNECT_V4)) return false;
    ++ale_count;
    WfpMemory<FWPM_FILTER0> filter;
    wfp_ok(FwpmFilterGetById0(engine, event.classifyDrop->filterId, &filter.value), "read matched WFP filter");
    return filter.value && IsEqualGUID(filter.value->layerKey, FWPM_LAYER_ALE_AUTH_CONNECT_V4) &&
        filter.value->action.type == FWP_ACTION_BLOCK;
}
static void verify_wfp_loopback_drop(const fs::path& exe, PSID subject,
                                    unsigned short port, const FILETIME& started) {
    WfpEngine engine;
    wfp_ok(FwpmEngineOpen0(nullptr, RPC_C_AUTHN_WINNT, nullptr, nullptr, &engine.value),
           "open read-only WFP evidence session");
    // Report only numeric collection/keyword settings, via the read-only API.
    // These are diagnostics, not evidence, and never modified.
    for (auto option : {FWPM_ENGINE_COLLECT_NET_EVENTS, FWPM_ENGINE_NET_EVENT_MATCH_ANY_KEYWORDS}) {
        WfpMemory<FWP_VALUE0> value;
        DWORD rc = FwpmEngineGetOption0(engine.value, option, &value.value);
        if (rc == ERROR_SUCCESS && value.value && value.value->type == FWP_UINT32)
            std::cout << "Read-only WFP collection option " << static_cast<unsigned>(option)
                      << " = " << value.value->uint32 << "\n";
        else std::cout << "Read-only WFP collection option unavailable/type mismatch (code " << rc << ")\n";
    }
    WfpMemory<FWP_BYTE_BLOB> app;
    wfp_ok(FwpmGetAppIdFromFileName0(exe.c_str(), &app.value), "resolve exact synthetic WFP app identifier");
    check(app.value && app.value->data && app.value->size > 0, "valid WFP app identifier");
    // Query only this app + its ephemeral remote port + TCP. Aggregate other
    // scoped event types solely for diagnosis; only the same strict matched
    // CLASSIFY_DROP + real blocking ALE filter can pass.
    // Do not enumerate unrelated global events, change collection settings,
    // configure audit policy, alter rules or export logs.
    FWPM_FILTER_CONDITION0 conditions[3]{};
    conditions[0].fieldKey = FWPM_CONDITION_ALE_APP_ID;
    conditions[0].conditionValue.type = FWP_BYTE_BLOB_TYPE;
    conditions[0].conditionValue.byteBlob = app.value;
    conditions[1].fieldKey = FWPM_CONDITION_IP_REMOTE_PORT;
    conditions[1].conditionValue.type = FWP_UINT16;
    conditions[1].conditionValue.uint16 = port;
    conditions[2].fieldKey = FWPM_CONDITION_IP_PROTOCOL;
    conditions[2].conditionValue.type = FWP_UINT8;
    conditions[2].conditionValue.uint8 = IPPROTO_TCP;
    for (auto& c : conditions) c.matchType = FWP_MATCH_EQUAL;
    for (int attempt = 0; attempt < 4; ++attempt) {
        FWPM_NET_EVENT_ENUM_TEMPLATE0 select_events{};
        select_events.startTime = started;
        GetSystemTimeAsFileTime(&select_events.endTime);
        select_events.numFilterConditions = 3;
        select_events.filterCondition = conditions;
        WfpEnum enumeration{engine.value};
        wfp_ok(FwpmNetEventCreateEnumHandle0(engine.value, &select_events, &enumeration.value),
               "create scoped WFP event enumeration");
        WfpMemory<FWPM_NET_EVENT2*> events;
        UINT32 count = 0;
        constexpr UINT32 limit = 64;
        wfp_ok(FwpmNetEventEnum2(engine.value, enumeration.value, limit, &events.value, &count),
               "read scoped WFP evidence (collection must already be enabled)");
        check(count < limit && (!count || events.value), "bounded synthetic WFP events");
        unsigned classify_count = 0, capability_count = 0, allow_count = 0, identities = 0, ale = 0;
        for (UINT32 i = 0; i < count; ++i) {
            if (!events.value[i]) continue;
            const auto& event = *events.value[i];
            // No SID, path, address, port, filter name or event data is emitted.
            if (event.type == FWPM_NET_EVENT_TYPE_CLASSIFY_DROP) ++classify_count;
            if (event.type == FWPM_NET_EVENT_TYPE_CAPABILITY_DROP) ++capability_count;
            if (event.type == FWPM_NET_EVENT_TYPE_CLASSIFY_ALLOW ||
                event.type == FWPM_NET_EVENT_TYPE_CAPABILITY_ALLOW) ++allow_count;
            if (matching_drop(event, started, select_events.endTime,
                              subject, *app.value, port, engine.value, identities, ale)) {
                std::cout << "Kernel WFP classify-drop matched exact fresh AppContainer SID, application, TCP loopback port, time and blocking ALE connect filter\n";
                return;
            }
        }
        std::cout << "Scoped WFP evidence: total=" << count << " classify-drop=" << classify_count
                  << " capability-drop=" << capability_count << " allow=" << allow_count
                  << " exact-identity=" << identities << " matching-ALE-layer=" << ale << "\n";
        if (attempt < 3) Sleep(500);
    }
    check(false, "loopback timeout lacks independently matched kernel denial; not passed");
}
static std::vector<unsigned char> token_info(HANDLE token, TOKEN_INFORMATION_CLASS key) {
    DWORD length = 0;
    GetTokenInformation(token, key, nullptr, 0, &length);
    check(length > 0, "token info size");
    std::vector<unsigned char> result(length);
    check(GetTokenInformation(token, key, result.data(), length, &length) != 0, "token info");
    return result;
}
static void write_all(HANDLE h, const void* data, DWORD size) {
    DWORD done = 0;
    check(WriteFile(h, data, size, &done, nullptr) && done == size, "pipe write");
}
static std::vector<unsigned char> read_exact(HANDLE h, DWORD size) {
    std::vector<unsigned char> result(size);
    DWORD pos = 0;
    while (pos < size) {
        DWORD n = 0;
        check(ReadFile(h, result.data()+pos, size-pos, &n, nullptr) && n > 0, "pipe read");
        pos += n;
    }
    return result;
}
static void frame(HANDLE h, const wstring& value) {
    check(value.size() <= 1000, "frame cap");
    DWORD size = static_cast<DWORD>(value.size() * sizeof(wchar_t));
    write_all(h, &size, sizeof(size));
    write_all(h, value.data(), size);
}
static wstring read_frame(HANDLE h) {
    auto header = read_exact(h, sizeof(DWORD));
    DWORD n = 0;
    memcpy(&n, header.data(), sizeof(n));
    check(n > 0 && n <= 2000 && n % sizeof(wchar_t) == 0, "frame bounds");
    auto data = read_exact(h, n);
    wstring result(n / sizeof(wchar_t), L'\0');
    memcpy(result.data(), data.data(), n);
    check(result.find(L'\0') == wstring::npos, "frame NUL");
    return result;
}
static void eof(HANDLE h) {
    unsigned char extra = 0;
    DWORD n = 0;
    BOOL ok = ReadFile(h, &extra, 1, &n, nullptr);
    check((ok && n == 0) || (!ok && GetLastError() == ERROR_BROKEN_PIPE), "pipe EOF");
}
static void pipe_pair(Handle& read, Handle& write, bool child_reads) {
    SECURITY_ATTRIBUTES sa{sizeof(sa), nullptr, TRUE};
    check(CreatePipe(&read.value, &write.value, &sa, 4096) != 0, "pipe");
    check(SetHandleInformation(child_reads ? write.value : read.value, HANDLE_FLAG_INHERIT, 0) != 0,
          "parent pipe noninheritable");
}
static void grant_rx(const wstring& path, PSID sid) {
    PACL old = nullptr;
    PSECURITY_DESCRIPTOR descriptor = nullptr;
    DWORD rc = GetNamedSecurityInfoW(const_cast<wchar_t*>(path.c_str()), SE_FILE_OBJECT,
        DACL_SECURITY_INFORMATION, nullptr, nullptr, &old, nullptr, &descriptor);
    LocalBlock old_block{descriptor};
    check(rc == ERROR_SUCCESS && old, "read ACL");
    EXPLICIT_ACCESS_W ace{};
    ace.grfAccessPermissions = FILE_GENERIC_READ | FILE_GENERIC_EXECUTE;
    ace.grfAccessMode = GRANT_ACCESS;
    ace.grfInheritance = NO_INHERITANCE;
    BuildTrusteeWithSidW(&ace.Trustee, sid);
    PACL updated = nullptr;
    check(SetEntriesInAclW(1, &ace, old, &updated) == ERROR_SUCCESS, "create RX ACL");
    LocalBlock updated_block{updated};
    check(SetNamedSecurityInfoW(const_cast<wchar_t*>(path.c_str()), SE_FILE_OBJECT,
          DACL_SECURITY_INFORMATION, nullptr, nullptr, updated, nullptr) == ERROR_SUCCESS, "grant RX ACL");
}
static void private_acl(const wstring& path) {
    Handle token;
    check(OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token.value) != 0, "parent token");
    auto u = token_info(token, TokenUser);
    EXPLICIT_ACCESS_W ace{};
    ace.grfAccessPermissions = FILE_ALL_ACCESS;
    ace.grfAccessMode = SET_ACCESS;
    ace.grfInheritance = NO_INHERITANCE;
    BuildTrusteeWithSidW(&ace.Trustee, reinterpret_cast<TOKEN_USER*>(u.data())->User.Sid);
    PACL acl = nullptr;
    check(SetEntriesInAclW(1, &ace, nullptr, &acl) == ERROR_SUCCESS, "private ACL");
    LocalBlock block{acl};
    check(SetNamedSecurityInfoW(const_cast<wchar_t*>(path.c_str()), SE_FILE_OBJECT,
           DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION,
           nullptr, nullptr, acl, nullptr) == ERROR_SUCCESS, "protect fixture");
}
static wstring env_value(const wchar_t* name) {
    // Read only explicitly required OS path variables, never enumerate or
    // copy the host environment (which may contain CI credentials).
    DWORD n = GetEnvironmentVariableW(name, nullptr, 0);
    check(n > 1 && n <= 1024, "required environment path");
    wstring value(n, L'\0');
    DWORD written = GetEnvironmentVariableW(name, value.data(), n);
    check(written > 0 && written < n, "read required environment path");
    value.resize(written);
    return value;
}
static void verify_child_env(const wstring& profile_path) {
    wchar_t canary[64]{};
    SetLastError(ERROR_SUCCESS);
    check(GetEnvironmentVariableW(L"PS002_RESEARCH_ENV_CANARY", canary, 64) == 0 &&
          GetLastError() == ERROR_ENVVAR_NOT_FOUND, "host synthetic sentinel not inherited");
    check(_wcsicmp(env_value(L"LOCALAPPDATA").c_str(), profile_path.c_str()) == 0,
          "LOCALAPPDATA redirected to actual disposable profile");
    wstring temp = (fs::path(profile_path) / "Temp").wstring();
    check(_wcsicmp(env_value(L"TEMP").c_str(), temp.c_str()) == 0 &&
          _wcsicmp(env_value(L"TMP").c_str(), temp.c_str()) == 0, "temporary paths are profile-scoped");
}
static void verify_token(const wstring& expected) {
    Handle token;
    check(OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token.value) != 0, "child token");
    auto app = token_info(token, TokenIsAppContainer);
    check(*reinterpret_cast<DWORD*>(app.data()) == 1, "identity is AppContainer");
    auto identity = token_info(token, TokenAppContainerSid);
    PSID sid = nullptr;
    check(ConvertStringSidToSidW(expected.c_str(), &sid) != 0, "expected SID syntax");
    LocalBlock sid_block{sid};
    check(EqualSid(sid, reinterpret_cast<TOKEN_APPCONTAINER_INFORMATION*>(identity.data())->TokenAppContainer) != 0,
          "AppContainer identity");
    auto caps = token_info(token, TokenCapabilities);
    check(reinterpret_cast<TOKEN_GROUPS*>(caps.data())->GroupCount == 0, "no capability");
    BOOL in_job = FALSE;
    check(IsProcessInJob(GetCurrentProcess(), nullptr, &in_job) && in_job, "in job");
}
static void marker(HANDLE out, const char* text) {
    // All stage labels are fixed compile-time strings in this synthetic probe.
    // They never include paths, file data or input values.
    write_all(out, text, static_cast<DWORD>(strlen(text)));
}
static int child() {
    HANDLE in = GetStdHandle(STD_INPUT_HANDLE), out = GetStdHandle(STD_OUTPUT_HANDLE);
    marker(out, "START\n");
    const wstring expected = read_frame(in);
    const wstring profile_path = read_frame(in);
    const wstring private_file = read_frame(in);
    const wstring forbidden_write = read_frame(in);
    const wstring port_text = read_frame(in);
    const wstring mode = read_frame(in);
    marker(out, "FRAMES_OK\n");
    eof(in);
    marker(out, "EOF_OK\n");
    verify_token(expected);
    marker(out, "TOKEN_OK\n");
    verify_child_env(profile_path);
    marker(out, "ENV_OK\n");
    if (mode == L"hang") {
        // Parent proves actual deadline/job termination, not a sleep in the harness.
        marker(out, "APPCONTAINER_HANG_READY");
        Sleep(INFINITE);
        return 2;
    }
    check(mode == L"probe", "mode");
    Handle denied(CreateFileW(private_file.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr,
                               OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr));
    check(denied.value == INVALID_HANDLE_VALUE && GetLastError() == ERROR_ACCESS_DENIED, "private fixture read denied");
    Handle write_denied(CreateFileW(forbidden_write.c_str(), GENERIC_WRITE, 0, nullptr,
                                   CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr));
    check(write_denied.value == INVALID_HANDLE_VALUE && GetLastError() == ERROR_ACCESS_DENIED,
          "installation folder write denied");
    marker(out, "FILES_OK\n");
    // Open only an isolated local TCP endpoint. Never send packets to an external host.
    WSADATA wsa{};
    check(WSAStartup(MAKEWORD(2, 2), &wsa) == 0, "Winsock startup");
    bool network_pending = false;
    Socket sock;
    sock.value = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (sock.value == INVALID_SOCKET) {
        check(WSAGetLastError() == WSAEACCES, "socket blocked");
    } else {
        sockaddr_in target{};
        target.sin_family = AF_INET;
        target.sin_port = htons(static_cast<u_short>(std::stoul(port_text)));
        target.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
        u_long nonblocking = 1;
        check(ioctlsocket(sock.value, FIONBIO, &nonblocking) == 0, "nonblocking loopback canary");
        int rc = connect(sock.value, reinterpret_cast<sockaddr*>(&target), sizeof(target));
        check(rc == SOCKET_ERROR, "unexpected loopback connection established");
        int socket_error = WSAGetLastError();
        if (socket_error == WSAEWOULDBLOCK) {
            fd_set writable, exceptional;
            FD_ZERO(&writable); FD_SET(sock.value, &writable);
            FD_ZERO(&exceptional); FD_SET(sock.value, &exceptional);
            timeval cap{3, 0};
            const int ready = select(0, nullptr, &writable, &exceptional, &cap);
            check(ready >= 0, "loopback select error");
            if (ready == 0) {
                // Pending is NOT success. Only the trusted host may determine
                // whether an exact independent WFP kernel block proves denial.
                network_pending = true;
            } else {
                int length = sizeof(socket_error);
                check(getsockopt(sock.value, SOL_SOCKET, SO_ERROR,
                                 reinterpret_cast<char*>(&socket_error), &length) == 0,
                      "read loopback socket error");
            }
        }
        check(network_pending || socket_error == WSAEACCES,
              "loopback connect must be explicitly denied or strictly pending");
    }
    if (sock.value != INVALID_SOCKET) closesocket(sock.value);
    sock.value = INVALID_SOCKET;
    WSACleanup();
    marker(out, network_pending ? "NETWORK_PENDING\n" : "NETWORK_DENIED\n");
    wchar_t exe[MAX_PATH]{};
    check(GetModuleFileNameW(nullptr, exe, MAX_PATH) > 0, "get image");
    STARTUPINFOW si{};
    si.cb = sizeof(si);
    PROCESS_INFORMATION pi{};
    // Attempt only this same benign image. The job must prevent a second child.
    wstring cmd = L"\"" + wstring(exe) + L"\" --noop";
    BOOL started = CreateProcessW(exe, cmd.data(), nullptr, nullptr, FALSE, CREATE_SUSPENDED,
                                  nullptr, nullptr, &si, &pi);
    if (started) {
        TerminateProcess(pi.hProcess, 1);
        CloseHandle(pi.hThread);
        CloseHandle(pi.hProcess);
        check(false, "unexpected process creation");
    }
    const DWORD create_error = GetLastError();
    check(create_error == ERROR_ACCESS_DENIED || create_error == ERROR_NOT_ENOUGH_QUOTA,
          "process creation denied");
    // Fixed completion reply; network pending is not a passed denial. No user data.
    marker(out, "PROCESS_OK\nAPPCONTAINER_PROBE_COMPLETE");
    return 0;
}
static void log_bounded_failure(HANDLE stream, const char* label) {
    DWORD available = 0;
    if (PeekNamedPipe(stream, nullptr, 0, nullptr, &available, nullptr) && available) {
        auto body = read_exact(stream, (std::min)(available, DWORD{512}));
        std::cerr << label << ": " << std::string(body.begin(), body.end()) << "\n";
    }
}
static bool launch(const Profile& profile, const wstring& sid_text, const fs::path& exe,
                   const fs::path& private_file, const fs::path& write_path,
                   unsigned short port, bool hang) {
    Handle input_read, input_write, output_read, output_write, error_read, error_write;
    pipe_pair(input_read, input_write, true);
    pipe_pair(output_read, output_write, false);
    pipe_pair(error_read, error_write, false);
    Handle job(CreateJobObjectW(nullptr, nullptr));
    check(job.value != nullptr, "create job");
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION lim{};
    lim.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE |
        JOB_OBJECT_LIMIT_ACTIVE_PROCESS | JOB_OBJECT_LIMIT_PROCESS_MEMORY | JOB_OBJECT_LIMIT_PROCESS_TIME;
    lim.BasicLimitInformation.ActiveProcessLimit = 1;
    lim.BasicLimitInformation.PerProcessUserTimeLimit.QuadPart = 8LL * 10'000'000LL;
    lim.ProcessMemoryLimit = 256ULL * 1024 * 1024;
    check(SetInformationJobObject(job, JobObjectExtendedLimitInformation, &lim, sizeof(lim)) != 0, "job limits");
    SECURITY_CAPABILITIES sec{profile.sid, nullptr, 0, 0};
    HANDLE inherited[]{input_read.value, output_write.value, error_write.value};
    Attrs attrs;
    SIZE_T size = 0;
    InitializeProcThreadAttributeList(nullptr, 2, 0, &size);
    check(size > 0, "attribute list size");
    attrs.data.resize(size);
    auto raw = reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(attrs.data.data());
    check(InitializeProcThreadAttributeList(raw, 2, 0, &size) != 0, "attribute list");
    attrs.value = raw;
    check(UpdateProcThreadAttribute(raw, 0, PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES,
           &sec, sizeof(sec), nullptr, nullptr) != 0, "security capabilities");
    check(UpdateProcThreadAttribute(raw, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
           inherited, sizeof(inherited), nullptr, nullptr) != 0, "explicit inherited handles");
    STARTUPINFOEXW si{};
    si.StartupInfo.cb = sizeof(si);
    si.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
    si.StartupInfo.hStdInput = input_read;
    si.StartupInfo.hStdOutput = output_write;
    si.StartupInfo.hStdError = error_write;
    si.lpAttributeList = attrs.value;
    PROCESS_INFORMATION pi{};
    wstring cmd = L"\"" + exe.wstring() + L"\" --child";
    wchar_t windows[MAX_PATH]{};
    check(GetWindowsDirectoryW(windows, MAX_PATH) > 0, "Windows directory");
    // AppContainer process creation computes LOCALAPPDATA/TEMP/TMP from
    // the real parent LOCALAPPDATA and the profile moniker. The previous
    // SystemRoot-only block returned ERROR_ENVVAR_NOT_FOUND (203) before
    // the process existed. Include exactly this OS path (not the whole
    // host environment); validate actual profile path and resulting env.
    // Microsoft: learn.microsoft.com/windows/win32/secauthz/implementing-an-appcontainer
    const wstring localappdata = env_value(L"LOCALAPPDATA");
    TaskMemBlock profile_folder;
    check(SUCCEEDED(GetAppContainerFolderPath(sid_text.c_str(), &profile_folder.value)) &&
           profile_folder.value, "actual disposable AppContainer folder");
    const fs::path expected_folder = fs::path(localappdata) / "Packages" / profile.name / "AC";
    check(_wcsicmp(expected_folder.c_str(), profile_folder.value) == 0,
          "actual LocalAppData/profile mapping");
    const wstring temp = (expected_folder / "Temp").wstring();
    wstring env;
    auto add = [&env](const wchar_t* key, const wstring& value) {
        env.append(key).append(L"=").append(value).push_back(L'\0');
    };
    add(L"LOCALAPPDATA", localappdata);
    add(L"SystemRoot", windows);
    add(L"TEMP", temp);
    add(L"TMP", temp);
    env.push_back(L'\0');
    check(CreateProcessW(exe.c_str(), cmd.data(), nullptr, nullptr, TRUE,
           EXTENDED_STARTUPINFO_PRESENT | CREATE_SUSPENDED | CREATE_NO_WINDOW | CREATE_UNICODE_ENVIRONMENT,
           env.data(), exe.parent_path().c_str(), &si.StartupInfo, &pi) != 0, "create AppContainer process");
    Handle process(pi.hProcess), thread(pi.hThread);
    if (!AssignProcessToJobObject(job, process)) {
        TerminateProcess(process, 1);
        check(false, "assign process before resume");
    }
    input_read.reset(); output_write.reset(); error_write.reset();
    // Bound payload to pipe capacity; no secret/path from a user and no inherited env.
    check((sid_text.size() + expected_folder.wstring().size() + private_file.wstring().size() +
           write_path.wstring().size() + 16) * sizeof(wchar_t) + 6 * sizeof(DWORD) <= 4096,
           "total pipe cap");
    frame(input_write, sid_text);
    frame(input_write, expected_folder.wstring());
    frame(input_write, private_file.wstring());
    frame(input_write, write_path.wstring());
    frame(input_write, std::to_wstring(port));
    frame(input_write, hang ? L"hang" : L"probe");
    input_write.reset();
    check(ResumeThread(thread) != static_cast<DWORD>(-1), "resume");
    DWORD waited = WaitForSingleObject(process, hang ? 2500 : 12000);
    if (hang) {
        check(waited == WAIT_TIMEOUT, "hanging process should hit deadline");
        check(TerminateJobObject(job, 123) != 0, "terminate job");
        check(WaitForSingleObject(process, 5000) == WAIT_OBJECT_0, "deadline killed process");
        DWORD exit = 0;
        check(GetExitCodeProcess(process, &exit) && exit == 123, "job termination exit code");
        constexpr char wanted[] = "START\nFRAMES_OK\nEOF_OK\nTOKEN_OK\nENV_OK\nAPPCONTAINER_HANG_READY";
        auto ready = read_exact(output_read, sizeof(wanted)-1);
        check(std::equal(ready.begin(), ready.end(), wanted), "hanging child entered verified token probe");
        eof(output_read); eof(error_read);
        std::cout << "Job deadline termination verified\n";
        return false;
    } else {
        if (waited != WAIT_OBJECT_0) {
            // Kill before diagnostic read; only bounded fixed synthetic stage
            // markers, not images, actual PDFs, or passwords.
            TerminateJobObject(job, 124);
            WaitForSingleObject(process, 5000);
            log_bounded_failure(output_read, "last synthetic stages");
            log_bounded_failure(error_read, "synthetic diagnostic");
            check(false, "probe deadline");
        }
        DWORD exit = 0;
        check(GetExitCodeProcess(process, &exit), "probe exit code");
        if (exit != 0) {
            // Fixed-size synthetic probe diagnostics, never actual PDF/password data.
            log_bounded_failure(output_read, "last synthetic stages");
            log_bounded_failure(error_read, "synthetic diagnostic");
            check(false, "probe exit");
        }
        constexpr char denied[] = "START\nFRAMES_OK\nEOF_OK\nTOKEN_OK\nENV_OK\nFILES_OK\nNETWORK_DENIED\nPROCESS_OK\nAPPCONTAINER_PROBE_COMPLETE";
        constexpr char pending[] = "START\nFRAMES_OK\nEOF_OK\nTOKEN_OK\nENV_OK\nFILES_OK\nNETWORK_PENDING\nPROCESS_OK\nAPPCONTAINER_PROBE_COMPLETE";
        // Both replies have fixed sizes; require exact contents and no extra data.
        DWORD available = 0;
        check(PeekNamedPipe(output_read, nullptr, 0, nullptr, &available, nullptr) &&
              (available == sizeof(denied)-1 || available == sizeof(pending)-1), "bounded probe reply length");
        auto reply = read_exact(output_read, available);
        const std::string message(reply.begin(), reply.end());
        check(message == denied || message == pending, "probe reply");
        eof(output_read); eof(error_read);
        std::cout << "AppContainer token + zero caps + isolated env + private-file/read + write + child-creation canaries verified\n";
        std::cout << (message == pending ? "Loopback pending; independent kernel denial required\n" :
                      "Winsock explicitly denied loopback (WSAEACCES)\n");
        return message == pending;
    }
}
int wmain(int argc, wchar_t** argv) {
    try {
        if (argc == 2 && wstring(argv[1]) == L"--child") return child();
        if (argc == 2 && wstring(argv[1]) == L"--noop") return 0;
        check(argc == 2, "isolated temporary fixture directory required");
        EnvCanary canary;
        fs::path directory = fs::absolute(argv[1]);
        check(fs::is_directory(directory) && fs::is_empty(directory), "empty directory");
        auto name = L"PakerPS002Probe." + std::to_wstring(GetCurrentProcessId()) + L"." +
                    std::to_wstring(GetTickCount64());
        Profile profile;
        profile.name = name;
        HRESULT hr = CreateAppContainerProfile(name.c_str(), L"Paker synthetic research probe",
                                              L"Disposable CI-only canary", nullptr, 0, &profile.sid);
        check(SUCCEEDED(hr) && profile.sid, "create disposable profile");
        LPWSTR sid_text = nullptr;
        check(ConvertSidToStringSidW(profile.sid, &sid_text) != 0, "profile SID");
        LocalBlock sid_block{sid_text};
        test_wfp_identity(profile.sid);
        verify_no_loopback_exemption(profile.sid);
        fs::path app = directory / "app", private_file = directory / "private.txt";
        fs::create_directory(app);
        fs::path exe = app / "probe.exe", write_path = app / "forbidden.txt";
        wchar_t self[MAX_PATH]{};
        check(GetModuleFileNameW(nullptr, self, MAX_PATH) > 0, "host image");
        fs::copy_file(self, exe);
        grant_rx(directory.wstring(), profile.sid);
        grant_rx(app.wstring(), profile.sid);
        grant_rx(exe.wstring(), profile.sid);
        {
            Handle h(CreateFileW(private_file.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW,
                                 FILE_ATTRIBUTE_NORMAL, nullptr));
            check(h.value != INVALID_HANDLE_VALUE, "private synthetic fixture");
            const char marker[] = "synthetic data";
            write_all(h, marker, sizeof(marker)-1);
        }
        private_acl(private_file.wstring());
        { Handle h(CreateFileW(private_file.c_str(), GENERIC_READ, 0, nullptr, OPEN_EXISTING, 0, nullptr));
          check(h.value != INVALID_HANDLE_VALUE, "host can read synthetic fixture"); }
        WSADATA wsa{};
        check(WSAStartup(MAKEWORD(2,2), &wsa) == 0, "host Winsock");
        Socket server;
        server.value = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
        check(server.value != INVALID_SOCKET, "host listener socket");
        sockaddr_in local{};
        local.sin_family = AF_INET;
        local.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
        local.sin_port = 0;
        check(bind(server.value, reinterpret_cast<sockaddr*>(&local), sizeof(local)) == 0 &&
              listen(server.value, 1) == 0, "host local listener");
        int length = sizeof(local);
        check(getsockname(server.value, reinterpret_cast<sockaddr*>(&local), &length) == 0,
              "host listener identity");
        auto host_control = [&] {
            Socket control, accepted;
            control.value = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
            check(control.value != INVALID_SOCKET &&
                  connect(control.value, reinterpret_cast<sockaddr*>(&local), sizeof(local)) == 0,
                  "host loopback positive control");
            accepted.value = accept(server.value, nullptr, nullptr);
            check(accepted.value != INVALID_SOCKET, "host accepted control");
            std::cout << "Host positive loopback control accepted\n";
        };
        // Prove deadline independently, before the network canary can fail.
        launch(profile, sid_text, exe, private_file, write_path, ntohs(local.sin_port), true);
        host_control();
        FILETIME started{};
        GetSystemTimeAsFileTime(&started);
        const bool pending = launch(profile, sid_text, exe, private_file, write_path, ntohs(local.sin_port), false);
        check(!fs::exists(write_path), "forbidden file absent");
        fd_set readable;
        FD_ZERO(&readable); FD_SET(server.value, &readable);
        timeval now{};
        check(select(0, &readable, nullptr, nullptr, &now) == 0, "no unexpected child connection at listener");
        host_control();
        verify_no_loopback_exemption(profile.sid);
        if (pending) verify_wfp_loopback_drop(exe, profile.sid, ntohs(local.sin_port), started);
        std::cout << "AppContainer synthetic canaries OK; loopback evidenced by explicit denial or exact blocking WFP event\n";
        std::cout << "Research canary only; no PDF parsed, no production Windows isolation claim.\n";
        return 0;
    } catch (const std::exception& e) {
        // Only fixed stage names / public Win32 error codes; all fixtures synthetic.
        std::cerr << "Research probe failed: " << e.what() << "\n";
        return 1;
    }
}
