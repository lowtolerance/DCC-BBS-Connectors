// DOOR32.SYS passes a WinSock SOCKET, not a C runtime file descriptor.
// Keep the board's duplicate alive. Never call shutdown or change its modes.
// Usage: DCCWIN.EXE absolute-node.exe private-folder drop-file node-number
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0601
#endif
#define WIN32_LEAN_AND_MEAN
#include <winsock2.h>
#include <windows.h>
#include <stdio.h>
#include <wchar.h>
#include <stdint.h>
#include <string.h>
#include <stdlib.h>

static int ready(SOCKET s, int writing, long ms) {
    fd_set set;
    FD_ZERO(&set);
    FD_SET(s, &set);
    struct timeval delay = {ms / 1000, (ms % 1000)*1000};
    return select(0, writing ? NULL : &set, writing ? &set : NULL, NULL, &delay);
}

static int relay(SOCKET s, HANDLE child, HANDLE in, HANDLE out) {
    unsigned char buf[4096];
    for (;;) {
        DWORD available = 0, n;
        if (!PeekNamedPipe(out,NULL,0,NULL,&available,NULL)) break;
        if (available) {
            if (!ReadFile(out,buf,min(available,sizeof buf),&n,NULL) || !n) return 1;
            for (DWORD i=0; i<n; ) {
                if (ready(s,1,3000)!=1) return 1;
                int sent=send(s,(char*)buf+i,(int)(n-i),0);
                if (sent<=0) return 1;
                i+=(DWORD)sent;
            }
        } else if (WaitForSingleObject(child,0)==WAIT_OBJECT_0) break;
        int input=ready(s,0,available ? 0 : 10);
        if (input<0) return 1;
        if (input) {
            int len=recv(s,(char*)buf,sizeof buf,0);
            if (len<=0 || !WriteFile(in,buf,(DWORD)len,&n,NULL) || n!=(DWORD)len) return 1;
        }
    }
    return 0;
}

static SOCKET inherited(const wchar_t *path) {
    FILE *file=_wfopen(path,L"rb");
    if (!file) return INVALID_SOCKET;
    char mode[24], handle[24];
    int ok=fgets(mode,sizeof mode,file) && fgets(handle,sizeof handle,file);
    fclose(file);
    if (!ok) return INVALID_SOCKET;
    mode[strcspn(mode,"\r\n")]=0;
    handle[strcspn(handle,"\r\n")]=0;
    if (strcmp(mode,"2") || !*handle || strspn(handle,"0123456789")!=strlen(handle)) return INVALID_SOCKET;
    unsigned long long value=strtoull(handle,NULL,10);
    if (value<3 || value>=UINT32_MAX) return INVALID_SOCKET;
    SOCKET s=(SOCKET)(uintptr_t)value;
    struct sockaddr_storage addr;
    int len=sizeof addr, type=0, size=sizeof type;
    if (getpeername(s,(struct sockaddr*)&addr,&len) ||
        getsockopt(s,SOL_SOCKET,SO_TYPE,(char*)&type,&size) || type!=SOCK_STREAM) return INVALID_SOCKET;
    return s;
}

int wmain(int argc, wchar_t **argv) {
    if (argc!=5) return 2;
    for (int i=1;i<argc;i++) {
        size_t n=wcslen(argv[i]);
        if (!n || n>=1024 || wcspbrk(argv[i],L"\"\r\n") || argv[i][n-1]==L'\\') return 2;
    }
    if (wcsspn(argv[4],L"0123456789")!=wcslen(argv[4]) || argv[1][1]!=L':' || argv[1][2]!=L'\\') return 2;
    WSADATA wsa;
    if (WSAStartup(MAKEWORD(2,2),&wsa)) return 1;
    SOCKET s=inherited(argv[3]);
    if (s==INVALID_SOCKET) return 1;

    wchar_t script[2048], cmd[6400];
    DWORD pathLen=GetModuleFileNameW(NULL,script,2000);
    if (!pathLen || pathLen>=2000) return 1;
    wchar_t *slash=wcsrchr(script,L'\\');
    if (!slash) return 1;
    wcscpy(slash+1,L"dcc.mjs");
    int length=swprintf(cmd,6400,L"\"%ls\" \"%ls\" winpipe \"%ls\" \"%ls\" %ls %lu",
        argv[1],script,argv[2],argv[3],argv[4],(unsigned long)s);
    if (length<=0 || length>=6400) return 1;

    SECURITY_ATTRIBUTES sa={sizeof sa,NULL,TRUE};
    HANDLE input,output;
    STARTUPINFOEXW start={0};
    start.StartupInfo.cb=sizeof start;
    start.StartupInfo.dwFlags=STARTF_USESTDHANDLES;
    if (!CreatePipe(&start.StartupInfo.hStdInput,&input,&sa,65536) ||
        !CreatePipe(&output,&start.StartupInfo.hStdOutput,&sa,65536)) return 1;
    start.StartupInfo.hStdError=CreateFileW(L"NUL",GENERIC_WRITE,FILE_SHARE_WRITE|FILE_SHARE_READ,
        &sa,OPEN_EXISTING,0,NULL);
    if (start.StartupInfo.hStdError==INVALID_HANDLE_VALUE) return 1;
    HANDLE inherit[]={start.StartupInfo.hStdInput,start.StartupInfo.hStdOutput,start.StartupInfo.hStdError};
    SIZE_T bytes=0;
    InitializeProcThreadAttributeList(NULL,1,0,&bytes);
    start.lpAttributeList=HeapAlloc(GetProcessHeap(),0,bytes);
    if (!start.lpAttributeList || !InitializeProcThreadAttributeList(start.lpAttributeList,1,0,&bytes) ||
        !UpdateProcThreadAttribute(start.lpAttributeList,0,PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
          inherit,sizeof inherit,NULL,NULL)) return 1;
    PROCESS_INFORMATION child={0};
    if (!CreateProcessW(argv[1],cmd,NULL,NULL,TRUE,EXTENDED_STARTUPINFO_PRESENT|CREATE_NO_WINDOW,
        NULL,NULL,&start.StartupInfo,&child)) return 1;
    DeleteProcThreadAttributeList(start.lpAttributeList);
    HeapFree(GetProcessHeap(),0,start.lpAttributeList);
    for (unsigned i=0;i<3;i++) CloseHandle(inherit[i]);
    CloseHandle(child.hThread);

    int rc=relay(s,child.hProcess,input,output);
    CloseHandle(input);
    CloseHandle(output);
    if (WaitForSingleObject(child.hProcess,7000)!=WAIT_OBJECT_0) {
        TerminateProcess(child.hProcess,1);
        rc=1;
    }
    DWORD result=1;
    GetExitCodeProcess(child.hProcess,&result);
    CloseHandle(child.hProcess);
    closesocket(s);
    WSACleanup();
    return rc || result ? 1 : 0;
}
