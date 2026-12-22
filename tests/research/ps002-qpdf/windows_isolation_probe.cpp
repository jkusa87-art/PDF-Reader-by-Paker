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
            // A mere timeout or generic refusal is NOT evidence that a
            // network capability was denied. Preserve strict WSAEACCES.
            check(ready > 0, "loopback canary did not return explicit denial");
            int length = sizeof(socket_error);
            check(getsockopt(sock.value, SOL_SOCKET, SO_ERROR,
                             reinterpret_cast<char*>(&socket_error), &length) == 0,
                  "read loopback socket error");
        }
        check(socket_error == WSAEACCES, "loopback connect explicitly denied");
    }
    if (sock.value != INVALID_SOCKET) closesocket(sock.value);
    sock.value = INVALID_SOCKET;
    WSACleanup();
    marker(out, "NETWORK_OK\n");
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
    // Fixed success reply after all canaries. No diagnostic data from an input document.
    marker(out, "PROCESS_OK\nAPPCONTAINER_CANARIES_OK");
    return 0;
}
static void log_bounded_failure(HANDLE stream, const char* label) {
    DWORD available = 0;
    if (PeekNamedPipe(stream, nullptr, 0, nullptr, &available, nullptr) && available) {
        auto body = read_exact(stream, (std::min)(available, DWORD{512}));
        std::cerr << label << ": " << std::string(body.begin(), body.end()) << "\n";
    }
}
static void launch(const Profile& profile, const wstring& sid_text, const fs::path& exe,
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
        constexpr char wanted[] = "START\nFRAMES_OK\nEOF_OK\nTOKEN_OK\nENV_OK\nFILES_OK\nNETWORK_OK\nPROCESS_OK\nAPPCONTAINER_CANARIES_OK";
        auto reply = read_exact(output_read, sizeof(wanted)-1);
        check(std::equal(reply.begin(), reply.end(), wanted), "probe reply");
        eof(output_read); eof(error_read);
        std::cout << "AppContainer token + zero caps + isolated env + private-file/read + write + loopback + child-creation canaries verified\n";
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
        {
            Socket control, accepted;
            control.value = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
            check(control.value != INVALID_SOCKET &&
                  connect(control.value, reinterpret_cast<sockaddr*>(&local), sizeof(local)) == 0,
                  "host loopback positive control");
            accepted.value = accept(server.value, nullptr, nullptr);
            check(accepted.value != INVALID_SOCKET, "host accepted control");
        }
        launch(profile, sid_text, exe, private_file, write_path, ntohs(local.sin_port), false);
        check(!fs::exists(write_path), "forbidden file absent");
        launch(profile, sid_text, exe, private_file, write_path, ntohs(local.sin_port), true);
        std::cout << "Research canary only; no PDF parsed, no production Windows isolation claim.\n";
        return 0;
    } catch (const std::exception& e) {
        // Only fixed stage names / public Win32 error codes; all fixtures synthetic.
        std::cerr << "Research probe failed: " << e.what() << "\n";
        return 1;
    }
}
